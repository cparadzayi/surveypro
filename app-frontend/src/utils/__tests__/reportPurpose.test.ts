import { describe, it, expect } from 'vitest'
import { purposeSentence, purposeStatement } from '../reportPurpose'

describe('the authority cited in the Purpose of the Report on Survey', () => {
  it('puts a bare reference under its statutory term', () => {
    expect(purposeSentence('state-land', 'LI 12/2026')).toBe(
      'Subdivision of State land, letter of instruction reference LI 12/2026.')
    expect(purposeStatement('state-land', 'LI 12/2026')).toBe(
      '(a) Subdivision of State land, letter of instruction reference: LI 12/2026')
  })

  it('prints "in terms of ..." as typed, never as a letter of instruction', () => {
    const order = 'In terms of an Order of the High Court of Zimbabwe, Case No. HCH 4691/24.'
    expect(purposeSentence('state-land', order)).toBe(
      'Subdivision of State land, in terms of an Order of the High Court of Zimbabwe, Case No. HCH 4691/24.')
    expect(purposeStatement('state-land', order)).toBe(
      '(a) Subdivision of State land, in terms of an Order of the High Court of Zimbabwe, Case No. HCH 4691/24')
  })

  it('cites nothing when no reference is given', () => {
    expect(purposeSentence('state-land', ' ')).toBe('Subdivision of State land.')
  })
})
