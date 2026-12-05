import assert from "node:assert/strict"
import {
  buildOsmSpeedZoneStageQuery,
  parseOsmSpeedZoneResponse,
} from "../src/engines/osmSpeedZoneStages.ts"

const tests: Array<[string, () => void]> = []
const t = (name: string, run: () => void) => tests.push([name, run])

t("первый этап зон загружает круг 1 км с геометрией участников", () => {
  const query = buildOsmSpeedZoneStageQuery(52.1, 5.1, 1)
  assert.match(query, /around:1000,52\.1,5\.1/)
  assert.match(query, /out body;\n>;\nout geom qt;/)
})

t("следующий этап зон запрашивает внешнее кольцо 1–5 км", () => {
  const query = buildOsmSpeedZoneStageQuery(52.1, 5.1, 5, 1)
  assert.match(query, /around:5000,52\.1,5\.1/)
  assert.match(query, /around:1000,52\.1,5\.1/)
  assert.match(query, /\(\.outer; - \.inner;\);/)
})

t("некорректный центр и радиусы этапа отклоняются", () => {
  assert.throws(() => buildOsmSpeedZoneStageQuery(91, 5, 1), RangeError)
  assert.throws(() => buildOsmSpeedZoneStageQuery(52, 5, 5, 5), RangeError)
  assert.throws(() => buildOsmSpeedZoneStageQuery(52, 5, 51, 49), RangeError)
})

t("ошибочная структура ответа не становится пустым набором зон", () => {
  assert.throws(() => parseOsmSpeedZoneResponse({}), /elements array/)
  assert.deepEqual(parseOsmSpeedZoneResponse({ elements: [] }), [])
})

t("зона средней скорости разбирается по from/to и сохраняет лимит", () => {
  const result = parseOsmSpeedZoneResponse({
    elements: [
      { type: "relation", id: 100, tags: { enforcement: "average_speed", maxspeed: "90" }, members: [
        { type: "node", ref: 1, role: "from" },
        { type: "node", ref: 2, role: "to" },
      ] },
      { type: "node", id: 1, lat: 52.1, lon: 5.1 },
      { type: "node", id: 2, lat: 52.2, lon: 5.2 },
    ],
  })
  assert.equal(result.length, 1)
  assert.equal(result[0].id, "osm-zone-100")
  assert.equal(result[0].type, "speed_zone")
  assert.equal(result[0].lat, 52.1)
  assert.equal(result[0].lng, 5.1)
  assert.equal(result[0].endLat, 52.2)
  assert.equal(result[0].endLng, 5.2)
  assert.equal(result[0].zoneLimitKmh, 90)
})

t("зона без лимита скорости не отображается", () => {
  const result = parseOsmSpeedZoneResponse({
    elements: [
      { type: "relation", id: 101, tags: { enforcement: "average_speed" }, members: [] },
    ],
  })
  assert.deepEqual(result, [])
})

let failed = 0
for (const [name, run] of tests) {
  try { run(); console.log("ok  ", name) }
  catch (error) { failed++; console.error("FAIL", name, (error as Error).message) }
}
console.log(`${tests.length - failed}/${tests.length}`)
process.exit(failed ? 1 : 0)
