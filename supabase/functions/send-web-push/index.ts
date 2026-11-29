// Edge Function gửi thông báo nền Web Push (chuẩn W3C RFC 8291 aes128gcm + RFC 8292 VAPID).
// Triển khai hoàn toàn bằng Web Crypto API gốc của Deno (KHÔNG phụ thuộc npm:web-push / Node polyfill).
// Deploy: npm run functions:deploy:push
//   (supabase functions deploy send-web-push --no-verify-jwt)
// Được gọi nội bộ từ Database Trigger qua pg_net (net.http_post), xác thực bằng SB_SECRET_KEY.
//
// Tạo cặp khóa VAPID 1 lần:
//   npx web-push generate-vapid-keys
// Đặt secrets (KHÔNG commit khóa bí mật):
//   npx supabase secrets set \
//     VAPID_PUBLIC_KEY="B..." \
//     VAPID_PRIVATE_KEY="..." \
//     VAPID_SUBJECT="mailto:vahamarket.vn@gmail.com" \
//     SITE_URL="https://vahamarket.vercel.app"
import { createClient } from 'npm:@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SECRET_KEY = Deno.env.get('SB_SECRET_KEY') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const VAPID_PUBLIC_KEY = (Deno.env.get('VAPID_PUBLIC_KEY') ?? '').trim();
const VAPID_PRIVATE_KEY = (Deno.env.get('VAPID_PRIVATE_KEY') ?? '').trim();
const VAPID_SUBJECT = (Deno.env.get('VAPID_SUBJECT') ?? 'mailto:vahamarket.vn@gmail.com').trim();
const SITE_URL = (Deno.env.get('SITE_URL') ?? 'https://vahamarket.vercel.app').replace(/\/+$/, '');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PRIVATE_HOST_RE = /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0|172\.(1[6-9]|2\d|3[0-1])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|\[?::1\]?|\[?fd|\[?fe80:|\[?::ffff:)/i;
const ALLOWED_PUSH_HOST_RE = /^(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|push\.services\.mozilla\.com|[a-z0-9-]+\.push\.services\.mozilla\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/i;
const TEXT_ENCODER = new TextEncoder();

const admin = createClient(SUPABASE_URL, SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

interface PushRequestPayload {
  userId?: string;
  title?: string;
  body?: string;
  href?: string;
  tag?: string;
}

interface SubscriptionRow {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'X-Content-Type-Options': 'nosniff',
    },
  });

function concatBytes(...chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

function base64UrlToBytes(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
  const raw = atob(padded);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) {
    out[i] = raw.charCodeAt(i);
  }
  return out;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function safeEqual(a: string, b: string): Promise<boolean> {
  if (!a || !b) return false;
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest('SHA-256', TEXT_ENCODER.encode(a)),
    crypto.subtle.digest('SHA-256', TEXT_ENCODER.encode(b)),
  ]);
  const va = new Uint8Array(ha);
  const vb = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < va.length; i += 1) diff |= va[i] ^ vb[i];
  return diff === 0;
}

function isSafeEndpoint(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:') return false;
    if (u.username || u.password) return false;
    const host = u.hostname.toLowerCase();
    if (PRIVATE_HOST_RE.test(host)) return false;
    if (!ALLOWED_PUSH_HOST_RE.test(host)) return false;
    return true;
  } catch {
    return false;
  }
}

function toSafeRelativePath(raw?: string): string {
  if (!raw || typeof raw !== 'string') return '/notifications';
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) return '/notifications';
  try {
    const u = new URL(trimmed, 'https://vaha.local');
    if (u.origin !== 'https://vaha.local') return '/notifications';
  } catch {
    return '/notifications';
  }
  return trimmed.slice(0, 240);
}

async function hmacSha256(keyBytes: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, data));
}

