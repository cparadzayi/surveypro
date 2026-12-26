import { gridToGroundFactor, compareCoordinates67 } from '../../../../app-shared/coordinateComparison67.js'

// The comparison of 22 Dec 2026 (A1-PG7): original data on a local system, survey on Lo 29.
const PTS = [
  ['A10', 16347.77, 14833.59, -91494.97, 2148438.69], ['A11', 16337.89, 14817.49, -91505.00, 2148422.71],
  ['A1', 16459.81, 15016.17, -91381.19, 2148620.22], ['A5', 16137.54, 15213.38, -91701.45, 2148820.48],
  ['A6', 16025.50, 15030.80, -91621.34, 2148770.48], ['A9', 16267.20, 14882.90, -91574.84, 2148488.63],
  ['PG7', 16410.72, 15297.35, -91427.58, 2148901.77], ['PG6', 16330.15, 15346.66, -91507.47, 2148952.07],
].map(([name, yH, xH, yS, xS]) => ({ name, yH, xH, yS, xS }))

describe('gridToGroundFactor', () => {
  it('is the point scale and height factors of the Lo grid at the site', () => {
    const f = gridToGroundFactor({ y: -91500, x: 2148700, heightM: 1420 })
    expect((f.pointScale - 1) * 1e6).toBeCloseTo(103, 0)      // y^2 / 2R^2
    expect((f.heightFactor - 1) * 1e6).toBeCloseTo(223, 0)    // h / R
    expect((f.gridToGround - 1) * 1e6).toBeCloseTo(120, 0)    // ground longer than grid here
  })
  it('is one on the central meridian at sea level', () => {
    expect(gridToGroundFactor({ y: 0, x: 2148700, heightM: 0 }).gridToGround).toBe(1)
  })
  it('refuses a missing height', () => {
    expect(gridToGroundFactor({ y: 1, x: 1, heightM: NaN })).toBeNull()
  })
})

describe('compareCoordinates67 with a survey scale', () => {
  const k = gridToGroundFactor({ y: -91500, x: 2148700, heightM: 1420 }).gridToGround
  const plain = compareCoordinates67(PTS, 'B', { sideways: true })
  const reduced = compareCoordinates67(PTS, 'B', { sideways: true, surveyScale: k })
  const line = (r, a, b) => r.lines.find((l) => l.from === a && l.to === b)

  it('lengthens every survey distance by the factor and leaves the original ones alone', () => {
    const p = line(plain, 'A9', 'PG6'), q = line(reduced, 'A9', 'PG6')
    expect(q.fH).toBe(p.fH)
    expect(q.fS / p.fS).toBeCloseTo(k, 9)
  })
  it('can turn a passing line into a failing one (A9 - PG6 by about 6 cm)', () => {
    expect(line(plain, 'A9', 'PG6').distOk).toBe(true)
    expect(line(reduced, 'A9', 'PG6').distOk).toBe(false)
  })
  it('keeps the schedule differences raw and reports the factor', () => {
    const a = reduced.beacons.find((b) => b.name === 'A10')
    expect(a.dY).toBeCloseTo(-91494.97 - 16347.77, 6)
    expect(reduced.surveyScale).toBe(k)
    expect(plain.surveyScale).toBe(1)
  })
  it('does not change the swing', () => {
    expect(reduced.keptSwingSec === null ? null : Math.round(reduced.swingSec)).toBe(Math.round(plain.swingSec))
  })
})
