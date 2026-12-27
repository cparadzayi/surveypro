import { describe, it, expect } from 'vitest'
import { formatSwing } from '../dms'

describe('formatSwing: a swing in degrees, minutes and whole seconds (the Surveyor-General\'s form)', () => {
  it('signs it and never wraps it into [0, 360)', () => {
    expect(formatSwing(1908.9)).toBe('+0°31\'49"')
    expect(formatSwing(-95.7)).toBe('-0°01\'36"')
    expect(formatSwing(-7200)).toBe('-2°00\'00"')
    expect(formatSwing(599.3)).toBe('+0°09\'59"')
  })
  it('rounds the seconds half to even and carries into the minute and degree', () => {
    expect(formatSwing(2.5)).toBe('+0°00\'02"')
    expect(formatSwing(3.5)).toBe('+0°00\'04"')
    expect(formatSwing(3599.6)).toBe('+1°00\'00"')
  })
  it('gives a swing that rounds to nothing no sign', () => {
    expect(formatSwing(0.4)).toBe('0°00\'00"')
    expect(formatSwing(-0.5)).toBe('0°00\'00"')
  })
})

describe('the comparison table\'s directions and swing, to the whole second', async () => {
  const { formatDirectionWhole, printedSwingSec } = await import('../dms')
  it('prints a direction to the whole second, banker\'s, in [0, 360)', () => {
    expect(formatDirectionWhole(170 + 5 / 60 + 48.4 / 3600)).toBe('170°05\'48"')
    expect(formatDirectionWhole(55 + 19 / 60 + 4.4 / 3600)).toBe('55°19\'04"')
    expect(formatDirectionWhole(359 + 59 / 60 + 59.7 / 3600)).toBe('0°00\'00"')
  })
  it('gives the swing as the difference of the two printed directions', () => {
    // 55°19'04.8" -> 55°19'05", 55°50'53.7" -> 55°50'54": 31'49"
    const o = 55 + 19 / 60 + 4.8 / 3600, s = 55 + 50 / 60 + 53.7 / 3600
    expect(printedSwingSec(o, s)).toBe(31 * 60 + 49)
    // across north: 359°59'50" to 0°00'10" is +20", not -359°59'40"
    expect(printedSwingSec(359 + 59 / 60 + 50 / 3600, 10 / 3600)).toBe(20)
    expect(printedSwingSec(10 / 3600, 359 + 59 / 60 + 50 / 3600)).toBe(-20)
  })
})