async function hkdfExtractAndExpand(
  salt: Uint8Array,
  ikm: Uint8Array,
  info: Uint8Array,
  length: number,
): Promise<Uint8Array> {
  const prk = await hmacSha256(salt, ikm);
  // length <= 32 byte cho cả IKM (32), CEK (16) và Nonce (12) nên chỉ cần 1 vòng T(1)
  const t1 = await hmacSha256(prk, concatBytes(info, new Uint8Array([1])));
  return t1.subarray(0, length);
}

let cachedVapidSigningKey: Promise<CryptoKey> | null = null;

function getVapidSigningKey(): Promise<CryptoKey> {
  if (!cachedVapidSigningKey) {
    cachedVapidSigningKey = (async () => {
      const pubBytes = base64UrlToBytes(VAPID_PUBLIC_KEY);
      if (pubBytes.length !== 65 || pubBytes[0] !== 0x04) {
        throw new Error('VAPID_PUBLIC_KEY must be a 65-byte uncompressed P-256 key');
      }
      const x = bytesToBase64Url(pubBytes.subarray(1, 33));
      const y = bytesToBase64Url(pubBytes.subarray(33, 65));
      return crypto.subtle.importKey(
        'jwk',
        { kty: 'EC', crv: 'P-256', x, y, d: VAPID_PRIVATE_KEY, ext: true },
        { name: 'ECDSA', namedCurve: 'P-256' },
        false,
        ['sign'],
      );
    })().catch((err) => {
      cachedVapidSigningKey = null;
      throw err;
    });
  }
  return cachedVapidSigningKey;
}

async function createVapidAuthHeader(endpoint: string): Promise<string> {
  const audience = new URL(endpoint).origin;
  const exp = Math.floor(Date.now() / 1000) + 12 * 3600;
  const headerB64 = bytesToBase64Url(TEXT_ENCODER.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claimsB64 = bytesToBase64Url(
    TEXT_ENCODER.encode(JSON.stringify({ aud: audience, exp, sub: VAPID_SUBJECT })),
  );
  const signingInput = `${headerB64}.${claimsB64}`;
  const signingKey = await getVapidSigningKey();
  const signatureRaw = new Uint8Array(
    await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      signingKey,
      TEXT_ENCODER.encode(signingInput),
    ),
  );
  const jwt = `${signingInput}.${bytesToBase64Url(signatureRaw)}`;
  return `vapid t=${jwt}, k=${VAPID_PUBLIC_KEY}`;
}

async function encryptWebPushPayload(
  plaintext: string,
  p256dhB64: string,
  authB64: string,
): Promise<Uint8Array> {
  const uaPublicBytes = base64UrlToBytes(p256dhB64);
  const authSecretBytes = base64UrlToBytes(authB64);
  if (uaPublicBytes.length !== 65 || uaPublicBytes[0] !== 0x04 || authSecretBytes.length !== 16) {
    throw new Error('Invalid subscription encryption keys');
  }

  const uaPublicKey = await crypto.subtle.importKey(
    'raw',
    uaPublicBytes,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );

  const asKeyPair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits'],
  );

  const asPublicBytes = new Uint8Array(await crypto.subtle.exportKey('raw', asKeyPair.publicKey));
  const sharedSecret = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'ECDH', public: uaPublicKey },
      asKeyPair.privateKey,
      256,
    ),
  );

  // RFC 8291 Section 3.3: IKM = HKDF(salt=auth_secret, IKM=ecdh_secret, info="WebPush: info\0" || ua_pub || as_pub, L=32)
  const keyInfo = concatBytes(TEXT_ENCODER.encode('WebPush: info\0'), uaPublicBytes, asPublicBytes);
  const ikm = await hkdfExtractAndExpand(authSecretBytes, sharedSecret, keyInfo, 32);

  // RFC 8188 Section 2: CEK (16 bytes) & Nonce (12 bytes)
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdfExtractAndExpand(
    salt,
    ikm,
    TEXT_ENCODER.encode('Content-Encoding: aes128gcm\0'),
    16,
  );
  const nonce = await hkdfExtractAndExpand(
    salt,
    ikm,
    TEXT_ENCODER.encode('Content-Encoding: nonce\0'),
    12,
  );

  const aesKey = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['encrypt']);
  const recordPlaintext = concatBytes(TEXT_ENCODER.encode(plaintext), new Uint8Array([0x02]));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: nonce, tagLength: 128 },
      aesKey,
      recordPlaintext,
    ),
  );

  // Header aes128gcm: salt(16) || rs(4 big-endian = 4096) || idlen(1 = 65) || keyid(65)
  const headerPrefix = new Uint8Array(21);
  headerPrefix.set(salt, 0);
  new DataView(headerPrefix.buffer).setUint32(16, 4096, false);
  headerPrefix[20] = asPublicBytes.length;

  return concatBytes(headerPrefix, asPublicBytes, ciphertext);
}

