/**
 * The local cadastral base (docs/ABUTTING_BASE_LAYER_DESIGN.md §3-§4): pure rules
 * used by routes/cadastralBase.js. No database here.
 */
import { placeCase } from '../../../app-shared/placeCase.js'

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
    const parent = parentOf(project.designation)
    return {
      kind: 'remainder', stand: null, township,
      designation: parent ? `Remainder of ${parent}` : `Remainder (${label})`,
      review: parent ? null : 'the parent parcel could not be read from the project designation',
    }
  }
  const stand = String(parcel.stand ?? '').trim() || null
  const own = String(parcel.designation ?? '').trim()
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
