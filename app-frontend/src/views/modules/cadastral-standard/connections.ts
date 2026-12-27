/**
 * Connecting data: the tie from a newly placed beacon to a parent beacon of the
 * survey being subdivided. The Surveyor-General requires the connection, and
 * the diagram shows it as a ray with an arrowhead, the distance lettered along
 * it, and a letter beyond the tip.
 *
 * Distance and bearing are COMPUTED from the two coordinates, never typed. The
 * numbers then cannot disagree with the coordinate list, and they follow the
 * coordinates if the survey is re-adjusted.
 */

import { bankersRound } from '@/utils/dms'
import { alignmentLimits } from '../../../../../app-shared/beaconAlignment'
import { sideBearing } from '../../../../../app-shared/straightLine'

/** One connection, stored against beacon NAMES.
 *
 *  Not vertex letters: letters are assigned by ring index, so re-digitising a
 *  parcel silently reassigns them and a connection stored as 'B' would jump to
 *  a different corner. `side: 'AB'` already carries that weakness; this does
 *  not extend it. */
export interface Connection {
  /** The figure beacon the ray leaves. */
  fromBeacon: string
  /** The parent beacon it points at. */
  toBeacon: string
  /** Metres, computed. Carried so the renderer letters exactly what was shown
   *  when the surveyor approved it. */
  distanceM: number
  /** South-oriented degrees (0 = South, clockwise S→W→N→E) -- the SG/Cape
   *  cadastral convention the sides table already uses. Stored for the record;
   *  the renderers aim the ray from the coordinates themselves. */
  bearingDeg: number
}

/** A point in canonical Cape Lo terms: Y westing, X southing. */
export interface LoPoint { Y: number; X: number }

/**
 * Put a Cape Lo pair into canonical order, whichever way round it arrived.
 *
 * This is not defensiveness for its own sake: a parcel ring comes out of PostGIS
 * as [Southing, Westing] while a coordinate point arrives as y=Westing,
 * x=Southing. Comparing the two raw compares a westing against a southing, and
 * every match silently fails -- which is exactly what happened, leaving corners
 * that plainly had beacons reported as having none.
 *
 * A Southing is millions; a Westing is tens of thousands. That difference is
 * what tells them apart, and it mirrors the backend's normalizeCapeLoYX.
 */
export function toLoPoint(a: number, b: number): LoPoint {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return { Y: a, X: b }
  const aa = Math.abs(a), ab = Math.abs(b)
  if ((aa > 1_000_000 && ab < 1_000_000) || aa > ab * 2) return { Y: b, X: a }
  return { Y: a, X: b }
}

/**
 * Name the beacon coincident with each ring vertex, in ring order, matching on
 * coordinate within `tolM` metres -- the same rule the backend uses to name
 * beacons in the sides table, so a corner named here is the corner named there.
 * A vertex with no beacon within tolerance gets '' rather than a wrong guess.
 */
export function vertexBeaconNames(
  ring: Array<[number, number]>,
  points: Map<string, LoPoint>,
  tolM = 0.5,
): string[] {
  const closed = ring.length > 1
    && ring[0][0] === ring[ring.length - 1][0]
    && ring[0][1] === ring[ring.length - 1][1]
  const pts = closed ? ring.slice(0, -1) : ring
  const named = [...points.entries()]
  return pts.map(([a, b]) => {
    const v = toLoPoint(a, b)
    let best = tolM
    let name = ''
    for (const [n, q] of named) {
      const d = Math.hypot(q.Y - v.Y, q.X - v.X)
      if (d <= best) { best = d; name = n }
    }
    return name
  })
}

const RAD = 180 / Math.PI

/** 0..360, south-oriented — mirrors the backend's normalizeBearingSouth. */
export function normalizeBearingSouth(deg: number): number {
  let d = deg % 360
  if (d < 0) d += 360
  return d
}

/**
 * South-oriented bearing from one point to another: 0 = South (increasing X),
 * 90 = West (increasing Y). Mirrors the backend `bearingSouthBetween`, so a
 * connection's bearing is in the same convention as the DIRECTIONS column of
 * the sides table on the same sheet.
 */
