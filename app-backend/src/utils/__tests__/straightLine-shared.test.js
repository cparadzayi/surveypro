/**
 * Sides on a straight line of beacons print the whole line's direction (app-shared/straightLine.js).
 * SR 236 placed SLE, 1345A and REMA on the line DB-97Z (within 3,5 mm of it on the stored co-ordinates); derived
 * side by side from the printed two decimals, the 7,41 m side 1345A-REMA read 179 18 10 against the line's 179 15 10.
 */
import { describe, test, expect } from '@jest/globals'
import { straightLineOf, sideBearing, bearingSouth } from '../../../../app-shared/straightLine.js'
import { computeEdgesWithResiduals } from '../edge-computation.js'
import { roundBearingSouth, degToDMS } from '../zim-geo.js'

const STORED = {
  DB: { y: -103500.102, x: 2177217.773 },
  SLE: { y: -103494.170, x: 2176762.140 },
  '1345A': { y: -103493.470, x: 2176708.740 },
  REMA: { y: -103493.380, x: 2176701.330 },
  '97Z': { y: -103490.745, x: 2176499.202 },
  SLA: { y: -103527.820, x: 2176499.960 },
  SLB: { y: -103539.950, x: 2176637.670 },
  SLC: { y: -103573.210, x: 2176735.180 },
  SCENIC: { y: -103479.983, x: 2176575.408 },
}
const r2 = (v) => Math.round(v * 100) / 100
const PRINTED = Object.fromEntries(Object.entries(STORED).map(([k, v]) => [k, { y: r2(v.y), x: r2(v.x) }]))
const all = Object.values(STORED)
const tenSec = (deg) => { const d = degToDMS(roundBearingSouth(deg, 10)); return `${d.D} ${d.M} ${Math.round(d.S)}` }

describe('straight line of beacons', () => {
  test('every side along DB-97Z prints the line\'s direction', () => {
    const line = tenSec(bearingSouth(STORED.DB, STORED['97Z']))
    expect(line).toBe('179 15 10')
    for (const [a, b] of [['DB', 'SLE'], ['SLE', '1345A'], ['1345A', 'REMA'], ['REMA', '97Z']]) {
      const l = straightLineOf(PRINTED[a], PRINTED[b], all)
      expect(l).not.toBeNull()
      expect(l.count).toBe(5)
      expect(tenSec(l.bearingDeg)).toBe(line)
    }
    // Without the rule the short side swings by three minutes.
    expect(tenSec(bearingSouth(PRINTED['1345A'], PRINTED.REMA))).toBe('179 18 10')
  })

  test('the reverse side reads the reverse direction', () => {
    expect(tenSec(straightLineOf(PRINTED['97Z'], PRINTED.REMA, all).bearingDeg)).toBe('359 15 10')
  })

  test('a side on no line keeps its own direction', () => {
    for (const [a, b] of [['97Z', 'SLA'], ['SLA', 'SLB'], ['SLC', 'SLE']]) {
      expect(straightLineOf(PRINTED[a], PRINTED[b], all)).toBeNull()
      expect(sideBearing(PRINTED[a], PRINTED[b], all, 123)).toBe(123)
    }
  })

  test('a beacon more than 5 mm off does not make a line', () => {
    const off = { ...STORED, REMA: { y: STORED.REMA.y + 0.02, x: STORED.REMA.x } }
    const l = straightLineOf(PRINTED.SLE, PRINTED['1345A'], Object.values(off))
    // DB, SLE, 1345A and 97Z still make one; REMA is not on it.
    expect(l.count).toBe(4)
  })

  test('the Area & Consistency edges of stand 973 take it', () => {
    const ring = ['SLA', 'SLB', 'SLC', 'SLE', '1345A', 'REMA', '97Z'].map((n) => ({ ...PRINTED[n], name: n }))
    const { edges } = computeEdgesWithResiduals(ring, { linePoints: all })
    const dms = (e) => e.directionDMS
    const byFrom = Object.fromEntries(edges.map((e) => [e.from.name, dms(e)]))
    expect(byFrom.SLE).toBe('179°15\'10"')
    expect(byFrom['1345A']).toBe('179°15\'10"')
    expect(byFrom.REMA).toBe('179°15\'10"')
    // Without linePoints the old figures come back.
    const plain = Object.fromEntries(computeEdgesWithResiduals(ring).edges.map((e) => [e.from.name, dms(e)]))
    expect(plain['1345A']).toBe('179°18\'10"')
  })
})

test("the diagram's sides table of stand 973 takes it", async () => {
  const { deriveSubjectGeometry } = await import('../../services/diagram/subjectGeometry.js')
  const { buildSidesTable } = await import('../../services/diagram/sidesTable.js')
  const ring = ['SLA', 'SLB', 'SLC', 'SLE', '1345A', 'REMA', '97Z', 'SLA'].map((n) => [STORED[n].y, STORED[n].x])
  const subject = { geometry: { coordinates: [ring] }, properties: {} }
  const rows = (geo) => Object.fromEntries(buildSidesTable(geo, null).sideRows.map((r) => [r.side, r.direction]))
  const withLine = rows(deriveSubjectGeometry(subject, { linePoints: all }))
  expect([withLine.DE, withLine.EF, withLine.FG]).toEqual(['179 15 10', '179 15 10', '179 15 10'])
  expect(rows(deriveSubjectGeometry(subject)).EF).toBe('179 18 10')
})
