/**
 * An independent check of a drawn Beacon Comparison Sketch: records what the page is actually given (text, lines,
 * white bands, circles) and reports every place where a line runs through lettering not hidden by a band, or
 * lettering lies on other lettering or on a beacon. It knows nothing of the layout's own scoring.
 */
import type { jsPDF } from 'jspdf'

type P = { x: number; y: number }
export interface AuditText { s: string; box: P[]; color: string }
export interface SketchAudit { texts: AuditText[]; lines: P[][]; halos: P[][]; rings: P[][]; beacons: Array<P & { r: number }> }

function cross(a: P, b: P, c: P, d: P) {
  const den = (b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x)
  if (den === 0) return false
  const t = ((c.x - a.x) * (d.y - c.y) - (c.y - a.y) * (d.x - c.x)) / den
  const u = ((c.x - a.x) * (b.y - a.y) - (c.y - a.y) * (b.x - a.x)) / den
  return t > 0 && t < 1 && u > 0 && u < 1
}
function inPoly(p: P, poly: P[]) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j]
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}
function polysMeet(a: P[], b: P[]) {
  if (a.some((p) => inPoly(p, b)) || b.some((p) => inPoly(p, a))) return true
  for (let i = 0; i < a.length; i++) for (let k = 0; k < b.length; k++) if (cross(a[i], a[(i + 1) % a.length], b[k], b[(k + 1) % b.length])) return true
  return false
}

/** Start recording; call the returned function after drawing to get what was drawn (and stop recording). */
export function recordSketch(doc: jsPDF): () => SketchAudit {
  const out: SketchAudit = { texts: [], lines: [], halos: [], rings: [], beacons: [] }
  const d = doc as any
  let stroke = '0,0,0', fill = '0,0,0', textColor = '0,0,0'
  const o = { text: d.text, lines: d.lines, circle: d.circle, setDrawColor: d.setDrawColor, setFillColor: d.setFillColor, setTextColor: d.setTextColor }
  d.setDrawColor = (...a: any[]) => { stroke = a.slice(0, 3).join(','); return o.setDrawColor.apply(doc, a) }
  d.setFillColor = (...a: any[]) => { fill = a.slice(0, 3).join(','); return o.setFillColor.apply(doc, a) }
  d.setTextColor = (...a: any[]) => { textColor = a.slice(0, 3).join(','); return o.setTextColor.apply(doc, a) }
  d.lines = (segs: number[][], x: number, y: number, scale?: any, style?: string, closed?: boolean) => {
    const pts: P[] = [{ x, y }]
    for (const [dx, dy] of segs) pts.push({ x: pts[pts.length - 1].x + dx, y: pts[pts.length - 1].y + dy })
    if (style === 'F' && fill === '255,255,255') out.halos.push(pts)
    else if (style !== 'F' && stroke === '220,0,0') out.rings.push(pts) // the ring round a figure outside para 7(5)
    else if (style !== 'F') out.lines.push(pts)
    return o.lines.call(doc, segs, x, y, scale, style, closed)
  }
  d.circle = (x: number, y: number, r: number, style?: string) => { out.beacons.push({ x, y, r }); return o.circle.call(doc, x, y, r, style) }
  d.text = (s: any, x: number, y: number, opt?: any) => {
    const str = String(s)
    const w = doc.getTextWidth(str), cap = doc.getFontSize() * 0.3528 * 0.72
    const th = ((opt?.angle ?? 0) * Math.PI) / 180
    const u = { x: Math.cos(th), y: -Math.sin(th) }, n = { x: u.y, y: -u.x }
    const at = (a: number, b: number) => ({ x: x + u.x * a + n.x * b, y: y + u.y * a + n.y * b })
    out.texts.push({ s: str, box: [at(0, 0), at(w, 0), at(w, cap), at(0, cap)], color: textColor })
    return o.text.call(doc, s, x, y, opt)
  }
  return () => { Object.assign(d, o); return out }
}

/** Every overwrite on the drawn sketch, as readable lines. `isFigure` picks the lettering to hold clear. */
export function overwrites(a: SketchAudit, isFigure: (t: AuditText) => boolean): string[] {
  const found: string[] = []
  const figs = a.texts.filter(isFigure)
  for (const t of figs) {
    for (const line of a.lines) {
      let hit = false
      for (let i = 0; i + 1 < line.length && !hit; i++) {
        const p = line[i], q = line[i + 1]
        // sample the segment: a piece inside the lettering is an overwrite unless a white band hides it
        const n = Math.max(2, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) / 0.2))
        for (let k = 0; k <= n && !hit; k++) {
          const s = { x: p.x + ((q.x - p.x) * k) / n, y: p.y + ((q.y - p.y) * k) / n }
          if (inPoly(s, t.box) && !a.halos.some((h) => inPoly(s, h))) hit = true
        }
      }
      if (hit) found.push(`line through "${t.s}"`)
    }
    for (const b of a.beacons) if (inPoly(b, t.box) || t.box.some((c) => Math.hypot(c.x - b.x, c.y - b.y) < b.r)) found.push(`"${t.s}" on a beacon`)
  }
  // a ring round a figure is lettering too: no line may cut it
  a.rings.forEach((r, ri) => {
    for (const line of a.lines) {
      let hit = false
      for (let i = 0; i + 1 < line.length && !hit; i++) for (let k = 0; k + 1 < r.length && !hit; k++) if (cross(line[i], line[i + 1], r[k], r[k + 1])) hit = true
      if (hit) { found.push(`line cuts ring ${ri + 1}`) }
    }
  })
  for (let i = 0; i < a.texts.length; i++) for (let j = i + 1; j < a.texts.length; j++) {
    if (!isFigure(a.texts[i]) && !isFigure(a.texts[j])) continue
    if (polysMeet(a.texts[i].box, a.texts[j].box)) found.push(`"${a.texts[i].s}" on "${a.texts[j].s}"`)
  }
  return found
}