export function bearingSouthBetween(from: LoPoint, to: LoPoint): number {
  return normalizeBearingSouth(Math.atan2(to.Y - from.Y, to.X - from.X) * RAD)
}

/**
 * A beacon as the record prints it: the final co-ordinates rounded to 2 dp by banker's rounding (the Co-ordinate
 * List's figures). Connecting data is computed from these, never from the stored 3 dp ones, so the distance and
 * direction an examiner works out from the printed list are the ones the record and the diagram letter.
 */
export function printedPoint(p: LoPoint): LoPoint {
  return { Y: bankersRound(p.Y, 2), X: bankersRound(p.X, 2) }
}

/** Banker's rounding to 2 dp of one co-ordinate, as the Co-ordinate List prints it. */
const printedCoord = (v: number) => bankersRound(v, 2)

/** Ground distance in metres. Lo coordinates are already metric and planar. */
export function distanceBetween(from: LoPoint, to: LoPoint): number {
  return Math.hypot(to.Y - from.Y, to.X - from.X)
}

/**
 * Build the stored record for a connection between two named beacons.
 * Returns null when either beacon is unknown, or when they coincide — there is
 * no direction to point, and an arrow drawn anyway would assert something false.
 */
export function makeConnection(
  fromBeacon: string,
  toBeacon: string,
  points: Map<string, LoPoint>,
): Connection | null {
  const a0 = points.get(fromBeacon)
  const b0 = points.get(toBeacon)
  if (!a0 || !b0) return null
  // From the printed (2 dp) co-ordinates, and the distance to 2 dp, as the record letters it.
  const a = printedPoint(a0), b = printedPoint(b0)
  const raw = distanceBetween(a, b)
  if (!(raw > 0)) return null
  return {
    fromBeacon,
    toBeacon,
    distanceM: bankersRound(raw, 2),
    bearingDeg: bearingSouthBetween(a, b),
  }
}

/** Replace any existing connection from the same beacon, keeping the rest.
 *  A beacon connects to one parent; recording a second for the same beacon
 *  means the surveyor changed their mind, not that both should be drawn. */
export function upsertConnection(list: Connection[], next: Connection): Connection[] {
  const rest = (list ?? []).filter(c => c.fromBeacon !== next.fromBeacon)
  return [...rest, next]
}

export function removeConnection(list: Connection[], fromBeacon: string): Connection[] {
  return (list ?? []).filter(c => c.fromBeacon !== fromBeacon)
}

/** Degrees to the ° ′ ″ the surveyor reads in the sides table. */
export function formatBearingDMS(deg: number): string {
  const total = Math.round(normalizeBearingSouth(deg) * 3600)
  const d = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return `${d} ${String(m).padStart(2, '0')} ${String(s).padStart(2, '0')}`
}

/* ------------------------------------------------------------------------------------------------------------
 * Connecting data, generated.
 *
 * A new subdivision parcel whose side, carried on past its corner, runs to a beacon that already stands on the
 * remaining extent is tied to that beacon: the Surveyor-General needs the distance along the side to the old
 * beacon, lettered where the dashed ray ends. Surveyors had to name each of these by hand; they follow from
 * the coordinates, so they are generated and the surveyor only overrides.
 * ---------------------------------------------------------------------------------------------------------- */

/** How far off a side's line an old beacon may stand and still be taken to lie on it, in metres. */
export const CONNECTION_LINE_TOL_M = 0.10

/** A connection can be marked dismissed: the surveyor cleared one the app had generated, and it stays cleared. */
export interface StoredConnection extends Connection { dismissed?: boolean }

