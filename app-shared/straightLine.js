/**
 * Directions along a straight line of beacons.
 *
 * Beacons placed on a straight line (SR 236 put SLE, 1345A and REMA on the line from DB to 97Z) each carry the
 * line's direction. Derived side by side from the co-ordinates, a short side swings with the last millimetre of
 * its ends: on that line the 7,41 m side 1345A-REMA works out at 179 18 10 from the two-decimal co-ordinates
 * against the line's 179 15 10, and even with the beacons put exactly on the line it is 179 15 00. An examiner
 * reads three directions along one straight line as an anomaly. So a side whose ends lie on a straight line of
 * beacons prints the direction of the WHOLE line, from its first beacon to its last.
 *
 * A line is a run of three or more beacons that are all within STRAIGHT_LINE_TOL_M of the straight line through
 * its two outermost beacons. The tolerance is half the unit of the printed co-ordinates (0,01 m): within it a
 * beacon is on the line as far as the record can say, and the line's direction then disagrees with the side's own
 * by no more than the co-ordinates' own rounding does. Nothing is moved: the co-ordinates stay as measured.
 *
 * Points are { y, x }: y the westing, x the southing (Cape Lo). Either order is accepted for a point (the
 * coordinate in the millions is taken as the southing). Bearings are south-oriented degrees (0 = south,
 * clockwise through west), the convention of zim-geo.js.
 */

/** Half the printed co-ordinate unit (0,01 m). */
export const STRAIGHT_LINE_TOL_M = 0.005

/** Two beacons this close are the same beacon (a name listed twice, or a 3 dp and a 2 dp copy). */
const SAME_BEACON_M = 0.01

const RAD = 180 / Math.PI

function yx(p) {
  const a = Number(p?.y ?? p?.Y), b = Number(p?.x ?? p?.X)
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null
  // The southing is the coordinate in the millions.
  return Math.abs(a) > 1e6 && Math.abs(b) < 1e6 ? { y: b, x: a } : { y: a, x: b }
}

/** South-oriented bearing from p to q, in degrees [0, 360). */
export function bearingSouth(p, q) {
  const d = Math.atan2(q.y - p.y, q.x - p.x) * RAD
  return ((d % 360) + 360) % 360
}

/** Perpendicular distance of m from the line through p and q. */
function offLine(m, p, q) {
  const L = Math.hypot(q.y - p.y, q.x - p.x)
  if (L < 1e-9) return Math.hypot(m.y - p.y, m.x - p.x)
  return Math.abs((q.y - p.y) * (m.x - p.x) - (q.x - p.x) * (m.y - p.y)) / L
}

/**
 * The straight line of beacons the side a -> b lies on, or null when no other beacon carries it on.
 * Returns { bearingDeg, from, to, count }: the line's direction oriented a -> b, its outermost beacons, and how
 * many beacons it holds.
 *
 * `round`, when given, is applied to each co-ordinate of the line's two outermost beacons before the direction
 * is taken: the record computes its directions from the Co-ordinate List's figures (banker's to 2 dp), so a caller
 * printing the record passes that rounding. Which beacons are on the line is still decided at stored precision.
 */
export function straightLineOf(a, b, points, tol = STRAIGHT_LINE_TOL_M, round = null) {
  const pts = []
  for (const p of points ?? []) { const q = yx(p); if (q) pts.push(q) }
  // The side's ends are taken at the precision `points` hold. A side is usually given at the printed two
  // decimals while the beacons are stored to three, and rounding the ends moves the line: SR 236's REMA is 3 mm
  // off DB-97Z on the stored co-ordinates and 7 mm off on the rounded ones.
  const stored = (p) => {
    let best = null, bd = SAME_BEACON_M
    for (const q of pts) { const d = Math.hypot(q.y - p.y, q.x - p.x); if (d < bd) { bd = d; best = q } }
    return best ?? p
  }
  const a0 = yx(a), b0 = yx(b)
  if (!a0 || !b0) return null
  const A = stored(a0), B = stored(b0)
  const len = Math.hypot(B.y - A.y, B.x - A.x)
  if (len < SAME_BEACON_M) return null
  // t is measured along A -> B. Candidates: beacons that could lie on a straight line through A and B within
  // tol. Over the side's own length that line may be tilted by up to 2 tol, so the band widens with the
  // distance out. Growing the line one beacon at a time does not work: through SLE and REMA, 1345A is 6 mm off,
  // though all three are within 3,5 mm of DB-97Z. So every pair of ends is tried and the longest line that
  // keeps A, B and every beacon it passes over within tol wins.
  const uy = (B.y - A.y) / len, ux = (B.x - A.x) / len
  const along = (m) => (m.y - A.y) * uy + (m.x - A.x) * ux
  const cands = []
  for (const c of pts) {
    if (Math.hypot(c.y - A.y, c.x - A.x) < SAME_BEACON_M || Math.hypot(c.y - B.y, c.x - B.x) < SAME_BEACON_M) continue
    if (cands.some((k) => Math.hypot(k.p.y - c.y, k.p.x - c.x) < SAME_BEACON_M)) continue
    const t = along(c)
    const out = t < 0 ? -t : t > len ? t - len : 0
    if (offLine(c, A, B) > tol * (2 + (2 * out) / len)) continue
    cands.push({ p: c, t })
  }
  if (cands.length === 0) return null
  const before = [{ p: A, t: 0 }, ...cands.filter((k) => k.t < 0)]
  const after = [{ p: B, t: len }, ...cands.filter((k) => k.t > len)]
  let best = null
  for (const P of before) {
    for (const Q of after) {
      const span = Q.t - P.t
      if (best && span <= best.span) continue
      if (offLine(A, P.p, Q.p) > tol || offLine(B, P.p, Q.p) > tol) continue
      // The beacons on the line between its ends (one the line passes near but not through is simply not on it).
      const over = cands.filter((k) => k.t > P.t && k.t < Q.t && k !== P && k !== Q)
      const on = over.filter((k) => offLine(k.p, P.p, Q.p) <= tol)
      const count = 2 + (P.p === A ? 0 : 1) + (Q.p === B ? 0 : 1) + on.length
      // The side itself may be the whole line (DB-97Z): it is one when it passes over a beacon on it.
      if (count < 3) continue
      best = { span, P: P.p, Q: Q.p, count }
    }
  }
  if (!best) return null
  const R = typeof round === 'function' ? (p) => ({ y: round(p.y), x: round(p.x) }) : (p) => p
  return { bearingDeg: bearingSouth(R(best.P), R(best.Q)), from: best.P, to: best.Q, count: best.count }
}

/** The line's direction for the side a -> b (south-oriented degrees), or `fallback` when it is on no line. */
export function sideBearing(a, b, points, fallback, tol = STRAIGHT_LINE_TOL_M, round = null) {
  const line = straightLineOf(a, b, points, tol, round)
  return line ? line.bearingDeg : fallback
}
