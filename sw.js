/* جوستو — service worker: المنيو بيفتح أوفلاين، والطلب محتاج نت. */
var CACHE = "gusto-v1";
var CORE = [
  "./", "./index.html", "./styles.css", "./app.js", "./config.js", "./manifest.json",
  "./icons/icon-192.png", "./icons/icon-512.png",
  "./img/fries-cheese.svg", "./img/fries-cheddar.svg", "./img/fries-spicy.svg", "./img/fries-plain.svg",
  "./img/toast-shawarma.svg", "./img/toast-basterma.svg", "./img/toast-nutella.svg",
  "./img/sand-kebab.svg", "./img/sand-chicken.svg", "./img/wedges.svg", "./img/cola.svg", "./img/lemon.svg"
];

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(CORE); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener("activate", function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.origin !== location.origin) return;
  // ممنوع كاش لأي صفحة فيها بيانات زبون
  if (/\/(cart|checkout|pay|order)/.test(url.pathname)) return;

  e.respondWith(
    caches.match(req).then(function (hit) {
      var net = fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); });
        }
        return res;
      }).catch(function () {
        return hit || caches.match("./index.html");
      });
      return hit || net;
    })
  );
});
