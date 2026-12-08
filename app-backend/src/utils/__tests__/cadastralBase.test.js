/**
 * utils/cadastralBase.js: the base's pure rules.
 * Run: cd app-backend && node --experimental-vm-modules node_modules/jest/bin/jest.js cadastralBase
 */
import { describe, test, expect } from '@jest/globals'
import {
  transitionError, cleanField, ringFromGeoJSON, ringToWkt, ringNamesFromEdges,
  describeProjectParcel, parentOf, toAbuttersBase,
} from '../cadastralBase.js'

describe('transitionError', () => {
  test('lodged -> approved only with an S.G. or General Plan number', () => {
    expect(transitionError('lodged', 'approved', {})).toMatch(/S\.G\./)
    expect(transitionError('lodged', 'approved', { sg_diagram_no: '552/2026' })).toBeNull()
    expect(transitionError('lodged', 'approved', { general_plan_no: 'GP 12' })).toBeNull()
  })
  test('approved -> superseded; nothing backwards; nothing out of superseded', () => {
    expect(transitionError('approved', 'superseded')).toBeNull()
    expect(transitionError('approved', 'lodged')).toMatch(/back/)
    expect(transitionError('superseded', 'approved')).toMatch(/back/)
    expect(transitionError('lodged', 'superseded')).toMatch(/approve it first/)
    expect(transitionError('lodged', 'lodged')).toBeNull()
    expect(transitionError('lodged', 'gone')).toMatch(/one of/)
  })
})

describe('cleanField', () => {
  test('texts are trimmed, blanks are null, lengths are capped', () => {
    expect(cleanField('sr_no', ' 236/2026 ')).toEqual(['236/2026', null])
    expect(cleanField('sr_no', '')).toEqual([null, null])
    expect(cleanField('township', 'x'.repeat(101))[1]).toMatch(/100/)
  })
  test('numbers, kinds and children', () => {
    expect(cleanField('road_width_m', '15')).toEqual([15, null])
    expect(cleanField('coord_precision_m', null)[1]).toMatch(/required/)
    expect(cleanField('kind', 'road')).toEqual(['road', null])
    expect(cleanField('superseded_by', [3, 3, 4])).toEqual([[3, 4], null])
    expect(cleanField('superseded_by', ['3'])[1]).toMatch(/ids/)
  })
})

describe('rings', () => {
  test('either stored axis order reads as [y, x]: the ordinate in the millions is the southing', () => {
    const xy = { type: 'Polygon', coordinates: [[[2176708.74, -103493.47], [2176762.14, -103494.17], [2176771.37, -103467.09], [2176708.74, -103493.47]]] }
    const yx = { type: 'Polygon', coordinates: [xy.coordinates[0].map(([a, b]) => [b, a])] }
    expect(ringFromGeoJSON(xy)).toEqual(ringFromGeoJSON(yx))
    expect(ringFromGeoJSON(xy)).toEqual([[-103493.47, 2176708.74], [-103494.17, 2176762.14], [-103467.09, 2176771.37]])
  })
  test('a multipolygon of one part is read; of several, refused', () => {
    const one = { type: 'MultiPolygon', coordinates: [[[[0, 2e6], [10, 2e6], [10, 2e6 + 10], [0, 2e6]]]] }
    expect(ringFromGeoJSON(one)).toHaveLength(3)
    expect(ringFromGeoJSON({ ...one, coordinates: [one.coordinates[0], one.coordinates[0]] })).toBeNull()
  })
  test('WKT is written southing first, as land_parcels is, and closed', () => {
    expect(ringToWkt([[-1, 2e6], [-2, 2e6], [-2, 2e6 + 1]])).toBe('POLYGON((2000000 -1, 2000000 -2, 2000001 -2, 2000000 -1))')
  })
  test('beacon names are matched to the ring by position', () => {
    const ring = [[-1, 2e6], [-2, 2e6], [-2, 2e6 + 1]]
    const edges = [{ from: { name: 'B', y: -2.01, x: 2e6 } }, { from: { name: 'A', y: -1, x: 2e6 } }]
    expect(ringNamesFromEdges(ring, edges)).toEqual(['A', 'B', null])
    expect(ringNamesFromEdges(ring, [])).toBeNull()
  })
})

describe('describeProjectParcel', () => {
  const sebanga = { township: 'SEBANGA PARK TOWNSHIP', designation: 'Sebanga Park Township of Sebanga Park of Sebanga Poort' }
  test('a numbered stand gets its full printed designation', () => {
    expect(describeProjectParcel({ id: 1, stand: '1345', designation: '1345' }, sebanga)).toEqual({
      kind: 'stand', stand: '1345', township: 'Sebanga Park Township', designation: 'Stand 1345 Sebanga Park Township', review: null,
    })
  })
  test('an outside figure is skipped: it is the area being subdivided', () => {
    expect(describeProjectParcel({ id: 2, stand: 'OUTSIDE FIGURE 1686' }, sebanga).skip).toMatch(/outside figure/)
  })
  test('a remainder is of the parent the project designation names', () => {
    const brack = { township: 'Brackenhurst Township', designation: 'Brackenhurst Township of Stand 87 Brackenhurst Township' }
    expect(describeProjectParcel({ id: 3, stand: 'REM', designation: 'REM' }, brack)).toMatchObject({
      kind: 'remainder', designation: 'Remainder of Stand 87 Brackenhurst Township', review: null,
    })
    expect(parentOf('Shurugwi Township')).toBeNull()
    expect(describeProjectParcel({ id: 4, stand: 'REM' }, { township: 'Shurugwi Township', designation: 'Shurugwi Township' }).review).toMatch(/parent/)
  })
  test('anything else is kept as "other" and flagged for review', () => {
    expect(describeProjectParcel({ id: 5, stand: 'A', designation: 'Lot A' }, sebanga)).toMatchObject({ kind: 'other', designation: 'Lot A' })
  })
})

test('toAbuttersBase gives app-shared/abutters.js its parcel shape', () => {
  const row = { id: 7, kind: 'stand', status: 'lodged', designation: 'Stand 1345 X', stand: '1345', township: 'X',
    road_name: null, road_width_m: null, coord_precision_m: '0.005', ring_names: ['A', null], ring: [[-1, 2e6], [-2, 2e6], [-2, 2e6 + 1]] }
  expect(toAbuttersBase(row)).toMatchObject({ id: 7, precisionM: 0.005, ring: [{ name: 'A', y: -1, x: 2e6 }, { y: -2, x: 2e6 }, { y: -2, x: 2e6 + 1 }] })
})
