import { authenticateWithSchema, requireSchema } from '../utils/schemaAuth.js'
import { isRowId } from '../utils/requestChecks.js'
import {
  PROJECT_PRECISION_M, transitionError, editableFields, cleanField,
  ringFromGeoJSON, ringToWkt, ringNamesFromEdges, describeProjectParcel,
} from '../utils/cadastralBase.js'
import { deriveForParcel, beaconAbuttersFromBase } from '../services/cadastralBaseQueries.js'

/**
 * The local cadastral base (docs/ABUTTING_BASE_LAYER_DESIGN.md §3-§4): parcels
 * already on the ground from which a new survey's abutting properties are
 * derived. Per surveyor: every query runs on request.db, the caller's own
 * schema, and requireSchema refuses a caller without one.
 *
 * A parcel taken from a project is a SNAPSHOT (status lodged): re-importing the
 * project does not move it; "refresh" re-reads it while it is still lodged.
 * Lifecycle: lodged -> approved (with its S.G. number) -> superseded. Nothing
 * goes backwards, and only a lodged parcel (added by mistake) may be deleted.
 */
const COLUMNS = `id, kind, stand, township, designation, road_name, road_width_m, status,
  sg_diagram_no, general_plan_no, sr_no, superseded_by, source_kind, source_project,
  source_parcel, source_ref, source_datum, ring_names, coord_precision_m,
  ST_AsGeoJSON(geom) AS geojson, created_at, updated_at`

function present(row) {
  const { geojson, ...rest } = row
  return {
    ...rest,
    road_width_m: row.road_width_m != null ? Number(row.road_width_m) : null,
    coord_precision_m: row.coord_precision_m != null ? Number(row.coord_precision_m) : null,
    ring: ringFromGeoJSON(typeof geojson === 'string' ? JSON.parse(geojson) : geojson),
  }
}

