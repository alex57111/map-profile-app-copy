// Дубль логики адреса живёт в двух местах (клиент и Edge Function — разные рантаймы, общий код не собрать):
//   src/lib/geocode.ts → formatAddress     и     supabase/functions/notify-event/format.ts → shortAddress
// Этот тест гарантирует, что они дают ОДИНАКОВЫЙ результат на большом наборе комбинаций, и не даёт им разойтись.
// Запуск: node --experimental-strip-types scripts/addressParity.test.ts
import assert from 'node:assert/strict'
import { formatAddress } from '../src/lib/geocode.ts'
import { shortAddress } from '../supabase/functions/notify-event/format.ts'

const cities = [undefined, 'Орёл', 'Тула', 'городской округ Тула', 'городской округ Орёл', 'Знаменка', 'Знаменское сельское поселение',
  'муниципальный округ Знаменский', 'Орловский район', 'городское поселение Дубна', 'муниципальное образование Ясногорск']
const villages = [undefined, 'Образцово', 'Лукьяново']
const areas = [undefined, 'Орловский район', 'городской округ Тула', 'муниципальный округ Знаменский', 'Знаменское сельское поселение']
const roads = [undefined, 'улица Пушкина', 'Московское шоссе', 'проспект Ленина', 'Спортивный переулок']
const districts = [undefined, 'Железнодорожный район', 'центр']
const houses = [undefined, '20']

let n = 0
for (const city of cities) for (const village of villages) for (const area of areas)
  for (const road of roads) for (const district of districts) for (const house of houses) {
    const a: Record<string, string> = {}
    if (city) a.city = city
    if (village) a.village = village
    if (area) a.municipality = area
    if (road) a.road = road
    if (district) a.city_district = district
    if (house) a.house_number = house
    assert.equal(formatAddress(a), shortAddress({ address: a }), `расхождение для ${JSON.stringify(a)}`)
    n++
  }
// Известные эталоны (регрессия правил Alex: «г. Тула», «м.о.»).
assert.equal(shortAddress({ address: { city: 'Тула', municipality: 'городской округ Тула', road: 'улица Пушкина', house_number: '1' } }), 'г. Тула, ул. Пушкина, д. 1')
assert.equal(shortAddress({ address: { city: 'муниципальный округ Знаменский', road: 'Московское шоссе' } }), 'м.о. Знаменский, Московское шоссе')
assert.equal(formatAddress(undefined), null)
console.log(`ok: ${n} комбинаций + эталоны`)
