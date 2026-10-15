// Чистые функции для notify-event (без сети и БД — тестируются отдельно).
import { REGION_POLYGONS } from './regions.ts'

export const NOTIFY_TYPES = ['camera', 'police', 'accident', 'repair', 'danger'] as const
export type NotifyType = typeof NOTIFY_TYPES[number]

const LABELS: Record<NotifyType, { icon: string; label: string }> = {
  camera:   { icon: '📷', label: 'Камера' },
  police:   { icon: '🚔', label: 'Полиция' },
  accident: { icon: '💥', label: 'ДТП' },
  repair:   { icon: '🚧', label: 'Ремонт' },
  danger:   { icon: '⚠️', label: 'Опасность' },
}

export function isNotifyType(t: unknown): t is NotifyType {
  return typeof t === 'string' && (NOTIFY_TYPES as readonly string[]).includes(t)
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** Ключ кэша геокодера: координаты с округлением до 4 знаков (~11 м). */
export function geoKey(lat: number, lng: number): string {
  return `${lat.toFixed(4)},${lng.toFixed(4)}`
}

// deno-lint-ignore no-explicit-any
type NominatimResult = { address?: Record<string, any>; display_name?: string } | null | undefined

/** «ул. Пушкина, 20» из ответа Nominatim; null, если улицы нет. */
const ABBR: Array<[RegExp, string]> = [
  [/(?<![а-яёa-z])улица(?![а-яёa-z])/gi, 'ул.'], [/(?<![а-яёa-z])проспект(?![а-яёa-z])/gi, 'пр-т'], [/(?<![а-яёa-z])переулок(?![а-яёa-z])/gi, 'пер.'],
  [/(?<![а-яёa-z])площадь(?![а-яёa-z])/gi, 'пл.'], [/(?<![а-яёa-z])набережная(?![а-яёa-z])/gi, 'наб.'], [/(?<![а-яёa-z])бульвар(?![а-яёa-z])/gi, 'бул.'],
  [/(?<![а-яёa-z])сельское поселение(?![а-яёa-z])/gi, 'с/п'], [/(?<![а-яёa-z])городское поселение(?![а-яёa-z])/gi, 'г/п'], [/(?<![а-яёa-z])муниципальный округ(?![а-яёa-z])/gi, 'м.о.'],
  [/(?<![а-яёa-z])район(?![а-яёa-z])/gi, 'р-н'], [/(?<![а-яёa-z])проезд(?![а-яёa-z])/gi, 'пр-д'],
]
export function abbreviate(s: string): string {
  return ABBR.reduce((acc, [re, to]) => acc.replace(re, to), s)
}

/** «г. Орёл, ул. Пушкина, д. 20»; без улицы — «г. Орёл, Железнодорожный р-н»; null, если ничего нет. */
// Nominatim кладёт в `city` то город («городской округ Орёл»), то просто административную единицу
// («Знаменское сельское поселение»). Различаем, чтобы посёлки и деревни не превращались в «г.».
const ADMIN_UNIT = /(сельское поселение|городское поселение|муниципальный округ|муниципальный район|муниципальное образование|район)$/i
const URBAN_OKRUG = /^городской округ\s+/i
// Район-«оболочка» самого города: «городской округ Тула» → это город, район в скобках не нужен.
const CITY_AREA = /^городской округ\s/i
// Административная единица в префиксной форме («муниципальный округ Знаменский») — не город и не посёлок: только сокращаем.
const ADMIN_PREFIX = /^(сельское поселение|городское поселение|муниципальный округ|муниципальный район)\s/i

// deno-lint-ignore no-explicit-any
export function settlementPart(a: Record<string, any>): string | null {
  const big = a.city ?? a.town
  const small = a.village ?? a.hamlet ?? a.isolated_dwelling
  const area = a.municipality ?? a.county
  const withArea = (name: string) => area ? `${abbreviate(name)} (${abbreviate(String(area))})` : abbreviate(name)
  if (big) {
    const v = String(big)
    // «городской округ Орёл» — это город → «г. Орёл».
    if (URBAN_OKRUG.test(v)) return `г. ${v.replace(URBAN_OKRUG, '')}`
    if (!ADMIN_UNIT.test(v) && !ADMIN_PREFIX.test(v)) {
      // Обычное имя внутри района (Знаменка, Орловский район) — это посёлок/село, а не город: «Знаменка (Орловский р-н)».
      // Если района нет — самостоятельный город: «г. X».
      if (area && CITY_AREA.test(String(area))) return `г. ${v}`
      return area ? withArea(v) : `г. ${v}`
    }
  }
  if (small) return withArea(String(small))
  return big ? abbreviate(String(big)) : null
}

export function shortAddress(r: NominatimResult): string | null {
  const a = r?.address
  if (!a) return null
  const city = settlementPart(a)
  const street = a.road ?? a.pedestrian ?? a.residential ?? a.highway ?? a.footway ?? a.path
  const district = a.city_district ?? a.suburb ?? a.borough ?? a.neighbourhood
  const parts: string[] = []
  if (city) parts.push(city)
  if (street) parts.push(abbreviate(String(street)))
  else if (district) parts.push(abbreviate(String(district)))
  if (a.house_number && (street || district)) parts.push(`д. ${a.house_number}`)
  return parts.length ? parts.join(', ') : null
}

/** Адрес, присланный телефоном автора: обрезаем и чистим, показываем только если сервер не смог сам. */
export function sanitizeClientAddress(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const t = v.replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100)
  return t.length >= 3 ? t : null
}

