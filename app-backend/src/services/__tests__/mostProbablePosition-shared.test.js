/**
 * The most probable position of a beacon the comparison sets aside: its original co-ordinates carried onto the
 * survey by the rigid fit (shift and swing, no scale) of the beacons adopted.
 * Run: cd app-backend && node --experimental-vm-modules node_modules/jest/bin/jest.js mostProbablePosition
 */
import { describe, test, expect } from '@jest/globals'
import { compareCoordinates67, mostProbablePositions } from '../../../../app-shared/coordinateComparison67.js'

// Hertfordshire 525, beacon comparison of 10 Dec 2026 (class B, edge check): NN-4 (RB1) set aside.
const H525 = [
  ['FS2-3', -86750.06, 2141404.05, -86750.76, 2141404.39],
  ['40-3', -85263.75, 2140365.48, -85265.32, 2140366.32],
  ['RBNF', -83030.69, 2145132.01, -83030.07, 2145133.34],
  ['NN-4', -82445.11, 2143157.65, -82440.62, 2143158.13],
].map(([name, yH, xH, yS, xS]) => ({ name, yH, xH, yS, xS }))

describe('mostProbablePositions', () => {
  test('carries NN-4 onto the survey by the fit of the three beacons adopted', () => {
    const judged = compareCoordinates67(H525, 'B', { sideways: true })
    expect(judged.setAside).toEqual(['NN-4'])
    const mp = mostProbablePositions(H525, judged.setAside)
    expect(mp.kept.map((k) => k.name)).toEqual(['FS2-3', '40-3', 'RBNF'])
    const [p] = mp.positions
    expect(p.name).toBe('NN-4')
    expect(p.yP).toBeCloseTo(-82445.503, 3)
    expect(p.xP).toBeCloseTo(2143158.017, 3)
    expect(p.distance).toBeCloseTo(4.885, 3)
    // The same swing the comparison's sideways test used for the beacons kept.
    expect(mp.swingSec).toBeCloseTo(judged.keptSwingSec, 6)
    // The adopted beacons' differences from the fit.
    expect(mp.kept.map((k) => +k.residual.toFixed(3))).toEqual([0.814, 0.667, 1.076])
  })

  test('survey = shift + the original turned through the swing', () => {
    const mp = mostProbablePositions(H525, ['NN-4'])
    const s = mp.swingSec / 206264.806, c = Math.cos(s), n = Math.sin(s)
    const p = mp.positions[0]
    expect(mp.shift.dY + p.yH * c - p.xH * n).toBeCloseTo(p.yP, 6)
    expect(mp.shift.dX + p.yH * n + p.xH * c).toBeCloseTo(p.xP, 6)
  })

  test('a clean fit puts the beacon back exactly', () => {
    const turn = 30 / 206264.806, c = Math.cos(turn), n = Math.sin(turn)
    const pts = [['A', 0, 0], ['B', 500, 20], ['C', 200, 700], ['D', 900, 900]].map(([name, y, x]) => ({
      name, yH: y, xH: x, yS: 1000 + y * c - x * n, xS: 2000 + y * n + x * c,
    }))
    const mp = mostProbablePositions(pts, ['D'])
    expect(mp.positions[0].distance).toBeCloseTo(0, 9)
    expect(mp.swingSec).toBeCloseTo(30, 6)
  })

  test('nothing to carry: none set aside, or fewer than two adopted', () => {
    expect(mostProbablePositions(H525, [])).toBeNull()
    expect(mostProbablePositions(H525.slice(0, 2), ['40-3'])).toBeNull()
  })
})
