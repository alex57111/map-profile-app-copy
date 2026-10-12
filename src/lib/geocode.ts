// Адрес точки для сообщения бота: Nominatim прямо с телефона автора события (1 запрос на созданное событие,
// это «пользовательское» использование по политике OSM). Нужен как запасной путь, если сервер не достучался.
// Любой сбой → null (бот напишет координаты).
const ABBR: Array<[RegExp, string]> = [
  [/(?<![а-яёa-z])улица(?![а-яёa-z])/gi, 'ул.'], [/(?<![а-яёa-z])проспект(?![а-яёa-z])/gi, 'пр-т'], [/(?<![а-яёa-z])переулок(?![а-яёa-z])/gi, 'пер.'],
  [/(?<![а-яёa-z])площадь(?![а-яёa-z])/gi, 'пл.'], [/(?<![а-яёa-z])набережная(?![а-яёa-z])/gi, 'наб.'], [/(?<![а-яёa-z])бульвар(?![а-яёa-z])/gi, 'бул.'],
  [/(?<![а-яёa-z])сельское поселение(?![а-яёa-z])/gi, 'с/п'], [/(?<![а-яёa-z])городское поселение(?![а-яёa-z])/gi, 'г/п'], [/(?<![а-яёa-z])муниципальный округ(?![а-яёa-z])/gi, 'м.о.'],
  [/(?<![а-яёa-z])район(?![а-яёa-z])/gi, 'р-н'], [/(?<![а-яёa-z])проезд(?![а-яёa-z])/gi, 'пр-д'],
]
const abbr = (s: string) => ABBR.reduce((acc, [re, to]) => acc.replace(re, to), s)

// deno/ts: тот же формат, что supabase/functions/notify-event/format.ts → shortAddress
// Nominatim кладёт в `city` то город («городской округ Орёл»), то просто административную единицу
// («Знаменское сельское поселение»). Различаем, чтобы посёлки и деревни не превращались в «г.».
const ADMIN_UNIT = /(сельское поселение|городское поселение|муниципальный округ|муниципальный район|муниципальное образование|район)$/i
const URBAN_OKRUG = /^городской округ\s+/i
// Район-«оболочка» самого города: «городской округ Тула» → это город, район в скобках не нужен.
const CITY_AREA = /^городской округ\s/i
// Административная единица в префиксной форме («муниципальный округ Знаменский») — не город и не посёлок: только сокращаем.
const ADMIN_PREFIX = /^(сельское поселение|городское поселение|муниципальный округ|муниципальный район)\s/i

function settlementPart(a: Record<string, string>): string | null {
  const big = a.city ?? a.town
  const small = a.village ?? a.hamlet ?? a.isolated_dwelling
  const area = a.municipality ?? a.county
  const withArea = (name: string) => area ? `${abbr(name)} (${abbr(String(area))})` : abbr(name)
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
  return big ? abbr(String(big)) : null
}

export function formatAddress(a: Record<string, string> | undefined): string | null {
  if (!a) return null
  const city = settlementPart(a)
  const street = a.road ?? a.pedestrian ?? a.residential ?? a.highway ?? a.footway ?? a.path
  const district = a.city_district ?? a.suburb ?? a.borough ?? a.neighbourhood
  const parts: string[] = []
  if (city) parts.push(city)
  if (street) parts.push(abbr(street))
  else if (district) parts.push(abbr(district))
  if (a.house_number && (street || district)) parts.push(`д. ${a.house_number}`)
  return parts.length ? parts.join(', ') : null
}

// Область для дублирования сообщений бота в темы городов (сервер принимает только эти 5 кодов).
const STATE_TO_REGION: Array<[RegExp, string]> = [
  [/орловск/i, 'RU-ORL'], [/курск/i, 'RU-KRS'], [/калужск/i, 'RU-KLU'], [/тульск/i, 'RU-TUL'], [/брянск/i, 'RU-BRY'],
]
const REGION_CODES = new Set(STATE_TO_REGION.map(([, c]) => c))

export function regionOf(a: Record<string, string> | undefined): string | null {
  if (!a) return null
  const iso = a['ISO3166-2-lvl4']
  if (iso && REGION_CODES.has(iso)) return iso
  const state = a.state
  return state ? (STATE_TO_REGION.find(([re]) => re.test(state))?.[1] ?? null) : null
}

export async function reverseGeocodeFull(lat: number, lng: number): Promise<{ address: string | null; region: string | null }> {
  try {
    const r = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&accept-language=ru&lat=${lat}&lon=${lng}`,
      { signal: AbortSignal.timeout(3500) })
    if (!r.ok) return { address: null, region: null }
    const a = (await r.json())?.address
    return { address: formatAddress(a), region: regionOf(a) }
  } catch { return { address: null, region: null } }
}

export async function reverseGeocode(lat: number, lng: number): Promise<string | null> {
  return (await reverseGeocodeFull(lat, lng)).address
}
