import { describe, it, expect } from 'vitest'
import { buildWorkingPlanSpec } from '../workingPlanSpec'

// Masunungure-shaped: the remainder (2A 2B 3B 3C RD) lies between Lot 2 and Lot 4, its front 2A-RD along the
// road's side RD-1D (which runs on past 2A to 1D, so the two share no pair of beacons), its back 3B-2B on the
// parent boundary. The road strip is not a surveyed parcel, so the front is the remainder's own boundary and dashed
// like the back; along a lot's side the same front would be the lot's boundary, drawn solid.
const pt = (name: string, Y: number, X: number, status = 'P') =>
  ({ type: 'Feature', properties: { name, status }, geometry: { type: 'Point', coordinates: [Y, X] } })
const parcel = (id: number, designation: string, names: string[], at: Record<string, [number, number]>) => ({
  id, stand: designation, designation,
  geom: { type: 'Polygon', coordinates: [[...names, names[0]].map(n => [at[n][1], at[n][0]])] },
  metadata: { cape_lo_points: names.map(n => ({ id: n, y: at[n][0], x: at[n][1] })) },
})

describe('the remainder\'s dashed sides', () => {
  const at: Record<string, [number, number]> = {
    RD: [-100, 0], '2A': [-100, 40], '1D': [-100, 80], R1: [-110, 0], R2: [-110, 80],
    '3C': [-60, 0], '3B': [-20, 0], '2B': [-20, 40], '4X': [-60, -20], '4Y': [-20, -20], '1B': [-20, 80],
  }
  const beacons = { type: 'FeatureCollection', features: Object.entries(at).map(([n, [y, x]]) => pt(n, y, x)) }
  const parcelsWith = (strip: string) => [
    parcel(1, 'REMAINDER', ['RD', '2A', '2B', '3B', '3C'], at),
    parcel(2, 'LOT 2', ['2A', '1D', '1B', '2B'], at),
    parcel(3, 'LOT 4', ['3C', '3B', '4Y', '4X'], at),
    parcel(4, strip, ['R1', 'RD', '2A', '1D', 'R2'].filter(n => n !== '2A'), at),
  ]
  const parcels = parcelsWith('ROAD')
  const dashed = (list: any[]) => {
    const { spec } = buildWorkingPlanSpec({ kind: 'diagrams', beacons, parcels: list, config: { scale: 'auto' }, projectInfo: {} } as any)
    return (spec.remainderBoundary ?? []).map(s => [s.from, s.to].sort().join('-')).sort()
  }
  it('sides along the road strip and on the parent boundary are dashed; sides shared with the lots are not', () => {
    expect(dashed(parcels)).toEqual(['2A-RD', '2B-3B', '3C-RD'])
  })
  it('a side along a lot\'s longer side is that lot\'s boundary, not dashed', () => {
    expect(dashed(parcelsWith('LOT 5'))).toEqual(['2B-3B', '3C-RD'])
  })
  it('the road, drawn as a parcel, is not named in the title', () => {
    const { spec } = buildWorkingPlanSpec({ kind: 'diagrams', beacons, parcels, config: { scale: 'auto' },
      projectInfo: { surveyOf: 'Subdivision C of Portion of Lot 4' } } as any)
    expect(spec.title[1]).toBe('LOTS 2, 4 OF SUBDIVISION C')
  })
})