export interface AutoConnectionInput {
  /** The figure's corners, in ring order, by beacon name ('' for a corner with no coordinated beacon). */
  corners: string[]
  /** The beacons of the remaining extent's ring. */
  remainder: string[]
  /** Every corner of every NEW parcel of the subdivision. A remainder corner among them is new, not old, and
   *  is no beacon to connect to: only beacons that stood before the subdivision qualify. */
  newBeacons: Iterable<string>
  points: Map<string, LoPoint>
  tolM?: number
  /**
   * SI 727 s.44(2): found beacons of the parent property or of a previous (approved) subdivision of it, such as
   * a beacon between two surveyed stands that abut the remaining extent. One qualifies only where it stands on a
   * straight run of the parent property's boundary (`parentRuns`) that the corner and the side carried on also
   * lie on: "connecting distances to the beacons ... which are on the line".
   */
  found?: Iterable<string>
  parentRuns?: BoundaryRun[]
  /**
   * The sides of the new stands ("A|B", names sorted), whose lengths their own diagrams give. Along a parent
   * boundary run, a new beacon beyond the corner stops the line only when the stretch to it is one of these;
   * a stretch of the remaining extent (which has no diagram) is passed over to the found beacon beyond.
   */
  standSides?: Set<string>
  /** The remainder is a true remaining extent: tie only to its FOUND beacons (see autoConnections). */
  oldsFoundOnly?: boolean
}

/** The key of a side between two beacons, whichever way round. */
export const sideKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`)

/** A straight run of the parent property's boundary: its two terminals and every beacon along it. */
export interface BoundaryRun { from: LoPoint; to: LoPoint; members: Set<string> }

/** How far off a line a beacon `d` metres from the nearer end may stand and still be taken to be on it. */
const onLineLimit = (d: number, tol: number) => Math.max(tol, alignmentLimits(d).moveLimit)

/**
 * The parent property's boundary, as straight runs: every side of the given rings (the remaining extent, the
 * new stands and any road digitised as a parcel; together they are the land being subdivided) that no other of
 * those rings shares is on the boundary, and consecutive boundary sides on one straight line are one run.
 */
export function parentBoundaryRuns(rings: string[][], points: Map<string, LoPoint>, tolM = CONNECTION_LINE_TOL_M): BoundaryRun[] {
  const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`)
  const count = new Map<string, number>()
  const sides: Array<[string, string]> = []
  for (const r of rings) {
    const names = r.filter(Boolean)
    for (let i = 0; i < names.length; i++) {
      const a = names[i], b = names[(i + 1) % names.length]
      if (a === b || !points.has(a) || !points.has(b)) continue
      const k = key(a, b)
      if (!count.has(k)) sides.push([a, b])
      count.set(k, (count.get(k) ?? 0) + 1)
    }
  }
  const boundary = sides.filter(([a, b]) => count.get(key(a, b)) === 1)
  const next = new Map<string, string[]>()
  const link = (a: string, b: string) => { if (!next.has(a)) next.set(a, []); next.get(a)!.push(b) }
  for (const [a, b] of boundary) { link(a, b); link(b, a) }
  const used = new Set<string>()
  const runs: BoundaryRun[] = []
  const onLine = (A: LoPoint, B: LoPoint, P: LoPoint) => {
    const len = Math.hypot(B.Y - A.Y, B.X - A.X)
    if (!(len > 0)) return false
    const along = ((P.Y - A.Y) * (B.Y - A.Y) + (P.X - A.X) * (B.X - A.X)) / len
    const off = Math.abs((P.Y - A.Y) * (B.X - A.X) - (P.X - A.X) * (B.Y - A.Y)) / len
    return off <= onLineLimit(Math.min(Math.abs(along), Math.abs(len - along)), tolM)
  }
  for (const [a, b] of boundary) {
    if (used.has(key(a, b))) continue
    used.add(key(a, b))
    const chain = [a, b]
    // Grow at both ends while the next boundary side carries the same straight line on.
    for (const end of [1, 0] as const) {
      for (;;) {
        const tip = end === 1 ? chain[chain.length - 1] : chain[0]
        const prev = end === 1 ? chain[chain.length - 2] : chain[1]
        const far = end === 1 ? chain[0] : chain[chain.length - 1]
        const cand = (next.get(tip) ?? []).find(c => c !== prev && !used.has(key(tip, c))
          && onLine(points.get(far)!, points.get(tip)!, points.get(c)!))
        if (!cand) break
        used.add(key(tip, cand))
        if (end === 1) chain.push(cand); else chain.unshift(cand)
      }
    }
    runs.push({ from: points.get(chain[0])!, to: points.get(chain[chain.length - 1])!, members: new Set(chain) })
  }
  return runs
}

