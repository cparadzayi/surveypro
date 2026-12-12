/**
 * Parcels of the surveyor's cadastral base drawn on a General Plan as abutting parcels: dashed outlines with
 * their stand numbers, the way a General Plan shows land surveyed before it (maglas2283: the stands of
 * S.R. 9/2024, 2294 - 2308 and 2316 - 2322 against stand 2283, and 2434 - 2444 against 2463 - 2473).
 *
 * Only a base parcel that shares a SIDE with one of the plan's stands is drawn (`sharesSide`, the diagram's
 * rule): one meeting a stand at a corner only, or standing off the plan, is not an abutting parcel. Its sides
 * that lie on a stand's own side are left to the stand's solid line, so nothing is drawn twice and the DXF,
 * recorded from the same drawing, gets no dashed copy under a boundary.
 */
import { sharesSide, sharedStretch, isOutsideFigureFeature } from './diagram/neighbourBuffer.js'
import { dashSegments, ADJOINING_DASH_ON_MM, ADJOINING_DASH_OFF_MM } from './diagram/contiguousMarks.js'
import { normalizeCapeLoYX } from './pdfkitGeoPDF/geometry.js'

const PT_PER_MM = 72 / 25.4
/**
 * How close a base side must run to a stand's side to be that side. Wider than the diagram's 5 cm: the base holds
 * another survey's figures, which can sit a few centimetres off this survey's (S.R. 9/2024's 2300b and 2302b are
 * 6-8 cm off stand 2283's side), and 10 cm is a tenth of a millimetre on a 1:1000 sheet.
 */
export const ON_SIDE_M = 0.10
/**
 * An abutting parcel OUTSIDE the outside figure is drawn as offshoots, not in full: its sides that leave the line it
 * abuts, cut off at a bound, with no line across. The bound is half the depth (from its abutting line) of the
 * shallowest such parcel on the whole plan, the same on every sheet, so that no offshoot reaches the back of any
 * parcel; it is never shorter than OFFSHOOT_MIN_MM on paper, so a coarse scale still prints a readable mark.
 * A parcel within the outside figure is township land and is drawn in full.
 */
export const OFFSHOOT_DEPTH_FRACTION = 0.5
export const OFFSHOOT_MIN_MM = 4

/** The stand number of an abutting parcel, smaller than the plan's own stand numbers. */
export const BASE_LABEL_PT = 8

const ringOf = (feature) => {
  let c = feature?.geometry?.coordinates?.[0]
  if (Array.isArray(c) && c.length === 1 && Array.isArray(c[0]?.[0])) c = c[0]
  if (!Array.isArray(c)) return []
  // Both the project's rings and the base's come in either axis order; [Y, X] (the figure in the millions is the southing).
  const r = c.map((p) => (Array.isArray(p) ? [Number(p[0]), Number(p[1])] : [Number(p?.y), Number(p?.x)]))
    .filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]))
    .map((p) => normalizeCapeLoYX(p[0], p[1]))
  if (r.length > 1 && r[0][0] === r.at(-1)[0] && r[0][1] === r.at(-1)[1]) r.pop()
  return r
}

/** The plan's own stands as [y, x] rings: every parcel but the outside figure. */
export function standRings(parcels) {
  return (parcels?.features ?? []).filter((f) => !isOutsideFigureFeature(f)).map(ringOf).filter((r) => r.length >= 3)
}

/**
 * The base features the plan shows: those that share a side with at least one of the plan's stands or with the
 * outside figure, and those
 * standing within the outside figure (`figure`, a [Y, X] ring), which is the township's own land whether or not a
 * stand of this survey touches them (S.R. 9/2024's 2295 lies among 2294 and 2296, against no stand of maglas2283).
 */
export function abuttingBaseParcels(baseFeatures, stands, figure = null) {
  const fig = Array.isArray(figure) && figure.length >= 3 ? ringOf({ geometry: { coordinates: [figure] } }) : null
  return (baseFeatures ?? []).filter((f) => {
    const ring = ringOf(f)
    if (ring.length < 3) return false
    if (stands.some((s) => sharesSide(ring, s, ON_SIDE_M))) return true
    // A side on the outside figure abuts the township too (2458 - 2461 along the figure's side 2463C - 2458C).
    if (fig && sharesSide(ring, fig, ON_SIDE_M)) return true
    return !!fig && inside(labelPoint(ring), fig)
  })
}

