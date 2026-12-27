/**
 * A data search taken into the cadastral base in one go (Settings > Cadastral base > Data search).
 *
 * The surveyor gives the search's co-ordinate list once (as transcribed from the S.G. copy: Cape feet, roods,
 * English feet or metres) and the field data of the survey that found its beacons (a project's co-ordinate list
 * or a field-book CSV). Everything after that is worked out here:
 *
 *  1. the beacons the two share, by name, using only beacons the survey FOUND (a beacon placed in this survey
 *     is not evidence of where the old one stood, even under the same name);
 *  2. the comparison of those beacons by SI 727 Second Schedule para 7(5) (`compareCoordinates67`, the rule the
 *     Beacon Comparison applies): a beacon whose distances to the others do not agree is set aside;
 *  3. the fit of the search onto the survey through the beacons kept (swing, scale and shift, `deriveLo`), and
 *     every point of the search in Lo;
 *  4. each parcel named by its corners, with its sides from the search and from the transformed co-ordinates,
 *     and the body POST /cadastral-base takes.
 *
 * Pure: the screen reads files and posts; nothing here touches the network.
 */
import { capeToLocal, deriveLo, parseLegacyPoints, swingSeconds, type CapeUnit, type Frame, type Pt } from './capeToLo'
import { entryPrecision } from './baseParcelEntry'
import { compareCoordinates67 } from '../../../app-shared/coordinateComparison67'
import type { BaseKind, NewBaseParcel } from '@/services/cadastralBase'

export { parseLegacyPoints as parseSearchPoints }

export interface FieldPoint { name: string; y: number; x: number; status?: string | null }

const cells = (l: string) => (/[,;\t]/.test(l) ? l.split(/[,;\t]/) : l.split(/\s+/)).map(c => c.trim())

/**
 * A field-book or co-ordinate-list CSV: name, Y, X, then optionally the status (F, P, F/WS ...) and anything else.
 * A header line is skipped; so are blank lines and lines without two numbers after the name.
 */
export function parseFieldCsv(text: string): FieldPoint[] {
  const out: FieldPoint[] = []
  const lines = String(text ?? '').split(/\r?\n/).map(l => l.trim()).filter(Boolean)
  let statusCol = 3
  lines.forEach((l, i) => {
    const c = cells(l)
    if (i === 0 && !Number.isFinite(Number(c[1]))) {
      const s = c.findIndex(h => /^status$/i.test(h))
      if (s >= 0) statusCol = s
      return
    }
    const y = Number(c[1]), x = Number(c[2])
    if (!c[0] || c[1] === '' || c[2] === '' || !Number.isFinite(y) || !Number.isFinite(x)) return
    out.push({ name: c[0], y, x, status: c[statusCol] || null })
  })
  return out
}

/** Found in the survey: status F, F/..., FOUND. No status given (a plain co-ordinate list): taken as found. */
export const isFoundStatus = (s?: string | null) => s == null || s === '' || /^\s*f(ound)?\b|^\s*f\//i.test(String(s))

export interface CommonPoint {
  name: string
  /** this survey's co-ordinates (Lo) */
  field: [number, number]
  /** used in the fit; otherwise why not */
  used: boolean
  reason?: 'para-7-5' | 'placed'
  /** misfit after the fit (m), for the beacons used */
  residual?: number
}

export interface SearchTransform {
  common: CommonPoint[]
  /** found beacons set aside by para 7(5) */
  setAside: string[]
  /** lines over para 7(5) that the lines alone cannot attribute to one end */
  unresolved: { from: string; to: string }[]
  /**
   * The search's points on the survey. At a beacon the search shares with the survey the survey's own co-ordinates
   * are taken (`fromSurvey`): the mark on the ground is the corner, and a neighbour whose corner sat a fit's misfit
   * off it would not be seen to share the survey's sides. Not at one the survey's own Beacon Comparison set aside
   * (`surveySetAside`): that mark does not stand where the earlier surveys put it, so the search's figure stands.
   * Without the survey's comparison, the fit's verdict is taken instead (the beacons it used and those placed).
   */
  points: { name: string; y: number; x: number; common: boolean; fromSurvey?: boolean }[]
  scale: number
  swingSec: number
  residualMaxM: number
  note: string
}

/**
 * The search on the survey. Throws, in the surveyor's words, when fewer than two found beacons are shared or the
 * shared ones cannot be fitted.
 */
