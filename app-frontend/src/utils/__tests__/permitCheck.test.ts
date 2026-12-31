import { describe, expect, it } from 'vitest'
import {
  blankPermit, checkPermit, citesNumber, landForSetup, lodgeBy, parseArea, parsePermitLots, permitFillsProject, permitFrom, permitReference, permitWarnings, referenceFromPermit, surveyFacts,
  type PermitDetails, type SurveyFacts,
} from '../permitCheck'

/** Masunungure, Subdivision C of Lot 4: the permit as issued, and the survey as its record stated it. */
const permit: PermitDetails = {
  ...blankPermit(), number: 'S05/2026', authority: 'City of Gweru', date: '2026-11-18', land: 'Subdivision C of Lot 4 of the Umsungwe Block', deedNo: '0382/2026',
  owners: 'M. Masunungure, C. Mujuru & M. Mhone', area: '2.0 ha', lots: 'Lots 1-4, 4000\nThe Remainder of Subdivision C, 4000 m²', lodgeMonths: '12',
}
const survey: SurveyFacts = {
  land: 'Subdivision C of Portion of Lot 4 of Portion of the Umsungwe Block', deeds: [], client: 'Mrs Masunungure', reference: 'SD/06', surveyDate: '2026-12-22',
  parcels: [
    { name: 'LOT 1', kind: 'lot', areaM2: 3657.1 }, { name: 'LOT 2', kind: 'lot', areaM2: 3657.9 }, { name: 'LOT 3', kind: 'lot', areaM2: 3671.7 },
    { name: 'LOT 4', kind: 'lot', areaM2: 3670.4 }, { name: 'REM', kind: 'remainder', areaM2: 3653.3 }, { name: 'ROAD', kind: 'road', areaM2: 1911.3 },
  ],
}
const today = new Date(2026, 11, 31)
const run = (p: Partial<PermitDetails> = {}, s: Partial<SurveyFacts> = {}) => checkPermit({ ...permit, ...p }, { ...survey, ...s }, today)
const topics = (level: string, f = run()) => f.filter((x) => x.level === level).map((x) => x.topic)
const text = (topic: string, f = run()) => f.filter((x) => x.topic === topic).map((x) => x.text).join('\n')

