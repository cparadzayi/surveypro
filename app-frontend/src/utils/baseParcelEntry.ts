/**
 * Entering a parcel into the cadastral base from a data search, or a road / State Land by hand
 * (docs/ABUTTING_BASE_LAYER_DESIGN.md §4, paths 2 and 3). Pure: the Settings page reads the surveyor's text
 * through these and posts the result to POST /cadastral-base, which checks the ring again and stores it.
 */
import { deriveLo, parseLegacyPoints, type CapeUnit, type Frame } from './capeToLo'

export interface Corner { name: string | null; y?: number; x?: number }

const split = (l: string) => (/[,;\t]/.test(l) ? l.split(/[,;\t]/) : l.split(/\s+/)).map(c => c.trim())
const num = (c: string | undefined) => (c == null || c === '' ? NaN : Number(c))

/**
 * Corners in order round the parcel, one per line: "name, Y, X" (Lo, westing then southing, as a co-ordinate
 * list prints them), or a name alone for a beacon the base or the chosen project already holds. A first line
 * that is not a corner (a header) is skipped; blank lines too. Errors name the line.
 */
export function parseCorners(text: string): { corners: Corner[]; error?: string } {
  const lines = String(text ?? '').split(/\r?\n/).map((l, i) => ({ l: l.trim(), row: i + 1 })).filter(({ l }) => l)
  const corners: Corner[] = []
  for (const [i, { l, row }] of lines.entries()) {
    const [name, a, b, ...rest] = split(l)
    if (!name) return { corners, error: `Line ${row}: the corner has no name` }
    if (a == null || a === '') { corners.push({ name }); continue }
    const y = num(a), x = num(b)
    if (!Number.isFinite(y) || !Number.isFinite(x) || rest.some(Boolean)) {
      if (i === 0 && !Number.isFinite(y)) continue // header
      return { corners, error: `Line ${row} (${name}): give the name alone, or the name and two numbers (Y, X)` }
    }
    corners.push({ name, y, x })
  }
  return { corners }
}

/** Corner names in order, separated by spaces, commas or dashes ("A B C D", "A-B-C-D"). */
export function parseRingNames(text: string): string[] {
  return String(text ?? '').split(/[\s,;]+|(?<=\S)-(?=\S)/).map(s => s.trim()).filter(Boolean)
}

export interface CapeEntry {
  corners: Corner[]
  /** The search as received: its points, unit and frame, and the common points used. Kept in original_ring. */
  original: { name: string; a: number; b: number }[]
  /** Largest misfit at a common point after the fit (m). */
  residualMaxM: number
  /** What to record in source_ref: the common points, the fit and its residual. */
  note: string
}

/**
 * A Cape-datum search taken to Lo (lite/cape-to-lo's pipeline): its points in Cape measure, the common points
 * that also have Lo co-ordinates ("name, Y, X", at least two, each also in the search), and the parcel's
 * corners by name in order. Throws with the surveyor's words on anything that cannot be read.
 */
export function capeEntry(args: { pointsText: string; unit: CapeUnit; frame: Frame; commonText: string; ringText: string }): CapeEntry {
  const pts = parseLegacyPoints(args.pointsText)
  if (!pts.length) throw new Error('Enter the search\'s points in Cape measure')
  const common = parseCorners(args.commonText)
  if (common.error) throw new Error(common.error)
  const controls = common.corners.map(c => {
    if (c.y == null || c.x == null) throw new Error(`Common point ${c.name}: give its Lo co-ordinates (Y, X)`)
    const [y, x] = Math.abs(c.y) > Math.abs(c.x) ? [c.x, c.y] : [c.y, c.x]
    return { name: String(c.name), lo: [y, x] as [number, number] }
  })
  if (controls.length < 2) throw new Error('At least two common points with Lo co-ordinates are needed')
  const byName = new Map(pts.map(p => [p.name.toLowerCase(), p.name]))
  for (const c of controls) {
    const n = byName.get(c.name.toLowerCase())
    if (!n) throw new Error(`Common point ${c.name} is not among the search's points`)
    c.name = n
  }
  const ring = parseRingNames(args.ringText)
  if (ring.length < 3) throw new Error('Name the parcel\'s corners in order round it (at least three)')
  const { sim, points } = deriveLo(pts, args.unit, args.frame, controls)
  const lo = new Map(points.map(p => [p.name.toLowerCase(), p]))
  const corners = ring.map(n => {
    const p = lo.get(n.toLowerCase())
    if (!p) throw new Error(`Corner ${n} is not among the search's points`)
    return { name: p.name, y: p.Y, x: p.X }
  })
  const residualMaxM = Math.max(0, ...sim.residuals.map(r => Math.hypot(r.dY, r.dX)))
  const used = new Set(ring.map(n => n.toLowerCase()))
  const note = `Cape (${args.unit}, ${args.frame} frame) to Lo through ${controls.map(c => c.name).join(', ')}; `
    + `scale ${sim.scale.toFixed(6)}, largest residual ${residualMaxM.toFixed(3)} m`
  return {
    corners,
    original: pts.filter(p => used.has(p.name.toLowerCase()) || controls.some(c => c.name === p.name)),
    residualMaxM,
    note,
  }
}

/**
 * The precision to record for a parcel (it sets the matching tolerance, §5.2): 0,005 m for a Lo coordinate list
 * to 2 dp; for a conversion, the largest residual at the common points, to the centimetre above, never less.
 */
export function entryPrecision(residualMaxM?: number): number {
  if (residualMaxM == null || !(residualMaxM > 0.005)) return 0.005
  return Math.ceil(residualMaxM * 100) / 100
}

/** Area (m²) and perimeter (m) of the corners that have co-ordinates, for the preview; null under three. */
export function ringSummary(corners: Corner[]): { areaM2: number; perimeterM: number; count: number } | null {
  const p = corners.filter(c => c.y != null && c.x != null) as Required<Corner>[]
  if (p.length < 3) return null
  let a = 0, per = 0
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length]
    a += p[i].y * q.x - q.y * p[i].x
    per += Math.hypot(q.y - p[i].y, q.x - p[i].x)
  }
  return { areaM2: Math.abs(a) / 2, perimeterM: per, count: p.length }
}
