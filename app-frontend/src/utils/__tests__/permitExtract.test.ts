import { describe, expect, it } from 'vitest'
import raw from './fixtures/permitScan.json'
import { parseArea, parsePermitLots } from '../permitCheck'
import { readPermit, type ScanLine, type ScanReadings } from '../permitExtract'

/** The two readings of the City of Gweru's permit S05/2026 as Windows made them, misreadings and all. */
const gweru: ScanReadings = (raw as any[][][]).map((r) => r.map((p) => p.map(([t, x, y, h, right]: any) => ({ t, x, y, h, r: right }))))
/** One page, a line of text to a row. */
const page = (...lines: string[]): ScanReadings => [[lines.map((t, i): ScanLine => ({ t, x: 100, y: i * 50, h: 25, r: 100 + t.length * 12 }))]]

describe('reading a scanned permit', () => {
  it('reads every detail of the Masunungure permit', () => {
    const { found, doubts } = readPermit(gweru)
    expect(found).toEqual({
      number: 'S05/2026', authority: 'City of Gweru', date: '2026-11-18', land: 'Subdivision C of Lot 4 of the Umsungwe Block', deedNo: '0382/2026',
      owners: 'M. Masunungure, C. Mujuru & M. Mhone', area: '2.0 ha', lodgeMonths: '12',
      lots: 'Lot 1, 4000\nLot 2, 4000\nLot 3, 4000\nLot 4, 4000\nRemainder, 4000',
    })
    expect(doubts).toEqual(['The year of the date is not clear on the scan; 2026 is from the permit number.'])
    expect(parsePermitLots(found.lots!).unread).toEqual([])
    expect(parseArea(found.area!)).toBe(20000)
  })

  it('takes the letter\'s date, not one inside a sentence', () => {
    expect(readPermit(page('held on 9 November 2026', '3 March 2025', 'Permit No. 7/2025')).found).toMatchObject({ date: '2025-03-03', number: '7/2025' })
    expect(readPermit(page('considered at its meeting held on 9 November 2026')).found.date).toBeUndefined()
  })

  it('takes the authority from the letterhead only', () => {
    expect(readPermit(page('VUNGU RURAL DISTRICT COUNCIL')).found.authority).toBe('Vungu Rural District Council')
    expect(readPermit(page('granted in writing by the Gweru City Council, on request')).found.authority).toBeUndefined()
  })

  it('does not guess a year it cannot support', () => {
    expect(readPermit(page('18 Novenib r 2 26')).found.date).toBeUndefined()
  })

  it('says when one lot has two areas, or none', () => {
    const { found, doubts } = readPermit(page('Lot 1 of X measuring 4000 m2', 'Lot 1', '±4100 sq.m.', 'Lot 2 of X measuring', 'Stand 12 of X measuring 1 250 m2'))
    expect(found.lots).toBe('Lot 1, 4000\nLot 2\nStand 12, 1250')
    expect(doubts).toEqual(expect.arrayContaining(['Lot 1 reads as 4000 and 4100 m² in different places.', 'The area of Lot 2 could not be read.']))
  })

  it('does not take a condition naming a lot for a lot', () => {
    expect(readPermit(page('Lot 4 of the Umsungwe Block shall be fenced', 'Lots 1-4 of Subdivision C')).found.lots).toBeUndefined()
  })

  it('finds nothing in a paper that is not a permit', () => {
    expect(readPermit(page('Dear Sir', 'Thank you'))).toEqual({ found: {}, doubts: [] })
    expect(readPermit([])).toEqual({ found: {}, doubts: [] })
  })
})