describe('permit check', () => {
  it('finds what differs on Masunungure, and what agrees', () => {
    expect(topics('differs')).toEqual(['Permit number', 'Name of the land', 'Title deed', 'Owners'])
    expect(topics('agrees')).toEqual(['Dates', 'Lots', 'Areas', 'Total area'])
    expect(text('Permit number')).toContain('cites "SD/06", but the permit is S05/2026')
    expect(text('Areas')).toContain('Lot 1: permit 4 000 m², survey 3 657 m² (-8.6%)')
    expect(text('Total area')).toBe("The lots, remainder and road add up to 20 222 m², which is the permit's 2.0 ha as written. Type the area on the title deed for a closer check.")
    expect(text('Lodging deadline')).toBe('Lodge by 18/11/2027, 322 days from today.')
  })

  it('is silent once the documents are put right', () => {
    const right = run({}, {
      reference: 'Permit S05/2026 dated 18 November 2026', land: 'Subdivision C of Lot 4 of The Umsungwe Block, Gwelo District',
      deeds: ['Deed 0382/2026'], client: 'M Masunungure, C Mujuru and M Mhone',
    })
    expect(topics('differs', right)).toEqual([])
    expect(permitWarnings(right)).toEqual([])
  })

  it('allows each lot 10% either way from the planned layout', () => {
    const lot = (areaM2: number) => run({ lots: 'Lot 1, 4000' }, { parcels: [{ name: 'LOT 1', kind: 'lot', areaM2 }] })
    for (const a of [3600, 4000, 4400]) expect(topics('differs', lot(a))).not.toContain('Areas')
    for (const a of [3599.9, 4400.1]) expect(topics('differs', lot(a))).toContain('Areas')
    const mixed = run({ lots: 'Lot 1, 4000\nLot 2, 5000' })
    expect(text('Areas', mixed)).toContain('Outside the 10% variance allowed from the planned layout: Lot 2: permit 5 000 m², survey 3 658 m² (-26.8%).')
    expect(text('Areas', mixed)).toContain('Within the 10% variance allowed from the planned layout: Lot 1')
  })

  it('names a lot missing from either side', () => {
    const f = run({ lots: 'Lots 1-3, 4000\nLot 5, 4000' })
    expect(text('Lots', f)).toBe('On the permit but not surveyed: Lot 5.\nSurveyed but not on the permit: LOT 4.')
    expect(topics('agrees', run({ lots: 'Stand 973, 500' }, { parcels: [{ name: '973', kind: 'lot', areaM2: 500 }] }))).toContain('Lots')
  })

  it('leaves a settled difference out of the warning until either side changes', () => {
    const land = run().find((f) => f.topic === 'Name of the land')!
    expect(permitWarnings(run())[0]).toContain('Name of the land')
    expect(permitWarnings(run({ settled: [land.key] }))[0]).not.toContain('Name of the land')
    expect(permitWarnings(run({ settled: [land.key] }, { land: 'Subdivision D' }))[0]).toContain('Name of the land')
  })

  it('cites the permit in the report: filled when empty, asked when something else is there', () => {
    const text = 'S05/2026 of the City of Gweru, dated 18 November 2026'
    expect(permitReference(permit, ' ')).toEqual({ number: 'S05/2026', text, fill: true })
    expect(permitReference(permit, 'SD/06')).toEqual({ number: 'S05/2026', text, fill: false })
    expect(permitReference(permit, text)).toBeNull()
    expect(permitReference({ ...permit, authority: '' }, '')!.text).toBe('S05/2026 dated 18 November 2026')
    expect(permitReference({ ...permit, authority: 'The Vungu Rural District Council', date: '' }, '')!.text).toBe('S05/2026 of the Vungu Rural District Council')
    expect(permitReference(permit, 'Permit S05/2026 dated 18 November 2026')).toBeNull()
    expect(permitReference(null, '')).toBeNull()
    expect(permitReference({ ...permit, number: '' }, '')).toBeNull()
    const settled = [run().find((f) => f.topic === 'Permit number')!.key]
    expect(permitReference({ ...permit, settled }, 'SD/06')).toBeNull()
    expect(permitReference({ ...permit, settled }, 'SD/07')).not.toBeNull()
  })

  it('replaces the saved report\'s reference, but not another authority or one left on purpose', () => {
    const text = 'S05/2026 of the City of Gweru, dated 18 November 2026'
    expect(referenceFromPermit(permit, 'SD/06')).toBe(text)
    expect(referenceFromPermit(permit, '')).toBe(text)
    expect(referenceFromPermit(permit, 'S05/2026')).toBeNull()
    expect(referenceFromPermit(permit, 'in terms of an Order of the High Court of Zimbabwe')).toBeNull()
    expect(referenceFromPermit(null, 'SD/06')).toBeNull()
    const settled = [run().find((f) => f.topic === 'Permit number')!.key]
    expect(referenceFromPermit({ ...permit, settled }, 'SD/06')).toBeNull()
  })

  it('fills an empty deed number and client, and only offers to replace what is there', () => {
    expect(permitFillsProject(run())).toEqual({ deedOfTransferNo: '0382/2026' })
    expect(run().find((f) => f.topic === 'Owners')!.use).toEqual({ fields: { clientName: permit.owners }, empty: false })
    expect(permitFillsProject(run({}, { client: '' }))).toEqual({ deedOfTransferNo: '0382/2026', clientName: permit.owners })
    expect(permitFillsProject(run({}, { deeds: ['810/74'] }))).toEqual({})
    const settled = [run().find((f) => f.topic === 'Title deed')!.key]
    expect(permitFillsProject(run({ settled }))).toEqual({})
    // Once filled, there is nothing left to say of them.
    expect(topics('differs', run({}, { deeds: ['0382/2026'], client: permit.owners }))).toEqual(['Permit number', 'Name of the land'])
  })

  it('puts the permit\'s land into the setup\'s two boxes, and it then agrees', () => {
    const land = landForSetup(permit.land, 'Subdivision C')
    expect(land).toEqual({ township: 'Subdivision C', parentProperty: 'Lot 4 of the Umsungwe Block' })
    const facts = surveyFacts({ township: land.township, parent_property: land.parentProperty }, {}, [])
    expect(topics('agrees', run({}, { land: facts.land }))).toContain('Name of the land')
    expect(landForSetup('Lot 7 of Testvale', '')).toEqual({ township: '', parentProperty: 'Lot 7 of Testvale' })
    expect(landForSetup('Stand 87 Brackenhurst Township', 'Brackenhurst Township')).toEqual({ township: 'Brackenhurst Township', parentProperty: 'Stand 87 Brackenhurst Township' })
  })

  it('checks only what was typed, and waits for what is not there yet', () => {
    expect(checkPermit(blankPermit(), survey, today)).toEqual([])
    expect(permitFrom({ number: ' ', settled: ['x'] })).toBeNull()
    expect(permitFrom(undefined)).toBeNull()
    expect(topics('differs', run({ land: '', deedNo: '', owners: '' }, { reference: null, parcels: [] }))).toEqual([])
  })

  it('compares the dates', () => {
    expect(topics('differs', run({}, { surveyDate: '2026-11-01' }))).toContain('Dates')
    expect(checkPermit(permit, survey, new Date(2027, 10, 19)).filter((f) => f.level === 'differs').map((f) => f.topic)).toContain('Lodging deadline')
    expect(checkPermit(permit, survey, new Date(2027, 10, 18, 23)).find((f) => f.topic === 'Lodging deadline')!.text).toContain('0 days')
    expect(lodgeBy('2026-08-31', '6')).toEqual(new Date(2027, 1, 28))
    expect(lodgeBy('2026-08-31', '')).toBeNull()
  })

  it('cites the number itself, not one that contains it', () => {
    expect(citesNumber('Permit s.05/2026 of 18 Nov', 'S05/2026')).toBe(true)
    for (const other of ['SD05/2026', 'SS05/2026', 'S05/20261', '', 'S05']) expect(citesNumber(other, 'S05/2026')).toBe(false)
  })

  it('adds the surveyed pieces up against the area on the deed, to the figures it is written in', () => {
    const total = (over: Partial<PermitDetails>, facts: Partial<SurveyFacts> = {}) => run(over, facts).filter((f) => f.topic === 'Total area').map((f) => [f.level, f.text])
    expect(total({ deedArea: '2.0234 ha' })).toEqual([['differs', "The lots, remainder and road add up to 20 222 m², 12 m² under the title deed's 2.0234 ha (0.06%)."]])
    expect(total({ deedArea: '2.0222 ha' })).toEqual([['agrees', "The lots, remainder and road add up to 20 222 m², which is the title deed's 2.0222 ha as written."]])
    expect(total({ deedArea: '20 222' })[0][1]).toContain("title deed's 20 222 m² as written")
    expect(total({ deedArea: '2.02 ha' })[0][0]).toBe('agrees')
    expect(total({ deedArea: '1.9 ha' })[0][1]).toContain('over the title deed')
    // Without a remainder the permit's figure says nothing, but the deed's is still to be made up.
    const lots = { parcels: survey.parcels.filter((p) => p.kind === 'lot') }
    expect(total({}, lots)).toEqual([])
    expect(total({ deedArea: '2.0234 ha' }, lots)[0][1]).toContain('No remainder is digitised.')
    const key = run({ deedArea: '2.0234 ha' }).find((f) => f.topic === 'Total area')!.key
    expect(run({ deedArea: '2.0234 ha', settled: [key] }).find((f) => f.topic === 'Total area')!.settled).toBe(true)
  })

  it('reads areas as they are written', () => {
    for (const [t, v] of [['4000', 4000], ['4 000 m²', 4000], ['4,000 sq.m.', 4000], ['3657,1', 3657.1], ['2.0 Ha.', 20000], ['0,4 ha', 4000], ['about 4', null], ['', null]] as const) {
      expect(parseArea(t)).toBe(v)
    }
  })

  it('reads the lots, and says which lines it could not', () => {
    const { lots, unread } = parsePermitLots('Lots 1-2, 4 000\n\nLot 7\nLot 8, big\nLots 9-3, 10')
    expect(lots).toEqual([{ name: 'Lot 1', areaM2: 4000 }, { name: 'Lot 2', areaM2: 4000 }, { name: 'Lot 7', areaM2: null }])
    expect(unread).toEqual(['Lot 8, big', 'Lots 9-3, 10'])
  })

  it('takes the survey facts from the project, the steps and the parcels', () => {
    const square = (s: number) => ({ type: 'MultiPolygon', coordinates: [[[[0, 0], [0, s], [s, s], [s, 0], [0, 0]]]] })
    const f = surveyFacts(
      { township: 'Subdivision C', parent_property: 'Lot 4 of X', client_name: 'A B', deed_of_transfer_no: '12/2020', survey_date: '2026-01-01' },
      { 'project-setup': { survey_date: '2026-12-22' }, 'report-on-survey': { report_data: { purpose: { reference: 'S05/2026' } } } },
      [{ stand: 'LOT 1', geom: square(10) }, { stand: 'REM', geom: square(20) }, { stand: 'ROAD', geom: square(5) }, { stand: 'Outside Figure', geom: square(99) }])
    expect(f).toMatchObject({ land: 'Subdivision C of Lot 4 of X', deeds: ['12/2020'], client: 'A B', reference: 'S05/2026', surveyDate: '2026-12-22' })
    expect(f.parcels).toEqual([{ name: 'LOT 1', kind: 'lot', areaM2: 100 }, { name: 'REM', kind: 'remainder', areaM2: 400 }, { name: 'ROAD', kind: 'road', areaM2: 25 }])
    expect(surveyFacts({}, {}, []).reference).toBeNull()
  })
})
