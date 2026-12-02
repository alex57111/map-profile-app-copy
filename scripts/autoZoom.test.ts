// Запуск: node --experimental-strip-types scripts/autoZoom.test.ts
// Автозум: уровень по скорости (tierFor) и зум Leaflet по ширине экрана в метрах (zoomForWidth).
import assert from 'node:assert/strict'
import { tierFor, zoomForWidth } from '../src/engines/autoZoom.ts'

const tests: Array<[string, () => void]> = []
const t = (n: string, f: () => void) => tests.push([n, f])

t('tierFor: границы 15 / 50 / 80 / 110 км/ч', () => {
  const cases: Array<[number, number]> = [
    [0, 0], [14.9, 0], [15, 1], [49.9, 1], [50, 2], [79.9, 2], [80, 3], [109.9, 3], [110, 4], [300, 4],
  ]
  for (const [kmh, tier] of cases) assert.equal(tierFor(kmh), tier, `${kmh} км/ч`)
})
t('tierFor: Infinity — верхний уровень', () => assert.equal(tierFor(Infinity), 4))
t('tierFor: монотонно не убывает со скоростью', () => {
  let prev = 0
  for (let v = 0; v <= 200; v += 5) {
    const x = tierFor(v)
    assert.ok(x >= prev, `v=${v}`)
    prev = x
  }
})

t('zoomForWidth: обычные значения (экран 800 px, широта 54)', () => {
  const city = zoomForWidth(350, 800, 54)
  const highway = zoomForWidth(4500, 800, 54)
  assert.ok(city >= 17 && city <= 18, String(city))
  assert.ok(highway >= 13 && highway <= 14, String(highway))
})
t('zoomForWidth: шире обзор — меньше зум', () => {
  assert.ok(zoomForWidth(350, 800, 54) > zoomForWidth(700, 800, 54))
  assert.ok(zoomForWidth(700, 800, 54) > zoomForWidth(1300, 800, 54))
  assert.ok(zoomForWidth(1300, 800, 54) > zoomForWidth(4500, 800, 54))
})
t('zoomForWidth: всегда в пределах 8…19', () => {
  assert.equal(zoomForWidth(1, 800, 54), 19)
  assert.equal(zoomForWidth(1e9, 800, 54), 8)
})
t('zoomForWidth: целое число', () => {
  for (const w of [350, 700, 1300, 2500, 4500]) assert.equal(Number.isInteger(zoomForWidth(w, 640, 52)), true)
})

let fail = 0
for (const [n, f] of tests) {
  try { f(); console.log('ok  ', n) } catch (e) { fail++; console.log('FAIL', n, (e as Error).message) }
}
console.log(`${tests.length - fail}/${tests.length}`)
process.exit(fail ? 1 : 0)
