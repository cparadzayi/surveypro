/**
 * The Beacon Comparison Sketch as a diagram NOT TO SCALE (Dec 2026, at the surveyor's request: "a clearer
 * comparison sketch ... not to scale ... this survey's data on top of the line, historical below ... curved lines
 * to avoid overwriting"). Pure geometry: no jsPDF. The section (beaconComparisonSection.ts) draws what this lays out.
 *
 * 1. Beacons, north up: true E/N normalised to one scale, each axis blended half-and-half with its rank (so a
 *    cluster such as A10/A11, metres apart in a 600 m network, is spread without changing which is east or north
 *    of which), fitted to the box, then relaxed: beacons closer than `minSepMm` push apart, a spring holds each to
 *    its blended place, and a beacon too near a line it is not on is pushed off it.
 * 2. Each line carries this survey's distance ABOVE it and the original survey's BELOW, set along the line and
 *    kept upright. A line may bow (a quadratic curve) and its figures may slide along it; every option of every
 *    line is scored (a curve through a beacon, labels on labels, a line through a label, leaving the box,
 *    crossings, how much it bows, how far the figures slide) and the best is kept, the most constrained lines
 *    first, then improved in passes with the others fixed.
 */

export interface PointMm { mmX: number; mmY: number }
export interface SchematicBox { x: number; y: number; width: number; height: number }

export interface SchematicEdgeInput { from: string; to: string; above: string; below: string }

export interface SchematicLabel {
  /** where the line passes under the label (the middle of the figures, on the curve) */
  at: PointMm
  /** unit vector along the text (left to right as read) */
  u: PointMm
  /** unit vector "up" for the text */
  n: PointMm
  /** text rotation for jsPDF (degrees, counter-clockwise on the page) */
  angleDeg: number
  aboveWidth: number
  belowWidth: number
  /** the label's footprint, an oriented rectangle as four corners */
  corners: PointMm[]
}

export interface SchematicEdge {
  from: string
  to: string
  /** the drawn line, sampled */
  polyline: PointMm[]
  bowMm: number
  label: SchematicLabel
}

export interface SchematicLayout {
  beacons: Map<string, PointMm>
  names: Array<{ name: string; at: PointMm; corners: PointMm[] }>
  edges: SchematicEdge[]
  /** the final score: 0 when nothing collides (curves and slides are scored too, so read it as a comparison) */
  cost: number
  /** collisions only: labels on labels or names, lines through labels or beacons, labels leaving the box */
  clashes: number
  /** what each clash is, by line ("A9-PG6: line A1-A5 through figures"), for checking a plan */
  problems: string[]
}

export interface SchematicOptions {
  minSepMm?: number
  /** text height in mm of the distance figures (6.5 pt ≈ 2.3 mm; cap height ≈ 1.6 mm) */
  capMm?: number
  gapMm?: number
  nameCapMm?: number
  measure: (s: string) => number
  measureName?: (s: string) => number
}

const add = (a: PointMm, b: PointMm, k = 1): PointMm => ({ mmX: a.mmX + b.mmX * k, mmY: a.mmY + b.mmY * k })
const sub = (a: PointMm, b: PointMm): PointMm => ({ mmX: a.mmX - b.mmX, mmY: a.mmY - b.mmY })
const len = (a: PointMm) => Math.hypot(a.mmX, a.mmY)
const unit = (a: PointMm): PointMm => { const l = len(a) || 1; return { mmX: a.mmX / l, mmY: a.mmY / l } }

/** Blend each axis with its rank: ties (within 1% of the extent) share the mean rank. */
function rankBlend(values: number[]): number[] {
  const n = values.length
  const lo = Math.min(...values), hi = Math.max(...values)
  const span = hi - lo || 1
  const order = values.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v)
  const rank = new Array(n).fill(0)
  for (let i = 0; i < n;) {
    let j = i
    while (j + 1 < n && order[j + 1].v - order[i].v < 0.01 * span) j++
    for (let k = i; k <= j; k++) rank[order[k].i] = (i + j) / 2
    i = j + 1
  }
  return values.map((v, i) => 0.5 * ((v - lo) / span) + 0.5 * (n > 1 ? rank[i] / (n - 1) : 0.5))
}

