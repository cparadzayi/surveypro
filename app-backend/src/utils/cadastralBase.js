/**
 * The local cadastral base (docs/ABUTTING_BASE_LAYER_DESIGN.md §3-§4): pure rules
 * used by routes/cadastralBase.js. No database here.
 */
import { placeCase } from '../../../app-shared/placeCase.js'
import { isNamedLand } from '../../../app-shared/standSubject.js'

export const KINDS = ['stand', 'remainder', 'road', 'state_land', 'servitude', 'other']
export const STATUSES = ['lodged', 'approved', 'superseded']
/** A lodged coordinate list is to 2 dp. */
export const PROJECT_PRECISION_M = 0.005

/**
 * Whether a base parcel may move from one status to another (§4 Lifecycle).
 * `next` is the row as it would be after the change. Returns an error message,
 * or null when the move is allowed. Nothing goes backwards and nothing leaves
 * `superseded`: the base is a record, and history is kept.
 */
export function transitionError(from, to, next = {}) {
  if (!STATUSES.includes(to)) return `status must be one of ${STATUSES.join(', ')}`
  if (from === to) return null
  if (from === 'lodged' && to === 'approved') {
    const sg = String(next.sg_diagram_no ?? '').trim() || String(next.general_plan_no ?? '').trim()
    return sg ? null : 'An approved parcel needs its S.G. diagram number or General Plan number'
  }
  if (from === 'approved' && to === 'superseded') return null
  if (from === 'lodged' && to === 'superseded') return 'A lodged parcel cannot be superseded: approve it first, or delete it if it was added by mistake'
  return `A parcel cannot go from ${from} back to ${to}`
}

/** Fields a PATCH may change, by the row's current status. A superseded row is history. */
export function editableFields(status) {
  if (status === 'superseded') return ['superseded_by']
  return ['kind', 'stand', 'township', 'designation', 'road_name', 'road_width_m', 'status',
    'sg_diagram_no', 'general_plan_no', 'sr_no', 'superseded_by', 'source_ref', 'coord_precision_m']
}

/** Validate one PATCH field's value. Returns [value, error]. */
export function cleanField(name, value) {
  const text = (max) => {
    if (value == null || String(value).trim() === '') return [null, null]
    const s = String(value).trim()
    return s.length > max ? [null, `${name} must be ${max} characters or fewer`] : [s, null]
  }
  switch (name) {
    case 'kind': return KINDS.includes(value) ? [value, null] : [null, `kind must be one of ${KINDS.join(', ')}`]
    case 'status': return STATUSES.includes(value) ? [value, null] : [null, `status must be one of ${STATUSES.join(', ')}`]
    case 'designation': {
      const [v, e] = text(300)
      return e ? [null, e] : v ? [v, null] : [null, 'designation is required']
    }
    case 'road_width_m':
    case 'coord_precision_m': {
      if (value == null || value === '') return name === 'coord_precision_m' ? [null, `${name} is required`] : [null, null]
      const n = Number(value)
      return Number.isFinite(n) && n > 0 && n < 1000 ? [n, null] : [null, `${name} must be a positive number`]
    }
    case 'superseded_by': {
      if (value == null) return [null, null]
      if (!Array.isArray(value) || !value.every((v) => Number.isInteger(v) && v > 0)) return [null, 'superseded_by must be a list of base parcel ids']
      return [[...new Set(value)], null]
    }
    case 'source_ref': return text(500)
    default: return text(100)
  }
}

/**
 * A GeoJSON Polygon / single MultiPolygon as a ring of [y, x] (Lo westing, southing),
 * without the closing point. Stored axis order varies between tables, so the
 * ordinate in the millions is taken as the southing (as featureYX does).
 * Returns null for anything that is not one simple outer ring.
 */
export function ringFromGeoJSON(gj) {
  if (!gj) return null
  let outer
  if (gj.type === 'Polygon') outer = gj.coordinates?.[0]
  else if (gj.type === 'MultiPolygon' && gj.coordinates?.length === 1) outer = gj.coordinates[0][0]
  if (!Array.isArray(outer) || outer.length < 4) return null
  const southingFirst = Math.abs(outer[0][0]) > Math.abs(outer[0][1])
  const ring = outer.map(([a, b]) => (southingFirst ? [b, a] : [a, b]))
  const [f, l] = [ring[0], ring[ring.length - 1]]
  if (f[0] === l[0] && f[1] === l[1]) ring.pop()
  return ring.length >= 3 ? ring : null
}

/** WKT for a [y, x] ring, written as land_parcels writes it (southing first). */
export function ringToWkt(ring) {
  const pts = [...ring, ring[0]].map(([y, x]) => `${x} ${y}`)
  return `POLYGON((${pts.join(', ')}))`
}

/**
 * Beacon names in ring order, read from a parcel's computed residual edges
 * (metadata.residuals.edges[].from {name, y, x}). A vertex no edge starts at,
 * within 2 cm, is null. Returns null when no vertex is named.
 */
