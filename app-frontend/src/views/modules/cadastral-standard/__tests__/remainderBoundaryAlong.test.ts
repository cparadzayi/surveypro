import { describe, it, expect } from 'vitest'
import { buildWorkingPlanSpec } from '../workingPlanSpec'

// Masunungure-shaped: the remainder (2A 2B 3B 3C RD) lies between Lot 2 and Lot 4, its front 2A-RD along the
// road's side RD-1D (which runs on past 2A to 1D, so the two share no pair of beacons), its back 3B-2B on the
// parent boundary. Only the back is the parent's boundary and dashed; the front is the road's, drawn solid.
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
  const parcels = [
    parcel(1, 'REMAINDER', ['RD', '2A', '2B', '3B', '3C'], at),
    parcel(2, 'LOT 2', ['2A', '1D', '1B', '2B'], at),
    parcel(3, 'LOT 4', ['3C', '3B', '4Y', '4X'], at),
    parcel(4, 'ROAD', ['R1', 'RD', '2A', '1D', 'R2'].filter(n => n !== '2A'), at),
  ]
  it('a side along a drawn parcel\'s side is not dashed; the side on the parent boundary is', () => {
    const { spec } = buildWorkingPlanSpec({ kind: 'diagrams', beacons, parcels, config: { scale: 'auto' }, projectInfo: {} } as any)
    const sides = (spec.remainderBoundary ?? []).map(s => [s.from, s.to].sort().join('-')).sort()
    expect(sides).not.toContain('2A-RD')
    expect(sides).toContain('2B-3B')
  })
  it('the road, drawn as a parcel, is not named in the title', () => {
    const { spec } = buildWorkingPlanSpec({ kind: 'diagrams', beacons, parcels, config: { scale: 'auto' },
      projectInfo: { surveyOf: 'Subdivision C of Portion of Lot 4' } } as any)
    expect(spec.title[1]).toBe('LOTS 2, 4 OF SUBDIVISION C')
  })
})
