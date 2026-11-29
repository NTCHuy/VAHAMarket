const CACHE_NAME = 'vaha-market-shell-v213';
const SHELL_ASSETS = ['/logo.png', '/favicon.svg', '/manifest.webmanifest', '/theme-init.js'];

function sanitizeHref(raw) {
  if (typeof raw !== 'string') return '/notifications';
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return '/notifications';
  }
  try {
    const resolved = new URL(trimmed, self.location.origin);
    if (resolved.origin !== self.location.origin) return '/notifications';
    return resolved.pathname + resolved.search + resolved.hash;
  } catch {
    return '/notifications';
  }
}

const OFFLINE_HTML = `<!doctype html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Mất kết nối mạng — VAHA Market</title>
  <style>
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #0a0a0a; color: #f5f5f5; display: flex; min-height: 100vh; align-items: center; justify-content: center; padding: 24px; }
    .card { max-width: 380px; border: 1px solid #262626; border-radius: 10px; background: #171717; padding: 24px; text-align: center; }
    h1 { margin: 0 0 8px; font-size: 18px; }
    p { margin: 0 0 16px; font-size: 14px; color: #a3a3a3; line-height: 1.5; }
    button, .btn { display: inline-block; border: 0; border-radius: 8px; background: #1d4ed8; color: #fff; font-size: 14px; font-weight: 600; padding: 10px 18px; cursor: pointer; text-decoration: none; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Không có kết nối mạng</h1>
    <p>VAHA Market cần kết nối Internet để tải giá, tin đăng và trạng thái giao dịch mới nhất.</p>
    <a class="btn" href="/">Thử tải lại</a>
  </div>
</body>
</html>`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL_ASSETS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(
        () =>
          new Response(OFFLINE_HTML, {
            status: 503,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          }),
      ),
    );
    return;
  }

  if (SHELL_ASSETS.includes(url.pathname)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const networkFetch = fetch(request)
          .then((response) => {
            if (response && response.ok) {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return response;
          })
          .catch(() => cached);
        return cached || networkFetch;
      }),
    );
  }
});

// Nhận thông báo đẩy nền Web Push ngay cả khi người dùng đã đóng tab trình duyệt
self.addEventListener('push', (event) => {
  let data = {
    title: 'VAHA Market',
    body: 'Bạn có thông báo mới trên VAHA Market.',
    href: '/notifications',
    tag: 'vaha-push',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        data = {
          title: typeof parsed.title === 'string' && parsed.title ? parsed.title : data.title,
          body: typeof parsed.body === 'string' ? parsed.body : data.body,
          href: sanitizeHref(parsed.href),
          tag: typeof parsed.tag === 'string' && parsed.tag ? parsed.tag : data.tag,
        };
      }
    } catch {
      const text = event.data.text();
      if (text) data.body = text;
    }
  }

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((windowClients) => {
        // Luôn gọi showNotification() để tuân thủ userVisibleOnly: true (tránh bị Safari/Chrome thu hồi quyền đẩy).
        // Nếu người dùng đang mở trực tiếp tab VAHA Market thì để silent: true để không kêu trùng.
        const hasFocusedVisibleTab = windowClients.some(
          (client) =>
            client.url.startsWith(self.location.origin) &&
            client.visibilityState === 'visible' &&
            client.focused,
        );

        return self.registration.showNotification(data.title, {
          body: data.body,
          icon: '/logo.png',
          badge: '/logo.png',
          tag: data.tag,
          renotify: !hasFocusedVisibleTab,
          silent: hasFocusedVisibleTab,
          data: { href: data.href },
        });
      }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const rawHref =
    event.notification.data && typeof event.notification.data.href === 'string'
      ? event.notification.data.href
      : '/notifications';
  const safeHref = sanitizeHref(rawHref);
  const targetUrl = new URL(safeHref, self.location.origin).toString();

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((windowClients) => {
        for (const client of windowClients) {
          if (client.url.startsWith(self.location.origin)) {
            return client.focus().then((focused) => {
              if (focused && 'navigate' in focused) {
                return focused.navigate(targetUrl).catch(() => focused);
              }
              return focused;
            });
          }
        }
        return self.clients.openWindow(targetUrl);
      }),
  );
});
