/**
 * Reading the local cadastral base for derivation and drawing
 * (docs/ABUTTING_BASE_LAYER_DESIGN.md §5, §6, §9 step 3). Every query runs on the
 * caller's own pool (request.db), so it only ever sees that surveyor's schema.
 */
import { deriveAbutters, toSideAnnotations, abuttersAtBeacons, baseSidesOfSheet, baseOffshootsAtBeacons, basePiecesOfSheet, baseDivisionsOnSheet } from '../../../app-shared/abutters.js'
import { ringFromGeoJSON, describeProjectParcel, toAbuttersBase } from '../utils/cadastralBase.js'

/** Base parcels that may abut: everything but superseded (§5.3), rings as [y, x]. */
export async function loadBaseRows(db) {
  const r = await db.query(
    `SELECT id, kind, status, designation, stand, township, road_name, road_width_m, coord_precision_m,
            ring_names, source_kind, source_project, source_parcel, updated_at, ST_AsGeoJSON(geom) AS geojson
       FROM cadastral_base_parcels
      WHERE status <> 'superseded'
      ORDER BY id`)
  return r.rows
    .map((row) => ({ ...row, ring: ringFromGeoJSON(JSON.parse(row.geojson)) }))
    .filter((row) => row.ring)
}

/**
 * The base's outlines as diagram neighbour features, for parcels the request does not
 * already carry: a base row taken from one of `ownParcelIds` is left out, because the
 * project's live geometry for it is in the request (and wins). `properties.stand` is
 * the name the renderer letters beside the outline when no side annotation names it.
 */
export async function baseNeighbourFeatures(db, ownParcelIds = []) {
  const own = new Set(ownParcelIds.map(String))
  const rows = await loadBaseRows(db)
  return rows
    .filter((row) => !(row.source_kind === 'project' && row.source_parcel != null && own.has(String(row.source_parcel))))
    .map((row) => ({
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [[...row.ring, row.ring[0]]] },
      properties: {
        id: `base:${row.id}`,
        stand: row.kind === 'remainder' ? 'Rem.' : (row.stand ?? row.designation),
        designation: row.designation,
        fromBase: true,
        baseKind: row.kind,
      },
    }))
}

/**
 * Abutters of one parcel of a project, derived from the project's other parcels (live)
 * plus the surveyor's base (§5). Each derived annotation carries `source` so an
 * accepted side can later be told apart from a typed one and checked for staleness.
 * Returns null when the project or parcel is not the caller's.
 */
export async function deriveForParcel(db, { projectId, parcelId }) {
  const pr = await db.query('SELECT id, township, designation FROM survey_projects WHERE id = $1', [projectId])
  if (!pr.rows.length) return null
  const project = pr.rows[0]
  const lp = await db.query(
    `SELECT id, stand, designation, ST_AsGeoJSON(geom) AS geojson
       FROM land_parcels WHERE project_id = $1 AND geom IS NOT NULL ORDER BY id`, [projectId])
  const subjectRow = lp.rows.find((r) => r.id === parcelId)
  if (!subjectRow) return null
  const subjectRing = ringFromGeoJSON(JSON.parse(subjectRow.geojson))
  if (!subjectRing) return { error: 'The parcel is not one simple polygon' }

  const sources = []
  const base = []
  for (const p of lp.rows) {
    if (p.id === parcelId) continue
    const ring = ringFromGeoJSON(JSON.parse(p.geojson))
    if (!ring) continue
    const d = describeProjectParcel(p, project)
    const id = `parcel:${p.id}`
    // An outside figure is not a neighbour; deriveAbutters would set it aside as the
    // subject's parent anyway, but it has no place in the list the surveyor reads.
    if (d.skip) continue
    base.push({ id, kind: d.kind, status: 'approved', designation: d.designation, stand: d.stand, township: d.township, ring })
    sources.push({ baseId: id, from: 'project', label: d.stand ?? d.designation, status: 'project', updatedAt: null })
  }
  const own = new Set(lp.rows.map((r) => r.id))
  for (const row of await loadBaseRows(db)) {
    if (row.source_kind === 'project' && own.has(row.source_parcel)) continue // the live parcel is used
    const id = `base:${row.id}`
    base.push({ ...toAbuttersBase(row), id })
    sources.push({ baseId: id, from: 'base', label: row.designation, status: row.status, updatedAt: row.updated_at })
  }

  const derived = deriveAbutters({
    subject: { ring: subjectRing },
    base,
    options: { townshipOfSubject: project.township, includeLodged: true },
  })
  const derivedAt = new Date().toISOString()
  const { annotations, several } = toSideAnnotations(derived)
  const bySide = new Map(derived.sides.map((s) => [s.side, s]))
  for (const ann of annotations) {
    ann.source = { baseId: bySide.get(ann.side).pieces[0].baseId, derivedAt }
  }
  const used = new Set(derived.sides.flatMap((s) => s.pieces.map((p) => p.baseId))
    .concat(derived.corners.flatMap((c) => c.touching.map((t) => t.baseId))))
  return {
    subject: { id: parcelId, stand: subjectRow.stand },
    derivedAt,
    sides: derived.sides,
    corners: derived.corners,
    findings: derived.findings.filter((f) => f.code !== 'encloses-subject' && f.code !== 'within-subject'),
    annotations,
    several,
    base: sources.filter((s) => used.has(s.baseId)),
    baseSize: sources.length,
  }
}

/**
 * The base parcels each beacon of a working plan stands on (design §9 step 4), for land the sheet does not
 * draw. `drawn` are the rings the sheet draws ([y, x] points): those parcels, their parts and their parent
 * are set aside, so a project's own stands (in the base or not) are never named twice. Each parcel is named by
 * its identifier alone ("1694", not "Stand 1694 Sebanga Park Township": the working plan has no room for more).
 * Also, the diagram's way of showing a neighbour: for each of `subjects` (a drawn ring with its beacon names, in
 * its own side order) the side annotations the base proposes, and at each corner of a drawn ring the directions
 * in which the base's boundaries leave it, for the offshoot stubs. The neighbours' outlines are not drawn.
 */
export async function beaconAbuttersFromBase(db, { beacons, drawn = [], subjects = [], township }) {
  const rows = await loadBaseRows(db)
  if (!rows.length) return { abutters: {}, sides: {}, offshoots: {}, pieces: [], divisions: [] }
  const base = rows.map((row) => ({ ...toAbuttersBase(row), id: `base:${row.id}` }))
  const options = { includeLodged: true, townshipOfSubject: township, labels: 'identifier' }
  return {
    abutters: abuttersAtBeacons({ beacons, drawn, base, options }),
    sides: baseSidesOfSheet({ subjects, drawn, base, options }),
    offshoots: baseOffshootsAtBeacons({ beacons, drawn, base, options }),
    // a side several base parcels share: each one's stretch, and the points where they divide
    pieces: basePiecesOfSheet({ subjects, drawn, base, options }),
    divisions: baseDivisionsOnSheet({ beacons, drawn, base, options }),
  }
}
