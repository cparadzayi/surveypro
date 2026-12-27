/**
 * Draws a Beacon Comparison Sketch laid out by `layoutComparisonSchematic` (beaconComparisonSchematic.ts) on a jsPDF
 * page. One drawing for both sketches that print it: the Complete Survey Record's (beaconComparisonSection.ts) and
 * the Lite Beacon Comparison report's (beaconAdjustmentReport.js). This survey's distance in red above each line,
 * the original survey's in black below; a line outside para 7(5) dashed and heavier, its red figure ringed.
 */
import type { jsPDF } from 'jspdf'
import { layoutComparisonSchematic, type SchematicBox, type SchematicLayout } from './beaconComparisonSchematic'

export interface ComparisonSketchRow { from: string; to: string; dH: number; dS: number; distOk?: boolean }

export const SKETCH_FIG_PT = 6.5
export const SKETCH_NAME_PT = 7
const RED: [number, number, number] = [220, 0, 0]
const BLACK: [number, number, number] = [0, 0, 0]
const capOf = (pt: number) => pt * 0.3528 * 0.72

/** The layout for these rows in this box, measured with this document's font. */
export function layoutComparisonSketch(
  doc: jsPDF,
  points: Array<{ name: string; y: number; x: number }>,
  rows: ComparisonSketchRow[],
  box: SchematicBox,
): SchematicLayout {
  const measureAt = (pt: number) => (t: string) => { doc.setFontSize(pt); return doc.getTextWidth(t) }
  return layoutComparisonSchematic(
    points,
    rows.map((r) => ({ from: r.from, to: r.to, above: r.dS.toFixed(3), below: r.dH.toFixed(3) })),
    box,
    { measure: measureAt(SKETCH_FIG_PT), measureName: measureAt(SKETCH_NAME_PT), capMm: capOf(SKETCH_FIG_PT), nameCapMm: capOf(SKETCH_NAME_PT) },
  )
}

/**
 * Draw a laid-out sketch. `rejected` names beacons the comparison set aside: drawn and named in red with a cross
 * through the circle, keeping every line (those lines are the evidence for setting it aside).
 */
export function drawComparisonSketch(
  doc: jsPDF,
  layout: SchematicLayout,
  rows: ComparisonSketchRow[],
  rejected: Set<string> = new Set(),
): void {
  const okOf = new Map(rows.map((r) => [`${r.from}|${r.to}`, r.distOk !== false]))
  const rowOf = new Map(rows.map((r) => [`${r.from}|${r.to}`, r]))
  const drawPolyline = (pl: { mmX: number; mmY: number }[]) => {
    if (pl.length < 2) return
    doc.lines(pl.slice(1).map((p, k) => [p.mmX - pl[k].mmX, p.mmY - pl[k].mmY]), pl[0].mmX, pl[0].mmY)
  }

  // Lines: black; a line outside para 7(5) dashed and heavier (red stays "this survey").
  doc.setDrawColor(...BLACK)
  for (const e of layout.edges) {
    const ok = okOf.get(`${e.from}|${e.to}`) ?? true
    doc.setLineWidth(ok ? 0.2 : 0.35)
    if (!ok) (doc as any).setLineDashPattern?.([1.2, 0.8], 0)
    drawPolyline(e.polyline)
    if (!ok) (doc as any).setLineDashPattern?.([], 0)
  }

  // Beacons over the line ends, then their names.
  doc.setLineWidth(0.2)
  doc.setFillColor(255, 255, 255)
  for (const [name, p] of layout.beacons) {
    const rgb = rejected.has(name) ? RED : BLACK
    doc.setDrawColor(...rgb)
    doc.circle(p.mmX, p.mmY, 1.3, 'FD')
    if (rejected.has(name)) {
      doc.line(p.mmX - 0.9, p.mmY - 0.9, p.mmX + 0.9, p.mmY + 0.9)
      doc.line(p.mmX - 0.9, p.mmY + 0.9, p.mmX + 0.9, p.mmY - 0.9)
    }
  }
  doc.setDrawColor(...BLACK)
  doc.setFontSize(SKETCH_NAME_PT)
  const nameCap = capOf(SKETCH_NAME_PT)
  for (const nm of layout.names) {
    doc.setTextColor(...(rejected.has(nm.name) ? RED : BLACK))
    doc.text(nm.name, nm.at.mmX - doc.getTextWidth(nm.name) / 2, nm.at.mmY + nameCap / 2)
  }

  // Figures along each line, upright: this survey's distance (red) above it, the original survey's (black) below.
  const cap = capOf(SKETCH_FIG_PT), gap = 0.8
  doc.setFontSize(SKETCH_FIG_PT)
  for (const e of layout.edges) {
    const L = e.label
    const row = rowOf.get(`${e.from}|${e.to}`)
    if (!row) continue
    const ok = okOf.get(`${e.from}|${e.to}`) ?? true
    const start = (w: number, off: number) => ({
      x: L.at.mmX - L.u.mmX * (w / 2) + L.n.mmX * off, y: L.at.mmY - L.u.mmY * (w / 2) + L.n.mmY * off,
    })
    const pa = start(L.aboveWidth, gap)
    doc.setTextColor(...RED)
    doc.text(row.dS.toFixed(3), pa.x, pa.y, { angle: L.angleDeg })
    const pb = start(L.belowWidth, -(gap + cap))
    doc.setTextColor(...BLACK)
    doc.text(row.dH.toFixed(3), pb.x, pb.y, { angle: L.angleDeg })
    if (!ok) {
      // a red ring round this survey's figure, turned with the line
      const c = { x: L.at.mmX + L.n.mmX * (gap + cap / 2), y: L.at.mmY + L.n.mmY * (gap + cap / 2) }
      const ra = L.aboveWidth / 2 + 1, rb = cap / 2 + 0.9
      const pts = Array.from({ length: 25 }, (_, k) => {
        const t = (k / 24) * 2 * Math.PI
        return {
          mmX: c.x + L.u.mmX * ra * Math.cos(t) + L.n.mmX * rb * Math.sin(t),
          mmY: c.y + L.u.mmY * ra * Math.cos(t) + L.n.mmY * rb * Math.sin(t),
        }
      })
      doc.setDrawColor(...RED)
      doc.setLineWidth(0.15)
      drawPolyline(pts)
      doc.setDrawColor(...BLACK)
    }
  }
  doc.setTextColor(...BLACK)
}

/** The legend under either sketch. */
export function comparisonSketchLegend(surveyClass: string): string[] {
  return [
    'Red, above the line: distance by this survey (m). Black, below the line: distance by the original survey (m).',
    `Circled, and the line dashed: difference outside Second Schedule para 7(5), Class ${surveyClass}.`,
    'Lines are curved only to keep the figures clear; every distance is the straight horizontal distance.',
    'Swings are listed in the comparison table, for judgement (SI 727 sets no limit on directions).',
  ]
}
