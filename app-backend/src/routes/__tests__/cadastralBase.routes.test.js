/**
 * /cadastral-base: the local cadastral base (docs/ABUTTING_BASE_LAYER_DESIGN.md §3-§4).
 *
 * Pins: every route is behind authenticate + authenticateWithSchema + requireSchema
 * and runs on request.db (the caller's own schema), never the global pool; the
 * lifecycle (lodged -> approved -> superseded, nothing backwards, a superseded row
 * is history); only a lodged parcel may be deleted; "Add to base" skips outside
 * figures and parcels already in the base.
 */
import { describe, test, expect, jest, beforeEach } from '@jest/globals'
import Fastify from 'fastify'

const fakeDb = { query: jest.fn() }
let schemaPresent = true

jest.unstable_mockModule('../../utils/schemaAuth.js', () => ({
  authenticateWithSchema: async (request) => {
    request.db = schemaPresent ? fakeDb : null
  },
  requireSchema: async (request, reply) => {
    if (!request.db) return reply.code(400).send({ error: 'no schema' })
  },
}))
const { default: cadastralBaseRoutes } = await import('../cadastralBase.js')
const schemaAuth = await import('../../utils/schemaAuth.js')

const routes = []
function buildApp() {
  const app = Fastify({ logger: false })
  app.decorate('authenticate', async () => {})
  app.decorate('pg', { query: jest.fn(() => { throw new Error('fell back to the global pool') }) })
  app.addHook('onRoute', (r) => routes.push(r))
  app.register(cadastralBaseRoutes)
  return app
}
const call = (method, url, payload) => buildApp().inject({ method, url, payload })

const square = JSON.stringify({ type: 'Polygon', coordinates: [[[2176708.74, -103493.47], [2176762.14, -103494.17], [2176771.37, -103467.09], [2176708.74, -103493.47]]] })
const baseRow = (over = {}) => ({
  id: 7, kind: 'stand', stand: '1345', township: 'Sebanga Park Township', designation: 'Stand 1345 Sebanga Park Township',
  road_name: null, road_width_m: null, status: 'lodged', sg_diagram_no: null, general_plan_no: null, sr_no: '236/2026',
  superseded_by: null, source_kind: 'project', source_project: 3, source_parcel: 1078, source_ref: null, source_datum: null,
  ring_names: null, coord_precision_m: '0.005', geojson: square, ...over,
})

let sql = []
function answer(handler) {
  fakeDb.query.mockImplementation(async (text, params) => {
    const s = String(text).replace(/\s+/g, ' ').trim()
    sql.push({ s, params })
    return handler(s, params) ?? { rows: [] }
  })
}
beforeEach(() => { fakeDb.query.mockReset(); sql = []; schemaPresent = true })

describe('wiring and isolation', () => {
  test('every route is guarded by authenticate, authenticateWithSchema and requireSchema', async () => {
    routes.length = 0
    const app = buildApp()
    await app.ready()
    const mine = routes.filter((r) => r.url.startsWith('/cadastral-base') && r.method !== 'HEAD')
    expect(mine.map((r) => `${r.method} ${r.url}`).sort()).toEqual([
      'DELETE /cadastral-base/:id', 'GET /cadastral-base', 'GET /cadastral-base/:id', 'GET /cadastral-base/derive', 'PATCH /cadastral-base/:id',
      'POST /cadastral-base', 'POST /cadastral-base/:id/refresh', 'POST /cadastral-base/beacon-abutters', 'POST /cadastral-base/from-project',
    ])
    for (const r of mine) {
      expect(r.preHandler).toHaveLength(3)
      expect(r.preHandler[1]).toBe(schemaAuth.authenticateWithSchema)
      expect(r.preHandler[2]).toBe(schemaAuth.requireSchema)
    }
  })

  test('a caller with no schema is refused before any query, and nothing reaches the global pool', async () => {
    schemaPresent = false
    const res = await call('GET', '/cadastral-base')
    expect(res.statusCode).toBe(400)
    expect(fakeDb.query).not.toHaveBeenCalled()
  })

  test('the list reads the caller\'s schema and returns rings as [y, x]', async () => {
    answer(() => ({ rows: [baseRow()] }))
    const res = await call('GET', '/cadastral-base?status=lodged')
    expect(res.statusCode).toBe(200)
    const row = res.json().data[0]
    expect(row.ring[0]).toEqual([-103493.47, 2176708.74])
    expect(row.coord_precision_m).toBe(0.005)
    expect(row.geojson).toBeUndefined()
    expect(sql[0].s).toMatch(/FROM cadastral_base_parcels WHERE status = \$1/)
    expect(sql[0].params).toEqual(['lodged'])
  })
})

