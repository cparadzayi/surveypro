/**
 * Place a vertex letter label OUTSIDE the parcel figure, as close to its beacon
 * as a clear spot allows. All coordinates are PDF points {px, py}; returns the
 * top-left {x, y} for pdfkit's `doc.text`. Both diagram renderers call this, so
 * a letter cannot land differently on the PDF and the DXF.
 *
 * A letter belongs to ONE beacon and has to be read as belonging to it, so the
 * search is distance-first: every bearing at a given distance is tried before
 * any bearing further out, and the first clear box wins. It used to have a
 * single degree of freedom -- straight out from the figure centre, stepping
 * further out on a collision -- which failed at both ends. A letter that found
 * its clear spot late ended up a full 4,4 mm off its beacon, further away than
 * the letter is tall; and one that found none marched through every candidate
 * and then fell back to the FIRST, which is how ten of twenty letters on the
 * Brackenhurst diagrams came to sit on the road shading. Trying bearings before
 * distances fixes both: there is nearly always clear paper beside a beacon, and
 * it is nearer than the clear paper beyond the obstacle.
 *
 * The fan is held to the outward half-plane so a letter never wanders inside
 * the figure, where it would read as belonging to the parcel rather than the
 * corner.
 */

function pointInRect(p, r) {
  return p.px >= r.x && p.px <= r.x + r.w && p.py >= r.y && p.py <= r.y + r.h
}

function segSeg(p1, p2, p3, p4) {
  const d = (p2.px - p1.px) * (p4.py - p3.py) - (p2.py - p1.py) * (p4.px - p3.px)
  if (d === 0) return false
  const t = ((p3.px - p1.px) * (p4.py - p3.py) - (p3.py - p1.py) * (p4.px - p3.px)) / d
  const u = ((p3.px - p1.px) * (p2.py - p1.py) - (p3.py - p1.py) * (p2.px - p1.px)) / d
  return t >= 0 && t <= 1 && u >= 0 && u <= 1
}

function segIntersectsRect(a, b, r) {
  if (pointInRect(a, r) || pointInRect(b, r)) return true
  const c1 = { px: r.x, py: r.y }
  const c2 = { px: r.x + r.w, py: r.y }
  const c3 = { px: r.x + r.w, py: r.y + r.h }
  const c4 = { px: r.x, py: r.y + r.h }
  return segSeg(a, b, c1, c2) || segSeg(a, b, c2, c3) ||
    segSeg(a, b, c3, c4) || segSeg(a, b, c4, c1)
}

function pointInPolygon(p, poly) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j]
    if ((a.py > p.py) !== (b.py > p.py)
      && p.px < ((b.px - a.px) * (p.py - a.py)) / (b.py - a.py) + a.px) inside = !inside
  }
  return inside
}

/**
 * @param {Array<{px:number,py:number}>} [options.figure]  the figure's ring: a box reaching into it is never
 *   preferred over one outside, however crowded the outside is. Without it, a corner with no clear spot took the
 *   least-crossed box, which could be inside the stand (SR 237 stand 973's E and F, two beacons 1,9 mm apart:
 *   both letters landed in the parcel and read as belonging to it, or to the wrong beacon).
 * @param {Array<{px:number,py:number}>} [options.within]  the ring the label must stand in: a neighbour's name
 *   is set inside that neighbour's own parcel. A box reaching out of it is taken only when no box wholly inside it
 *   exists (Scenic 1 stand 1344: 1694 is a thin wedge beside side A-B, and its name was set across 973's boundary,
 *   in 973).
 * @param {number} [options.bearing]  the bearing (page radians, y down) to try first instead of straight out from the
 *   centre: a corner whose outward angle holds a corner neighbour's name sets its letter across the offshoot from it.
 */
