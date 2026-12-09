/**
 * Derive the diagram figure geometry for the subject parcel: lettered vertices
 * (A, B, C… in ring order) and lettered sides (AB, BC…) with distance + a
 * SOUTH-ORIENTED bearing (0°=South, clockwise S→W→N→E) — the SG/Cape cadastral
 * convention shared with the General Plan (see zim-geo.js).
 *
 * Coordinates are normalized to canonical [Y=Westing, X=Southing]; the DB may
 * deliver the ring in [Southing, Westing] order (Southing ≈ 2.14M, Westing ≈
 * tens of thousands), so we run each point through normalizeCapeLoYX first.
 *
 * They are then rounded to the lodged precision (two decimals, banker's) BEFORE
 * any side distance or direction is derived — the same step the Area &
 * Consistency computation performs in area-computation.js. The published
 * co-ordinates are the record: an examiner recomputes sides and directions from
 * them, so both documents must read the same figures. Deriving the diagram from
 * the surveyor's working precision instead put a second set of numbers under
 * the one record (STAND 404, Brackenhurst Township was lodged 4046 m² /
 * 4047 m² with three of five directions 10" apart). Rounding here, once, keeps
 * the diagram in lock-step with the consistency data.
 */
import { normalizeCapeLoYX } from '../pdfkitGeoPDF/geometry.js'
import { bearingSouthBetween, bankersRound } from '../../utils/zim-geo.js'
import { LODGED_COORDINATE_DECIMALS } from '../../utils/area-computation.js'
import { sideBearing } from '../../../../app-shared/straightLine.js'

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

export function letterAt(i) {
  // A..Z then AA, AB… (parcels rarely exceed 26 vertices, but be safe)
  if (i < 26) return LETTERS[i]
  return LETTERS[Math.floor(i / 26) - 1] + LETTERS[i % 26]
}

/**
 * `linePoints` ({ y, x }, every beacon at its stored precision): a side on a straight line of beacons takes the
 * whole line's direction (app-shared/straightLine.js), as the Area & Consistency sheets do.
 */
export function deriveSubjectGeometry(subjectFeature, { linePoints = null } = {}) {
  const ring = subjectFeature?.geometry?.coordinates?.[0] ?? []
  // Normalize each point to canonical [Y=Westing, X=Southing] and round to the
  // lodged precision (two decimals, banker's) before deriving anything. Mirror
  // of area-computation.js: the printed co-ordinates are the record, so the
  // sides and directions must start from them.
  const norm = ring.map((p) => {
    const [y, x] = normalizeCapeLoYX(p[0], p[1])
    return [
      bankersRound(Number(y) || 0, LODGED_COORDINATE_DECIMALS),
      bankersRound(Number(x) || 0, LODGED_COORDINATE_DECIMALS),
    ]
  })
  // Drop the closing duplicate if present.
  const pts = norm.length > 1 &&
    norm[0][0] === norm[norm.length - 1][0] &&
    norm[0][1] === norm[norm.length - 1][1]
      ? norm.slice(0, -1)
      : norm.slice()

  const vertices = pts.map(([y, x], i) => ({ letter: letterAt(i), y, x }))

  const sides = []
  for (let i = 0; i < vertices.length; i++) {
    const a = vertices[i]
    const b = vertices[(i + 1) % vertices.length]
    const dy = b.y - a.y
    const dx = b.x - a.x
    sides.push({
      side: `${a.letter}${b.letter}`,
      from: a.letter,
      to: b.letter,
      distance: Math.hypot(dy, dx),
      // South-oriented bearing (0=South, clockwise) — matches zim-geo/General Plan.
      bearingDeg: linePoints
        ? sideBearing(a, b, linePoints, bearingSouthBetween({ y1: a.y, x1: a.x }, { y2: b.y, x2: b.x }),
          undefined, (v) => bankersRound(v, LODGED_COORDINATE_DECIMALS))
        : bearingSouthBetween({ y1: a.y, x1: a.x }, { y2: b.y, x2: b.x }),
    })
  }

  const area = Number(subjectFeature?.properties?.area_m2) || 0
  // The diagram statement names the SELECTED parcel, not the whole survey — carry
  // the subject parcel's own designation (fall back to its stand number).
  const designation = subjectFeature?.properties?.designation
    ?? subjectFeature?.properties?.stand
    ?? null
  const stand = subjectFeature?.properties?.stand ?? null
  return { vertices, sides, area, designation, stand }
}
