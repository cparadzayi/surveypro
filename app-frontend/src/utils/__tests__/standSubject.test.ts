import { describe, it, expect } from 'vitest'
import { withStandWord } from '../../../../app-shared/standSubject'
import {
  buildPlanDesignation, composeReportSurveyOf, designationPhrase, fullDesignationPhrase, surveyOfTitle,
} from '../planDesignation'
import { composeCertificateSurveyOf } from '../../data/dsgCertificatePatterns'
import { reportSurveyOfLine } from '../reportOnSurveyNarrativeGenerator'

const land = 'Hertfordshire of Fife Scott Block'
const project = { standNames: ['LOT B'], township: 'Hertfordshire', parentProperty: 'Fife Scott Block', district: 'Gwelo' }

describe('a lot is not a stand (Hertfordshire 525)', () => {
  it('is named by itself on every document', () => {
    const want = 'LOT B OF HERTFORDSHIRE OF FIFE SCOTT BLOCK'
    expect(reportSurveyOfLine(project as any)).toBe(`${want}, GWELO DISTRICT`)
    expect(composeCertificateSurveyOf(project)).toBe(`${want}, GWELO DISTRICT`)
    expect(buildPlanDesignation(['LOT B'], land)).toBe(want)
    expect(fullDesignationPhrase(land, ['LOT B'])).toBe(want)
    expect(surveyOfTitle(land, ['LOT B'])).toBe(`SURVEY OF ${want}`)
    expect(designationPhrase(land, ['LOT B'])).toBe('LOT B OF HERTFORDSHIRE')
  })
  it('keeps the word for the stands beside it, counted without the lot', () => {
    expect(withStandWord('403 - 405, LOT B')).toBe('Stands 403 - 405, LOT B')
    expect(composeReportSurveyOf({ ...project, standNames: ['5', 'LOT B'] })).toBe('Stand 5, LOT B of Hertfordshire of Fife Scott Block')
    expect(composeCertificateSurveyOf({ ...project, standNames: ['5', 'LOT B'] })).toMatch(/^STAND 5, LOT B /)
  })
  it('leaves stands, lettered ones included, as they were', () => {
    expect(withStandWord('973')).toBe('Stand 973')
    expect(withStandWord('271A')).toBe('Stand 271A')
    expect(withStandWord('REMAINDER')).toBe('REMAINDER')
    expect(withStandWord('403', 'Stands')).toBe('Stands 403')
  })
})

import { groupLots } from '../../../../app-shared/standSubject'

describe('two or more lots are named once, in ranges (Masunungure, Dec 2026)', () => {
  it('LOT 1, LOT 2, LOT 3, LOT 4 is LOTS 1-4', () => {
    expect(groupLots(['LOT 1', 'LOT 2', 'LOT 3', 'LOT 4'])).toEqual(['LOTS 1-4'])
    expect(withStandWord('LOT 3, LOT 1, LOT 4, LOT 2')).toBe('LOTS 1-4')
  })
  it('a gap breaks the range, lettered lots follow, the case is kept', () => {
    expect(withStandWord('Lot 1, Lot 2, Lot 5, Lot B')).toBe('Lots 1-2, 5, B')
  })
  it('one lot is left alone; stands keep their word', () => {
    expect(withStandWord('LOT B')).toBe('LOT B')
    expect(withStandWord('403 - 405, LOT 1, LOT 2')).toBe('Stands 403 - 405, LOTS 1-2')
  })
  it('the Masunungure designation', () => {
    const land = 'Subdivision C of Portion of Lot 4 of Portion of the Umsungwe Block'
    expect(designationPhrase(land, ['LOT 1', 'LOT 2', 'LOT 3', 'LOT 4'])).toBe('LOTS 1-4 OF SUBDIVISION C')
    expect(fullDesignationPhrase(land, ['LOT 1', 'LOT 2', 'LOT 3', 'LOT 4']))
      .toBe('LOTS 1-4 OF SUBDIVISION C OF PORTION OF LOT 4 OF PORTION OF THE UMSUNGWE BLOCK')
    expect(composeReportSurveyOf({ standNames: ['LOT 2', 'LOT 1', 'LOT 4', 'LOT 3'], township: land }))
      .toBe(`LOTS 1-4 of ${land}`)
  })
})