export function placeVertexLabel(vertex, centroid, {
  beaconR = 2.5, labelW = 6, labelH = 8, gap = 2, step = 3, maxSteps = 8, segments = [],
  fanDeg = 18, fanCount = 5, clearance = 2.2, figure = null, others = null, within = null, bearing = null,
} = {}) {
  // Outward bearing: away from the figure centre.
  const ux = vertex.px - centroid.px
  const uy = vertex.py - centroid.py
  const len = Math.hypot(ux, uy) || 1
  const base = Number.isFinite(bearing) ? bearing : Math.atan2(uy / len, ux / len)

  const rectAt = (angle, ring) => {
    const dx = Math.cos(angle), dy = Math.sin(angle)
    // How far the box reaches from its own centre along THIS bearing. Measuring
    // it per bearing rather than taking the worst case for all of them holds
    // every letter the same `gap` off the beacon circle instead of setting each
    // one as far out as the most awkward direction would need.
    const reach = (Math.abs(dx) * labelW + Math.abs(dy) * labelH) / 2
    const off = beaconR + gap + reach + ring * step
    return {
      x: vertex.px + dx * off - labelW / 2,
      y: vertex.py + dy * off - labelH / 2,
      w: labelW,
      h: labelH,
    }
  }
  // Collision is judged on a box grown by `clearance`, so "clear" means there is
  // daylight around the letter rather than merely that nothing crosses it. A
  // letter missing the road shading by 0,13 mm -- which is what stand 404's D
  // did -- is clear by the arithmetic and touching to the eye.
  const hits = (rect, cl = clearance) => {
    const t = {
      x: rect.x - cl,
      y: rect.y - cl,
      w: rect.w + 2 * cl,
      h: rect.h + 2 * cl,
    }
    const crossed = segments.reduce((n, [p, q]) => n + (segIntersectsRect(p, q, t) ? 1 : 0), 0)
    const inWithin = within && within.length >= 3
    if ((!figure || figure.length < 3) && !inWithin) return crossed
    const probes = [
      { px: rect.x, py: rect.y }, { px: rect.x + rect.w, py: rect.y },
      { px: rect.x, py: rect.y + rect.h }, { px: rect.x + rect.w, py: rect.y + rect.h },
      { px: rect.x + rect.w / 2, py: rect.y + rect.h / 2 },
    ]
    let n = crossed + (figure?.length >= 3 && probes.some((q) => pointInPolygon(q, figure)) ? 1000 : 0)
    // Out of its own parcel it names another (below being in the figure, which is worse still).
    if (inWithin && !probes.every((q) => pointInPolygon(q, within))) n += 800
    // A letter nearer another beacon than its own reads as that beacon's.
    if (others?.length) {
      const c = probes[4], own = Math.hypot(c.px - vertex.px, c.py - vertex.py)
      if (others.some((o) => Math.hypot(c.px - o.px, c.py - o.py) < own)) n += 500
    }
    return n
  }

  // Distance first, bearing second: ring 0 straight out, then fanned either way
  // by fanDeg, before any of it is tried a step further out.
  let best = null
  for (let ring = 0; ring <= maxSteps; ring++) {
    for (let k = 0; k < fanCount; k++) {
      for (const sign of (k === 0 ? [1] : [1, -1])) {
        const rect = rectAt(base + sign * k * fanDeg * (Math.PI / 180), ring)
        const n = hits(rect)
        if (n === 0) return { x: rect.x, y: rect.y }
        // Nothing was clear yet; remember the least-obstructed box seen. Strict
        // `<` keeps the earliest -- which is the closest, given the loop order.
        if (best === null || n < best.n) best = { n, x: rect.x, y: rect.y }
      }
    }
  }
  // Nothing clear in the outward fan. Given the figure, every bearing round the beacon is tried, still nearest
  // first; outside the figure and nearer its own beacon than any other is required (SR 237 stand 973: REMA and
  // 1345A, 1,9 mm apart, with 1344 and 1345 lettered and a neighbour's line leaving each, filled the fan).
  // At each distance with the full daylight, then with half of it: a letter a little tight to a line beside its own
  // beacon reads better than one twice as far out.
  if (figure && figure.length >= 3) {
    for (let ring = 0; ring <= maxSteps; ring++) for (const cl of [clearance, clearance / 2]) {
      for (let k = 0; k < 24; k++) {
        const rect = rectAt(base + ((k % 2 ? 1 : -1) * Math.ceil(k / 2) * 15 * Math.PI) / 180, ring)
        const n = hits(rect, cl)
        if (n === 0) return { x: rect.x, y: rect.y }
        if (n < best.n) best = { n, x: rect.x, y: rect.y }
      }
    }
  }
  return { x: best.x, y: best.y }
}
