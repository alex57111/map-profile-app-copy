import type { Coords } from '../types/geo'

// Заход 57: приблизительное положение по IP — ТОЛЬКО чтобы открыть карту примерно в
// нужном городе, пока GPS не дал фикс и нет последней позиции. Точность — город
// (километры): в gps.position не подставляется, на оповещения/счётчики не влияет.
// На сторонний сервис уходит только IP пользователя (как при любом запросе); координат
// пользователя там нет. Результат кэшируется на сутки.
const KEY = 'ip_loc_v1'
const TTL_MS = 24 * 3600_000

async function getJson(url: string, ms = 5_000): Promise<unknown> {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), ms)
  try {
    const r = await fetch(url, { signal: ctl.signal, cache: 'no-store' })
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    return await r.json()
  } finally { clearTimeout(t) }
}

function valid(lat: unknown, lng: unknown): Coords | null {
  const la = Number(lat), ln = Number(lng)
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return null
  if (Math.abs(la) > 90 || Math.abs(ln) > 180 || (la === 0 && ln === 0)) return null
  return { lat: la, lng: ln }
}

export async function fetchIpLocation(): Promise<Coords | null> {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const v = JSON.parse(raw) as { lat?: number; lng?: number; ts?: number }
      const c = valid(v.lat, v.lng)
      if (c && typeof v.ts === 'number' && Date.now() - v.ts < TTL_MS) return c
    }
  } catch { /* нет кэша — идём в сеть */ }

  let c: Coords | null = null
  try {
    const j = await getJson('https://get.geojs.io/v1/ip/geo.json') as { latitude?: unknown; longitude?: unknown }
    c = valid(j.latitude, j.longitude) // у geojs координаты — строки
  } catch { /* запасной сервис ниже */ }
  if (!c) {
    try {
      const j = await getJson('https://ipwho.is/') as { success?: boolean; latitude?: unknown; longitude?: unknown }
      if (j.success !== false) c = valid(j.latitude, j.longitude)
    } catch { /* оба сервиса недоступны */ }
  }
  if (c) { try { localStorage.setItem(KEY, JSON.stringify({ ...c, ts: Date.now() })) } catch { /* приватный режим */ } }
  return c
}