function distToSegment(p: PointMm, a: PointMm, b: PointMm): { d: number; foot: PointMm } {
  const ab = sub(b, a), l2 = ab.mmX ** 2 + ab.mmY ** 2
  const t = l2 ? Math.max(0, Math.min(1, ((p.mmX - a.mmX) * ab.mmX + (p.mmY - a.mmY) * ab.mmY) / l2)) : 0
  const foot = add(a, ab, t)
  return { d: len(sub(p, foot)), foot }
}

/** The beacons' places on the diagram, north up, every two at least `minSepMm` apart where the box allows. */
export function placeSchematicBeacons(
  points: Array<{ name: string; y: number; x: number }>,
  edges: Array<{ from: string; to: string }>,
  box: SchematicBox,
  minSepMm = 24,
  marginMm = 12,
): Map<string, PointMm> {
  const n = points.length
  // east is -Y, south is +X (Lo): page x grows east, page y grows south
  const ex = rankBlend(points.map((p) => -p.y))
  const sy = rankBlend(points.map((p) => p.x))
  const W = box.width - 2 * marginMm, H = box.height - 2 * marginMm
  const target = points.map((_, i) => ({ mmX: box.x + marginMm + ex[i] * W, mmY: box.y + marginMm + sy[i] * H }))
  const pos = target.map((t) => ({ ...t }))
  const idx = new Map(points.map((p, i) => [p.name, i]))
  const clamp = (p: PointMm) => {
    p.mmX = Math.max(box.x + marginMm, Math.min(box.x + box.width - marginMm, p.mmX))
    p.mmY = Math.max(box.y + marginMm, Math.min(box.y + box.height - marginMm, p.mmY))
  }
  for (let it = 0; it < 120; it++) {
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const d = sub(pos[j], pos[i]); let l = len(d)
      if (l >= minSepMm) continue
      const u = l > 1e-6 ? { mmX: d.mmX / l, mmY: d.mmY / l } : { mmX: 1, mmY: 0 }
      if (l < 1e-6) l = 0
      const push = ((minSepMm - l) / 2) * 0.5
      pos[i] = add(pos[i], u, -push); pos[j] = add(pos[j], u, push)
    }
    // a beacon too near a line it is not on is pushed off it
    for (const e of edges) {
      const a = idx.get(e.from), b = idx.get(e.to)
      if (a == null || b == null) continue
      for (let k = 0; k < n; k++) {
        if (k === a || k === b) continue
        const { d, foot } = distToSegment(pos[k], pos[a], pos[b])
        if (d < 6 && d > 1e-6) pos[k] = add(pos[k], unit(sub(pos[k], foot)), (6 - d) * 0.3)
      }
    }
    for (let i = 0; i < n; i++) { pos[i] = add(pos[i], sub(target[i], pos[i]), 0.08); clamp(pos[i]) }
  }
  return new Map(points.map((p, i) => [p.name, pos[i]]))
}

function quad(a: PointMm, q: PointMm, b: PointMm, t: number): PointMm {
  const m = 1 - t
  return { mmX: m * m * a.mmX + 2 * m * t * q.mmX + t * t * b.mmX, mmY: m * m * a.mmY + 2 * m * t * q.mmY + t * t * b.mmY }
}
function quadTangent(a: PointMm, q: PointMm, b: PointMm, t: number): PointMm {
  return unit({
    mmX: 2 * (1 - t) * (q.mmX - a.mmX) + 2 * t * (b.mmX - q.mmX),
    mmY: 2 * (1 - t) * (q.mmY - a.mmY) + 2 * t * (b.mmY - q.mmY),
  })
}

