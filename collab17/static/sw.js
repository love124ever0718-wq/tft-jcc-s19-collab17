/**
 * 合奏十七 · 演武堂 PWA Service Worker
 * 1. 核心应用壳（HTML/CSS/JS/DB）采用 Network-First + 离线缓存兜底，保证在线及时更新、弱网/断网秒开；
 * 2. 外部弈子头像与羁绊图标（ap.tft.tools 等）采用 Cache-First 持久化缓存，大幅改善手机 4G/5G 下加载速度。
 */
const APP_CACHE = "collab17-app-v3";
const ASSET_CACHE = "collab17-assets-v1";

const CORE_ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./s19_collab_db.js",
  "./flex_engine.js",
  "./cheat_sheet.js",
  "./app.js",
  "./manifest.json",
  "./icon.svg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(APP_CACHE)
      .then((cache) => cache.addAll(CORE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== APP_CACHE && k !== ASSET_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);

  // 本地 API 请求始终直连网络，不缓存
  if (url.origin === self.location.origin && url.pathname.startsWith("/api/")) {
    return;
  }

  // 外部头像/图标资源：Cache-First
  if (url.origin !== self.location.origin) {
    if (
      url.hostname.includes("tft.tools") ||
      req.destination === "image"
    ) {
      event.respondWith(
        caches.open(ASSET_CACHE).then((cache) =>
          cache.match(req).then((cached) => {
            if (cached) return cached;
            return fetch(req)
              .then((resp) => {
                if (resp && (resp.ok || resp.type === "opaque")) {
                  cache.put(req, resp.clone()).catch(() => {});
                }
                return resp;
              })
              .catch(() => cached);
          })
        )
      );
    }
    return;
  }

  // 同源核心静态资源：Network-First，离线时回退缓存
  event.respondWith(
    fetch(req)
      .then((resp) => {
        if (resp && resp.ok) {
          const clone = resp.clone();
          caches
            .open(APP_CACHE)
            .then((cache) => cache.put(req, clone))
            .catch(() => {});
        }
        return resp;
      })
      .catch(() => caches.match(req).then((c) => c || caches.match("./index.html")))
  );
});
