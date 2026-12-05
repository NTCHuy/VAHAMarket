export const config = {
  runtime: 'edge',
};

const SITE_URL = 'https://vahamarket.vercel.app';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const STATIC_PAGES: ReadonlyArray<{ path: string; changefreq: string; priority: string }> = [
  { path: '/', changefreq: 'daily', priority: '1.0' },
  { path: '/?category=iem', changefreq: 'daily', priority: '0.8' },
  { path: '/?category=over-ear', changefreq: 'daily', priority: '0.8' },
  { path: '/?category=tws', changefreq: 'daily', priority: '0.8' },
  { path: '/?category=dac-amp', changefreq: 'daily', priority: '0.8' },
  { path: '/?category=dap', changefreq: 'daily', priority: '0.8' },
  { path: '/?category=cable-accessory', changefreq: 'daily', priority: '0.7' },
  { path: '/?category=speaker', changefreq: 'daily', priority: '0.7' },
  { path: '/?category=amp-receiver', changefreq: 'daily', priority: '0.7' },
  { path: '/?category=turntable-vinyl', changefreq: 'daily', priority: '0.7' },
  { path: '/?category=mic-interface', changefreq: 'daily', priority: '0.7' },
  { path: '/transparency', changefreq: 'daily', priority: '0.7' },
  { path: '/support', changefreq: 'monthly', priority: '0.5' },
  { path: '/terms', changefreq: 'monthly', priority: '0.5' },
];

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function toSafeCloudinaryImage(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string' || !rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'res.cloudinary.com') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function formatLastMod(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

interface SitemapListingRow {
  id?: string;
  title?: string;
  updated_at?: string | null;
  bumped_at?: string | null;
  images?: Array<{ url?: string }> | null;
}

export default async function handler(): Promise<Response> {
  const supabaseUrl = process.env.VITE_SUPABASE_URL;
  const supabaseKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;

  let listings: SitemapListingRow[] = [];
  let fetchedOk = false;

  if (supabaseUrl && supabaseKey) {
    try {
      const apiUrl = `${supabaseUrl.replace(/\/+$/, '')}/rest/v1/listings?status=eq.active&select=id,title,updated_at,bumped_at,images&order=bumped_at.desc&limit=500`;
      const headers: Record<string, string> = { apikey: supabaseKey };
      if (supabaseKey.split('.').length === 3) {
        headers.Authorization = `Bearer ${supabaseKey}`;
      }
      const res = await fetch(apiUrl, {
        headers,
        signal: AbortSignal.timeout(4000),
      });
      if (res.ok) {
        const rows = (await res.json()) as unknown;
        if (Array.isArray(rows)) {
          listings = rows as SitemapListingRow[];
          fetchedOk = true;
        }
      }
    } catch {
      // Trả về sitemap các trang tĩnh nếu truy vấn Supabase tạm thời lỗi
    }
  }

  const today = new Date().toISOString().slice(0, 10);
  const entries: string[] = [];

  for (const page of STATIC_PAGES) {
    entries.push(
      [
        '  <url>',
        `    <loc>${escapeXml(`${SITE_URL}${page.path}`)}</loc>`,
        `    <lastmod>${today}</lastmod>`,
        `    <changefreq>${page.changefreq}</changefreq>`,
        `    <priority>${page.priority}</priority>`,
        '  </url>',
      ].join('\n'),
    );
  }

  for (const item of listings) {
    if (!item.id || !UUID_RE.test(item.id)) continue;
    const lastmod = formatLastMod(item.updated_at ?? item.bumped_at);
    const imgUrl = toSafeCloudinaryImage(item.images?.[0]?.url);
    const lines = [
      '  <url>',
      `    <loc>${escapeXml(`${SITE_URL}/listing/${item.id}`)}</loc>`,
    ];
    if (lastmod) lines.push(`    <lastmod>${lastmod}</lastmod>`);
    lines.push('    <changefreq>daily</changefreq>');
    lines.push('    <priority>0.9</priority>');
    if (imgUrl) {
      lines.push('    <image:image>');
      lines.push(`      <image:loc>${escapeXml(imgUrl)}</image:loc>`);
      if (item.title) {
        lines.push(`      <image:title>${escapeXml(item.title.slice(0, 160))}</image:title>`);
      }
      lines.push('    </image:image>');
    }
    lines.push('  </url>');
    entries.push(lines.join('\n'));
  }

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
    ...entries,
    '</urlset>',
  ].join('\n');

  return new Response(xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': fetchedOk
        ? 'public, s-maxage=3600, stale-while-revalidate=86400'
        : 'public, s-maxage=300',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