/**
 * The stretches of line a base parcel abuts, longest first: every side of a stand or of the figure it shares a
 * stretch with, each on its own (S.R. 9/2024's 2462 abuts the figure along both 2462A - 2463C and its frontage
 * 2463C - 2462C; taking only the longest per neighbour lost the frontage and its offshoot at 2462C).
 */
export function abuttingStretches(ring, stands, figure = null) {
  const fig = Array.isArray(figure) && figure.length >= 3 ? ringOf({ geometry: { coordinates: [figure] } }) : null
  const out = []
  for (const r of [...stands, ...(fig ? [fig] : [])]) {
    for (let i = 0; i < r.length; i++) {
      const s = sharedStretch(ring, [r[i], r[(i + 1) % r.length]], ON_SIDE_M)
      if (s && !out.some((o) => Math.hypot(o.from[0] - s.from[0], o.from[1] - s.from[1]) + Math.hypot(o.to[0] - s.to[0], o.to[1] - s.to[1]) < ON_SIDE_M)) out.push(s)
    }
  }
  return out.sort((a, b) => b.length - a.length)
}

/** How far a parcel runs back from the line of a stretch it abuts: its farthest corner from that line. */
export function depthFrom(ring, stretch) {
  const [a, b] = [stretch.from, stretch.to]
  const L = Math.hypot(b[0] - a[0], b[1] - a[1])
  if (!(L > 0)) return 0
  return Math.max(...ring.map((p) => Math.abs((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) / L))
}

const figureRingOf = (figure) => (Array.isArray(figure) && figure.length >= 3 ? ringOf({ geometry: { coordinates: [figure] } }) : null)
/** Is the base parcel within the outside figure (its label point inside the figure's ring)? */
export function withinFigure(ring, figure) {
  const fig = figureRingOf(figure)
  return !!fig && inside(labelPoint(ring), fig)
}

/**
 * The plan's offshoot bound in ground metres: OFFSHOOT_DEPTH_FRACTION of the depth of the shallowest abutting base
 * parcel outside the figure, each measured from the longest line it abuts. Null when there is no such parcel.
 * Worked out once from the whole plan (all stands, the whole outside figure) and passed to every sheet.
 */
export function planOffshootBound(baseFeatures, parcels, figure) {
  const stands = standRings(parcels)
  let least = Infinity
  for (const f of abuttingBaseParcels(baseFeatures, stands, figure)) {
    const ring = ringOf(f)
    if (withinFigure(ring, figure)) continue
    const s = abuttingStretches(ring, stands, figure)[0]
    if (s) least = Math.min(least, depthFrom(ring, s))
  }
  return Number.isFinite(least) ? least * OFFSHOOT_DEPTH_FRACTION : null
}

const distToSegment = (p, a, b) => {
  const dy = b[0] - a[0], dx = b[1] - a[1], L2 = dy * dy + dx * dx
  let t = L2 ? ((p[0] - a[0]) * dy + (p[1] - a[1]) * dx) / L2 : 0
  t = Math.max(0, Math.min(1, t))
  return Math.hypot(p[0] - a[0] - t * dy, p[1] - a[1] - t * dx)
}

/**
 * The parts of each piece within `bound` metres of any abutting stretch: the offshoots. Each piece is walked in
 * steps of at most 2 cm (a fiftieth of a millimetre at 1:1000), which is where a run starts or stops.
 */
export function trimToOffshoots(pieces, stretches, bound) {
  const out = []
  for (const [a, b] of pieces) {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (!(L > 0)) continue
    const n = Math.min(5000, Math.max(1, Math.ceil(L / 0.02)))
    const at = (k) => [a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]
    const near = (p) => stretches.some((s) => distToSegment(p, s.from, s.to) <= bound)
    let start = null
    for (let k = 0; k <= n; k++) {
      const p = at(k)
      if (near(p)) { if (start === null) start = p }
      else if (start !== null) { const prev = at(k - 1); if (prev !== start) out.push([start, prev]); start = null }
    }
    if (start !== null) { const e = at(n); if (e[0] !== start[0] || e[1] !== start[1]) out.push([start, e]) }
  }
  return out
}

/** Where a trimmed parcel's number goes: half the bound in from the middle of its longest abutting stretch. */
function offshootLabelPoint(ring, stretch, bound) {
  const m = [(stretch.from[0] + stretch.to[0]) / 2, (stretch.from[1] + stretch.to[1]) / 2]
  const L = Math.hypot(stretch.to[0] - stretch.from[0], stretch.to[1] - stretch.from[1]) || 1
  const n = [-(stretch.to[1] - stretch.from[1]) / L, (stretch.to[0] - stretch.from[0]) / L]
  const a = [m[0] + n[0] * bound / 2, m[1] + n[1] * bound / 2]
  return inside(a, ring) ? a : [m[0] - n[0] * bound / 2, m[1] - n[1] * bound / 2]
}

/**
 * The pieces of a base parcel's boundary that are NOT on any stand's side, as [[y,x],[y,x]] segments. Each base
 * side is cut where a stand's side runs along it (within ON_SIDE_M at both ends of the stretch they share).
 */
export function unsharedPieces(baseRing, stands, tol = ON_SIDE_M, alsoSides = []) {
  const sides = stands.flatMap((r) => r.map((a, i) => [a, r[(i + 1) % r.length]])).concat(alsoSides)
  const out = []
  for (let i = 0; i < baseRing.length; i++) {
    const p = baseRing[i], q = baseRing[(i + 1) % baseRing.length]
    const L = Math.hypot(q[0] - p[0], q[1] - p[1])
    if (!(L > 0)) continue
    const uy = (q[0] - p[0]) / L, ux = (q[1] - p[1]) / L
    const along = (s) => (s[0] - p[0]) * uy + (s[1] - p[1]) * ux
    const off = (s) => Math.abs((s[0] - p[0]) * ux - (s[1] - p[1]) * uy)
    const covered = []
    for (const [a, b] of sides) {
      const ta = along(a), tb = along(b)
      const t0 = Math.max(0, Math.min(ta, tb)), t1 = Math.min(L, Math.max(ta, tb))
      if (!(t1 - t0 > tol)) continue
      // The stand's side must lie on this base side over the stretch they share.
      const at = (t) => { const k = (t - ta) / (tb - ta); return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k] }
      if (off(at(t0)) > tol || off(at(t1)) > tol) continue
      covered.push([t0, t1])
    }
    covered.sort((m, n) => m[0] - n[0])
    let t = 0
    const pt = (s) => [p[0] + uy * s, p[1] + ux * s]
    for (const [c0, c1] of covered) {
      if (c0 - t > tol) out.push([pt(t), pt(c0)])
      t = Math.max(t, c1)
    }
    if (L - t > tol) out.push([pt(t), pt(L)])
  }
  return out
}

