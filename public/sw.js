// Кэш ТОЛЬКО просмотренных тайлов OSM (политика OSM: без предзагрузки и массового
// скачивания). Cache-first, срок 7 дней, лимит MAX_TILES (старые вытесняются).
// Любая ошибка → обычная загрузка из сети; приложение работает и без SW.
const CACHE = 'osm-tiles-v1'
const MAX_TILES = 3000
const MAX_AGE_MS = 7 * 24 * 3600 * 1000
const TILE_HOST = /^[abc]?\.?tile\.openstreetmap\.org$/

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys.filter((k) => k.startsWith('osm-tiles-') && k !== CACHE).map((k) => caches.delete(k)))
    await self.clients.claim()
  })())
})

async function trim(cache) {
  const keys = await cache.keys()
  const extra = keys.length - MAX_TILES
  for (let i = 0; i < extra; i++) await cache.delete(keys[i])
}

async function handleTile(request) {
  const cache = await caches.open(CACHE)
  const cached = await cache.match(request.url)
  const age = cached ? Date.now() - (Date.parse(cached.headers.get('date') || '') || 0) : Infinity
  if (cached && age < MAX_AGE_MS) return cached
  try {
    // img-запрос no-cors даёт «непрозрачный» ответ — его нельзя проверить и он «весит» ~7 МБ
    // в квоте. OSM отдаёт CORS-заголовки, поэтому запрашиваем в режиме cors.
    const res = await fetch(request.url, { mode: 'cors', credentials: 'omit' })
    if (res.ok) {
      cache.put(request.url, res.clone()).then(() => trim(cache)).catch(() => {})
    }
    return res
  } catch (err) {
    if (cached) return cached // сеть пропала — лучше старый тайл, чем серый квадрат
    throw err
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  let url
  try { url = new URL(req.url) } catch { return }
  if (!TILE_HOST.test(url.hostname) || !url.pathname.endsWith('.png')) return
  event.respondWith(handleTile(req).catch(() => fetch(req)))
})
