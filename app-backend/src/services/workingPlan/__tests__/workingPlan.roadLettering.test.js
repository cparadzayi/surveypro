import { test, expect } from '@jest/globals'
import { generateWorkingPlan } from '../working-plan.js'
import { textWidthInHeights } from '../textWidth.js'
import { masunungureBaseSpec } from './fixtures/masunungureBaseSpec.js'

// Masunungure's working plan, lower left: the road parcel ROAD (12 m wide) was lettered upright across its own
// boundary and 2A's sign; the road along 1D-PG6 was lettered "Road" beside its side and "31,49m" 25 mm off past PG6;
// and PG6 was set hard against the grid figure "X = +2148960", reading as one line.
const out = generateWorkingPlan(masunungureBaseSpec)
const texts = out.model.doc.ops.filter((o) => o.t === 'text')
const G = (name) => { const b = masunungureBaseSpec.beacons.find((x) => x.name === name); return { x: b.Y, y: -b.X } }
// a text's four corners on the drawing (its at, height and rotation; DXF units, y north)
const corners = (o) => {
  const w = o.height * (o.widthFactor ?? 1) * textWidthInHeights(o.str)
  const x0 = o.align === 'center' ? -w / 2 : o.align === 'right' ? -w : 0
  const a = ((o.rotation ?? 0) * Math.PI) / 180
  return [[x0, -0.15 * o.height], [x0 + w, -0.15 * o.height], [x0 + w, o.height], [x0, o.height]]
    .map(([u, v]) => [o.at[0] + u * Math.cos(a) - v * Math.sin(a), o.at[1] + u * Math.sin(a) + v * Math.cos(a)])
}

test('a parcel too narrow for its name upright has it set along its length', () => {
  const road = texts.find((o) => o.str === 'ROAD' && o.layer === 'PARCEL-TEXT')
  expect(road).toBeDefined()
  expect(Math.abs(road.rotation ?? 0)).toBeGreaterThan(30)
})

test("a road's name and width are one label, beside its own side", () => {
  expect(texts.some((o) => o.str === '31,49m')).toBe(false)
  const lab = texts.find((o) => o.str === 'Road 31,49m')
  expect(lab).toBeDefined()
})

test('a beacon name keeps a letter clear of a grid figure', () => {
  const pg6 = texts.find((o) => o.str === 'PG6')
  const grid = texts.filter((o) => /^X = /.test(o.str))
  const P = corners(pg6)
  const mmPer = 1000 / out.scale
  for (const g of grid) {
    const Q = corners(g)
    const gap = Math.min(...P.map(([x]) => Math.min(...Q.map(([u]) => Math.abs(x - u)))))
    const sameRow = Math.max(...P.map((p) => p[1])) > Math.min(...Q.map((q) => q[1])) && Math.min(...P.map((p) => p[1])) < Math.max(...Q.map((q) => q[1]))
    if (sameRow) expect(gap * mmPer).toBeGreaterThan(0.8)
  }
})