export function ringNamesFromEdges(ring, edges) {
  if (!Array.isArray(edges) || !edges.length) return null
  const named = edges.map((e) => e?.from).filter((p) => p && p.name && Number.isFinite(Number(p.y)) && Number.isFinite(Number(p.x)))
  const names = ring.map(([y, x]) => {
    const hit = named.find((p) => Math.abs(Number(p.y) - y) <= 0.02 && Math.abs(Number(p.x) - x) <= 0.02)
    return hit ? String(hit.name) : null
  })
  return names.some(Boolean) ? names : null
}

const isOutsideFigure = (s) => /outside\s*figure/i.test(String(s ?? ''))
const isRemainder = (s) => /^\s*rem(\.|ainder|aining|\b)/i.test(String(s ?? ''))

/** The parent a project's designation names: "Brackenhurst Township of Stand 87 Brackenhurst Township" -> "Stand 87 Brackenhurst Township". */
export function parentOf(projectDesignation) {
  const s = String(projectDesignation ?? '').trim()
  const i = s.toLowerCase().indexOf(' of ')
  return i > 0 ? placeCase(s.slice(i + 4)) : null
}

/**
 * How a project's land parcel enters the base: kind, printed designation and
 * whether the surveyor should look at it. `{ skip }` for an outside figure,
 * which is the area being subdivided, not a parcel on the register.
 */
export function describeProjectParcel(parcel, project) {
  const label = parcel.designation ?? parcel.stand
  if (isOutsideFigure(parcel.stand) || isOutsideFigure(parcel.designation)) {
    return { skip: 'outside figure: the area being subdivided, not a registered parcel' }
  }
  const township = project.township ? placeCase(project.township) : null
  if (isRemainder(label)) {
    // A township laid out on a parent leaves a remainder of that parent ("Brackenhurst Township of Stand 87
    // Brackenhurst Township" -> "Remainder of Stand 87 Brackenhurst Township"). A designation that leads with
    // land that is not a township names the land being cut itself: "Hertfordshire of Fife Scott Block" leaves
    // "Remainder of Hertfordshire of Fife Scott Block", as the remainder's own diagram names it.
    const lead = String(project.designation ?? '').trim().replace(/\s+of\s+.+$/i, '')
    const parent = parentOf(project.designation) && !/\btownship\b/i.test(lead)
      ? placeCase(String(project.designation).trim())
      : parentOf(project.designation)
    return {
      kind: 'remainder', stand: null, township,
      designation: parent ? `Remainder of ${parent}` : `Remainder (${label})`,
      review: parent ? null : 'the parent parcel could not be read from the project designation',
    }
  }
  const stand = String(parcel.stand ?? '').trim() || null
  const own = String(parcel.designation ?? '').trim()
  // A lot is not a stand: "Lot 1" is named by itself, never "Stand Lot 1" (app-shared/standSubject.js). With a
  // township the township's name had happened to hide it; Testvale, land with no township, showed it.
  if (stand && (!own || own === stand) && isNamedLand(stand)) {
    return { kind: 'other', stand, township, designation: stand, review: null }
  }
  if (stand && (!own || own === stand)) {
    return { kind: 'stand', stand, township, designation: township ? `Stand ${stand} ${township}` : `Stand ${stand}`, review: township ? null : 'the project has no township' }
  }
  return { kind: 'other', stand, township, designation: own || `Parcel ${parcel.id}`, review: 'not a numbered stand: check its kind and designation' }
}

/** A base row as app-shared/abutters.js takes it. */
export function toAbuttersBase(row) {
  const ring = Array.isArray(row.ring) ? row.ring : ringFromGeoJSON(row.geojson)
  return {
    id: row.id, kind: row.kind, status: row.status, designation: row.designation,
    stand: row.stand, township: row.township, roadName: row.road_name,
    widthM: row.road_width_m != null ? Number(row.road_width_m) : undefined,
    precisionM: row.coord_precision_m != null ? Number(row.coord_precision_m) : undefined,
    ring: ring.map(([y, x], i) => ({ name: row.ring_names?.[i] ?? undefined, y, x })),
  }
}

// ---------------------------------------------------------------------------
// Data-search and hand-entered parcels (design §4, paths 2 and 3)

/** Zimbabwe's Lo zones and their SRIDs (EPSG 22285 Lo 25 ... 22293 Lo 33). */
export const LO_ZONES = [25, 27, 29, 31, 33]
export const sridForZone = (zone) => (LO_ZONES.includes(Number(zone)) ? 22260 + Number(zone) : null)
export const zoneForSrid = (srid) => (LO_ZONES.includes(Number(srid) - 22260) ? Number(srid) - 22260 : null)
/** Most points a ring may have; a parcel of more corners than this is not a typing job. */
export const MAX_RING_POINTS = 500
/** Two entries of one name are the same beacon when they agree to this (two 2 dp lists may differ by a rounding). */
export const SAME_BEACON_M = 0.02

/** The printed designation when none is typed (§5.4): "Stand 1345 Sebanga Park Township", the road's name, "State Land". */
export function designationFor({ kind, stand, township, road_name: roadName, designation }) {
  const typed = String(designation ?? '').trim()
  if (typed) return typed
  const town = String(township ?? '').trim() ? placeCase(String(township).trim()) : ''
  if (kind === 'road') return String(roadName ?? '').trim() || null
  if (kind === 'state_land') return 'State Land'
  if ((kind === 'stand' || !kind) && String(stand ?? '').trim()) return `Stand ${String(stand).trim()}${town ? ` ${town}` : ''}`
  return null
}