/** A point well inside a ring for its label: the centroid when it is inside, else the middle of the widest row. */
export function labelPoint(ring) {
  let a = 0, cy = 0, cx = 0
  for (let i = 0; i < ring.length; i++) {
    const [y0, x0] = ring[i], [y1, x1] = ring[(i + 1) % ring.length]
    const f = y0 * x1 - y1 * x0
    a += f; cy += (y0 + y1) * f; cx += (x0 + x1) * f
  }
  if (a !== 0) {
    const c = [cy / (3 * a), cx / (3 * a)]
    if (inside(c, ring)) return c
  }
  // Fallback: across the ring's middle row, the midpoint of the longest inside run.
  const xs = ring.map((p) => p[1]); const xm = (Math.min(...xs) + Math.max(...xs)) / 2
  const hits = []
  for (let i = 0; i < ring.length; i++) {
    const [y0, x0] = ring[i], [y1, x1] = ring[(i + 1) % ring.length]
    if ((x0 > xm) !== (x1 > xm)) hits.push(y0 + (xm - x0) * (y1 - y0) / (x1 - x0))
  }
  hits.sort((m, n) => m - n)
  let best = null
  for (let i = 0; i + 1 < hits.length; i += 2) if (!best || hits[i + 1] - hits[i] > best[1] - best[0]) best = [hits[i], hits[i + 1]]
  return best ? [(best[0] + best[1]) / 2, xm] : ring[0]
}

function inside([y, x], ring) {
  let o = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [yi, xi] = ring[i], [yj, xj] = ring[j]
    if ((xi > x) !== (xj > x) && y < (yj - yi) * (x - xi) / (xj - xi) + yi) o = !o
  }
  return o
}