async function sendWebPushMessage(sub: SubscriptionRow, payloadJson: string): Promise<{ status: number }> {
  const [authorization, encryptedBody] = await Promise.all([
    createVapidAuthHeader(sub.endpoint),
    encryptWebPushPayload(payloadJson, sub.p256dh, sub.auth),
  ]);

  const res = await fetch(sub.endpoint, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
    headers: {
      Authorization: authorization,
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: '86400',
      Urgency: 'high',
    },
    body: encryptedBody,
  });

  // Hủy luồng body để giải phóng kết nối sạch mà không đọc tràn bộ nhớ
  await res.body?.cancel().catch(() => undefined);
  return { status: res.status };
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405);
  }

  if (!SECRET_KEY || !SUPABASE_URL) {
    return json({ error: 'Missing Supabase server configuration' }, 500);
  }

  const authHeader = req.headers.get('authorization') ?? '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!(await safeEqual(bearer, SECRET_KEY))) {
    return json({ error: 'Unauthorized' }, 401);
  }

  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
    return json({ ok: false, skipped: 'VAPID keys not configured' }, 200);
  }

  let payload: PushRequestPayload;
  try {
    payload = (await req.json()) as PushRequestPayload;
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }

  const userId = typeof payload.userId === 'string' ? payload.userId.trim() : '';
  const title = typeof payload.title === 'string' ? payload.title.trim().slice(0, 140) : '';
  const body = typeof payload.body === 'string' ? payload.body.trim().slice(0, 300) : '';
  const href = toSafeRelativePath(payload.href);
  const tag = typeof payload.tag === 'string' ? payload.tag.trim().slice(0, 100) : 'vaha-push';

  if (!UUID_RE.test(userId) || !title) {
    return json({ error: 'Invalid userId or title' }, 400);
  }

  const { data: rows, error: queryErr } = await admin
    .from('push_subscriptions')
    .select('id, endpoint, p256dh, auth')
    .eq('user_id', userId);

  if (queryErr) {
    return json({ error: queryErr.message }, 500);
  }

  const subs = (rows ?? []) as SubscriptionRow[];
  if (subs.length === 0) {
    return json({ ok: true, sent: 0, removed: 0, failed: 0 });
  }

  const pushBody = JSON.stringify({
    title,
    body,
    url: `${SITE_URL}${href}`,
    href,
    tag,
  });

  let sent = 0;
  let failed = 0;
  const staleIds: string[] = [];

  await Promise.allSettled(
    subs.map(async (sub) => {
      if (!isSafeEndpoint(sub.endpoint)) {
        staleIds.push(sub.id);
        return;
      }
      try {
        const { status } = await sendWebPushMessage(sub, pushBody);
        if (status >= 200 && status < 300) {
          sent += 1;
        } else if (status === 404 || status === 410) {
          staleIds.push(sub.id);
        } else {
          failed += 1;
        }
      } catch {
        failed += 1;
      }
    }),
  );

  if (staleIds.length > 0) {
    await admin.from('push_subscriptions').delete().in('id', staleIds);
  }

  return json({ ok: true, sent, removed: staleIds.length, failed });
});
