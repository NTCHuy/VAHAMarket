import { useEffect } from 'react';

export const SITE_URL = 'https://vahamarket.vercel.app';
const BASE_TITLE = 'VAHA Market';
const DEFAULT_TITLE = `${BASE_TITLE} — Sàn Trung Gian Âm Thanh 0% Phí`;
export const DEFAULT_SEO_DESCRIPTION =
  'VAHA Market — Sàn trung gian mua bán tai nghe cũ, IEM, chụp tai, DAC/Amp, máy nghe nhạc DAP 0% phí của Hội người Việt nghiện tai nghe. Giữ tiền an toàn, thanh toán VietQR tự động.';
const DEFAULT_OG_IMAGE = `${SITE_URL}/og-preview.png?v=2`;
const DEFAULT_ROBOTS = 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';

export interface PageSeoOptions {
  description?: string | null;
  /** Đường dẫn canonical bắt đầu bằng `/` (ví dụ `/listing/abc` hoặc `/?category=iem`). */
  canonicalPath?: string | null;
  image?: string | null;
  ogType?: 'website' | 'product' | 'profile';
  noindex?: boolean;
  /** Dữ liệu cấu trúc JSON-LD (Schema.org) cho từng trang. */
  jsonLd?: Record<string, unknown> | Record<string, unknown>[] | null;
}

function upsertMeta(attr: 'name' | 'property', key: string, content: string): void {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertCanonical(href: string): void {
  let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

function toAbsoluteUrl(pathOrUrl?: string | null): string {
  if (!pathOrUrl) {
    const pathname = typeof window !== 'undefined' ? window.location.pathname : '/';
    return `${SITE_URL}${pathname === '/' ? '/' : pathname}`;
  }
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  const normalized = pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`;
  return `${SITE_URL}${normalized}`;
}

function syncJsonLd(payload?: Record<string, unknown> | Record<string, unknown>[] | null): void {
  const existing = document.head.querySelector<HTMLScriptElement>('script[data-vaha-page-seo="true"]');
  if (!payload) {
    existing?.remove();
    return;
  }
  const json = JSON.stringify(payload);
  if (existing) {
    existing.textContent = json;
    return;
  }
  const script = document.createElement('script');
  script.type = 'application/ld+json';
  script.setAttribute('data-vaha-page-seo', 'true');
  script.textContent = json;
  document.head.appendChild(script);
}

/**
 * Cập nhật đồng bộ thẻ <title>, meta description, canonical, robots, Open Graph và JSON-LD
 * theo từng trang để Google Search lập chỉ mục chính xác trên ứng dụng SPA.
 */
export function useDocumentTitle(title?: string | null, options?: PageSeoOptions) {
  const description = options?.description?.trim() || DEFAULT_SEO_DESCRIPTION;
  const canonicalPath = options?.canonicalPath ?? null;
  const image = options?.image?.trim() || DEFAULT_OG_IMAGE;
  const ogType = options?.ogType ?? 'website';
  const noindex = Boolean(options?.noindex);
  const jsonLdSerialized = options?.jsonLd ? JSON.stringify(options.jsonLd) : null;

  useEffect(() => {
    const cleanTitle = title?.trim();
    const fullTitle = cleanTitle ? `${cleanTitle} — ${BASE_TITLE}` : DEFAULT_TITLE;
    const canonicalUrl = toAbsoluteUrl(canonicalPath);

    document.title = fullTitle;
    upsertMeta('name', 'description', description);
    upsertMeta('name', 'robots', noindex ? 'noindex, nofollow' : DEFAULT_ROBOTS);
    upsertCanonical(canonicalUrl);

    upsertMeta('property', 'og:type', ogType);
    upsertMeta('property', 'og:title', fullTitle);
    upsertMeta('property', 'og:description', description);
    upsertMeta('property', 'og:url', canonicalUrl);
    upsertMeta('property', 'og:image', image);

    upsertMeta('name', 'twitter:title', fullTitle);
    upsertMeta('name', 'twitter:description', description);
    upsertMeta('name', 'twitter:image', image);

    if (jsonLdSerialized) {
      syncJsonLd(JSON.parse(jsonLdSerialized) as Record<string, unknown>);
    } else {
      syncJsonLd(null);
    }

    return () => {
      syncJsonLd(null);
    };
  }, [title, description, canonicalPath, image, ogType, noindex, jsonLdSerialized]);
}