/**
 * The connections a figure needs, one per corner at most.
 *
 * For each corner V, each of its two sides is carried on past V; an OLD remainder beacon E qualifies when it
 * stands on that line (within `tolM`), ahead of V, with no new beacon between. The nearest qualifying beacon
 * wins, and where both sides of a corner qualify, the nearer of the two. The distance is rounded to 2 decimal
 * places by banker's rounding, as every other figure on the diagram is, so what is lettered is what is stored.
 */
export function autoConnections(input: AutoConnectionInput): Connection[] {
  const { corners, remainder, points } = input
  const tol = input.tolM ?? CONNECTION_LINE_TOL_M
  const news = new Set([...input.newBeacons].map(String))
  // SI 727 s.44(2): a beacon to connect to is one of the parent property or of a previous subdivision. With a
  // true remaining extent (`oldsFoundOnly`), a remainder corner placed in this survey (status P: Masunungure's
  // RD) is neither, even though no new stand uses it, so only found ones count. An outside figure standing in for
  // the remainder is itself a subdivision of the parent (s.52(4)), so its beacons count as they are.
  const foundSet = new Set([...(input.found ?? [])].map(String))
  const olds = [...new Set(remainder.map(String))].filter(n => !news.has(n) && points.has(n) && (!input.oldsFoundOnly || foundSet.has(n)))
  // s.44(2): found beacons (they stood before the survey, whether or not a new stand now uses one as a corner).
  const runs = input.parentRuns ?? []
  const founds = [...new Set([...(input.found ?? [])].map(String))].filter(n => points.has(n))
  const out: Connection[] = []
  const n = corners.length
  if (n < 3 || (olds.length === 0 && (founds.length === 0 || runs.length === 0))) return out

  /** The run of the parent boundary that holds corner v and runs along `dir`, if any. */
  const runAlong = (v: string, dir: LoPoint): BoundaryRun | undefined => runs.find(r => {
    if (!r.members.has(v)) return false
    const len = Math.hypot(r.to.Y - r.from.Y, r.to.X - r.from.X)
    if (!(len > 0)) return false
    // parallel to the run: sine of the angle between them under 1 in 1000
    return Math.abs(dir.Y * (r.to.X - r.from.X) - dir.X * (r.to.Y - r.from.Y)) / len <= 0.001
  })
  /** Whether a found beacon stands on the run, between its terminals. */
  const onRun = (r: BoundaryRun, E: LoPoint) => {
    const len = Math.hypot(r.to.Y - r.from.Y, r.to.X - r.from.X)
    const along = ((E.Y - r.from.Y) * (r.to.Y - r.from.Y) + (E.X - r.from.X) * (r.to.X - r.from.X)) / len
    if (along < -tol || along > len + tol) return false
    const off = Math.abs((E.Y - r.from.Y) * (r.to.X - r.from.X) - (E.X - r.from.X) * (r.to.Y - r.from.Y)) / len
    return off <= onLineLimit(Math.min(Math.abs(along), Math.abs(len - along)), tol)
  }

  for (let i = 0; i < n; i++) {
    const v = corners[i]
    const V = v ? points.get(v) : undefined
    if (!V) continue
    // The two sides at V, as the directions they run in when carried on past V.
    const rays: Array<LoPoint & { len: number }> = []
    for (const j of [(i + n - 1) % n, (i + 1) % n]) {
      const P = corners[j] ? points.get(corners[j]) : undefined
      if (!P) continue
      const len = Math.hypot(V.Y - P.Y, V.X - P.X)
      if (!(len > 0)) continue
      rays.push({ Y: (V.Y - P.Y) / len, X: (V.X - P.X) / len, len })
    }
    let best: { name: string; along: number } | null = null
    for (const dir of rays) {
      // SI 727 s.44(2), on a straight run of the parent boundary: look at the stretch from V to the next beacon
      // on the run. If it is a side of a new stand, that stand's diagram gives it and no tie is needed (SD3 of
      // Brackenhurst to 87D). If it is not (a stretch of the remaining extent, which has no diagram), V is tied to
      // the nearest found beacon on the run beyond, over any new beacons between (Masunungure: 2B over 3B to A4,
      // and 3B over 2B and 1B to PG6).
      const run = founds.length && input.standSides ? runAlong(v, dir) : undefined
      if (run) {
        let next: { name: string; along: number } | null = null
        let nearestFound: { name: string; along: number } | null = null
        for (const w of run.members) {
          if (w === v) continue
          const W = points.get(w)
          if (!W) continue
          const wa = (W.Y - V.Y) * dir.Y + (W.X - V.X) * dir.X
          if (wa > tol && (!next || wa < next.along)) next = { name: w, along: wa }
        }
        for (const f of founds) {
          if (f === v) continue
          const E = points.get(f)!
          if (!onRun(run, E)) continue
          const along = (E.Y - V.Y) * dir.Y + (E.X - V.X) * dir.X
          if (along > tol && (!nearestFound || along < nearestFound.along)) nearestFound = { name: f, along }
        }
        // the next beacon may be a found one standing on the run but not a corner of any ring
        if (nearestFound && (!next || nearestFound.along < next.along)) next = nearestFound
        if (next && nearestFound && !input.standSides!.has(sideKey(v, next.name))) {
          if (!best || nearestFound.along < best.along) best = nearestFound
        }
      }
      for (const name of olds) {
        const E = points.get(name)!
        const dy = E.Y - V.Y, dx = E.X - V.X
        const along = dy * dir.Y + dx * dir.X
        if (!(along > tol)) continue
        // On the line: within SI 727 para (5)'s limit for a beacon that need not be moved (0,06 + 0,000 5d m, d to
        // the nearer of the two ends), and never less than `tol`. A beacon further off is no connection; the
        // Calculations' "Beacons on line" reports it instead.
        const onLine = Math.max(tol, alignmentLimits(Math.min(along, dir.len)).moveLimit)
        if (Math.abs(dy * dir.X - dx * dir.Y) > onLine) continue
        // a new beacon between V and E means the line runs into the subdivision first, not to the old beacon
        let blocked = false
        for (const w of news) {
          if (w === v) continue
          const W = points.get(w)
          if (!W) continue
          const wy = W.Y - V.Y, wx = W.X - V.X
          const wa = wy * dir.Y + wx * dir.X
          if (wa > tol && wa < along - tol && Math.abs(wy * dir.X - wx * dir.Y) <= tol) { blocked = true; break }
        }
        if (blocked) continue
        if (!best || along < best.along) best = { name, along }
      }
    }
    if (!best) continue
    const conn = makeConnection(v, best.name, points)
    if (conn) out.push(conn)
  }
  return out
}

