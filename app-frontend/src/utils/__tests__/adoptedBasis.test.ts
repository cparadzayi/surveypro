import { describe, it, expect } from 'vitest'
import { adoptedSurveyBasisText, adoptedBeaconsText, adoptedPointRef, isAdoptedBasis, srKey } from '../adoptedBasis'

// Worded as the surveyor's sample reports (Dec 2026) for a survey based on adopted stations and beacons.
const sr237 = {
  calibrationFrom: '236/2026',
  points: [
    { point_name: 'SLE', sr_number: '236/2026', status: 'F', description: '12mm iron peg in concrete' },
    { point_name: 'SCENIC', sr_number: '236/2026', status: 'F/WS', description: '12mm iron peg' },
    { point_name: 'DB', sr_number: '236/2026', status: 'F', description: '12mm iron peg and cairn' },
    { point_name: '97Z', sr_number: '236/2026', status: 'F', description: '12mm iron peg in concrete' },
  ].map(adoptedPointRef),
  ownSrNumbers: ['236/2026', '237/2026'],
}

describe('a survey based on an earlier survey of the surveyor', () => {
  it('SR 237: Survey based on names the calibration and the station, and the base station', () => {
    expect(adoptedSurveyBasisText(sr237, 'Lo 29°', 'using TRIMBLE GNSS RTK equipment', true)).toBe(
      'Trig Lo 29° by adopting Calibration Parameters and station SCENIC from my previous survey S.R. 236/2026. '
      + 'SCENIC was occupied as a base station in a RTK GPS survey, using TRIMBLE GNSS RTK equipment.')
  })

  it('SR 237: the adopted beacons, in ascending order', () => {
    expect(adoptedBeaconsText(sr237)).toBe('Beacons 97Z, DB and SLE were adopted from my previous survey S.R. 236/2026.')
  })

  it('the Kandodo sample: a calibration and station from one survey, another station from a second', () => {
    const basis = {
      calibrationFrom: 'S.R. 79/2019',
      points: [
        { name: 'BM1', srNumber: '79/2019', isStation: true },
        { name: 'St1k', srNumber: '46/2023', isStation: true },
        { name: 'C1', srNumber: '50/2024', isStation: false }, { name: 'D1', srNumber: '50/2024', isStation: false },
        { name: 'J1', srNumber: '48/2024', isStation: false },
      ],
      ownSrNumbers: ['79/2019', '46/2023', '50/2024', '48/2024'],
    }
    expect(adoptedSurveyBasisText(basis, 'Lo 31°', '', true)).toBe(
      'Trig Lo 31° by adopting Calibration Parameters and station BM1 from my previous survey S.R. 79/2019. '
      + 'Station St1k was adopted from my previous survey S.R. 46/2023. '
      + 'BM1 and St1k were occupied as base stations in a RTK GPS survey.')
    expect(adoptedBeaconsText(basis)).toBe(
      'Beacons C1 and D1 were adopted from my previous survey S.R. 50/2024. Beacon J1 was adopted from my previous survey S.R. 48/2024.')
  })

  it('cites someone else\'s survey as "previous survey"', () => {
    expect(adoptedBeaconsText({ points: [{ name: 'X1', srNumber: '12/2001', isStation: false }], ownSrNumbers: ['236/2026'] }))
      .toBe('Beacon X1 was adopted from previous survey S.R. 12/2001.')
  })

  it('adds nothing for a survey that adopts nothing', () => {
    expect(adoptedSurveyBasisText({ points: [] }, 'Lo 29°', '', true)).toBe('')
    expect(isAdoptedBasis({ points: [] })).toBe(false)
    expect(isAdoptedBasis(undefined)).toBe(false)
  })

  it('compares record numbers however they are written', () => {
    expect(srKey('S.R. 236/2026')).toBe(srKey('236 / 2026'))
    expect(srKey('SR236/2026')).toBe('236/2026')
  })
})

describe('the Report on Survey entries', () => {
  it('prints Adopted beacons, not Found beacons NIL, on a survey based on an earlier one with nothing found', async () => {
    const { generateNarrativeReportOnSurveyPDF } = await import('../reportOnSurveyNarrativeGenerator')
    const data: any = { srNumber: '237/2026', purpose: { type: 'private-land', reference: '' }, surveyBasis: {}, beacons: [],
      curvilinearBoundaries: { applicable: false }, unusualOccurrences: '' }
    const r = await generateNarrativeReportOnSurveyPDF(data, { surveyorName: 'C. Paradzayi', licenseNumber: '', firm: '', address: '',
      surveyDate: '2026-09-30', surveyOf: 'x', loZone: 29, instrumentDescription: 'TRIMBLE GNSS RTK', adopted: sr237 } as any)
    const text = Buffer.from(new Uint8Array(await r.pdf.arrayBuffer())).toString('latin1').replace(/\) Tj\s*[^(]*\(/g, ' ')
    expect(text).toContain('Adopted beacons')
    expect(text).not.toContain('Found beacons')
    expect(text).toMatch(/by adopting Calibration Parameters and station SCENIC/)
    expect(text).toMatch(/97Z, DB and SLE were adopted/)
  })
})
