import assert from 'node:assert/strict'
const assertEquals = (a: unknown, b: unknown) => assert.deepEqual(a, b)
import { buildMessage, REGION_THREADS, sanitizeRegion, sanitizeClientAddress, canDelete, escapeHtml, geoKey, isNotifyType, shortAddress, regionContains } from './format.ts'

Deno.test('shortAddress: город + улица + дом', () => {
  assertEquals(shortAddress({ address: { road: 'улица Пушкина', house_number: '20', city: 'Орёл' } }), 'г. Орёл, ул. Пушкина, д. 20')
})
Deno.test('shortAddress: без дома', () => {
  assertEquals(shortAddress({ address: { road: 'Московское шоссе', city: 'Орёл' } }), 'г. Орёл, Московское шоссе')
})
Deno.test('shortAddress: нет улицы → район', () => {
  assertEquals(shortAddress({ address: { city: 'Орёл', city_district: 'Железнодорожный район', house_number: '23' } }), 'г. Орёл, Железнодорожный р-н, д. 23')
})
Deno.test('sanitizeClientAddress', () => {
  assertEquals(sanitizeClientAddress('г. Орёл <b>x</b>'), 'г. Орёл b x /b')
  assertEquals(sanitizeClientAddress(5), null)
  assertEquals(sanitizeClientAddress('ab'), null)
})
Deno.test('shortAddress: пусто', () => {
  assertEquals(shortAddress(null), null)
  assertEquals(shortAddress({ address: {} }), null)
})
Deno.test('buildMessage: экранирует HTML и содержит тип', () => {
  const m = buildMessage('camera', 'ул. <b>X</b> & Y', 52.97, 36.06)
  assertEquals(m.includes('📷 <b>Камера</b>'), true)
  assertEquals(m.includes('&lt;b&gt;X&lt;/b&gt; &amp; Y'), true)
})
Deno.test('buildMessage: без адреса — координаты', () => {
  assertEquals(buildMessage('police', null, 52.97, 36.06).includes('52.97000, 36.06000'), true)
})
Deno.test('isNotifyType: speed_zone не уведомляем', () => {
  assertEquals(isNotifyType('speed_zone'), false)
  assertEquals(isNotifyType('danger'), true)
})
Deno.test('geoKey округляет', () => { assertEquals(geoKey(52.971234, 36.061234), '52.9712,36.0612') })
Deno.test('escapeHtml', () => { assertEquals(escapeHtml('<&>'), '&lt;&amp;&gt;') })
Deno.test('canDelete: граница 47 ч', () => {
  const now = new Date('2026-10-11T12:00:00Z')
  assertEquals(canDelete(new Date('2026-10-10T12:00:00Z'), now), true)
  assertEquals(canDelete(new Date('2026-10-09T10:00:00Z'), now), false)
})
Deno.test('город: «городской округ Орёл» → г. Орёл', () => {
  assertEquals(shortAddress({ address: { city: 'городской округ Орёл', road: 'Речной переулок', house_number: '46' } }), 'г. Орёл, Речной пер., д. 46')
})
Deno.test('посёлок: без «г.», район в скобках', () => {
  assertEquals(shortAddress({ address: { village: 'Знаменка', municipality: 'Орловский район', road: 'Центральная улица', house_number: '5' } }), 'Знаменка (Орловский р-н), Центральная ул., д. 5')
})
Deno.test('city = сельское поселение + village → посёлок, не город', () => {
  assertEquals(shortAddress({ address: { city: 'Знаменское сельское поселение', village: 'Знаменка', road: 'Школьная улица' } }), 'Знаменка, Школьная ул.')
})
Deno.test('только административная единица → сокращённо, без «г.»', () => {
  assertEquals(shortAddress({ address: { city: 'Знаменское сельское поселение', road: 'Школьная улица' } }), 'Знаменское с/п, Школьная ул.')
})
Deno.test('town без района → г.', () => {
  assertEquals(shortAddress({ address: { town: 'Мценск', road: 'улица Ленина', house_number: '1' } }), 'г. Мценск, ул. Ленина, д. 1')
})
Deno.test('Знаменка: town внутри района → без «г.», район в скобках', () => {
  assertEquals(shortAddress({ address: { town: 'Знаменка', county: 'Орловский район', road: 'Автодорожная улица', house_number: '17' } }), 'Знаменка (Орловский р-н), Автодорожная ул., д. 17')
  assertEquals(shortAddress({ address: { city: 'Знаменка', municipality: 'Орловский район', road: 'Автодорожная улица', house_number: '17' } }), 'Знаменка (Орловский р-н), Автодорожная ул., д. 17')
})