describe('Add to base from a project', () => {
  const project = { id: 3, township: 'SEBANGA PARK TOWNSHIP', designation: 'Sebanga Park Township of Sebanga Park of Sebanga Poort', sr_no: '236/2026' }
  const parcels = [
    { id: 1078, stand: '1345', designation: '1345', edges: [{ from: { name: '1345A', y: -103493.47, x: 2176708.74 } }], geojson: square, srid: 0 },
    { id: 1079, stand: '1346', designation: '1346', edges: null, geojson: square, srid: 0 },
    { id: 900, stand: 'OUTSIDE FIGURE 1686', designation: 'OUTSIDE FIGURE 1686', edges: null, geojson: square, srid: 0 },
  ]

  test('snapshots stands as lodged, skips the outside figure and what is already in', async () => {
    answer((s, params) => {
      if (s.startsWith('SELECT id, township')) return { rows: [project] }
      if (s.includes('FROM land_parcels')) return { rows: parcels }
      if (s.includes('source_parcel = ANY')) return { rows: [{ id: 41, source_parcel: 1079 }] }
      if (s.startsWith('INSERT INTO cadastral_base_parcels')) {
        expect(params.slice(0, 12)).toEqual(['stand', '1345', 'Sebanga Park Township', 'Stand 1345 Sebanga Park Township',
          '236/2026', 3, 1078, ['1345A', null, null], expect.stringMatching(/^POLYGON\(\(2176708\.74 -103493\.47, /), 0, 0.005, null])
        return { rows: [baseRow()] }
      }
    })
    const res = await call('POST', '/cadastral-base/from-project', { project_id: 3 })
    expect(res.statusCode).toBe(200)
    const body = res.json()
    expect(body.added.map((r) => r.source_parcel)).toEqual([1078])
    expect(body.skipped).toEqual([
      expect.objectContaining({ parcel_id: 1079, reason: 'already in the base', base_id: 41 }),
      expect.objectContaining({ parcel_id: 900, reason: expect.stringMatching(/^outside figure/) }),
    ])
    expect(sql.find((q) => q.s.startsWith('INSERT')).s).toMatch(/'lodged'.*ON CONFLICT \(source_parcel\) WHERE source_kind = 'project'/)
  })

  test('a named parcel that is not the project\'s is reported, not silently dropped', async () => {
    answer((s) => {
      if (s.startsWith('SELECT id, township')) return { rows: [project] }
      if (s.includes('FROM land_parcels')) return { rows: [] }
    })
    const res = await call('POST', '/cadastral-base/from-project', { project_id: 3, parcel_ids: [5555] })
    expect(res.json()).toMatchObject({ added: [], skipped: [{ parcel_id: 5555 }] })
  })

  test('bad input and a missing project', async () => {
    expect((await call('POST', '/cadastral-base/from-project', { project_id: 'x' })).statusCode).toBe(400)
    expect((await call('POST', '/cadastral-base/from-project', { project_id: 3, parcel_ids: [] })).statusCode).toBe(400)
    expect(fakeDb.query).not.toHaveBeenCalled()
    answer(() => ({ rows: [] }))
    expect((await call('POST', '/cadastral-base/from-project', { project_id: 3 })).statusCode).toBe(404)
  })
})

describe('lifecycle', () => {
  const patchWith = (row, body, extra = () => undefined) => {
    answer((s, params) => {
      if (s.startsWith('SELECT * FROM cadastral_base_parcels')) return { rows: [row] }
      if (s.startsWith('UPDATE')) return { rows: [{ ...row, ...Object.fromEntries(s.match(/SET (.*?), updated_at/)[1].split(', ').map((p, i) => [p.split(' = ')[0], params[i + 1]])) }] }
      return extra(s, params)
    })
    return call('PATCH', '/cadastral-base/7', body)
  }

  test('lodged -> approved needs the S.G. number', async () => {
    expect((await patchWith(baseRow(), { status: 'approved' })).statusCode).toBe(409)
    const ok = await patchWith(baseRow(), { status: 'approved', sg_diagram_no: '552/2026' })
    expect(ok.statusCode).toBe(200)
    expect(ok.json().data).toMatchObject({ status: 'approved', sg_diagram_no: '552/2026' })
  })

  test('nothing goes backwards, and a lodged parcel is not superseded', async () => {
    expect((await patchWith(baseRow({ status: 'approved', sg_diagram_no: '1' }), { status: 'lodged' })).statusCode).toBe(409)
    expect((await patchWith(baseRow(), { status: 'superseded' })).statusCode).toBe(409)
  })

  test('approved -> superseded names children that are in the base', async () => {
    const approved = baseRow({ status: 'approved', sg_diagram_no: '1' })
    const missing = await patchWith(approved, { status: 'superseded', superseded_by: [8, 9] }, (s) => s.includes('id = ANY') ? { rows: [{ id: 8 }] } : undefined)
    expect(missing.statusCode).toBe(400)
    expect(missing.json().error).toMatch(/9/)
    expect((await patchWith(approved, { status: 'superseded', superseded_by: [7] })).statusCode).toBe(400)
    const ok = await patchWith(approved, { status: 'superseded', superseded_by: [8, 9] }, (s) => s.includes('id = ANY') ? { rows: [{ id: 8 }, { id: 9 }] } : undefined)
    expect(ok.statusCode).toBe(200)
  })

  test('a superseded parcel is history: only its children may change', async () => {
    const old = baseRow({ status: 'superseded', sg_diagram_no: '1' })
    expect((await patchWith(old, { designation: 'x' })).statusCode).toBe(409)
    expect((await patchWith(old, { status: 'approved' })).statusCode).toBe(409)
  })

  test('fields are validated', async () => {
    expect((await patchWith(baseRow(), { kind: 'castle' })).statusCode).toBe(400)
    expect((await patchWith(baseRow(), { designation: '  ' })).statusCode).toBe(400)
    expect((await patchWith(baseRow(), { road_width_m: -3 })).statusCode).toBe(400)
    expect((await patchWith(baseRow(), { geom: 'x' })).statusCode).toBe(400)
    expect((await patchWith(baseRow(), {})).statusCode).toBe(400)
  })

  test('only a lodged parcel may be deleted', async () => {
    answer((s) => (s.startsWith('DELETE') ? { rows: [{ id: 7 }] } : undefined))
    expect((await call('DELETE', '/cadastral-base/7')).json()).toEqual({ ok: true, deleted: 7 })
    expect(sql[0].s).toMatch(/WHERE id = \$1 AND \(status = 'lodged' OR \(source_kind IN \('data_search', 'manual'\)/)
    answer((s) => (s.startsWith('SELECT status') ? { rows: [{ status: 'approved' }] } : undefined))
    const refused = await call('DELETE', '/cadastral-base/7')
    expect(refused.statusCode).toBe(409)
    expect(refused.json().error).toMatch(/approved parcel is a record/)
  })

  test('refresh re-reads a lodged snapshot only', async () => {
    answer((s) => (s.startsWith('SELECT id, status') ? { rows: [baseRow({ status: 'approved' })] } : undefined))
    expect((await call('POST', '/cadastral-base/7/refresh')).statusCode).toBe(409)
    answer((s) => {
      if (s.startsWith('SELECT id, status')) return { rows: [baseRow()] }
      if (s.includes('FROM land_parcels')) return { rows: [{ id: 1078, edges: null, geojson: square, srid: 0 }] }
      if (s.startsWith('UPDATE')) return { rows: [baseRow()] }
    })
    expect((await call('POST', '/cadastral-base/7/refresh')).statusCode).toBe(200)
  })
})

describe('derive', () => {
  test('refuses a request without valid ids before any query', async () => {
    answer(() => null)
    for (const url of ['/cadastral-base/derive', '/cadastral-base/derive?project_id=3', '/cadastral-base/derive?project_id=x&parcel_id=1']) {
      const res = await call('GET', url)
      expect(res.statusCode).toBe(400)
    }
    expect(fakeDb.query).not.toHaveBeenCalled()
  })

  test('a parcel not in the caller\'s project is 404, read on the caller\'s schema', async () => {
    answer(() => ({ rows: [] }))
    const res = await call('GET', '/cadastral-base/derive?project_id=3&parcel_id=1078')
    expect(res.statusCode).toBe(404)
    expect(sql[0].s).toMatch(/FROM survey_projects/)
  })
})

describe('beacon-abutters', () => {
  const sq = [[-100, 2000000], [-90, 2000000], [-90, 2000010], [-100, 2000010]]
  const row = (over) => baseRow({ geojson: JSON.stringify({ type: 'Polygon', coordinates: [[...sq, sq[0]]] }), ...over })

  test('refuses beacons that are not { name, y, x }, before any query', async () => {
    answer(() => null)
    for (const payload of [{}, { beacons: [{ name: 'A', y: 'x', x: 1 }] }, { beacons: [{ y: 1, x: 1 }] }, { beacons: [], drawn: [[['a', 1]]] }]) {
      expect((await call('POST', '/cadastral-base/beacon-abutters', payload)).statusCode).toBe(400)
    }
    expect(fakeDb.query).not.toHaveBeenCalled()
  })

  test('names the base parcel a beacon stands on, in the caller\'s township by its number', async () => {
    answer((s) => (/FROM cadastral_base_parcels/.test(s) ? { rows: [row()] } : null))
    const res = await call('POST', '/cadastral-base/beacon-abutters', {
      beacons: [{ name: 'P', y: -95, x: 2000000 }, { name: 'Q', y: -50, x: 2000000 }],
      drawn: [[[-110, 1999990], [-100, 1999990], [-100, 2000000], [-110, 2000000]]],
      township: 'Sebanga Park Township',
    })
    expect(res.statusCode).toBe(200)
    const data = res.json().data
    expect(Object.keys(data)).toEqual(['P'])
    expect(data.P[0]).toMatchObject({ baseId: 'base:7', label: '1345', kind: 'stand' })
    expect(data.P[0].distanceM).toBeGreaterThan(0)
    expect(res.json().sides).toEqual({})
    expect(res.json().offshoots).toEqual({})
    expect(sql.every((q) => !/survey_projects|land_parcels/.test(q.s))).toBe(true)
  })
})

describe('beacon-abutters: the diagram\'s way of naming a neighbour', () => {
  // A drawn stand (square, corners A-D) with a base stand sharing its west side AD.
  const stand = [['A', -100, 2000000], ['B', -90, 2000000], ['C', -90, 2000010], ['D', -100, 2000010]]
  const west = [[-110, 2000000], [-100, 2000000], [-100, 2000010], [-110, 2000010]]
  const geo = (r) => JSON.stringify({ type: 'Polygon', coordinates: [[...r.map(([y, x]) => [x, y]), [r[0][1], r[0][0]]]] })

  test('proposes a side tag for each subject and gives the direction the base boundary leaves each corner', async () => {
    answer((s) => (/FROM cadastral_base_parcels/.test(s) ? { rows: [baseRow({ geojson: geo(west) })] } : null))
    const res = await call('POST', '/cadastral-base/beacon-abutters', {
      beacons: stand.map(([name, y, x]) => ({ name, y, x })),
      drawn: [stand.map(([, y, x]) => [y, x])],
      subjects: [{ key: '42', ring: stand.map(([name, y, x]) => ({ name, y, x })) }],
      township: 'Sebanga Park Township',
    })
    expect(res.statusCode).toBe(200)
    const body = res.json()
    expect(body.sides['42']).toEqual([{ side: 'DA', role: 'contiguous', label: '1345', end: 'both' }])
    expect(Object.keys(body.offshoots).sort()).toEqual(['A', 'D'])
    expect(body.offshoots.A[0]).toMatchObject({ y: -105, x: 2000000 })
  })

  test('refuses subjects that are not { key, ring: [{ name, y, x }] }', async () => {
    answer(() => null)
    for (const subjects of [{}, [{ ring: [] }], [{ key: 'a', ring: [{ y: 1, x: 1 }] }]]) {
      expect((await call('POST', '/cadastral-base/beacon-abutters', { beacons: [], subjects })).statusCode).toBe(400)
    }
    expect(fakeDb.query).not.toHaveBeenCalled()
  })
})

describe('POST /cadastral-base (data search and by hand)', () => {
  const sq = [[-100, 2000000], [-90, 2000000], [-90, 2000010], [-100, 2000010]]
  const geo = (r) => JSON.stringify({ type: 'Polygon', coordinates: [[...r.map(([y, x]) => [x, y]), [r[0][1], r[0][0]]]] })
  const inserted = (s, p) => (/^INSERT INTO cadastral_base_parcels/.test(s)
    ? { rows: [baseRow({ id: 9, kind: p[0], stand: p[1], designation: p[3], status: p[6], source_kind: p[10], source_project: null, source_parcel: null })] }
    : null)

  test('a data-search stand goes in approved with its diagram number, in its Lo zone, with the original kept', async () => {
    answer((s, p) => inserted(s, p) ?? (/status <> 'superseded'/.test(s) ? { rows: [] } : null))
    const res = await call('POST', '/cadastral-base', {
      kind: 'stand', stand: '1315', township: 'Sebanga Park Township', sg_diagram_no: '112/2021', lo_zone: 29,
      source_ref: 'Data search 44/2026', source_datum: 'Cape -> Lo29', original_ring: [{ name: 'A', a: 1, b: 2 }],
      ring: sq.map(([y, x], i) => ({ name: 'ABCD'[i], y, x })),
    })
    expect(res.statusCode).toBe(201)
    const ins = sql.find((q) => q.s.startsWith('INSERT'))
    expect(ins.params.slice(0, 7)).toEqual(['stand', '1315', 'Sebanga Park Township', 'Stand 1315 Sebanga Park Township', null, null, 'approved'])
    expect(ins.params[10]).toBe('data_search')
    expect(ins.params[12]).toBe('Cape -> Lo29')
    expect(JSON.parse(ins.params[13])).toEqual([{ name: 'A', a: 1, b: 2 }])
    expect(ins.params[14]).toEqual(['A', 'B', 'C', 'D'])
    expect(ins.params[16]).toBe(22289)
  })

  test('a road by hand, drawn from beacons the base already holds', async () => {
    answer((s, p) => inserted(s, p)
      ?? (/status <> 'superseded'/.test(s) ? { rows: [{ id: 1, designation: 'Stand 1345', ring_names: ['A', 'B', 'C', 'D'], geojson: geo(sq) }] } : null))
    const res = await call('POST', '/cadastral-base', {
      source_kind: 'manual', kind: 'road', road_name: 'Hughes Road', road_width_m: 20, lo_zone: 29,
      ring: [{ name: 'A' }, { name: 'B' }, { name: 'R1', y: -90, x: 1999980 }, { name: 'R2', y: -100, x: 1999980 }],
    })
    expect(res.statusCode).toBe(201)
    const ins = sql.find((q) => q.s.startsWith('INSERT'))
    expect(ins.params[3]).toBe('Hughes Road')
    expect(ins.params[6]).toBe('approved')
    expect(ins.params[15]).toBe('POLYGON((2000000 -100, 2000000 -90, 1999980 -90, 1999980 -100, 2000000 -100))')
  })

  test('the zone comes from the project the beacons are taken from', async () => {
    answer((s, p) => inserted(s, p)
      ?? (/FROM coordinate_points/.test(s) ? { rows: sq.map(([y, x], i) => ({ name: 'PQRS'[i], geojson: JSON.stringify({ type: 'Point', coordinates: [y, x] }), srid: 22291 })) } : null)
      ?? (/status <> 'superseded'/.test(s) ? { rows: [] } : null))
    const res = await call('POST', '/cadastral-base', { source_kind: 'manual', kind: 'state_land', project_id: 3, ring: [{ name: 'P' }, { name: 'Q' }, { name: 'R' }] })
    expect(res.statusCode).toBe(201)
    expect(sql.find((q) => q.s.startsWith('INSERT')).params[16]).toBe(22291)
  })

  test('refused: no zone, approved without a number, crossing sides, and a parcel already in the base', async () => {
    answer((s) => (/status <> 'superseded'/.test(s) ? { rows: [{ id: 4, designation: 'Stand 1694', ring_names: null, geojson: geo(sq) }] } : null))
    const ring = sq.map(([y, x]) => ({ y, x }))
    expect((await call('POST', '/cadastral-base', { stand: '1', ring })).json().error).toMatch(/lo_zone/)
    expect((await call('POST', '/cadastral-base', { stand: '1', status: 'approved', lo_zone: 29, ring })).json().error).toMatch(/S.G. diagram number/)
    expect((await call('POST', '/cadastral-base', { stand: '1', lo_zone: 29, ring: [ring[0], ring[2], ring[1], ring[3]] })).json().error).toMatch(/cross/)
    const dup = await call('POST', '/cadastral-base', { stand: '1', lo_zone: 29, ring: [...ring].reverse() })
    expect(dup.statusCode).toBe(409)
    expect(dup.json()).toMatchObject({ base_id: 4 })
    expect(sql.some((q) => q.s.startsWith('INSERT'))).toBe(false)
  })

  test('a typed-in parcel may be deleted whatever its status, unless another names it as its parent', async () => {
    answer((s) => (s.startsWith('SELECT status') ? { rows: [{ status: 'approved', source_kind: 'data_search' }] } : undefined))
    const refused = await call('DELETE', '/cadastral-base/9')
    expect(refused.statusCode).toBe(409)
    expect(refused.json().error).toMatch(/stays as history/)
    expect(sql[0].s).toMatch(/NOT EXISTS \(SELECT 1 FROM cadastral_base_parcels c WHERE \$1 = ANY\(c.superseded_by\)\)/)
  })
})
