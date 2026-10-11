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
export function shortAddress(r: NominatimResult): string | null {
  const a = r?.address
  if (!a) return null
  const street = a.road ?? a.pedestrian ?? a.residential ?? a.highway ?? a.footway ?? a.path
  if (!street) {
    const place = a.suburb ?? a.neighbourhood ?? a.village ?? a.town ?? a.city
    return place ? String(place) : null
  }
  const house = a.house_number ? `, ${a.house_number}` : ''
  const city = a.city ?? a.town ?? a.village
  return `${street}${house}${city ? ` (${city})` : ''}`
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
