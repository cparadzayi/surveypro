import { describe, expect, it } from 'vitest'
import readings from './fixtures/searchScan.json'
import { readSearch } from '../searchExtract'
import type { ScanReadings } from '../permitExtract'

// What Windows really read off Masunungure's search: a working plan, the 2026 title deed, the 1948 diagram, a General Plan.
const scan = readings as ScanReadings
const LAND = 'Subdivision C of Lot 4 of the Umsungwe Block'
const read = (s = scan, land = LAND) => readSearch(s, [Array(12).fill(2125), Array(12).fill(3250)], land)
const changed = (from: RegExp, to: string, only?: number) => scan.map((r, i) => (only === undefined || only === i ? r.map((p) => p.map((l) => ({ ...l, t: l.t.replace(from, to) }))) : r))

describe('readSearch', () => {
  it('reads the diagram deed and the area off the title deed', () => {
    expect(read()).toMatchObject({ deed: { value: '1174/48', page: 3 }, area: '2.0234 ha' })
    expect(read(scan, 'Subdivision C of Portion of Lot 4 of Portion of the Umsungwe Block').deed?.value).toBe('1174/48')
  })

  it('takes nothing from the deed of other land', () => {
    expect(read(scan, 'Subdivision D of Lot 4 of the Umsungwe Block').deed).toBeUndefined()
    expect(read(scan, 'Subdivision C of Lot 5 of the Umsungwe Block').deed).toBeUndefined()
    expect(read(scan, '').deed).toBeUndefined()
  })

  it('takes no number the readings disagree on, or that its own date contradicts', () => {
    expect(read(changed(/174\/48|74\/48/, '774/48', 0)).deed).toBeUndefined()
    expect(read(changed(/May 1948/, 'May 1946')).deed).toBeUndefined()
  })

  it('finds the diagram and where its handwritten numbers stand, and does not read them', () => {
    const { diagrams } = read()
    expect(diagrams.map((d) => d.page)).toEqual([7])
    const { number, land, panel } = diagrams[0].parts
    // measured on the page: "S.G. No. 195/48" from 0.68 across, 0.07 to 0.10 widths down; the panel's numbers 1.46 to 1.60
    expect(number.x).toBeLessThan(0.68); expect(number.y).toBeLessThan(0.07); expect(number.y + number.h).toBeGreaterThan(0.11)
    expect(land!.y).toBeLessThan(1.2); expect(land!.y + land!.h).toBeGreaterThan(1.28)
    expect(panel.y).toBeLessThan(1.46); expect(panel.y + panel.h).toBeGreaterThan(1.62)
    expect(JSON.stringify(read())).not.toMatch(/355|4526|1846/)
  })
})
