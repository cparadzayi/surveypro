import { describe, it, expect } from 'vitest'
import { SURVEY_TYPES, isSurveyType, surveyTypeLabel, reportSurveyType, withProjectSurveyType } from '../surveyTypes'
import { buildReportDataFromWorkflow } from '../reportDataFromWorkflow'
import { purposeDescriptor } from '../reportPurpose'

describe('survey types: one list, chosen in Project Setup', () => {
  it('every type of the list is one the Report on Survey states under its own SI 727 subcategory', () => {
    for (const { value } of SURVEY_TYPES) {
      const d = purposeDescriptor(value)
      // only the listed (g) types fall under "others"; none falls through to the raw value
      expect(d.sub).not.toBe(value)
    }
  })

  it('the project type wins over what the report saved', () => {
    expect(reportSurveyType('state-land', 'private-land')).toBe('state-land')
  })

  it('a project with no type of the list keeps the report’s', () => {
    expect(reportSurveyType('', 'private-land')).toBe('private-land')
    expect(reportSurveyType('Cadastral', 'servitude')).toBe('servitude')
    expect(reportSurveyType(undefined, undefined)).toBe('')
  })

  it('labels', () => {
    expect(surveyTypeLabel('state-land')).toBe('Subdivision of State Land')
    expect(surveyTypeLabel('Cadastral')).toBe('Cadastral')
    expect(isSurveyType('amended-title')).toBe(true)
  })

  it('the record reads the report with the project type and leaves the saved one alone', () => {
    const saved = { purpose: { type: 'private-land', reference: 'sd34' }, beacons: [] }
    const ws = { step_data: { 'report-on-survey': { report_data: saved } } }
    const r = buildReportDataFromWorkflow(ws, 'state-land')
    expect(r?.purpose.type).toBe('state-land')
    expect(r?.purpose.reference).toBe('sd34')
    expect(saved.purpose.type).toBe('private-land')
    expect(buildReportDataFromWorkflow(ws)?.purpose.type).toBe('private-land')
    expect(withProjectSurveyType(saved, 'private-land')).toBe(saved)
  })
})
