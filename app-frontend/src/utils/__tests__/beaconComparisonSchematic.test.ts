import { describe, it, expect } from 'vitest'
import { jsPDF } from 'jspdf'
import { layoutComparisonSchematic, placeSchematicBeacons } from '../beaconComparisonSchematic'
import { masunungurePoints, masunungureEdges } from './fixtures/masunungureComparison'

const doc = new jsPDF({ unit: 'mm', format: 'a4' })
const measureAt = (pt: number) => (t: string) => { doc.setFontSize(pt); return doc.getTextWidth(t) }
const box = { x: 20, y: 40, width: 170, height: 150 }
const opts = { measure: measureAt(6.5), measureName: measureAt(7), capMm: 6.5 * 0.3528 * 0.72, nameCapMm: 7 * 0.3528 * 0.72 }

describe('the beacon comparison sketch, drawn as a diagram not to scale', () => {
  it('keeps north up and east to the right while spreading a cluster (A10/A11, metres apart)', () => {
    const at = placeSchematicBeacons(masunungurePoints, masunungureEdges, box)
    const P = (n: string) => at.get(n)!
    // A1 is west of A5 and PG6 is south of A11, as on the ground
    expect(P('A1').mmX).toBeLessThan(P('A5').mmX)
    expect(P('PG6').mmY).toBeGreaterThan(P('A11').mmY)
    // A10 and A11 stand a few metres apart in a 600 m network; on the diagram they are well apart
    expect(Math.hypot(P('A10').mmX - P('A11').mmX, P('A10').mmY - P('A11').mmY)).toBeGreaterThan(15)
    for (const p of at.values()) {
      expect(p.mmX).toBeGreaterThanOrEqual(box.x); expect(p.mmX).toBeLessThanOrEqual(box.x + box.width)
      expect(p.mmY).toBeGreaterThanOrEqual(box.y); expect(p.mmY).toBeLessThanOrEqual(box.y + box.height)
    }
  })

  it('lays all 28 lines out with no figure on another, no line through a figure or a beacon', () => {
    const L = layoutComparisonSchematic(masunungurePoints, masunungureEdges, box, opts)
    expect(L.edges).toHaveLength(28)
    expect(L.problems).toEqual([])
    expect(L.clashes).toBe(0)
  })

  it('sets the figures upright, along the line, this survey\'s above it', () => {
    const L = layoutComparisonSchematic(masunungurePoints, masunungureEdges, box, opts)
    for (const e of L.edges) {
      // read left to right, never upside down
      expect(e.label.u.mmX).toBeGreaterThanOrEqual(0)
      expect(e.label.angleDeg).toBeGreaterThan(-90.0001)
      expect(e.label.angleDeg).toBeLessThanOrEqual(90.0001)
      // "up" for the text points up the page side of the line (page y grows downward)
      expect(e.label.n.mmY).toBeLessThanOrEqual(0)
    }
  })

  it('a sparse network is drawn with straight lines', () => {
    const pts = [{ name: 'A', y: 0, x: 0 }, { name: 'B', y: -100, x: 0 }, { name: 'C', y: -50, x: 80 }]
    const edges = [{ from: 'A', to: 'B', above: '100.010', below: '100.000' }, { from: 'B', to: 'C', above: '94.340', below: '94.330' }, { from: 'A', to: 'C', above: '94.340', below: '94.335' }]
    const L = layoutComparisonSchematic(pts, edges, box, opts)
    expect(L.clashes).toBe(0)
    expect(L.edges.every((e) => e.bowMm === 0)).toBe(true)
  })
})