function segsCross(p1: PointMm, p2: PointMm, p3: PointMm, p4: PointMm): boolean {
  const d = (p2.mmX - p1.mmX) * (p4.mmY - p3.mmY) - (p2.mmY - p1.mmY) * (p4.mmX - p3.mmX)
  if (d === 0) return false
  const t = ((p3.mmX - p1.mmX) * (p4.mmY - p3.mmY) - (p3.mmY - p1.mmY) * (p4.mmX - p3.mmX)) / d
  const u = ((p3.mmX - p1.mmX) * (p2.mmY - p1.mmY) - (p3.mmY - p1.mmY) * (p2.mmX - p1.mmX)) / d
  return t > 0 && t < 1 && u > 0 && u < 1
}
function inPoly(p: PointMm, poly: PointMm[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j]
    if ((a.mmY > p.mmY) !== (b.mmY > p.mmY) && p.mmX < ((b.mmX - a.mmX) * (p.mmY - a.mmY)) / (b.mmY - a.mmY) + a.mmX) inside = !inside
  }
  return inside
}
/** Each shape's bounding box, kept: the exact tests below run only where two boxes meet. */
const boxCache = new WeakMap<PointMm[], [number, number, number, number]>()
function bbox(pts: PointMm[]): [number, number, number, number] {
  let b = boxCache.get(pts)
  if (!b) {
    b = [Infinity, Infinity, -Infinity, -Infinity]
    for (const p of pts) { b[0] = Math.min(b[0], p.mmX); b[1] = Math.min(b[1], p.mmY); b[2] = Math.max(b[2], p.mmX); b[3] = Math.max(b[3], p.mmY) }
    boxCache.set(pts, b)
  }
  return b
}
const boxesMeet = (a: PointMm[], b: PointMm[]) => {
  if (!a.length || !b.length) return false
  const p = bbox(a), q = bbox(b)
  return p[0] <= q[2] && q[0] <= p[2] && p[1] <= q[3] && q[1] <= p[3]
}
function polylineHitsPoly(line: PointMm[], poly: PointMm[]): boolean {
  if (!boxesMeet(line, poly)) return false
  if (line.some((p) => inPoly(p, poly))) return true
  for (let i = 0; i + 1 < line.length; i++)
    for (let k = 0; k < poly.length; k++) if (segsCross(line[i], line[i + 1], poly[k], poly[(k + 1) % poly.length])) return true
  return false
}
function polysOverlap(a: PointMm[], b: PointMm[]): boolean {
  if (!boxesMeet(a, b)) return false
  if (a.some((p) => inPoly(p, b)) || b.some((p) => inPoly(p, a))) return true
  for (let i = 0; i < a.length; i++)
    for (let k = 0; k < b.length; k++) if (segsCross(a[i], a[(i + 1) % a.length], b[k], b[(k + 1) % b.length])) return true
  return false
}
function crossings(a: PointMm[], b: PointMm[]): number {
  if (!boxesMeet(a, b)) return 0
  let c = 0
  for (let i = 0; i + 1 < a.length; i++) for (let k = 0; k + 1 < b.length; k++) if (segsCross(a[i], a[i + 1], b[k], b[k + 1])) c++
  return c
}

/**
 * Lay the whole diagram out: beacons, their names, every line's curve and its two figures. Without a fixed
 * `minSepMm` a few spacings are tried and the first with no clash is kept (else the one with fewest): which
 * spacing frees a dense network is not predictable (Masunungure's 28 lines: none at 20 mm, one at 24 mm).
 */
export function layoutComparisonSchematic(
  points: Array<{ name: string; y: number; x: number }>,
  edgeInputs: SchematicEdgeInput[],
  box: SchematicBox,
  opts: SchematicOptions,
): SchematicLayout {
  if (opts.minSepMm != null) return layoutAt(points, edgeInputs, box, opts)
  let best: SchematicLayout | null = null
  for (const minSepMm of [20, 24, 18, 28, 32]) {
    const l = layoutAt(points, edgeInputs, box, { ...opts, minSepMm })
    if (!best || l.clashes < best.clashes || (l.clashes === best.clashes && l.cost < best.cost)) best = l
    if (best.clashes === 0) break
  }
  return best!
}

