/**
 * Reading the cadastral base for the Boundaries screen and the diagram
 * (docs/ABUTTING_BASE_LAYER_DESIGN.md §6, §9 step 3), on the Scenic 1 stands:
 * SR 236 (project 3) holds 1343, 1344, 1345 and 1694; SR 237 (project 15) holds 973.
 *
 * Pins: a project's own parcels are read live and its base snapshots of them are
 * not used twice; every proposed side carries `source` naming the parcel it came
 * from; the diagram gets outlines only for parcels the request does not carry.
 */
import { describe, test, expect } from '@jest/globals'
import { createRequire } from 'module'
import { deriveForParcel, baseNeighbourFeatures } from '../cadastralBaseQueries.js'

const require = createRequire(import.meta.url)
const scenic = require('./fixtures/scenicAbutters.json')

const polygon = (ring) => JSON.stringify({ type: 'Polygon', coordinates: [ring] })
const byStand = Object.fromEntries(scenic.parcels.map((p) => [p.stand, p]))

// SR 236's four stands taken into the base (rows 1-4), as "Add to base" left them.
const baseRows = ['1345', '1343', '1344', '1694'].map((stand, i) => ({
  id: i + 1, kind: 'stand', status: 'lodged', stand, township: 'Sebanga Park Township',
  designation: `Stand ${stand} Sebanga Park Township`, road_name: null, road_width_m: null,
  coord_precision_m: '0.005', ring_names: null, source_kind: 'project', source_project: 3,
  source_parcel: byStand[stand].id, updated_at: '2026-12-08T08:00:00Z', geojson: polygon(byStand[stand].ring),
}))

function fakeDb({ projectId, township }) {
  const parcels = scenic.parcels.filter((p) => p.project === projectId)
  return {
    async query(text) {
      if (/FROM survey_projects/.test(text)) return { rows: [{ id: projectId, township, designation: null }] }
      if (/FROM land_parcels/.test(text)) {
        return { rows: parcels.map((p) => ({ id: p.id, stand: p.stand, designation: p.designation, geojson: polygon(p.ring) })) }
      }
      if (/FROM cadastral_base_parcels/.test(text)) return { rows: baseRows }
      throw new Error(`unexpected query: ${text}`)
    },
  }
}

describe('deriveForParcel', () => {
  test('973 (SR 237) takes its neighbours from the base, each side citing the row it came from', async () => {
    const d = await deriveForParcel(fakeDb({ projectId: 15, township: 'Shurugwi Township' }), { projectId: 15, parcelId: 1709 })
    expect(d.annotations.length).toBeGreaterThanOrEqual(3)
    for (const a of d.annotations) {
      expect(a.role).toBe('contiguous')
      expect(a.source.baseId).toMatch(/^base:[1-4]$/)
      expect(a.source.derivedAt).toBe(d.derivedAt)
      // The label is the base row's own: another township, so its number and that township.
      const row = baseRows.find((r) => `base:${r.id}` === a.source.baseId)
      expect(a.label).toBe(`${row.stand} ${row.township}`)
    }
    expect(new Set(d.annotations.map((a) => a.label))).toEqual(new Set([
      '1345 Sebanga Park Township', '1344 Sebanga Park Township', '1694 Sebanga Park Township',
    ]))
    expect(d.base.every((s) => s.from === 'base' && s.status === 'lodged')).toBe(true)
  })

  test('within SR 236 the live parcels are used, not the base snapshots of them', async () => {
    const d = await deriveForParcel(fakeDb({ projectId: 3, township: 'Sebanga Park Township' }), { projectId: 3, parcelId: 1078 })
    const ids = d.annotations.map((a) => a.source.baseId)
    expect(ids.length).toBeGreaterThan(0)
    expect(ids.every((id) => id.startsWith('parcel:'))).toBe(true)
    expect(d.base.some((s) => s.from === 'base')).toBe(false)
  })

  test('a parcel that is not in the project is not found', async () => {
    expect(await deriveForParcel(fakeDb({ projectId: 15, township: 'Shurugwi Township' }), { projectId: 15, parcelId: 1078 })).toBeNull()
  })
})

describe('baseNeighbourFeatures', () => {
  test('leaves out the rows taken from parcels the request carries, and names the rest', async () => {
    const db = fakeDb({ projectId: 3, township: '' })
    const all = await baseNeighbourFeatures(db, [1709])
    expect(all.map((f) => f.properties.id)).toEqual(['base:1', 'base:2', 'base:3', 'base:4'])
    expect(all[0].properties).toMatchObject({ stand: '1345', fromBase: true, baseKind: 'stand' })
    // Closed ring, [y, x] (westing first) as the request's own features are read.
    const ring = all[0].geometry.coordinates[0]
    expect(ring[0]).toEqual(ring[ring.length - 1])
    expect(Math.abs(ring[0][1])).toBeGreaterThan(1e6)

    const some = await baseNeighbourFeatures(db, [1078, '1087'])
    expect(some.map((f) => f.properties.id)).toEqual(['base:2', 'base:4'])
  })

  test('a remainder is lettered Rem.', async () => {
    baseRows.push({ ...baseRows[0], id: 9, kind: 'remainder', stand: null, source_kind: 'manual', source_parcel: null })
    try {
      const f = await baseNeighbourFeatures(fakeDb({ projectId: 3, township: '' }), [])
      expect(f.find((x) => x.properties.id === 'base:9').properties.stand).toBe('Rem.')
    } finally { baseRows.pop() }
  })
})