export function transformSearch(args: { points: Pt[]; unit: CapeUnit; frame: Frame; field: FieldPoint[]; cls?: 'A' | 'B' | 'C'; surveySetAside?: string[] | null }): SearchTransform {
  const { points, unit, frame } = args
  const cls = args.cls ?? 'B'
  if (points.length < 3) throw new Error('The search needs at least three points')
  const field = new Map<string, FieldPoint>()
  for (const f of args.field) if (!field.has(f.name.trim().toLowerCase())) field.set(f.name.trim().toLowerCase(), f)
  const local = new Map(capeToLocal(points, unit, frame).map(l => [l.name, l]))

  const common: CommonPoint[] = []
  for (const p of points) {
    const f = field.get(p.name.trim().toLowerCase())
    if (!f) continue
    common.push({ name: p.name, field: [f.y, f.x], used: isFoundStatus(f.status), ...(isFoundStatus(f.status) ? {} : { reason: 'placed' as const }) })
  }
  const found = common.filter(c => c.used)
  if (found.length < 2) {
    throw new Error(common.length
      ? `Only ${found.length} of the ${common.length} beacons the search shares with the survey were found in it (the others were placed): at least two found beacons are needed`
      : 'No beacon of the search is in the field data: the names must match (A1 and A1)')
  }

  // Para 7(5) between the found beacons: the search's figures (in metres) against the survey's.
  const cmp = compareCoordinates67(found.map(c => {
    const l = local.get(c.name)!
    return { name: c.name, yH: l.Y, xH: l.X, yS: c.field[0], xS: c.field[1] }
  }), cls)
  const setAside: string[] = [...(cmp.setAside ?? [])]
  for (const c of common) if (setAside.includes(c.name)) { c.used = false; c.reason = 'para-7-5' }
  const kept = common.filter(c => c.used)
  if (kept.length < 2) throw new Error('Fewer than two found beacons agree with the search within para 7(5): the search cannot be placed on the survey')

  const { sim, points: lo } = deriveLo(points, unit, frame, kept.map(c => ({ name: c.name, lo: c.field })))
  const res = new Map(sim.residuals.map(r => [r.name, Math.hypot(r.dY, r.dX)]))
  for (const c of kept) c.residual = res.get(c.name)
  const residualMaxM = Math.max(0, ...res.values())
  const swingSec = swingSeconds(sim)
  const rejected = args.surveySetAside ? new Set(args.surveySetAside.map(n => n.trim().toLowerCase())) : null
  const snapped = rejected ? common.filter(c => !rejected.has(c.name.toLowerCase())) : common.filter(c => c.used || c.reason === 'placed')
  const keptOff = rejected ? common.filter(c => rejected.has(c.name.toLowerCase())).map(c => c.name) : []
  const atSurvey = new Map(snapped.map(c => [c.name, c.field]))
  const note = `${unitName(unit)} to Lo through ${kept.map(c => c.name).join(', ')}`
    + (setAside.length ? ` (${setAside.join(', ')} set aside by para 7(5))` : '')
    + `; scale ${sim.scale.toFixed(6)}, largest residual ${residualMaxM.toFixed(3)} m`
    + `; at ${snapped.map(c => c.name).join(', ')} the survey's co-ordinates`
    + (keptOff.length ? ` (not at ${keptOff.join(', ')}, set aside by the survey's Beacon Comparison)` : '')
  return {
    common, setAside, unresolved: cmp.unresolved ?? [],
    points: lo.map(p => {
      const f = atSurvey.get(p.name)
      return f ? { name: p.name, y: f[0], x: f[1], common: p.isControl, fromSurvey: true } : { name: p.name, y: p.Y, x: p.X, common: p.isControl }
    }),
    scale: sim.scale, swingSec, residualMaxM, note,
  }
}

const unitName = (u: CapeUnit) => ({ foot: 'Cape feet', rood: 'Cape roods', englishFoot: 'English feet', metre: 'metres' }[u])
const unitMetres = (u: CapeUnit) => ({ foot: 0.314855575, rood: 3.7782669, englishFoot: 0.304799472, metre: 1 }[u])

export interface ParcelDef { designation: string; kind: BaseKind; stand?: string; ring: string[]; line: number }

/**
 * The parcels, one per line: the designation as the search prints it, a colon, and its corners in order round it.
 *   Subdivision E of Lot 4 of The Umsungwe Block: A7 A21 A22 A5 A4
 * A designation starting "Road" is a road reserve, "Remainder"/"Rem." a remainder; any other is named on plans by
 * the words before " of " (Subdivision E).
 */
export function parseParcelLines(text: string): { defs: ParcelDef[]; error?: string } {
  const defs: ParcelDef[] = []
  const lines = String(text ?? '').split(/\r?\n/)
  for (const [i, raw] of lines.entries()) {
    const l = raw.trim()
    if (!l) continue
    const at = l.lastIndexOf(':')
    if (at <= 0) return { defs, error: `Line ${i + 1}: write the designation, a colon, then the corners (Subdivision E: A7 A21 A22 A5 A4)` }
    const designation = l.slice(0, at).trim()
    const ring = l.slice(at + 1).split(/[\s,;]+|(?<=\S)-(?=\S)/).map(s => s.trim()).filter(Boolean)
    if (ring.length < 3) return { defs, error: `Line ${i + 1} (${designation}): a parcel needs at least three corners` }
    if (new Set(ring.map(r => r.toLowerCase())).size !== ring.length) return { defs, error: `Line ${i + 1} (${designation}): a corner is named twice` }
    const kind: BaseKind = /^road\b/i.test(designation) ? 'road' : /^rem(\.|ainder)/i.test(designation) ? 'remainder' : 'stand'
    const stand = kind === 'stand' ? designation.split(/\s+of\s+/i)[0].trim() : undefined
    defs.push({ designation, kind, ...(stand ? { stand } : {}), ring, line: i + 1 })
  }
  return { defs }
}

