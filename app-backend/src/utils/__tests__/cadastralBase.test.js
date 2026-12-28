/**
 * utils/cadastralBase.js: the base's pure rules.
 * Run: cd app-backend && node --experimental-vm-modules node_modules/jest/bin/jest.js cadastralBase
 */
import { describe, test, expect } from '@jest/globals'
import {
  transitionError, cleanField, ringFromGeoJSON, ringToWkt, ringNamesFromEdges,
  describeProjectParcel, parentOf, toAbuttersBase,
  designationFor, createStatusError, checkRing, resolveRingNames, sameRing, sridForZone, zoneForSrid,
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
    // Land that is not a township is itself the land cut: its remainder keeps its own name.
    const herts = { township: 'Hertfordshire', designation: 'Hertfordshire of Fife Scott Block' }
    expect(describeProjectParcel({ id: 6, stand: 'REMAINDER', designation: 'REMAINDER' }, herts)).toMatchObject({
      kind: 'remainder', designation: 'Remainder of Hertfordshire of Fife Scott Block', review: null,
    })
    expect(parentOf('Shurugwi Township')).toBeNull()
    expect(describeProjectParcel({ id: 4, stand: 'REM' }, { township: 'Shurugwi Township', designation: 'Shurugwi Township' }).review).toMatch(/parent/)
  })
  test('a lot is named by itself, never "Stand Lot 1"', () => {
    // Testvale, land with no township: the base proposed "Stand Lot 1" for Lot 2's side.
    const testvale = { township: '', designation: 'Lot 7 of Testvale' }
    expect(describeProjectParcel({ id: 8, stand: 'Lot 1', designation: 'Lot 1' }, testvale)).toMatchObject({ kind: 'other', designation: 'Lot 1', review: null })
    expect(describeProjectParcel({ id: 9, stand: 'Remainder', designation: 'Remainder' }, testvale)).toMatchObject({ kind: 'remainder', designation: 'Remainder of Lot 7 of Testvale' })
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

// Data-search and hand-entered parcels (design §4, paths 2 and 3).
describe('entering a parcel', () => {
  const sq = [{ y: -100, x: 2000000 }, { y: -90, x: 2000000 }, { y: -90, x: 2000010 }, { y: -100, x: 2000010 }]

  test('the printed designation is made from what is known', () => {
    expect(designationFor({ kind: 'stand', stand: '1315', township: 'SEBANGA PARK TOWNSHIP' })).toBe('Stand 1315 Sebanga Park Township')
    expect(designationFor({ kind: 'road', road_name: 'Hughes Road' })).toBe('Hughes Road')
    expect(designationFor({ kind: 'state_land' })).toBe('State Land')
    expect(designationFor({ kind: 'stand', stand: '1', designation: 'Lot 1 of Kimberley' })).toBe('Lot 1 of Kimberley')
    expect(designationFor({ kind: 'other' })).toBeNull()
  })

  test('approved needs a diagram or General Plan number, except a road or State Land', () => {
    expect(createStatusError({ status: 'approved', kind: 'stand' })).toMatch(/S.G. diagram number/)
    expect(createStatusError({ status: 'approved', kind: 'stand', sg_diagram_no: '552/2026' })).toBeNull()
    expect(createStatusError({ status: 'approved', kind: 'road' })).toBeNull()
    expect(createStatusError({ status: 'approved', kind: 'state_land' })).toBeNull()
    expect(createStatusError({ status: 'lodged', kind: 'stand' })).toBeNull()
    expect(createStatusError({ status: 'superseded', kind: 'stand' })).toMatch(/lodged or approved/)
  })

  test('a ring is stored westing first, without its closing point, and its names kept', () => {
    const named = sq.map((p, i) => ({ ...p, name: 'ABCD'[i] }))
    expect(checkRing([...named, named[0]])).toEqual({ ring: sq.map((p) => [p.y, p.x]), names: ['A', 'B', 'C', 'D'] })
    // Southing first is read the same way.
    expect(checkRing(sq.map((p) => ({ y: p.x, x: p.y }))).ring).toEqual(sq.map((p) => [p.y, p.x]))
  })

  test('a ring is refused when it cannot be a parcel', () => {
    expect(checkRing(sq.slice(0, 2)).error).toMatch(/three corners/)
    expect(checkRing([sq[0], sq[2], sq[1], sq[3]]).error).toMatch(/cross/)
    expect(checkRing([sq[0], sq[1], sq[1], sq[2]]).error).toMatch(/same point/)
    expect(checkRing([sq[0], { y: -95, x: 2000000 }, sq[1]]).error).toMatch(/no area/)
    expect(checkRing([sq[0], sq[1], { y: 'a', x: 1 }]).error).toMatch(/Corner 3/)
  })

  test('corners given by name take the co-ordinates the base or project holds, and never a guess', () => {
    const known = new Map([
      ['SLE', [{ y: -100, x: 2000000, from: 'Stand 1345' }, { y: -100.004, x: 2000000.003, from: 'project 15' }]],
      ['97Z', [{ y: -90, x: 2000000, from: 'Stand 1694' }, { y: -95, x: 2000000, from: 'project 3' }]],
    ])
    expect(resolveRingNames([{ name: 'sle' }, { name: 'X', y: -90, x: 2000010 }], known).points)
      .toEqual([{ name: 'sle', y: -100, x: 2000000 }, { name: 'X', y: -90, x: 2000010 }])
    expect(resolveRingNames([{ name: '97Z' }], known).error).toMatch(/two places \(Stand 1694; project 3\)/)
    expect(resolveRingNames([{ name: 'NOPE' }], known).error).toMatch(/NOPE is not in the base/)
    expect(resolveRingNames([{}], known).error).toMatch(/neither a name nor co-ordinates/)
  })

  test('the same parcel is recognised whatever corner it starts at', () => {
    const a = sq.map((p) => [p.y, p.x])
    expect(sameRing(a, [...a.slice(2), ...a.slice(0, 2)].reverse())).toBe(true)
    expect(sameRing(a, a.map(([y, x]) => [y + 0.5, x]))).toBe(false)
  })

  test('Lo zones and their SRIDs', () => {
    expect(sridForZone(29)).toBe(22289)
    expect(sridForZone(31)).toBe(22291)
    expect(sridForZone(30)).toBeNull()
    expect(zoneForSrid(22289)).toBe(29)
    expect(zoneForSrid(4326)).toBeNull()
  })
})
