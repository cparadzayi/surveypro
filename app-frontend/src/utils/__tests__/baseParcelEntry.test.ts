import { describe, it, expect } from 'vitest'
import { parseCorners, parseRingNames, capeEntry, entryPrecision, ringSummary } from '../baseParcelEntry'

describe('parseCorners', () => {
  it('reads named corners with co-ordinates, names alone, and skips a header', () => {
    expect(parseCorners('Name, Y, X\nSLE\nR1, -103512.40, 2176480.11\n\nR2\t-103500\t2176480')).toEqual({
      corners: [{ name: 'SLE' }, { name: 'R1', y: -103512.40, x: 2176480.11 }, { name: 'R2', y: -103500, x: 2176480 }],
    })
  })

  it('names the line it cannot read', () => {
    expect(parseCorners('A, 1, 2\nB, 1\nC').error).toMatch(/Line 2 \(B\)/)
    expect(parseCorners('A, 1, 2\nB, 1, x').error).toMatch(/Line 2/)
  })
})

describe('parseRingNames', () => {
  it('takes spaces, commas and dashes between names', () => {
    expect(parseRingNames('A B, C;D')).toEqual(['A', 'B', 'C', 'D'])
    expect(parseRingNames('1345A-SLE-1345C')).toEqual(['1345A', 'SLE', '1345C'])
  })
})

describe('capeEntry', () => {
  // A search in metres, Lo-signed, shifted from Lo by a constant: the fit is a pure shift.
  const shift = { y: -103000, x: 2176000 }
  const lo = { T1: [-103100, 2176100], T2: [-102900, 2175950], A: [-103010, 2176010], B: [-103000, 2176010], C: [-103000, 2176020], D: [-103010, 2176020] } as Record<string, [number, number]>
  const pointsText = Object.entries(lo).map(([n, [y, x]]) => `${n}, ${y - shift.y}, ${x - shift.x}`).join('\n')

  it('converts the corners through the common points and keeps the search as received', () => {
    const e = capeEntry({ pointsText, unit: 'metre', frame: 'lo', commonText: `T1, ${lo.T1.join(', ')}\nt2, ${lo.T2.join(', ')}`, ringText: 'A B C D' })
    e.corners.forEach((c, i) => {
      const [y, x] = lo['ABCD'[i]]
      expect(c.name).toBe('ABCD'[i])
      expect(c.y).toBeCloseTo(y, 6)
      expect(c.x).toBeCloseTo(x, 6)
    })
    expect(e.residualMaxM).toBeCloseTo(0, 6)
    expect(e.original.map(p => p.name).sort()).toEqual(['A', 'B', 'C', 'D', 'T1', 'T2'])
    expect(e.note).toMatch(/through T1, T2; scale 1\.000000/)
  })

  it('reads common points given southing first', () => {
    const e = capeEntry({ pointsText, unit: 'metre', frame: 'lo', commonText: `T1, ${[...lo.T1].reverse().join(', ')}\nT2, ${[...lo.T2].reverse().join(', ')}`, ringText: 'A B C' })
    expect(e.corners[0].y).toBeCloseTo(lo.A[0], 6)
  })

  it('refuses what it cannot convert, in the surveyor\'s words', () => {
    const base = { pointsText, unit: 'metre' as const, frame: 'lo' as const }
    expect(() => capeEntry({ ...base, commonText: `T1, ${lo.T1.join(', ')}`, ringText: 'A B C' })).toThrow(/At least two common points/)
    expect(() => capeEntry({ ...base, commonText: `T1, ${lo.T1.join(', ')}\nT9, 1, 2`, ringText: 'A B C' })).toThrow(/T9 is not among/)
    expect(() => capeEntry({ ...base, commonText: `T1, ${lo.T1.join(', ')}\nT2, ${lo.T2.join(', ')}`, ringText: 'A B Z' })).toThrow(/Corner Z/)
    expect(() => capeEntry({ ...base, commonText: `T1, ${lo.T1.join(', ')}\nT2`, ringText: 'A B C' })).toThrow(/Common point T2: give its Lo/)
  })
})

describe('entryPrecision', () => {
  it('is 0,005 m for a 2 dp list, else the residual to the centimetre above', () => {
    expect(entryPrecision()).toBe(0.005)
    expect(entryPrecision(0.003)).toBe(0.005)
    expect(entryPrecision(0.041)).toBe(0.05)
    expect(entryPrecision(0.12)).toBe(0.12)
  })
})

describe('ringSummary', () => {
  it('gives area and perimeter of the corners with co-ordinates', () => {
    expect(ringSummary([{ name: 'A', y: 0, x: 0 }, { name: 'B', y: 10, x: 0 }, { name: 'C', y: 10, x: 20 }, { name: 'D', y: 0, x: 20 }]))
      .toEqual({ areaM2: 200, perimeterM: 60, count: 4 })
    expect(ringSummary([{ name: 'A' }, { name: 'B', y: 1, x: 1 }])).toBeNull()
  })
})
