/**
 * The Beacon Comparison works at the Co-ordinate List's precision: both surveys' co-ordinates at 2 dp (banker's),
 * this survey's being the Co-ordinate List's own.
 */
import { describe, it, expect } from 'vitest'
import {
  listCoordinate, formatComparisonCoordinate, roundComparisonRow, alignSurveyToCoordinateList,
} from '../comparisonPrecision'

describe('comparison co-ordinates at 2 dp, banker\'s rounding', () => {
  it('rounds a half to even, as the Co-ordinate List does (SR 237 97Z)', () => {
    expect(listCoordinate(-103490.745)).toBe(-103490.74)
    expect(listCoordinate(2176499.202)).toBe(2176499.2)
    expect(listCoordinate(2177217.773)).toBe(2177217.77)
    expect(formatComparisonCoordinate(-103500.102)).toBe('-103500.10')
    expect(formatComparisonCoordinate(undefined)).toBe('-')
  })

  it('rounds the previous survey\'s co-ordinates as well as this survey\'s', () => {
    expect(roundComparisonRow({ name: 'DB', yH: -103500.106, xH: 2177217.7749, yS: -103500.102, xS: 2177217.773 }))
      .toEqual({ name: 'DB', yH: -103500.11, xH: 2177217.77, yS: -103500.1, xS: 2177217.77 })
  })
})

describe('alignSurveyToCoordinateList', () => {
  const list = [
    { name: '97Z', y: -103490.745, x: 2176499.202 },
    // a point may arrive southing first
    { name: 'DB', y: 2177217.773, x: -103500.102 },
  ]

  it('takes this survey\'s co-ordinates from the list; a field-book 3 dp figure is not a change', () => {
    const r = alignSurveyToCoordinateList([
      { name: '97Z', yH: -103490.8, xH: 2176499.1, yS: -103490.745, xS: 2176499.202 },
      { name: 'db', yH: -103500.2, xH: 2177217.6, yS: -103500.102, xS: 2177217.773 },
    ], list)
    expect(r.rows.map((p) => [p.yS, p.xS])).toEqual([[-103490.74, 2176499.2], [-103500.1, 2177217.77]])
    expect(r.changed).toEqual([])
    expect(r.notListed).toEqual([])
  })

  it('replaces survey co-ordinates that disagree with the list, and reports them', () => {
    const r = alignSurveyToCoordinateList([{ name: '97Z', yH: 1, xH: 2, yS: -103490.80, xS: 2176499.20 }], list)
    expect(r.rows[0]).toMatchObject({ yS: -103490.74, xS: 2176499.2 })
    expect(r.changed).toEqual([{ name: '97Z', from: { y: -103490.8, x: 2176499.2 }, to: { y: -103490.74, x: 2176499.2 } }])
  })

  it('keeps a beacon that is not on the list as given, rounded', () => {
    const r = alignSurveyToCoordinateList([{ name: 'X9', yH: 1.004, xH: 2.006, yS: 3.005, xS: 4.015 }], list)
    expect(r.rows[0]).toEqual({ name: 'X9', yH: 1, xH: 2.01, yS: 3, xS: 4.02 })
    expect(r.notListed).toEqual(['X9'])
  })
})