/**
 * What a figure draws: the generated connections, with the surveyor's own over them. A stored connection from
 * a beacon replaces the generated one from it; a stored dismissal removes it. A stored connection from a beacon
 * the app would not generate stands as it was entered.
 */
/** Proviso (i) to SI 727 s.44(2): the shortest connection to an adopted (unvisited) beacon. */
export const ADOPTED_CONNECTION_MIN_M = 600

/**
 * SI 727 s.44(2) proviso (i): the co-ordinates of a beacon connected to may be adopted from a previously approved
 * survey only if, among other things, the connecting distance is not less than 600 metres. A shorter connection
 * to an adopted beacon (one taken from an earlier survey and not visited) needs that beacon found instead.
 * Returns one message per such connection.
 */
export function adoptedConnectionWarnings(
  connections: Array<{ fromBeacon: string; toBeacon: string }>,
  adopted: Iterable<string>,
  points: Map<string, LoPoint>,
): string[] {
  const set = new Set([...adopted].map(String))
  const out: string[] = []
  const seen = new Set<string>()
  for (const c of connections) {
    const k = `${c.fromBeacon}>${c.toBeacon}`
    const A = points.get(c.fromBeacon), B = points.get(c.toBeacon)
    if (!set.has(c.toBeacon) || seen.has(k) || !A || !B) continue
    seen.add(k)
    const d = distanceBetween(A, B)
    if (d < ADOPTED_CONNECTION_MIN_M) {
      out.push(`SI 727, Section 44(2) proviso (i): the connection ${c.fromBeacon} to ${c.toBeacon} (${d.toFixed(2)} m) is to a beacon adopted from a previous survey; adopted co-ordinates may be used for a connection only when it is at least ${ADOPTED_CONNECTION_MIN_M} m. Find ${c.toBeacon} in the field, or connect to a beacon that was found.`)
    }
  }
  return out
}

