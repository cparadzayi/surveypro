import { describe, it, expect } from 'vitest'
import { withAdoptedPoints } from '../adoptedPoints'

describe('withAdoptedPoints', () => {
  const own = [
    { name: 'SLA', y: -103527.82, x: 2176499.96 },
    { name: 'SLE', y: -103494.0, x: 2176762.0 },
  ]

  it('adds the adopted beacons after the survey points, marked with their S.R. number', () => {
    const out = withAdoptedPoints(own, [
      { point_name: 'DB', y: '-103500.102', x: '2177217.773', status: 'F', description: 'iron peg', sr_number: '236/2026', survey_date: 'Sep-26' },
    ])
    expect(out).toHaveLength(3)
    expect(out.slice(0, 2)).toEqual(own)
    expect(out[2]).toEqual({
      name: 'DB', y: -103500.102, x: 2177217.773, description: 'iron peg', status: 'F',
      survey_date: 'Sep-26', adopted: true, sr_number: '236/2026',
    })
  })

  it("keeps the survey's own point when a name is both", () => {
    const out = withAdoptedPoints(own, [{ point_name: 'SLE', y: -1, x: 1, sr_number: '236/2026' }])
    expect(out).toEqual(own)
  })

  it('skips unnamed or unplaced rows and a name adopted twice', () => {
    const out = withAdoptedPoints(own, [
      { point_name: '', y: 1, x: 1 },
      { point_name: 'X1', y: 'abc', x: 1 },
      { point_name: '97Z', y: -103490.745, x: 2176499.202 },
      { point_name: '97Z', y: 0, x: 0 },
    ])
    expect(out.map(p => p.name)).toEqual(['SLA', 'SLE', '97Z'])
    expect(out[2]).toMatchObject({ y: -103490.745, x: 2176499.202, adopted: true })
  })

  it('handles no adopted beacons', () => {
    expect(withAdoptedPoints(own, null)).toEqual(own)
    expect(withAdoptedPoints(own, undefined)).toEqual(own)
  })
})