/**
 * The status a new parcel may be entered with. A data search gives approved records, which carry an S.G. diagram
 * or General Plan number; a road reserve or State Land has no diagram, so it may be entered approved without one.
 */
export function createStatusError({ status, kind, sg_diagram_no: sg, general_plan_no: gp }) {
  if (status !== 'lodged' && status !== 'approved') return 'A new parcel is entered as lodged or approved'
  if (status === 'approved' && kind !== 'road' && kind !== 'state_land' && !String(sg ?? '').trim() && !String(gp ?? '').trim()) {
    return 'An approved parcel needs its S.G. diagram number or General Plan number'
  }
  return null
}

const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
function segmentsCross(p, q, r, s) {
  const d1 = cross(r, s, p), d2 = cross(r, s, q), d3 = cross(p, q, r), d4 = cross(p, q, s)
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))
}

/**
 * A typed ring checked and put the way the base stores it: [y, x] (Lo westing, southing; a pair whose first
 * ordinate is in the millions is taken as southing first, as everywhere else in the app), without a closing
 * point. Refuses fewer than three corners, a corner given twice, sides that cross, and no area.
 * Returns { ring, names } or { error }.
 */
export function checkRing(points) {
  if (!Array.isArray(points) || points.length < 3) return { error: 'A parcel needs at least three corners' }
  if (points.length > MAX_RING_POINTS + 1) return { error: `A parcel may have at most ${MAX_RING_POINTS} corners` }
  let pts = points.map((p) => {
    const a = Number(p?.y), b = Number(p?.x)
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null
    return { name: p?.name != null && String(p.name).trim() ? String(p.name).trim() : null, yx: Math.abs(a) > Math.abs(b) ? [b, a] : [a, b] }
  })
  const bad = pts.findIndex((p) => !p)
  if (bad >= 0) return { error: `Corner ${bad + 1} has no usable co-ordinates` }
  const [f, l] = [pts[0], pts[pts.length - 1]]
  if (pts.length > 3 && f.yx[0] === l.yx[0] && f.yx[1] === l.yx[1]) pts = pts.slice(0, -1)
  if (pts.length < 3) return { error: 'A parcel needs at least three corners' }
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      if (Math.hypot(pts[i].yx[0] - pts[j].yx[0], pts[i].yx[1] - pts[j].yx[1]) < 0.001) {
        return { error: `Corners ${i + 1} and ${j + 1} (${pts[i].name ?? '?'}, ${pts[j].name ?? '?'}) are the same point` }
      }
    }
  }
  const ring = pts.map((p) => p.yx)
  const n = ring.length
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue
      if (segmentsCross(ring[i], ring[(i + 1) % n], ring[j], ring[(j + 1) % n])) {
        return { error: `Sides ${i + 1} and ${j + 1} cross: the corners are not in order round the parcel` }
      }
    }
  }
  let area = 0
  for (let i = 0; i < n; i++) area += ring[i][0] * ring[(i + 1) % n][1] - ring[(i + 1) % n][0] * ring[i][1]
  if (Math.abs(area) / 2 < 0.01) return { error: 'The corners enclose no area' }
  const names = pts.map((p) => p.name)
  return { ring, names: names.some(Boolean) ? names : null }
}

/**
 * Fill in the co-ordinates of corners given by name only ("a ring drawn from existing beacons"), from `known`:
 * a Map of name -> [{ y, x, from }]. A name found at two places more than SAME_BEACON_M apart is refused, naming
 * both sources, rather than guessed. Entries that carry their own co-ordinates are kept as they are.
 * Returns { points } or { error }.
 */
export function resolveRingNames(entries, known) {
  const points = []
  for (const [i, e] of (entries ?? []).entries()) {
    const name = e?.name != null ? String(e.name).trim() : ''
    if (e?.y != null && e?.x != null && e.y !== '' && e.x !== '') { points.push({ name: name || null, y: e.y, x: e.x }); continue }
    if (!name) return { error: `Corner ${i + 1} has neither a name nor co-ordinates` }
    const hits = known.get(name.toUpperCase()) ?? []
    if (!hits.length) return { error: `Beacon ${name} is not in the base or the chosen project: give its co-ordinates` }
    const first = hits[0]
    const far = hits.find((h) => Math.hypot(h.y - first.y, h.x - first.x) > SAME_BEACON_M)
    if (far) return { error: `Beacon ${name} is at two places (${first.from}; ${far.from}): give its co-ordinates` }
    points.push({ name, y: first.y, x: first.x })
  }
  return { points }
}

/** Whether two [y, x] rings have the same corners within tol (in any order or direction). */
export function sameRing(a, b, tol = SAME_BEACON_M) {
  if (!a || !b || a.length !== b.length) return false
  return a.every(([y, x]) => b.some(([v, u]) => Math.hypot(y - v, x - u) <= tol))
}
