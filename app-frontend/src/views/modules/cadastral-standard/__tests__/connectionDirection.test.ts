/**
 * The Calculations' connecting data prints a connection's direction as the record does: the direction of the
 * straight line of beacons it lies on, rounded half-to-even to the nearest 10" (under 6000 m).
 * SR 237: SLE -> DB lies on DB-97Z with 1345A and REMA.
 */
import { describe, it, expect } from 'vitest'
import { connectingDataRows, connectionDirectionDeg, type LoPoint } from '../connections'

const pts = new Map<string, LoPoint>([
  ['DB', { Y: -103500.102, X: 2177217.773 }],
  ['SLE', { Y: -103494.170, X: 2176762.140 }],
  ['1345A', { Y: -103493.470, X: 2176708.740 }],
  ['REMA', { Y: -103493.380, X: 2176701.330 }],
  ['97Z', { Y: -103490.745, X: 2176499.202 }],
  ['SLC', { Y: -103573.210, X: 2176735.180 }],
] as any)

describe('connecting data direction', () => {
  it('SLE -> DB prints the direction of the line 97Z-DB, to the nearest 10"', () => {
    const [row] = connectingDataRows('973', [{ fromBeacon: 'SLE', toBeacon: 'DB' } as any], pts)
    expect(row.direction).toBe('359 15 10')
    expect(row.distance).toBe(455.67)
  })

  it('a connection on no line is still rounded to 10"', () => {
    const deg = connectionDirectionDeg(pts.get('SLC')!, pts.get('DB')!, pts)
    expect(Math.round(deg * 3600) % 10).toBe(0)
  })
})

describe('connecting data is worked out from the 2 dp co-ordinates (banker\'s)', () => {
  it('SR 237 SLE -> DB: the 3 dp ends give 455,6716 m, the 2 dp ones 455,6686 m; both letter 455,67', async () => {
    const { makeConnection, printedPoint } = await import('../connections')
    const pts = new Map<string, LoPoint>([
      ['SLE', { Y: -103494.17, X: 2176762.14 }],
      ['DB', { Y: -103500.102, X: 2177217.773 }],
    ])
    expect(printedPoint(pts.get('DB')!)).toEqual({ Y: -103500.1, X: 2177217.77 })
    const c = makeConnection('SLE', 'DB', pts)!
    expect(c.distanceM).toBe(455.67)
    const [r] = connectingDataRows('973', [c], pts)
    expect([r.toY, r.toX, r.dY, r.dX]).toEqual([-103500.1, 2177217.77, -5.93, 455.63])
  })

  it('a half rounds to even: 97Z\'s -103490,745 prints and computes as -103490,74', async () => {
    const { printedPoint } = await import('../connections')
    expect(printedPoint({ Y: -103490.745, X: 2177000.735 })).toEqual({ Y: -103490.74, X: 2177000.74 })
  })
})
