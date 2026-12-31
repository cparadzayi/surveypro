import { describe, expect, it } from '@jest/globals'
import { bankersRound, signedCoordinate } from '../zim-geo.js'

describe("banker's rounding of a co-ordinate to 2 dp", () => {
  it('rounds every half centimetre to even, whatever the size of the co-ordinate', () => {
    for (const metres of [45000, 75959, 97083, 2143158, 2248005, 3999999]) for (let c = 0; c < 100; c++) for (const sign of [1, -1]) {
      const cents = metres * 100 + c
      const even = cents % 2 ? cents + 1 : cents
      const value = Number(`${metres}.${String(c).padStart(2, '0')}5`)
      expect(bankersRound(sign * value, 2)).toBe(sign * even / 100)
      expect(bankersRound(value + 0.001, 2)).toBe((cents + 1) / 100)
      expect(bankersRound(value - 0.001, 2)).toBe(cents / 100)
    }
  })
  it("prints the General Plan's outside figure as the Co-ordinate List does (maglas2283)", () => {
    expect(signedCoordinate(2248005.705)).toBe('+2248005,70') // 2283N: printed ,71
    expect(signedCoordinate(97083.215)).toBe('+97083,22') // 2283R: printed ,21
    expect(signedCoordinate(2247954.685)).toBe('+2247954,68') // 2835E: printed ,69
    expect(signedCoordinate(-103490.745)).toBe('-103490,74')
  })
})