/**
 * Draw the abutting base parcels: dashed sides (the shared dash pattern, so the DXF draws the same marks) and the
 * stand number inside each. `toPage(y, x)` gives a page point { x, y }. Returns what was drawn, for logging and
 * tests: { parcels: [{ id, stand, pieces }], labelRects }.
 */
export function drawAbuttingBaseParcels(doc, { baseParcels, parcels, figure = null, offshootM = null, scaleDenominator = null, toPage, collisionDetector = null, logger = null }) {
  const stands = standRings(parcels)
  const chosen = abuttingBaseParcels(baseParcels, stands, figure)
  // The plan's bound (from the whole plan, passed in), else this sheet's own; never under the paper floor.
  const planBound = offshootM ?? planOffshootBound(baseParcels, parcels, figure)
  const floorM = Number(scaleDenominator) > 0 ? OFFSHOOT_MIN_MM * Number(scaleDenominator) / 1000 : 0
  const bound = planBound == null ? null : Math.max(planBound, floorM)
  const trimmed = new Map()
  for (const f of chosen) {
    const ring = ringOf(f)
    const stretches = bound != null && !withinFigure(ring, figure) ? abuttingStretches(ring, stands, figure) : []
    if (stretches.length) trimmed.set(f, stretches)
  }
  const drawn = []
  const labelRects = []
  if (!chosen.length) return { parcels: drawn, labelRects }
  const on = ADJOINING_DASH_ON_MM * PT_PER_MM, off = ADJOINING_DASH_OFF_MM * PT_PER_MM
  doc.save().lineWidth(0.6).strokeColor('#000000')
  let any = false
  // Two base parcels side by side share a side: it is drawn once, or the two dash patterns fill each other's
  // gaps and the side prints solid. Each piece runs one way (west to east, then north to south) so the pattern starts
  // at the same end whichever parcel draws it.
  const done = []
  for (const f of chosen) {
    const ring = ringOf(f)
    // The figure's own sides are drawn solid too, so a side on the figure is left to it as a side on a stand is.
    const fig = figureRingOf(figure)
    let pieces = unsharedPieces(ring, fig ? [...stands, fig] : stands, ON_SIDE_M, done)
      .map(([a, b]) => (a[0] < b[0] || (a[0] === b[0] && a[1] <= b[1]) ? [a, b] : [b, a]))
    done.push(...pieces)
    if (trimmed.has(f)) pieces = trimToOffshoots(pieces, trimmed.get(f), bound)
    for (const [a, b] of pieces) {
      const pa = toPage(a[0], a[1]), pb = toPage(b[0], b[1])
      for (const [q0, q1] of dashSegments([pa.x, pa.y], [pb.x, pb.y], on, off)) {
        doc.moveTo(q0[0], q0[1]).lineTo(q1[0], q1[1]); any = true
      }
    }
    drawn.push({ id: f?.properties?.id, stand: f?.properties?.stand, pieces: pieces.length, offshoots: trimmed.has(f) })
  }
  if (any) doc.stroke()
  doc.restore()
  doc.save().font('Helvetica').fontSize(BASE_LABEL_PT).fillColor('#000000')
  for (const f of chosen) {
    const text = String(f?.properties?.stand ?? f?.properties?.designation ?? '').trim()
    if (!text) continue
    const [ly, lx] = trimmed.has(f) ? offshootLabelPoint(ringOf(f), trimmed.get(f)[0], bound) : labelPoint(ringOf(f))
    const c = toPage(ly, lx)
    const w = doc.widthOfString(text), h = BASE_LABEL_PT * 0.75
    doc.text(text, c.x - w / 2, c.y - h / 2, { lineBreak: false })
    const r = { x: c.x - w / 2, y: c.y - h / 2, width: w, height: h }
    labelRects.push(r)
    collisionDetector?.addRegion?.(r.x, r.y, r.width, r.height)
  }
  doc.restore()
  logger?.info?.(`[PDFKit] Abutting base parcels drawn dashed: ${drawn.map((d) => d.stand + (d.offshoots ? '*' : '')).join(', ')} (* offshoots to ${bound?.toFixed(2)} m)`)
  return { parcels: drawn, labelRects, bound }
}
