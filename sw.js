const CACHE_PREFIX = "ma09-portal-";
const CACHE_NAME = CACHE_PREFIX + "v4-2-1";
const NETWORK_TIMEOUT_MS = 4500;
const SHELL_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json"
];

function getOfflineFallbackResponse() {
  return new Response(
    '<!DOCTYPE html><html lang="id"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Sedang Offline - Portal MA 09</title>' +
    '<style>body{font-family:sans-serif;background:#f1f5f9;color:#0f172a;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:20px;text-align:center;}' +
    '.box{background:#fff;padding:24px;border-radius:18px;max-width:360px;box-shadow:0 8px 24px rgba(0,0,0,.08);}' +
    'h2{margin:0 0 8px;color:#065f46;font-size:1.15rem;}p{margin:0 0 16px;font-size:.9rem;color:#475569;line-height:1.5;}' +
    'button{background:#065f46;color:#fff;border:none;padding:10px 20px;border-radius:10px;font-weight:700;cursor:pointer;}</style></head>' +
    '<body><div class="box"><h2>Koneksi Internet Terputus</h2>' +
    '<p>Halaman belum tersimpan di perangkat ini. Periksa sinyal HP Bapak/Ibu lalu coba muat ulang.</p>' +
    '<button onclick="location.reload()">Coba Lagi</button></div></body></html>',
    { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } }
  );
}

self.addEventListener("install", function(event) {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(function(cache) {
      return Promise.all(
        SHELL_ASSETS.map(function(url) {
          var req = new Request(url, { cache: "no-cache" });
          return fetch(req).then(function(res) {
            if (res && res.ok && res.type === "basic" && !res.redirected) {
              return cache.put(url, res);
            }
          }).catch(function() {});
        })
      );
    })
  );
});

self.addEventListener("activate", function(event) {
  event.waitUntil(
    caches.keys().then(function(keys) {
      return Promise.all(
        keys.map(function(key) {
          // Hanya hapus cache lama milik MA 09 agar tidak mengganggu proyek lain di akun GitHub yang sama
          if ((key.indexOf(CACHE_PREFIX) === 0 || key.indexOf("ma09-") === 0) && key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      );
    }).then(function() {
      return self.clients.claim();
    })
  );
});

self.addEventListener("fetch", function(event) {
  var req = event.request;
  if (req.method !== "GET") return;

  var url = new URL(req.url);

  // Hanya tangani aset lokal di origin yang sama (API Apps Script, CDN, & proxy foto dilewati)
  if (url.origin !== self.location.origin) return;

  // Jangan pernah men-cache file service worker itu sendiri
  if (url.pathname.slice(-6) === "/sw.js") return;

  var isNavigate = req.mode === "navigate";

  // Biarkan browser menangani redirect alami GitHub Pages (misal /ma09-database -> /ma09-database/)
  if (isNavigate && url.pathname.slice(-1) !== "/" && url.pathname.slice(-5) !== ".html") {
    return;
  }

  // Kunci cache bersih tanpa query string (?nis=...) agar tidak menumpuk duplikat & menjaga privasi
  var cleanUrl = url.origin + url.pathname;
  var cacheKey = isNavigate ? cleanUrl : req;

  var cacheWritePromise = null;
  var timerId = null;

  var networkFetch = (isNavigate ? fetch(cleanUrl, { cache: "no-cache" }) : fetch(req))
    .then(function(networkRes) {
      if (isNavigate && networkRes && networkRes.redirected) {
        return Response.redirect(networkRes.url, 302);
      }
      if (networkRes && networkRes.ok && networkRes.type === "basic") {
        var copy = networkRes.clone();
        cacheWritePromise = caches.open(CACHE_NAME).then(function(cache) {
          return cache.put(cacheKey, copy);
        }).catch(function() {});
      }
      return networkRes;
    });

  // Pastikan pembersihan timer dan penulisan cache tetap selesai meski batas waktu terpicu
  event.waitUntil(
    networkFetch.then(
      function() {
        clearTimeout(timerId);
        return cacheWritePromise;
      },
      function() {
        clearTimeout(timerId);
      }
    )
  );

  var timeoutPromise = new Promise(function(_, reject) {
    timerId = setTimeout(function() {
      reject(new Error("SW_TIMEOUT"));
    }, NETWORK_TIMEOUT_MS);
  });

  event.respondWith(
    Promise.race([networkFetch, timeoutPromise]).catch(function() {
      return caches.match(cacheKey, { ignoreSearch: isNavigate }).then(function(cached) {
        if (cached) return cached;
        if (isNavigate) {
          // Jangan alihkan Dasbor Pembina ke Portal Wali saat offline
          if (url.pathname.indexOf("pembina") !== -1) {
            return getOfflineFallbackResponse();
          }
          return caches.match("./index.html").then(function(homeCached) {
            return homeCached || getOfflineFallbackResponse();
          });
        }
        return new Response("", { status: 504, statusText: "Offline" });
      });
    })
  );
});