export function mergeConnections(auto: Connection[], stored: StoredConnection[]): Connection[] {
  const have = new Set((stored ?? []).map(c => c.fromBeacon))
  const mine = (stored ?? []).filter(c => !c.dismissed)
  return [...mine, ...(auto ?? []).filter(c => !have.has(c.fromBeacon))]
}

/** Clear a connection. One the app generated cannot simply be removed (it would come straight back), so a
 *  dismissal is stored in its place; one the surveyor entered is just removed. */
export function dismissConnection(
  stored: StoredConnection[],
  fromBeacon: string,
  generated: boolean,
): StoredConnection[] {
  const rest = (stored ?? []).filter(c => c.fromBeacon !== fromBeacon)
  return generated
    ? [...rest, { fromBeacon, toBeacon: '', distanceM: 0, bearingDeg: 0, dismissed: true }]
    : rest
}

/* ------------------------------------------------------------------------------------------------------------
 * Connecting data in the Calculations.
 *
 * The Surveyor-General's examiners want the computation behind each connection printed in the calculations, not
 * only the distance lettered on the diagram. One row per connection: both beacons with their coordinates, the
 * differences, and the direction and distance computed from them (the same functions the diagram's figure uses,
 * so the two cannot disagree).
 * ---------------------------------------------------------------------------------------------------------- */

export interface ConnectingDataRow {
  /** The stand whose diagram carries the connection. */
  stand: string
  fromBeacon: string
  toBeacon: string
  fromY: number
  fromX: number
  toY: number
  toX: number
  dY: number
  dX: number
  /** South-oriented direction, as the sides table prints it ("45 12 30"). */
  direction: string
  /** Metres, to 2 dp (banker's rounding) -- the figure lettered on the diagram. */
  distance: number
}

/**
 * A connection's direction as the record prints it: the direction of the straight line of beacons it lies on, if
 * any (app-shared/straightLine.js: SR 237's SLE -> DB lies on DB-97Z with 1345A and REMA, so it prints that
 * line's direction, as the diagram's sides along it do), rounded half-to-even to the nearest 10" for a line under
 * 6000 m and to the nearest second beyond (SI 727, as every other direction of the record). Worked out from the
 * printed co-ordinates (2 dp, banker's): the connection's own ends, or the line's outermost beacons.
 */
export function connectionDirectionDeg(a0: LoPoint, b0: LoPoint, points: Map<string, LoPoint>): number {
  const a = printedPoint(a0), b = printedPoint(b0)
  const own = bearingSouthBetween(a, b)
  const deg = sideBearing(a, b, [...points.values()], own, undefined, printedCoord)
  const res = distanceBetween(a, b) < 6000 ? 10 : 1
  const sec = bankersRound((normalizeBearingSouth(deg) * 3600) / res, 0) * res
  return normalizeBearingSouth(sec / 3600)
}

/** The rows for one stand's connections; a connection whose beacons are not both in `points` is left out. Every
 *  figure is from the printed co-ordinates (2 dp, banker's): the ends, their differences, distance and direction. */
export function connectingDataRows(
  stand: string,
  connections: Connection[],
  points: Map<string, LoPoint>,
): ConnectingDataRow[] {
  const rows: ConnectingDataRow[] = []
  for (const c of connections ?? []) {
    const a0 = points.get(c.fromBeacon)
    const b0 = points.get(c.toBeacon)
    if (!a0 || !b0) continue
    const a = printedPoint(a0), b = printedPoint(b0)
    const distance = distanceBetween(a, b)
    if (!(distance > 0)) continue
    rows.push({
      stand,
      fromBeacon: c.fromBeacon,
      toBeacon: c.toBeacon,
      fromY: a.Y, fromX: a.X, toY: b.Y, toX: b.X,
      dY: bankersRound(b.Y - a.Y, 2), dX: bankersRound(b.X - a.X, 2),
      direction: formatBearingDMS(connectionDirectionDeg(a0, b0, points)),
      distance: bankersRound(distance, 2),
    })
  }
  return rows
}