function layoutAt(
  points: Array<{ name: string; y: number; x: number }>,
  edgeInputs: SchematicEdgeInput[],
  box: SchematicBox,
  opts: SchematicOptions,
): SchematicLayout {
  const cap = opts.capMm ?? 1.6
  const gap = opts.gapMm ?? 0.8
  const nameCap = opts.nameCapMm ?? 1.75
  const measureName = opts.measureName ?? opts.measure
  const edgesIn = edgeInputs.filter((e) => e.from !== e.to)
  const beacons = placeSchematicBeacons(points, edgesIn, box, opts.minSepMm ?? 24)
  const inBox = (p: PointMm) => p.mmX >= box.x && p.mmX <= box.x + box.width && p.mmY >= box.y && p.mmY <= box.y + box.height

  // Beacon names: 3 mm out, in the widest gap between the lines leaving the beacon.
  const names: SchematicLayout['names'] = []
  for (const [name, at] of beacons) {
    const dirs = edgesIn.flatMap((e) => (e.from === name ? [e.to] : e.to === name ? [e.from] : []))
      .map((o) => beacons.get(o)).filter((p): p is PointMm => !!p)
      .map((p) => Math.atan2(p.mmY - at.mmY, p.mmX - at.mmX)).sort((a, b) => a - b)
    let ang = -Math.PI / 2
    if (dirs.length) {
      let best = -1
      for (let i = 0; i < dirs.length; i++) {
        const a = dirs[i], b = i + 1 < dirs.length ? dirs[i + 1] : dirs[0] + 2 * Math.PI
        if (b - a > best) { best = b - a; ang = (a + b) / 2 }
      }
    }
    const w = measureName(name)
    const c = add(at, { mmX: Math.cos(ang), mmY: Math.sin(ang) }, 3 + Math.max(w / 2, nameCap) * Math.max(Math.abs(Math.cos(ang)), 0.4))
    const corners = [
      { mmX: c.mmX - w / 2 - 0.4, mmY: c.mmY - nameCap / 2 - 0.4 }, { mmX: c.mmX + w / 2 + 0.4, mmY: c.mmY - nameCap / 2 - 0.4 },
      { mmX: c.mmX + w / 2 + 0.4, mmY: c.mmY + nameCap / 2 + 0.4 }, { mmX: c.mmX - w / 2 - 0.4, mmY: c.mmY + nameCap / 2 + 0.4 },
    ]
    names.push({ name, at: c, corners })
  }

  type Option = { bow: number; t: number; polyline: PointMm[]; label: SchematicLabel }
  const optionsOf = (e: SchematicEdgeInput, ei: number): Option[] => {
    const a = beacons.get(e.from)!, b = beacons.get(e.to)!
    const L = len(sub(b, a)), mid = add(a, sub(b, a), 0.5), nrm = unit({ mmX: -(b.mmY - a.mmY), mmY: b.mmX - a.mmX })
    const out: Option[] = []
    const aw = opts.measure(e.above), bw = opts.measure(e.below), w = Math.max(aw, bw)
    for (const f of [0, 0.08, -0.08, 0.15, -0.15, 0.22, -0.22, 0.3, -0.3]) {
      const bow = Math.sign(f) * Math.min(Math.abs(f) * L, 20)
      const q = add(mid, nrm, 2 * bow)
      const polyline = Array.from({ length: 17 }, (_, i) => quad(a, q, b, i / 16))
      for (const t of [0.5, 0.42, 0.58, 0.35, 0.65, 0.28, 0.72, 0.22, 0.78]) {
        const at = quad(a, q, b, t)
        let u = quadTangent(a, q, b, t)
        if (u.mmX < 0 || (u.mmX === 0 && u.mmY > 0)) u = { mmX: -u.mmX, mmY: -u.mmY }
        const n = { mmX: u.mmY, mmY: -u.mmX }   // page y is down: this is "up" for upright text
        const h = w / 2 + 0.6, top = gap + cap + 0.5, bot = gap + cap + 0.5
        const corners = [add(add(at, u, -h), n, top), add(add(at, u, h), n, top), add(add(at, u, h), n, -bot), add(add(at, u, -h), n, -bot)]
        const angleDeg = (-Math.atan2(u.mmY, u.mmX) * 180) / Math.PI
        out.push({ bow, t, polyline, label: { at, u, n, angleDeg, aboveWidth: aw, belowWidth: bw, corners } })
      }
    }
    void ei
    return out
  }
  const opts2 = edgesIn.map(optionsOf)
  const chosen: Option[] = opts2.map((o) => o[0])
  const beaconList = [...beacons.entries()]

  const scoreOf = (i: number, o: Option, why?: string[]): { cost: number; clashes: number } => {
    const e = edgesIn[i]
    let cost = 0, clashes = 0
    const a = beacons.get(e.from)!, b = beacons.get(e.to)!, L = len(sub(b, a))
    for (const [nm, p] of beaconList) {
      if (nm === e.from || nm === e.to) continue
      if (o.polyline.some((q, k) => k + 1 < o.polyline.length && distToSegment(p, q, o.polyline[k + 1]).d < 3)) { cost += 1000; clashes++; why?.push(`curve through ${nm}`) }
      if (inPoly(p, o.label.corners)) { cost += 100; clashes++; why?.push(`figures on ${nm}`) }
    }
    // the figures keep clear of the beacons at the line's ends
    for (const p of [a, b]) if (len(sub(p, o.label.at)) < 3 + Math.max(o.label.aboveWidth, o.label.belowWidth) / 2) { cost += 40; clashes++; why?.push('figures at its own beacon') }
    for (const nmb of names) {
      if (polysOverlap(o.label.corners, nmb.corners)) { cost += 100; clashes++; why?.push(`figures on name ${nmb.name}`) }
      if (nmb.name !== e.from && nmb.name !== e.to && polylineHitsPoly(o.polyline, nmb.corners)) { cost += 40; clashes++; why?.push(`line through name ${nmb.name}`) }
    }
    for (let j = 0; j < edgesIn.length; j++) {
      if (j === i) continue
      const c = chosen[j]
      if (polysOverlap(o.label.corners, c.label.corners)) { cost += 100; clashes++; why?.push(`figures on ${edgesIn[j].from}-${edgesIn[j].to}'s`) }
      if (polylineHitsPoly(c.polyline, o.label.corners)) { cost += 40; clashes++; why?.push(`line ${edgesIn[j].from}-${edgesIn[j].to} through figures`) }
      if (polylineHitsPoly(o.polyline, c.label.corners)) { cost += 40; clashes++; why?.push(`through ${edgesIn[j].from}-${edgesIn[j].to}'s figures`) }
      const shared = edgesIn[j].from === e.from || edgesIn[j].from === e.to || edgesIn[j].to === e.from || edgesIn[j].to === e.to
      if (!shared) cost += 5 * crossings(o.polyline, c.polyline)
    }
    if (!o.label.corners.every(inBox)) { cost += 30; clashes++; why?.push('figures leave the box') }
    cost += 2 * (Math.abs(o.bow) / (L || 1)) * 10 + Math.abs(o.t - 0.5) * 10
    return { cost, clashes }
  }

  const degree = new Map<string, number>()
  for (const e of edgesIn) for (const n of [e.from, e.to]) degree.set(n, (degree.get(n) ?? 0) + 1)
  const order = edgesIn.map((e, i) => ({ i, L: len(sub(beacons.get(e.to)!, beacons.get(e.from)!)), d: (degree.get(e.from) ?? 0) + (degree.get(e.to) ?? 0) }))
    .sort((p, q) => p.L - q.L || q.d - p.d).map((p) => p.i)

  // greedy: each line against those already placed (the rest held off by leaving them out)
  const placed = new Set<number>()
  const scorePlaced = (i: number, o: Option) => {
    const saved = chosen.slice()
    for (let j = 0; j < chosen.length; j++) if (!placed.has(j) && j !== i) chosen[j] = { ...chosen[j], polyline: [], label: { ...chosen[j].label, corners: [] } }
    const s = scoreOf(i, o)
    for (let j = 0; j < chosen.length; j++) chosen[j] = saved[j]
    return s
  }
  for (const i of order) {
    let best = opts2[i][0], bestCost = Infinity
    for (const o of opts2[i]) { const c = scorePlaced(i, o).cost; if (c < bestCost) { bestCost = c; best = o } }
    chosen[i] = best; placed.add(i)
  }
  const total = () => edgesIn.reduce((s, _, i) => s + scoreOf(i, chosen[i]).cost, 0)
  let prev = total()
  for (let pass = 0; pass < 6; pass++) {
    for (const i of order) {
      let best = chosen[i], bestCost = scoreOf(i, chosen[i]).cost
      for (const o of opts2[i]) { const c = scoreOf(i, o).cost; if (c < bestCost - 1e-9) { bestCost = c; best = o } }
      chosen[i] = best
    }
    const now = total()
    if (now >= prev - 1e-9) break
    prev = now
  }

  let clashes = 0
  const problems: string[] = []
  for (let i = 0; i < edgesIn.length; i++) {
    const why: string[] = []
    clashes += scoreOf(i, chosen[i], why).clashes
    for (const w of why) problems.push(`${edgesIn[i].from}-${edgesIn[i].to}: ${w}`)
  }
  return {
    beacons,
    names,
    edges: edgesIn.map((e, i) => ({ from: e.from, to: e.to, polyline: chosen[i].polyline, bowMm: chosen[i].bow, label: chosen[i].label })),
    cost: total(),
    problems,
    // each clash is counted from both sides where two lines meet in it
    clashes,
  }
}
