// Props NBA — funciona sin internet con la última copia guardada.
const CACHE = "propsnba-v158";
const SHELL = ["./", "index.html", "style.css", "core.js", "js/base.js", "js/props.js", "js/analisis.js", "js/propsia.js", "js/odds.js", "js/aciertos.js", "js/main.js", "js/nfl.js", "manifest.webmanifest", "icons/icon.svg", "icons/icon-192.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
const dataKey = (u) => (u.includes("data/nba.json") ? "data/nba.json" : u.includes("data/titulares.json") ? "data/titulares.json" : u.includes("data/historial.json") ? "data/historial.json" : u.includes("data/resultados.json") ? "data/resultados.json" : u.includes("data/odds_hist.json") ? "data/odds_hist.json" : u.includes("data/valor.json") ? "data/valor.json" : u.includes("data/aciertos.json") ? "data/aciertos.json" : u.includes("data/nfl.json") ? "data/nfl.json" : null);
// Primero internet (para tener datos nuevos); si no hay, la copia guardada.
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || !e.request.url.startsWith(self.location.origin)) return;
  e.respondWith(
    // "no-cache": siempre pregunta al servidor si hay versión nueva (sin usar la memoria del teléfono)
    fetch(e.request.url, { cache: "no-cache", credentials: "same-origin" }).then((r) => {
      const copy = r.clone();
      const key = dataKey(e.request.url) || e.request;
      caches.open(CACHE).then((c) => c.put(key, copy));
      return r;
    }).catch(() => caches.match(dataKey(e.request.url) || e.request))
  );
});
