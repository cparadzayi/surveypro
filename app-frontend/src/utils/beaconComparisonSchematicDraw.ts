/**
 * Draws a Beacon Comparison Sketch laid out by `layoutComparisonSchematic` (beaconComparisonSchematic.ts) on a jsPDF
 * page. One drawing for both sketches that print it: the Complete Survey Record's (beaconComparisonSection.ts) and
 * the Lite Beacon Comparison report's (beaconAdjustmentReport.js). This survey's distance in red above each line,
 * the original survey's in black below; a line outside para 7(5) dashed and heavier, its red figure ringed.
 */
import type { jsPDF } from 'jspdf'
import { layoutComparisonSchematic, type SchematicBox, type SchematicLayout } from './beaconComparisonSchematic'
import { bankersRound } from './dms'

export interface ComparisonSketchRow { from: string; to: string; dH: number; dS: number; brgH?: number; brgS?: number; distOk?: boolean }

/** A direction to the whole second (banker's), as 211°32'10". */
export function sketchDirection(deg: number): string {
  let total = bankersRound((((deg % 360) + 360) % 360) * 3600, 0)
  if (total >= 360 * 3600) total -= 360 * 3600
  const d = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60
  return `${d}°${String(m).padStart(2, '0')}'${String(s).padStart(2, '0')}"`
}
const SEP = '   '
/** The figures of one line: distance, then the direction from `from` to `to` where the row has one. */
export function sketchFigures(row: ComparisonSketchRow): { above: string; below: string; aboveDist: string; belowDist: string } {
  const aboveDist = row.dS.toFixed(3), belowDist = row.dH.toFixed(3)
  return {
    aboveDist, belowDist,
    above: row.brgS != null ? aboveDist + SEP + sketchDirection(row.brgS) : aboveDist,
    below: row.brgH != null ? belowDist + SEP + sketchDirection(row.brgH) : belowDist,
  }
}

export const SKETCH_FIG_PT = 6.5
export const SKETCH_NAME_PT = 7
/** the daylight between a line and the figures above and below it (mm) */
export const SKETCH_GAP_MM = 1.0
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
    rows.map((r) => ({ from: r.from, to: r.to, ...sketchFigures(r) })),
    box,
    { measure: measureAt(SKETCH_FIG_PT), measureName: measureAt(SKETCH_NAME_PT), capMm: capOf(SKETCH_FIG_PT), nameCapMm: capOf(SKETCH_NAME_PT), gapMm: SKETCH_GAP_MM },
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

  // Each row of figures keeps a white band: a line of the network that has to pass under figures is broken there
  // instead of printing through them. A line's own figures are clear of it (it runs in the gap between the rows).
  doc.setFillColor(255, 255, 255)
  for (const e of layout.edges) for (const r of e.label.strips) {
    doc.lines(r.slice(1).map((p, k) => [p.mmX - r[k].mmX, p.mmY - r[k].mmY]), r[0].mmX, r[0].mmY, [1, 1], 'F', true)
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
  const cap = capOf(SKETCH_FIG_PT), gap = SKETCH_GAP_MM
  doc.setFontSize(SKETCH_FIG_PT)
  for (const e of layout.edges) {
    const L = e.label
    const row = rowOf.get(`${e.from}|${e.to}`)
    if (!row) continue
    const ok = okOf.get(`${e.from}|${e.to}`) ?? true
    const start = (w: number, off: number) => ({
      x: L.at.mmX - L.u.mmX * (w / 2) + L.n.mmX * off, y: L.at.mmY - L.u.mmY * (w / 2) + L.n.mmY * off,
    })
    const fig = sketchFigures(row)
    const pa = start(L.aboveWidth, gap)
    doc.setTextColor(...RED)
    doc.text(fig.above, pa.x, pa.y, { angle: L.angleDeg })
    const pb = start(L.belowWidth, -(gap + cap))
    doc.setTextColor(...BLACK)
    doc.text(fig.below, pb.x, pb.y, { angle: L.angleDeg })
    if (!ok) {
      // a red ring round this survey's distance (the figure outside para 7(5)), turned with the line
      const dw = doc.getTextWidth(fig.aboveDist)
      const c = { x: pa.x + L.u.mmX * (dw / 2) + L.n.mmX * (cap / 2), y: pa.y + L.u.mmY * (dw / 2) + L.n.mmY * (cap / 2) }
      const ra = dw / 2 + 0.9, rb = cap / 2 + 0.45   // clear of the line: its foot is gap - 0.45 above it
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
    'Red, above the line: distance (m) and direction by this survey. Black, below the line: by the original survey.',
    'Each direction is from the first beacon of the line, as named in the comparison table, to the second.',
    `Circled, and the line dashed: difference outside Second Schedule para 7(5), Class ${surveyClass}.`,
    'Lines are curved only to keep the figures clear; every distance is the straight horizontal distance.',
    'Directions are for judgement; SI 727 sets no limit on them (swings are in the comparison table).',
  ]
}