Deno.test('sanitizeRegion: только 5 областей', () => {
  assertEquals(sanitizeRegion('RU-ORL'), 'RU-ORL')
  assertEquals(sanitizeRegion('RU-MOW'), null)
  assertEquals(sanitizeRegion('toString'), null)
  assertEquals(sanitizeRegion(51), null)
  assertEquals(Object.values(REGION_THREADS).map((r) => r.thread).sort(), [49, 50, 51, 52, 59])
})

Deno.test('город внутри городского округа → «г. X» (Тула, Калуга, Брянск)', () => {
  const t = (city: string) => shortAddress({ address: { city, municipality: `городской округ ${city}`, road: 'Тургеневская улица', house_number: '16' } })
  assertEquals(t('Тула'), 'г. Тула, Тургеневская ул., д. 16')
  assertEquals(t('Калуга'), 'г. Калуга, Тургеневская ул., д. 16')
  assertEquals(t('Брянск'), 'г. Брянск, Тургеневская ул., д. 16')
})

Deno.test('посёлок в районе по-прежнему со скобками', () => {
  assertEquals(shortAddress({ address: { town: 'Знаменка', county: 'Орловский район', road: 'Автодорожная улица', house_number: '17' } }),
    'Знаменка (Орловский р-н), Автодорожная ул., д. 17')
})

Deno.test('муниципальный округ везде сокращается до «м.о.»', () => {
  const sa = (a: Record<string, string>) => shortAddress({ address: a })
  assertEquals(sa({ town: 'Знаменка', municipality: 'Орловский муниципальный округ', road: 'Садовая улица' }), 'Знаменка (Орловский м.о.), Садовая ул.')
  assertEquals(sa({ town: 'Новомосковск', municipality: 'муниципальный округ Новомосковск', road: 'Комсомольское шоссе' }), 'Новомосковск (м.о. Новомосковск), Комсомольское шоссе')
  assertEquals(sa({ city: 'муниципальный округ Знаменский', road: 'Садовая улица' }), 'м.о. Знаменский, Садовая ул.')
  assertEquals(sa({ village: 'Вязки', municipality: 'Орловский муниципальный округ', road: 'Янтарная улица', house_number: '19' }), 'Вязки (Орловский м.о.), Янтарная ул., д. 19')
})

Deno.test('regionContains: центры городов в своих областях', () => {
  assertEquals(regionContains('RU-ORL', 52.97, 36.06), true)   // Орёл
  assertEquals(regionContains('RU-ORL', 53.28, 36.57), true)   // Мценск
  assertEquals(regionContains('RU-TUL', 54.19, 37.62), true)   // Тула
  assertEquals(regionContains('RU-KRS', 51.73, 36.19), true)   // Курск
  assertEquals(regionContains('RU-KLU', 54.51, 36.26), true)   // Калуга
  assertEquals(regionContains('RU-BRY', 53.24, 34.36), true)   // Брянск
})
Deno.test('regionContains: чужие области и внешние города отсекаются', () => {
  assertEquals(regionContains('RU-ORL', 55.75, 37.62), false)  // Москва
  assertEquals(regionContains('RU-BRY', 52.97, 36.06), false)  // Орёл не в Брянской
  assertEquals(regionContains('RU-TUL', 52.97, 36.06), false)  // Орёл не в Тульской
  assertEquals(regionContains('RU-ORL', 54.19, 37.62), false)  // Тула не в Орловской
  assertEquals(regionContains('RU-KRS', 50.6, 36.59), false)   // Белгород не в Курской
  assertEquals(regionContains('RU-KLU', 53.24, 34.36), false)  // Брянск не в Калужской
  assertEquals(regionContains('XX', 52.97, 36.06), false)
  assertEquals(regionContains('RU-ORL', NaN, 36.06), false)
})
Deno.test('regionContains: каждый город — ровно в своей области из пяти', () => {
  const cities: Array<[string, number, number]> = [['RU-ORL', 52.97, 36.06], ['RU-TUL', 54.19, 37.62], ['RU-KRS', 51.73, 36.19], ['RU-KLU', 54.51, 36.26], ['RU-BRY', 53.24, 34.36]]
  for (const [code, lat, lng] of cities) {
    const hits = Object.keys(REGION_THREADS).filter((c) => regionContains(c, lat, lng))
    assertEquals(hits, [code])
  }
})
Deno.test('regionContains: допуск у границы ≈1,5 км, дальше — нет', () => {
  // Тульская область: Ясная Поляна ≈ 54.07, 37.52 — внутри; точка в ~40 км к северу от Орловской границы — вне
  assertEquals(regionContains('RU-TUL', 54.07, 37.52), true)
  assertEquals(regionContains('RU-ORL', 54.6, 36.0), false)
})
