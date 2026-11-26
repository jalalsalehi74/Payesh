/* Service Worker — دفتر نمره پایش
   ✔ سازگار با Cloudflare Pages / Workers (آدرس /index.html را به / ریدایرکت می‌کنند)
   ✔ همهٔ فایل‌های برنامه هنگام اولین بازدید ذخیره می‌شوند تا برنامه آفلاین کار کند
   ✔ اگر نسخهٔ جدیدی از index.html روی سرور بگذارید، برنامه پیشنهاد «به‌روزرسانی» می‌دهد
   اگر آیکن‌ها یا خود این فایل را عوض کردید، عدد VERSION را افزایش دهید. */
const VERSION = '1.0.3';
const SHELL_CACHE = 'payesh-shell-' + VERSION;
const FONT_CACHE = 'payesh-fonts-v1';
const SHELL_KEY = './index.html';          /* کلید ذخیرهٔ صفحهٔ اصلی در کش */
const SHELL_SOURCE = './';                 /* از «/» دریافت می‌شود، نه /index.html (که در Cloudflare ریدایرکت است) */
const ASSETS = [
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './maskable-512.png',
  './apple-touch-icon.png',
  './favicon-32.png',
  './favicon-64.png'
];
const FONT_HOSTS = ['cdn.jsdelivr.net'];
const FONT_URLS = [
  'https://cdn.jsdelivr.net/gh/rastikerdar/vazirmatn@v33.003/fonts/webfonts/Vazirmatn-Regular.woff2',
  'https://cdn.jsdelivr.net/gh/rastikerdar/vazirmatn@v33.003/fonts/webfonts/Vazirmatn-Bold.woff2'
];
const CHECK_EVERY = 10 * 60 * 1000;
const SCOPE_PATH = new URL(self.registration.scope).pathname;   /* مثلاً «/» */
let lastCheck = 0;

/* مرورگر پاسخِ «ریدایرکت‌شده» را برای باز کردن صفحه قبول نمی‌کند؛ یک کپی تمیز از آن می‌سازیم */
async function clean(res) {
  if (!res.redirected) return res;
  const body = await res.blob();
  return new Response(body, { status: 200, statusText: 'OK',
    headers: { 'Content-Type': res.headers.get('Content-Type') || 'text/html; charset=utf-8' } });
}
function offlineResponse() {
  return new Response('اینترنت قطع است و برنامه هنوز روی این دستگاه ذخیره نشده است. یک‌بار با اینترنت باز کنید.',
    { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
function isShellRequest(url) {
  return url.pathname === SCOPE_PATH || url.pathname === SCOPE_PATH + 'index.html' || url.pathname === SCOPE_PATH + 'index';
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    /* صفحهٔ اصلی الزامی است؛ اگر دریافت نشود نصب سرویس‌ورکر انجام نمی‌شود و بعداً دوباره تلاش می‌شود */
    const main = await fetch(new Request(SHELL_SOURCE, { cache: 'reload' }));
    if (!main.ok) throw new Error('shell fetch failed: ' + main.status);
    await cache.put(SHELL_KEY, await clean(main));
    /* بقیهٔ فایل‌ها اختیاری‌اند؛ نبودن یکی از آن‌ها نصب را خراب نمی‌کند */
    await Promise.allSettled(ASSETS.map(async url => {
      const r = await fetch(new Request(url, { cache: 'reload' }));
      const type = r.headers.get('content-type') || '';
      if (r.ok && !/text\/html/i.test(type)) await cache.put(url, await clean(r));
    }));
    try {
      const fonts = await caches.open(FONT_CACHE);
      await Promise.allSettled(FONT_URLS.map(async url => { const r = await fetch(url, { mode: 'cors' }); if (r.ok) await fonts.put(url, r); }));
    } catch (_) {}
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('payesh-shell-') && k !== SHELL_CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  const d = event.data || {};
  if (d.type === 'SKIP_WAITING') self.skipWaiting();
  if (d.type === 'CHECK_UPDATE') event.waitUntil(revalidate(!!d.force));
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (req.mode === 'navigate') { event.respondWith(handleNavigate(event)); return; }
  if (url.origin === self.location.origin) { event.respondWith(cacheFirst(req)); return; }
  if (FONT_HOSTS.includes(url.hostname)) { event.respondWith(staleWhileRevalidate(req)); return; }
});

async function handleNavigate(event) {
  const url = new URL(event.request.url);
  const cache = await caches.open(SHELL_CACHE);
  if (isShellRequest(url)) {
    const cached = await cache.match(SHELL_KEY);
    if (cached) { event.waitUntil(revalidate(false)); return cached; }
    try { return await fetch(event.request); } catch (_) { return offlineResponse(); }
  }
  /* صفحه‌های دیگر (مثلاً صفحهٔ عیب‌یابی): اول شبکه، اگر نبود از کش */
  try { return await fetch(event.request); }
  catch (_) { return (await cache.match(event.request, { ignoreSearch: true })) || offlineResponse(); }
}

async function cacheFirst(req) {
  const cache = await caches.open(SHELL_CACHE);
  const hit = await cache.match(req, { ignoreSearch: true });
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res && res.ok && res.type === 'basic' && !/text\/html/i.test(res.headers.get('content-type') || '')) cache.put(req, res.clone());
    return res;
  } catch (_) { return Response.error(); }
}

async function staleWhileRevalidate(req) {
  const cache = await caches.open(FONT_CACHE);
  const hit = await cache.match(req);
  const net = fetch(req).then(res => { if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone()); return res; }).catch(() => null);
  return hit || (await net) || Response.error();
}

async function revalidate(force) {
  const now = Date.now();
  if (!force && now - lastCheck < CHECK_EVERY) return;
  lastCheck = now;
  try {
    const res = await fetch(SHELL_SOURCE, { cache: 'no-cache' });
    if (!res.ok || !/text\/html/i.test(res.headers.get('content-type') || '')) return;
    const fresh = await clean(res);
    const cache = await caches.open(SHELL_CACHE);
    const old = await cache.match(SHELL_KEY);
    const [a, b] = await Promise.all([old ? old.clone().text() : '', fresh.clone().text()]);
    if (a !== b) {
      await cache.put(SHELL_KEY, fresh);
      const clients = await self.clients.matchAll({ type: 'window' });
      clients.forEach(c => c.postMessage({ type: 'UPDATE_READY' }));
    }
  } catch (_) {}
}
