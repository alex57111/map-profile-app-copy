// Адрес точки для сообщения бота: Nominatim прямо с телефона автора события (1 запрос на созданное событие,
// это «пользовательское» использование по политике OSM). Нужен как запасной путь, если сервер не достучался.
// Любой сбой → null (бот напишет координаты).
const ABBR: Array<[RegExp, string]> = [
  [/(?<![а-яёa-z])улица(?![а-яёa-z])/gi, 'ул.'], [/(?<![а-яёa-z])проспект(?![а-яёa-z])/gi, 'пр-т'], [/(?<![а-яёa-z])переулок(?![а-яёa-z])/gi, 'пер.'],
  [/(?<![а-яёa-z])площадь(?![а-яёa-z])/gi, 'пл.'], [/(?<![а-яёa-z])набережная(?![а-яёa-z])/gi, 'наб.'], [/(?<![а-яёa-z])бульвар(?![а-яёa-z])/gi, 'бул.'],
  [/(?<![а-яёa-z])район(?![а-яёa-z])/gi, 'р-н'], [/(?<![а-яёa-z])проезд(?![а-яёa-z])/gi, 'пр-д'],
]
const CITY_PREFIX = /^(городской округ|муниципальный округ|муниципальное образование|город)\s+/i
function cleanCity(c: string): string {
  return c.replace(CITY_PREFIX, '').trim()
}
const abbr = (s: string) => ABBR.reduce((acc, [re, to]) => acc.replace(re, to), s)

// deno/ts: тот же формат, что supabase/functions/notify-event/format.ts → shortAddress
export function formatAddress(a: Record<string, string> | undefined): string | null {
  if (!a) return null
  const city = a.city ?? a.town ?? a.village
  const street = a.road ?? a.pedestrian ?? a.residential ?? a.highway ?? a.footway ?? a.path
  const district = a.city_district ?? a.suburb ?? a.borough ?? a.neighbourhood
  const parts: string[] = []
  if (city) parts.push(a.city || a.town ? `г. ${cleanCity(city)}` : city)
  if (street) parts.push(abbr(street))
  else if (district) parts.push(abbr(district))
  if (a.house_number && (street || district)) parts.push(`д. ${a.house_number}`)
  return parts.length ? parts.join(', ') : null
}

export async function reverseGeocode(lat: number, lng: number): Promise<string | null> {
  try {
    const r = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&accept-language=ru&lat=${lat}&lon=${lng}`,
      { signal: AbortSignal.timeout(3500) })
    if (!r.ok) return null
    return formatAddress((await r.json())?.address)
  } catch { return null }
}
