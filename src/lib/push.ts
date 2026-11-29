import { supabase } from '@/lib/supabase';

const VAPID_PUBLIC_KEY = (import.meta.env.VITE_VAPID_PUBLIC_KEY ?? '').trim();

export function isWebPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function hasVapidPublicKey(): boolean {
  return VAPID_PUBLIC_KEY.length >= 40;
}

export function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return (
    /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (/macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
  );
}

export function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia('(display-mode: standalone)').matches || nav.standalone === true
  );
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const buffer = new ArrayBuffer(raw.length);
  const output = new Uint8Array(buffer);
  for (let i = 0; i < raw.length; i += 1) {
    output[i] = raw.charCodeAt(i);
  }
  return output;
}

async function getReadyRegistration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration('/sw.js');
  if (!existing) {
    await navigator.serviceWorker.register('/sw.js');
  }
  return navigator.serviceWorker.ready;
}

async function persistSubscription(sub: PushSubscription): Promise<void> {
  const json = sub.toJSON();
  const endpoint = json.endpoint ?? sub.endpoint;
  const p256dh = json.keys?.p256dh ?? '';
  const auth = json.keys?.auth ?? '';
  if (!endpoint || !p256dh || !auth) {
    throw new Error('Trình duyệt không cung cấp đủ khóa đăng ký thông báo đẩy.');
  }

  const { error } = await supabase.rpc('upsert_push_subscription', {
    p_endpoint: endpoint,
    p_p256dh: p256dh,
    p_auth: auth,
    p_user_agent: navigator.userAgent.slice(0, 300),
  });
  if (error) throw new Error(error.message);
}

export async function getCurrentPushSubscription(): Promise<PushSubscription | null> {
  if (!isWebPushSupported()) return null;
  try {
    const reg = await navigator.serviceWorker.getRegistration('/sw.js');
    if (!reg) return null;
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export async function subscribeDevicePush(): Promise<boolean> {
  if (!isWebPushSupported() || !hasVapidPublicKey()) return false;
  const reg = await getReadyRegistration();
  const desiredKey = urlBase64ToUint8Array(VAPID_PUBLIC_KEY);
  let sub = await reg.pushManager.getSubscription();

  if (sub && sub.options?.applicationServerKey) {
    const currentKey = new Uint8Array(sub.options.applicationServerKey);
    if (!bytesEqual(currentKey, desiredKey)) {
      await sub.unsubscribe().catch(() => undefined);
      sub = null;
    }
  }

  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: desiredKey,
    });
  }

  await persistSubscription(sub);
  return true;
}

export async function syncExistingPushSubscription(): Promise<boolean> {
  if (!isWebPushSupported() || !hasVapidPublicKey()) return false;
  if (Notification.permission !== 'granted') return false;
  try {
    return await subscribeDevicePush();
  } catch {
    return false;
  }
}

export async function unsubscribeDevicePush(): Promise<void> {
  if (!isWebPushSupported()) return;
  try {
    const sub = await getCurrentPushSubscription();
    if (!sub) return;
    const { error } = await supabase.rpc('delete_push_subscription', { p_endpoint: sub.endpoint });
    if (error) throw error;
    await sub.unsubscribe();
  } catch {
    // Bỏ qua nếu trình duyệt hoặc DB đã xóa trước đó
  }
}