export default async function cadastralBaseRoutes(app) {
  const guard = { preHandler: [app.authenticate, authenticateWithSchema, requireSchema] }

  app.get('/cadastral-base', guard, async (request, reply) => {
    const { status, kind, project_id: projectId } = request.query || {}
    const where = []
    const params = []
    if (status) { params.push(String(status)); where.push(`status = $${params.length}`) }
    if (kind) { params.push(String(kind)); where.push(`kind = $${params.length}`) }
    if (projectId != null) {
      if (!isRowId(projectId)) return reply.code(400).send({ ok: false, error: 'project_id must be a row id' })
      params.push(Number(projectId)); where.push(`source_project = $${params.length}`)
    }
    const r = await request.db.query(
      `SELECT ${COLUMNS} FROM cadastral_base_parcels ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY township NULLS LAST, kind, stand NULLS LAST, id`,
      params)
    return { ok: true, data: r.rows.map(present) }
  })

  // What the base says abuts each side and corner of one of a project's parcels
  // (§5). A proposal only: nothing is saved here; the Boundaries screen shows it
  // beside the current tags and the surveyor accepts or changes each side (§6).
  app.get('/cadastral-base/derive', guard, async (request, reply) => {
    const { project_id: projectId, parcel_id: parcelId } = request.query || {}
    if (!isRowId(projectId) || !isRowId(parcelId)) {
      return reply.code(400).send({ ok: false, error: 'project_id and parcel_id are required' })
    }
    const result = await deriveForParcel(request.db, { projectId: Number(projectId), parcelId: Number(parcelId) })
    if (!result) return reply.code(404).send({ ok: false, error: 'No such parcel in this project' })
    if (result.error) return reply.code(409).send({ ok: false, error: result.error })
    return { ok: true, ...result }
  })

  // The base parcels each beacon of a working plan stands on, for land the sheet does not draw (§9 step 4).
  // The caller sends the sheet's beacons and the rings it draws; nothing is saved.
  app.post('/cadastral-base/beacon-abutters', guard, async (request, reply) => {
    const body = request.body || {}
    const pt = (p) => Array.isArray(p) && p.length >= 2 && Number.isFinite(Number(p[0])) && Number.isFinite(Number(p[1]))
    const beacons = Array.isArray(body.beacons) ? body.beacons : null
    const drawn = body.drawn == null ? [] : body.drawn
    if (!beacons || beacons.length > 20000
        || !beacons.every((b) => b && typeof b.name === 'string' && b.name.trim() && Number.isFinite(Number(b.y)) && Number.isFinite(Number(b.x)))) {
      return reply.code(400).send({ ok: false, error: 'beacons must be a list of { name, y, x }' })
    }
    if (!Array.isArray(drawn) || drawn.length > 5000 || !drawn.every((r) => Array.isArray(r) && r.every(pt))) {
      return reply.code(400).send({ ok: false, error: 'drawn must be a list of rings of [y, x]' })
    }
    const township = typeof body.township === 'string' ? body.township : undefined
    const data = await beaconAbuttersFromBase(request.db, {
      beacons: beacons.map((b) => ({ name: b.name, y: Number(b.y), x: Number(b.x) })),
      drawn: drawn.map((r) => r.map(([y, x]) => [Number(y), Number(x)])),
      township,
    })
    return { ok: true, data }
  })

  app.get('/cadastral-base/:id', guard, async (request, reply) => {
    if (!isRowId(request.params.id)) return reply.code(400).send({ ok: false, error: 'id must be a row id' })
    const r = await request.db.query(`SELECT ${COLUMNS} FROM cadastral_base_parcels WHERE id = $1`, [Number(request.params.id)])
    if (!r.rows.length) return reply.code(404).send({ ok: false, error: 'Not in the base' })
    return { ok: true, data: present(r.rows[0]) }
  })

  // "Add to base": snapshot a project's parcels (all, or the ones named).
  app.post('/cadastral-base/from-project', guard, async (request, reply) => {
    const body = request.body || {}
    if (!isRowId(body.project_id)) return reply.code(400).send({ ok: false, error: 'A valid project_id is required' })
    const projectId = Number(body.project_id)
    let parcelIds = null
    if (body.parcel_ids != null) {
      if (!Array.isArray(body.parcel_ids) || !body.parcel_ids.length || !body.parcel_ids.every(isRowId)) {
        return reply.code(400).send({ ok: false, error: 'parcel_ids must be a list of parcel ids' })
      }
      parcelIds = body.parcel_ids.map(Number)
    }
    const db = request.db
    const pr = await db.query('SELECT id, township, designation, sr_no FROM survey_projects WHERE id = $1', [projectId])
    if (!pr.rows.length) return reply.code(404).send({ ok: false, error: 'Project not found' })
    const project = pr.rows[0]

    const lp = await db.query(
      `SELECT id, stand, designation, metadata->'residuals'->'edges' AS edges,
              ST_AsGeoJSON(geom) AS geojson, ST_SRID(geom) AS srid
         FROM land_parcels
        WHERE project_id = $1 AND geom IS NOT NULL ${parcelIds ? 'AND id = ANY($2::int[])' : ''}
        ORDER BY id`,
      parcelIds ? [projectId, parcelIds] : [projectId])
    const skipped = []
    if (parcelIds) {
      const found = new Set(lp.rows.map((r) => r.id))
      for (const id of parcelIds) if (!found.has(id)) skipped.push({ parcel_id: id, reason: 'not a parcel of this project, or it has no geometry' })
    }
    const existing = await db.query(
      `SELECT id, source_parcel FROM cadastral_base_parcels WHERE source_kind = 'project' AND source_parcel = ANY($1::int[])`,
      [lp.rows.map((r) => r.id)])
    const inBase = new Map(existing.rows.map((r) => [r.source_parcel, r.id]))

    const rows = []
    const review = []
    for (const p of lp.rows) {
      const label = p.stand || p.designation || `parcel ${p.id}`
      if (inBase.has(p.id)) { skipped.push({ parcel_id: p.id, label, reason: 'already in the base', base_id: inBase.get(p.id) }); continue }
      const d = describeProjectParcel(p, project)
      if (d.skip) { skipped.push({ parcel_id: p.id, label, reason: d.skip }); continue }
      const ring = ringFromGeoJSON(JSON.parse(p.geojson))
      if (!ring) { skipped.push({ parcel_id: p.id, label, reason: 'its geometry is not one simple polygon' }); continue }
      const edges = typeof p.edges === 'string' ? JSON.parse(p.edges) : p.edges
      rows.push({ p, d, ring, names: ringNamesFromEdges(ring, edges) })
      if (d.review) review.push({ parcel_id: p.id, label, note: d.review })
    }
    if (!rows.length) return { ok: true, added: [], skipped, review }

    const values = []
    const params = []
    const userId = request.user?.sub ?? request.user?.id ?? null
    for (const { p, d, ring, names } of rows) {
      const base = params.length
      params.push(d.kind, d.stand, d.township, d.designation, project.sr_no ?? null, projectId, p.id,
        names, ringToWkt(ring), Number(p.srid) || 0, PROJECT_PRECISION_M, userId)
      const $ = (i) => `$${base + i}`
      values.push(`(${$(1)}, ${$(2)}, ${$(3)}, ${$(4)}, 'lodged', ${$(5)}, 'project', ${$(6)}, ${$(7)}, ${$(8)}::text[],
        ST_SetSRID(ST_GeomFromText(${$(9)}), ${$(10)}::int), ${$(11)}, ${$(12)})`)
    }
    const ins = await db.query(
      `INSERT INTO cadastral_base_parcels
         (kind, stand, township, designation, status, sr_no, source_kind, source_project, source_parcel,
          ring_names, geom, coord_precision_m, created_by)
       VALUES ${values.join(',\n')}
       ON CONFLICT (source_parcel) WHERE source_kind = 'project' AND source_parcel IS NOT NULL DO NOTHING
       RETURNING ${COLUMNS}`,
      params)
    const added = ins.rows.map(present)
    const addedParcels = new Set(added.map((r) => r.source_parcel))
    for (const { p } of rows) {
      if (!addedParcels.has(p.id)) skipped.push({ parcel_id: p.id, label: p.stand || p.designation, reason: 'already in the base' })
    }
    return { ok: true, added, skipped, review }
  })

  // Re-read a lodged snapshot from its project parcel (after a re-import moved it).
  app.post('/cadastral-base/:id/refresh', guard, async (request, reply) => {
    if (!isRowId(request.params.id)) return reply.code(400).send({ ok: false, error: 'id must be a row id' })
    const db = request.db
    const cur = await db.query('SELECT id, status, source_kind, source_parcel FROM cadastral_base_parcels WHERE id = $1', [Number(request.params.id)])
    if (!cur.rows.length) return reply.code(404).send({ ok: false, error: 'Not in the base' })
    const row = cur.rows[0]
    if (row.source_kind !== 'project' || row.source_parcel == null) return reply.code(409).send({ ok: false, error: 'Only a parcel taken from a project can be refreshed' })
    if (row.status !== 'lodged') return reply.code(409).send({ ok: false, error: `A ${row.status} parcel is a record and is not refreshed from the project` })
    const lp = await db.query(
      `SELECT id, metadata->'residuals'->'edges' AS edges, ST_AsGeoJSON(geom) AS geojson, ST_SRID(geom) AS srid
         FROM land_parcels WHERE id = $1 AND geom IS NOT NULL`, [row.source_parcel])
    if (!lp.rows.length) return reply.code(409).send({ ok: false, error: 'The project parcel it was taken from no longer exists' })
    const ring = ringFromGeoJSON(JSON.parse(lp.rows[0].geojson))
    if (!ring) return reply.code(409).send({ ok: false, error: 'The project parcel is not one simple polygon' })
    const edges = typeof lp.rows[0].edges === 'string' ? JSON.parse(lp.rows[0].edges) : lp.rows[0].edges
    const r = await db.query(
      `UPDATE cadastral_base_parcels
          SET geom = ST_SetSRID(ST_GeomFromText($2), $3::int), ring_names = $4::text[], updated_at = CURRENT_TIMESTAMP
        WHERE id = $1 RETURNING ${COLUMNS}`,
      [row.id, ringToWkt(ring), Number(lp.rows[0].srid) || 0, ringNamesFromEdges(ring, edges)])
    return { ok: true, data: present(r.rows[0]) }
  })

  app.patch('/cadastral-base/:id', guard, async (request, reply) => {
    if (!isRowId(request.params.id)) return reply.code(400).send({ ok: false, error: 'id must be a row id' })
    const id = Number(request.params.id)
    const body = request.body || {}
    const db = request.db
    const cur = await db.query('SELECT * FROM cadastral_base_parcels WHERE id = $1', [id])
    if (!cur.rows.length) return reply.code(404).send({ ok: false, error: 'Not in the base' })
    const row = cur.rows[0]

    const allowed = editableFields(row.status)
    const changes = {}
    for (const [k, v] of Object.entries(body)) {
      if (!allowed.includes(k)) {
        return reply.code(row.status === 'superseded' ? 409 : 400).send({
          ok: false,
          error: row.status === 'superseded' ? `A superseded parcel is history: only superseded_by may change (not ${k})` : `${k} cannot be changed`,
        })
      }
      const [value, err] = cleanField(k, v)
      if (err) return reply.code(400).send({ ok: false, error: err })
      changes[k] = value
    }
    if (!Object.keys(changes).length) return reply.code(400).send({ ok: false, error: 'Nothing to change' })

    const next = { ...row, ...changes }
    const terr = transitionError(row.status, next.status, next)
    if (terr) return reply.code(409).send({ ok: false, error: terr })
    if (changes.superseded_by?.length) {
      if (changes.superseded_by.includes(id)) return reply.code(400).send({ ok: false, error: 'A parcel cannot supersede itself' })
      const ch = await db.query('SELECT id FROM cadastral_base_parcels WHERE id = ANY($1::int[])', [changes.superseded_by])
      const have = new Set(ch.rows.map((r) => r.id))
      const missing = changes.superseded_by.filter((c) => !have.has(c))
      if (missing.length) return reply.code(400).send({ ok: false, error: `superseded_by names parcels not in the base: ${missing.join(', ')}` })
    }

    const keys = Object.keys(changes)
    const sets = keys.map((k, i) => `${k} = $${i + 2}`)
    const r = await db.query(
      `UPDATE cadastral_base_parcels SET ${sets.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = $1 RETURNING ${COLUMNS}`,
      [id, ...keys.map((k) => changes[k])])
    return { ok: true, data: present(r.rows[0]) }
  })

  app.delete('/cadastral-base/:id', guard, async (request, reply) => {
    if (!isRowId(request.params.id)) return reply.code(400).send({ ok: false, error: 'id must be a row id' })
    const id = Number(request.params.id)
    const r = await request.db.query(
      `DELETE FROM cadastral_base_parcels WHERE id = $1 AND status = 'lodged' RETURNING id`, [id])
    if (r.rows.length) return { ok: true, deleted: id }
    const cur = await request.db.query('SELECT status FROM cadastral_base_parcels WHERE id = $1', [id])
    if (!cur.rows.length) return reply.code(404).send({ ok: false, error: 'Not in the base' })
    return reply.code(409).send({ ok: false, error: `A ${cur.rows[0].status} parcel is a record and is never deleted` })
  })
}
