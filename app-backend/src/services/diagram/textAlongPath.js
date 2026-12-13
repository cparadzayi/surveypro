/**
 * Lettering set along a bent line: one road name for a run of road sides, following the road round its bends
 * instead of one copy per side stacked over each other (Hertfordshire 525 Lot B: four "Road 31,49m" on the four
 * sides H26-H25-T17-1227Y-R1).
 *
 * Pure layout, in page points (y down). The caller draws each glyph rotated about its own centre.
 */

/**
 * The line `off` points to one side of the polyline `pts` ([[x, y], ...]), with mitred joins (a join is cut
 * back to a plain corner when the mitre would run out more than `mitreLimit` x off, at a very sharp bend).
 * `side` is +1 for the left of the direction of travel on the page (y down), -1 for the right.
 */
export function offsetPolyline(pts, off, side, mitreLimit = 4) {
  const n = pts.length
  if (n < 2) return pts.map((p) => [...p])
  const normal = (p, q) => {
    const dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy) || 1
    // Left of travel with y down is (dy, -dx).
    return [side * dy / L * off, side * -dx / L * off]
  }
  const out = []
  const n0 = normal(pts[0], pts[1])
  out.push([pts[0][0] + n0[0], pts[0][1] + n0[1]])
  for (let k = 1; k < n - 1; k++) {
    const a = normal(pts[k - 1], pts[k]), b = normal(pts[k], pts[k + 1])
    const mx = a[0] + b[0], my = a[1] + b[1]
    const m2 = mx * mx + my * my
    // The mitre point is along the bisector at distance off / cos(half the turn).
    const scale = m2 > 1e-12 ? (2 * off * off) / m2 : 1
    const mitre = [mx * scale, my * scale]
    if (Math.hypot(mitre[0], mitre[1]) > mitreLimit * off) {
      out.push([pts[k][0] + a[0], pts[k][1] + a[1]], [pts[k][0] + b[0], pts[k][1] + b[1]])
    } else {
      out.push([pts[k][0] + mitre[0], pts[k][1] + mitre[1]])
    }
  }
  const nl = normal(pts[n - 2], pts[n - 1])
  out.push([pts[n - 1][0] + nl[0], pts[n - 1][1] + nl[1]])
  return out
}

/** Length of a polyline. */
export function polylineLength(pts) {
  let s = 0
  for (let k = 1; k < pts.length; k++) s += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1])
  return s
}

/** The point and direction (degrees, page frame) at arc length `s` along the polyline, clamped to its ends. */
export function pointAt(pts, s) {
  let rest = Math.max(0, s)
  for (let k = 1; k < pts.length; k++) {
    const dx = pts[k][0] - pts[k - 1][0], dy = pts[k][1] - pts[k - 1][1]
    const L = Math.hypot(dx, dy)
    if (rest <= L || k === pts.length - 1) {
      const t = L > 0 ? Math.min(rest, L) / L : 0
      return { x: pts[k - 1][0] + dx * t, y: pts[k - 1][1] + dy * t, angleDeg: Math.atan2(dy, dx) * 180 / Math.PI }
    }
    rest -= L
  }
  return { x: pts[0][0], y: pts[0][1], angleDeg: 0 }
}

/**
 * Where each glyph of a word goes along `path` (the line the lettering is centred on): `widths` are the glyph
 * advance widths, in order. The word is centred on the path's middle and read left to right: a path running
 * right to left on the page is walked from its other end, so the lettering is never upside down. A glyph takes
 * the direction of the path at its own centre, so the word turns with the road.
 * Returns { glyphs: [{ x, y, angleDeg, w }], length, fits }: (x, y) is the glyph's centre.
 */
export function layoutAlongPath(path, widths, shift = 0) {
  let pts = path.map((p) => [...p])
  if (pts.length < 2) return { glyphs: [], length: 0, fits: false }
  // Upright: the run's overall direction must read left to right (on a vertical run, top to bottom, as a
  // rotated name on a single side reads after keeping it upright).
  const dx = pts[pts.length - 1][0] - pts[0][0], dy = pts[pts.length - 1][1] - pts[0][1]
  const ang = Math.atan2(dy, dx) * 180 / Math.PI
  if (ang > 90 || ang <= -90) pts = pts.reverse()
  const length = polylineLength(pts)
  const total = widths.reduce((s, w) => s + w, 0)
  // Centred, then moved along the path by `shift` (kept on the path when the lettering fits it).
  let s = (length - total) / 2 + shift
  if (total <= length) s = Math.min(Math.max(s, 0), length - total)
  const glyphs = []
  for (const w of widths) {
    const at = pointAt(pts, s + w / 2)
    glyphs.push({ x: at.x, y: at.y, angleDeg: at.angleDeg, w })
    s += w
  }
  return { glyphs, length, fits: total <= length }
}

/**
 * Whether a glyph (centre, width, height, angle) or the clearance `pad` round it touches any of `segs`
 * ([{ px, py }, { px, py }] pairs): the segment is clipped to the box in the glyph's own frame.
 */
export function glyphHits(g, h, segs, pad = 0) {
  const th = g.angleDeg * Math.PI / 180, ca = Math.cos(th), sa = Math.sin(th)
  const hx = g.w / 2 + pad, hy = h / 2 + pad
  const tx = (x, y) => [(x - g.x) * ca + (y - g.y) * sa, -(x - g.x) * sa + (y - g.y) * ca]
  return segs.some(([p, q]) => {
    const [x0, y0] = tx(p.px, p.py), [x1, y1] = tx(q.px, q.py)
    let t0 = 0, t1 = 1
    const dx = x1 - x0, dy = y1 - y0
    for (const [pp, qq] of [[-dx, x0 + hx], [dx, hx - x0], [-dy, y0 + hy], [dy, hy - y0]]) {
      if (pp === 0) { if (qq < 0) return false; continue }
      const r = qq / pp
      if (pp < 0) { if (r > t1) return false; if (r > t0) t0 = r } else { if (r < t0) return false; if (r < t1) t1 = r }
    }
    return t0 <= t1
  })
}

/**
 * The layout along `path` whose glyphs touch the fewest of the `blockers` (each { segs, pad }): tried from the
 * middle outward in steps of `step`, the first clear one taken; with none clear, the one touching least.
 */
export function clearLayoutAlongPath(path, widths, h, blockers, step) {
  const length = polylineLength(path)
  const total = widths.reduce((s, w) => s + w, 0)
  const reach = Math.max(0, (length - total) / 2)
  let best = null
  for (let k = 0; k * step <= reach + 1e-9; k++) {
    for (const sh of k === 0 ? [0] : [k * step, -k * step]) {
      const lay = layoutAlongPath(path, widths, sh)
      const hits = lay.glyphs.filter((g) => blockers.some((b) => glyphHits(g, h, b.segs, b.pad))).length
      if (hits === 0) return { ...lay, hits, shift: sh }
      if (!best || hits < best.hits) best = { ...lay, hits, shift: sh }
    }
  }
  return best ?? { ...layoutAlongPath(path, widths), hits: 0, shift: 0 }
}
