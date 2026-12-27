import { describe, it, expect } from 'vitest'
import { safeFileName, parseFieldCsv, parseSearchPoints, transformSearch, parseParcelLines, searchParcel, searchParcelBody, searchAreaM2, isFoundStatus } from '../dataSearch'
import { harbenSearchCsv, harbenFieldCsv, harbenParcels } from './fixtures/harbenParkSearch'

const points = parseSearchPoints(harbenSearchCsv)
const field = parseFieldCsv(harbenFieldCsv)
const t = transformSearch({ points, unit: 'foot', frame: 'lo', field })

describe('the field data', () => {
  it('reads name, Y, X and the status column of a field book', () => {
    expect(field).toHaveLength(10)
    expect(field[0]).toEqual({ name: 'A10', y: -91494.97, x: 2148438.69, status: 'F' })
    expect(field.find(f => f.name === 'A3')?.status).toBe('P')
  })
  it('takes a point with no status as found, a placed one as not', () => {
    expect(isFoundStatus(null)).toBe(true)
    expect(isFoundStatus('F')).toBe(true)
    expect(isFoundStatus('F/WS')).toBe(true)
    expect(isFoundStatus('P')).toBe(false)
    expect(isFoundStatus('P/LP')).toBe(false)
  })
})

describe('the search on the survey (Harben Park)', () => {
  it('finds the shared beacons by name and leaves out one placed in this survey', () => {
    expect(t.common.map(c => c.name).sort()).toEqual(['A1', 'A10', 'A11', 'A3', 'A4', 'A5', 'A9'].sort())
    expect(t.common.find(c => c.name === 'A3')).toMatchObject({ used: false, reason: 'placed' })
  })
  it('sets A9 aside by para 7(5), as the Beacon Comparison does, and fits through the rest', () => {
    expect(t.setAside).toEqual(['A9'])
    expect(t.common.filter(c => c.used).map(c => c.name).sort()).toEqual(['A1', 'A10', 'A11', 'A4', 'A5'].sort())
    expect(t.residualMaxM).toBeLessThan(0.07)
    expect(t.note).toMatch(/A9 set aside by para 7\(5\)/)
  })
  it('gives every point of the search in Lo', () => {
    expect(t.points).toHaveLength(points.length)
    const a1 = t.points.find(p => p.name === 'A1')!
    expect(Math.hypot(a1.y + 91381.19, a1.x - 2148620.22)).toBeLessThan(0.07)
  })
  it('takes the survey\'s co-ordinates at the beacons the fit used and the one this survey placed', () => {
    for (const c of t.common.filter(c => c.name !== 'A9')) {
      const p = t.points.find(q => q.name === c.name)!
      expect(p).toMatchObject({ y: c.field[0], x: c.field[1], fromSurvey: true })
    }
    expect(t.points.find(p => p.name === 'A7')!.fromSurvey).toBeUndefined()
    expect(t.points.find(p => p.name === 'A9')!.fromSurvey).toBeUndefined()   // set aside: the search's figure stands
    expect(t.note).toMatch(/the survey's co-ordinates/)
  })
  it('with the survey\'s own Beacon Comparison, keeps the search\'s figure only where that comparison set a beacon aside', () => {
    // The 1947 list sets A4 aside, the survey accepted it: its corner is the survey's A4. The survey set A9 aside.
    const field = parseFieldCsv(harbenFieldCsv)
    const t2 = transformSearch({ points, unit: 'foot', frame: 'lo', field, surveySetAside: ['A4'] })
    expect(t2.points.find(p => p.name === 'A9')).toMatchObject({ fromSurvey: true })
    expect(t2.points.find(p => p.name === 'A4')!.fromSurvey).toBeUndefined()
    expect(t2.note).toMatch(/not at A4, set aside by the survey's Beacon Comparison/)
  })
  it('refuses a search with fewer than two found beacons in common', () => {
    expect(() => transformSearch({ points, unit: 'foot', frame: 'lo', field: field.filter(f => f.name === 'A1' || f.status === 'P') }))
      .toThrow(/at least two found beacons/)
    expect(() => transformSearch({ points, unit: 'foot', frame: 'lo', field: [] })).toThrow(/No beacon of the search/)
  })
})

describe('the parcels', () => {
  const { defs, error } = parseParcelLines(harbenParcels)
  it('reads designation and corners, and the kind from the words', () => {
    expect(error).toBeUndefined()
    expect(defs).toHaveLength(8)
    expect(defs[0]).toMatchObject({ designation: 'Subdivision E of Lot 4 of The Umsungwe Block', kind: 'stand', stand: 'Subdivision E', ring: ['A7', 'A21', 'A22', 'A5', 'A4'] })
    expect(defs[7].kind).toBe('road')
    expect(parseParcelLines('Remainder of Lot 4: A B C').defs[0].kind).toBe('remainder')
    expect(parseParcelLines('Lot 1 A B C').error).toMatch(/colon/)
    expect(parseParcelLines('Lot 1: A B A').error).toMatch(/named twice/)
  })
  it('keeps the plan\'s sides and its 5-acre areas', () => {
    const f = searchParcel(t, defs[1], points, 'foot')
    expect(f.missing).toEqual([])
    // 300.00 x 680.36 as the plan letters them (A3-A4 is 299.99 from the printed figures)
    f.sides.forEach((s, i) => expect(Math.abs(s.search - [300, 680.36, 300, 680.36][i])).toBeLessThan(0.02))
    expect(f.areaM2).toBeCloseTo(20230, -1)
    expect(searchAreaM2(f, points, 'foot')).toBeCloseTo(20234, -1)   // 5 acres, as Subdivision C's deed states
  })
  it('names a corner the search does not hold', () => {
    expect(searchParcel(t, { ...defs[0], ring: ['A7', 'ZZ', 'A5'] }, points, 'foot').missing).toEqual(['ZZ'])
  })
  it('builds the base row: approved with the plan number, lodged without, the original figures kept', () => {
    const sp = searchParcel(t, defs[1], points, 'foot')
    const meta = { reference: 'Harben Park search', loZone: 29, unit: 'foot' as const, frame: 'lo' as const }
    const lodged = searchParcelBody(t, sp, points, meta)
    expect(lodged).toMatchObject({ source_kind: 'data_search', kind: 'stand', stand: 'Subdivision F', status: 'lodged', lo_zone: 29 })
    expect(lodged.ring).toHaveLength(4)
    expect((lodged.original_ring as any[]).map(p => p.name).sort()).toEqual(['A1', 'A10', 'A11', 'A3', 'A4', 'A5', 'A7', 'A8'].sort())
    expect(lodged.source_ref).toMatch(/^Harben Park search; Cape feet to Lo through/)
    expect(lodged.coord_precision_m).toBe(0.07)
    expect(searchParcelBody(t, sp, points, { ...meta, gpNo: '123' })).toMatchObject({ status: 'approved', general_plan_no: '123' })
    expect(searchParcelBody(t, searchParcel(t, defs[7], points, 'foot'), points, meta)).toMatchObject({ kind: 'road', road_name: 'Road' })
  })
})

describe('the filed list\'s name', () => {
  it('keeps a reference whole, without folder separators or characters Windows refuses', () => {
    expect(safeFileName('Harben Park search (S.R. 3411 and the plan of Lot 4)')).toBe('Harben Park search (S.R. 3411 and the plan of Lot 4)')
    expect(safeFileName('S.G. 195/48: Subdivision C?')).toBe('S.G. 195-48- Subdivision C')
    expect(safeFileName('  ')).toBe('search')
  })
})
