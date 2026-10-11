// Чистые функции для notify-event (без сети и БД — тестируются отдельно).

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
  [/(?<![а-яёa-z])район(?![а-яёa-z])/gi, 'р-н'], [/(?<![а-яёa-z])проезд(?![а-яёa-z])/gi, 'пр-д'],
]
const CITY_PREFIX = /^(городской округ|муниципальный округ|муниципальное образование|город)\s+/i
export function cleanCity(c: string): string {
  return c.replace(CITY_PREFIX, '').trim()
}

export function abbreviate(s: string): string {
  return ABBR.reduce((acc, [re, to]) => acc.replace(re, to), s)
}

/** «г. Орёл, ул. Пушкина, д. 20»; без улицы — «г. Орёл, Железнодорожный р-н»; null, если ничего нет. */
export function shortAddress(r: NominatimResult): string | null {
  const a = r?.address
  if (!a) return null
  const city = a.city ?? a.town ?? a.village
  const street = a.road ?? a.pedestrian ?? a.residential ?? a.highway ?? a.footway ?? a.path
  const district = a.city_district ?? a.suburb ?? a.borough ?? a.neighbourhood
  const parts: string[] = []
  if (city) parts.push(a.city || a.town ? `г. ${cleanCity(String(city))}` : String(city))
  if (street) parts.push(abbreviate(String(street)))
  else if (district) parts.push(abbreviate(String(district)))
  if (a.house_number && (street || district)) parts.push(`д. ${a.house_number}`)
  return parts.length ? parts.join(', ') : null
}

/** Адрес, присланный телефоном автора: обрезаем и чистим, показываем только если сервер не смог сам. */
export function sanitizeClientAddress(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const t = v.replace(/[\u0000-\u001f<>]/g, ' ').replace(/г\.\s*(городской округ|муниципальный округ)\s+/i, 'г. ').replace(/\s+/g, ' ').trim().slice(0, 100)
  return t.length >= 3 ? t : null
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