/** Темы городов в группе (тема = последнее число в ссылке t.me/c/4374945492/<id>). Ключ — ISO 3166-2 области. */
export const REGION_THREADS: Record<string, { name: string; thread: number }> = {
  'RU-KLU': { name: 'Калуга', thread: 49 },
  'RU-KRS': { name: 'Курск', thread: 50 },
  'RU-ORL': { name: 'Орёл', thread: 51 },
  'RU-TUL': { name: 'Тула', thread: 52 },
  'RU-BRY': { name: 'Брянск', thread: 59 },
}

/** Код области от телефона автора; только из белого списка, иначе null (событие в группу не отправляется). */
export function sanitizeRegion(v: unknown): string | null {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(REGION_THREADS, v) ? v : null
}

// Область события проверяется по настоящим границам (regions.ts, Natural Earth, упрощено до ~400 м) с допуском у границы:
// точка внутри контура ИЛИ не дальше EDGE_TOLERANCE_KM от него (погрешность упрощения и расхождение с границами OSM у телефона автора).
const EDGE_TOLERANCE_KM = 1.5

function inRing(lng: number, lat: number, ring: Array<[number, number]>): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/** Расстояние от точки до отрезка, км (локальная плоская аппроксимация — достаточна на единицах километров). */
function distToSegmentKm(lng: number, lat: number, a: [number, number], b: [number, number]): number {
  const kx = 111.32 * Math.cos((lat * Math.PI) / 180)
  const ky = 111.32
  const px = (lng - a[0]) * kx, py = (lat - a[1]) * ky
  const dx = (b[0] - a[0]) * kx, dy = (b[1] - a[1]) * ky
  const len2 = dx * dx + dy * dy
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, (px * dx + py * dy) / len2))
  return Math.hypot(px - t * dx, py - t * dy)
}

export function regionContains(code: string, lat: number, lng: number): boolean {
  const rings = Object.prototype.hasOwnProperty.call(REGION_POLYGONS, code) ? REGION_POLYGONS[code] : null
  if (!rings || !Number.isFinite(lat) || !Number.isFinite(lng)) return false
  const [outer, ...holes] = rings
  if (inRing(lng, lat, outer) && !holes.some((h) => inRing(lng, lat, h))) return true
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      if (distToSegmentKm(lng, lat, ring[j], ring[i]) <= EDGE_TOLERANCE_KM) return true
    }
  }
  return false
}

export function buildMessage(type: NotifyType, address: string | null, lat: number, lng: number): string {
  const { icon, label } = LABELS[type]
  const where = address ? escapeHtml(address) : `${lat.toFixed(5)}, ${lng.toFixed(5)}`
  const map = `https://www.openstreetmap.org/?mlat=${lat.toFixed(6)}&mlon=${lng.toFixed(6)}#map=17/${lat.toFixed(6)}/${lng.toFixed(6)}`
  return `${icon} <b>${label}</b> — <a href="${map}">${where}</a>`
}

export function buildExpiredMessage(type: NotifyType, address: string | null, lat: number, lng: number): string {
  const { icon, label } = LABELS[type]
  const where = address ? escapeHtml(address) : `${lat.toFixed(5)}, ${lng.toFixed(5)}`
  return `<s>${icon} ${label} — ${where}</s> · неактуально`
}

/** Telegram не даёт боту удалять сообщения старше 48 ч — тогда редактируем. */
export function canDelete(postedAt: Date, now: Date): boolean {
  return now.getTime() - postedAt.getTime() < 47 * 3600 * 1000
}
