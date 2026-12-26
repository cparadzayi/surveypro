import { describe, it, expect } from 'vitest'
import { edgeCompliance, coordinateComparison } from '../si727.js'

// The comparison of 22 Dec 2026 (A1-PG7): original data on a local system, survey on Lo 29.
const PTS = [
  ['A10', 16347.77, 14833.59, -91494.97, 2148438.69], ['A11', 16337.89, 14817.49, -91505.00, 2148422.71],
  ['A1', 16459.81, 15016.17, -91381.19, 2148620.22], ['A5', 16137.54, 15213.38, -91701.45, 2148820.48],
  ['A6', 16025.50, 15030.80, -91621.34, 2148770.48], ['A9', 16267.20, 14882.90, -91574.84, 2148488.63],
  ['PG7', 16410.72, 15297.35, -91427.58, 2148901.77], ['PG6', 16330.15, 15346.66, -91507.47, 2148952.07],
].map(([name, yH, xH, yS, xS]) => ({ name: name as string, yH: yH as number, xH: xH as number, yS: yS as number, xS: xS as number }))

describe('edge compliance judges what SI 727 judges: para 7(5) on distances only', () => {
  const edges = edgeCompliance(PTS, 'B')
  const verdict = coordinateComparison(PTS, 'B')

  it('decides every line by its distance alone', () => {
    for (const r of edges.rows) expect(r.pass).toBe(r.distOk)
    expect(edges.rows.some((r: any) => 'sideOk' in r || 'side' in r)).toBe(false)
    expect(edges.summary.distPass).toBe(19)
  })
  it('sets aside A6 and A9, and no longer leaves PG7 - PG6 unresolved by its swing', () => {
    expect(verdict.verdict.rejected.sort()).toEqual(['A6', 'A9'])
    expect(verdict.verdict.unresolved).toEqual([])
    const st = Object.fromEntries(verdict.pts.map((p: any) => [p.name, p.finalStatus]))
    expect(st.PG7).toBe('ACCEPT'); expect(st.PG6).toBe('ACCEPT')
  })
  it('still lists each line\'s swing less the common swing of the beacons kept, for judgement', () => {
    const l = edges.rows.find((r: any) => r.from === 'PG7' && r.to === 'PG6')
    expect(Math.round(edges.summary.networkSwingSec)).toBeGreaterThan(1990)
    expect(Math.round(edges.summary.networkSwingSec)).toBeLessThan(2030)
    expect(l.swingResidSec).toBeGreaterThan(550)
  })
})