export interface SearchParcel {
  def: ParcelDef
  corners: { name: string; y: number; x: number }[]
  /** corner names not among the search's points */
  missing: string[]
  areaM2: number
  /** each side as the search gives it (in its own unit) and as transformed (m) */
  sides: { from: string; to: string; search: number; lo: number }[]
}

/** One parcel on the survey, with what is needed to check it against the plan before it is saved. */
export function searchParcel(t: SearchTransform, def: ParcelDef, points: Pt[], unit: CapeUnit): SearchParcel {
  const lo = new Map(t.points.map(p => [p.name.toLowerCase(), p]))
  const orig = new Map(points.map(p => [p.name.toLowerCase(), p]))
  const missing = def.ring.filter(n => !lo.has(n.toLowerCase()))
  const corners = def.ring.filter(n => lo.has(n.toLowerCase())).map(n => { const p = lo.get(n.toLowerCase())!; return { name: p.name, y: p.y, x: p.x } })
  let a = 0
  const sides: SearchParcel['sides'] = []
  for (let i = 0; i < corners.length; i++) {
    const p = corners[i], q = corners[(i + 1) % corners.length]
    a += p.y * q.x - q.y * p.x
    const op = orig.get(p.name.toLowerCase())!, oq = orig.get(q.name.toLowerCase())!
    sides.push({ from: p.name, to: q.name, search: Math.hypot(oq.a - op.a, oq.b - op.b), lo: Math.hypot(q.y - p.y, q.x - p.x) })
  }
  void unit
  return { def, corners, missing, areaM2: Math.abs(a) / 2, sides }
}

/** The area as the search would state it, in square metres from its own unit (for comparison with its diagram). */
export const searchAreaM2 = (sp: SearchParcel, points: Pt[], unit: CapeUnit) => {
  const orig = new Map(points.map(p => [p.name.toLowerCase(), p]))
  const c = sp.corners.map(k => orig.get(k.name.toLowerCase())!)
  let a = 0
  for (let i = 0; i < c.length; i++) { const p = c[i], q = c[(i + 1) % c.length]; a += p.a * q.b - q.a * p.b }
  return (Math.abs(a) / 2) * unitMetres(unit) ** 2
}

export interface SearchMeta {
  reference: string
  sgNo?: string
  gpNo?: string
  srNo?: string
  loZone: number
  unit: CapeUnit
  frame: Frame
}

/** The body POST /cadastral-base takes for one parcel of the search. Approved when the plan's number is given. */
export function searchParcelBody(t: SearchTransform, sp: SearchParcel, points: Pt[], meta: SearchMeta): NewBaseParcel {
  const used = new Set([...sp.corners.map(c => c.name.toLowerCase()), ...t.common.filter(c => c.used).map(c => c.name.toLowerCase())])
  const sgNo = meta.sgNo?.trim(), gpNo = meta.gpNo?.trim(), srNo = meta.srNo?.trim()
  return {
    source_kind: 'data_search',
    kind: sp.def.kind,
    ...(sp.def.kind === 'road' ? { road_name: sp.def.designation } : { designation: sp.def.designation, ...(sp.def.stand ? { stand: sp.def.stand } : {}) }),
    status: sgNo || gpNo ? 'approved' : 'lodged',
    ...(sgNo ? { sg_diagram_no: sgNo } : {}),
    ...(gpNo ? { general_plan_no: gpNo } : {}),
    ...(srNo ? { sr_no: srNo } : {}),
    source_ref: [meta.reference.trim(), t.note].filter(Boolean).join('; ').slice(0, 500),
    source_datum: `${unitName(meta.unit)} (${meta.frame === 'lo' ? 'Lo-signed' : 'as drawn'}) -> Lo${meta.loZone}`,
    original_ring: points.filter(p => used.has(p.name.toLowerCase())),
    coord_precision_m: entryPrecision(t.residualMaxM),
    lo_zone: meta.loZone,
    ring: sp.corners.map(c => ({ name: c.name, y: Number(c.y.toFixed(3)), x: Number(c.x.toFixed(3)) })),
  }
}

/** A reference as a file name: no folder separators or characters Windows refuses, at most 80 characters. */
export function safeFileName(text: string): string {
  return String(text ?? '').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 80).replace(/[-. ]+$/, '') || 'search'
}
