/* BT Service Worker — অটো-রিলোড ফিক্সড সংস্করণ (v11)
   নিয়ম: HTML সবসময় আগে সার্ভার থেকে আনে, না পেলে ক্যাশ থেকে দেখায়।
   এই SW কখনো চলতি অ্যাপ রিলোড বা কন্ট্রোল পরিবর্তন করে না। */
const CACHE_NAME = 'bt-cache-v11';
const SCOPE_PATH = '/bt/';
const PRECACHE = ['/bt/', '/bt/index.html', '/bt/manifest.json', '/bt/LOGO-icon-192.png', '/bt/LOGO-icon-512.png'];

// ১. ইনস্টল: ফাইল ক্যাশ করে। skipWaiting নেই, তাই চলতি অ্যাপে কোনো পরিবর্তন হবে না
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(PRECACHE.map((u) => cache.add(new Request(u, { cache: 'reload' })).catch(() => {})))
    )
  );
});

// ২. অ্যাক্টিভেট: শুধু পুরোনো ক্যাশ মুছে। clients.claim নেই, তাই controllerchange হবে না
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((names) =>
      Promise.all(names.filter((n) => n !== CACHE_NAME).map((n) => caches.delete(n)))
    )
  );
});

// ৩. ক্যাশে সেভ করার হেল্পার
function saveToCache(request, response) {
  if (response && response.ok && response.type === 'basic') {
    const copy = response.clone();
    caches.open(CACHE_NAME).then((c) => c.put(request, copy)).catch(() => {});
  }
}

// ৪. সার্ভার থেকে ফ্রেশ ফাইল আনার হেল্পার
function fetchFresh(request, ms) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  return fetch(request, { cache: 'no-cache', signal: ctrl.signal }).finally(() => clearTimeout(t));
}

// ৫. Pull-to-Refresh: চুপচাপ ক্যাশ আপডেট করে, পেজকে কিছু পাঠায় না
self.addEventListener('message', (event) => {
  if (event.data && (event.data.type === 'CHECK_FOR_UPDATE' || event.data.type === 'FORCE_REFRESH')) {
    event.waitUntil(
      caches.open(CACHE_NAME).then((cache) =>
        cache.keys().then((keys) =>
          Promise.all(
            keys.map((request) =>
              fetch(request, { cache: 'no-cache' })
                .then((response) => {
                  if (response && response.ok && response.type === 'basic') return cache.put(request, response);
                })
                .catch(() => {})
            )
          )
        )
      )
    );
  }
});

// ৬. ফেচ ইভেন্ট
self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // POST / অন্য সাইট / স্কোপের বাইরে — SW হাত দেবে না
  if (req.method !== 'GET') return;
  if (url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith(SCOPE_PATH)) return;

  // ক) HTML পেজ: Network-First
  if (req.mode === 'navigate' || (req.headers.get('accept') || '').includes('text/html')) {
    event.respondWith((async () => {
      try {
        const res = await fetchFresh(req, 5000);
        if (res && res.ok && !res.redirected) {
          saveToCache(req, res.clone());
          return res;
        }
      } catch (error) {
        // নেট না থাকলে ক্যাশে যাবে
      }
      const cached = (await caches.match(req, { ignoreSearch: true })) ||
                     (await caches.match('/bt/index.html')) ||
                     (await caches.match('/bt/'));
      return cached || new Response('অফলাইন — ইন্টারনেট চালু করে আবার চেষ্টা করুন',
        { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    })());
    return;
  }

  // খ) আইকন/ম্যানিফেস্ট ইত্যাদি: Stale-While-Revalidate
  event.respondWith(
    caches.match(req).then((cached) => {
      const net = fetchFresh(req, 8000).then((res) => { saveToCache(req, res); return res; }).catch(() => cached);
      return cached || net;
    }).then((r) => r || new Response('', { status: 504 }))
  );
});
