import assert from 'node:assert/strict'
const assertEquals = (a: unknown, b: unknown) => assert.deepEqual(a, b)
import { buildMessage, sanitizeClientAddress, canDelete, escapeHtml, geoKey, isNotifyType, shortAddress } from './format.ts'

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
Deno.test('shortAddress: «городской округ» убирается', () => {
  assertEquals(shortAddress({ address: { city: 'городской округ Орёл', road: 'Речной переулок', house_number: '46' } }), 'г. Орёл, Речной пер., д. 46')
})
Deno.test('sanitizeClientAddress: чистит старый формат от клиента', () => {
  assertEquals(sanitizeClientAddress('г. городской округ Орёл, Речной пер., д. 46'), 'г. Орёл, Речной пер., д. 46')
})
