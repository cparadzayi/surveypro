import { describe, it, expect } from 'vitest'
import { srFileStem, completeSurveyRecordFileName } from '../srNumber'

describe('srFileStem', () => {
  it('turns the S.R. number into one file-name part', () => {
    expect(srFileStem('236/2026', 'Report')).toBe('236-2026')
    expect(srFileStem('.... / 2026', 'Report')).toBe('....-2026')
    expect(srFileStem('', 'Report')).toBe('Report')
    expect(srFileStem(undefined, 'Project')).toBe('Project')
  })
})

describe('completeSurveyRecordFileName', () => {
  it('is tagged with the issued S.R. number', () => {
    expect(completeSurveyRecordFileName('236/2026', 'scenic 1')).toBe('236-2026_Complete_Survey_Record.pdf')
  })
  it('is tagged with the project until a number is issued', () => {
    expect(completeSurveyRecordFileName('.... / 2026', 'scenic 1')).toBe('scenic_1_Complete_Survey_Record.pdf')
    expect(completeSurveyRecordFileName(null, null)).toBe('Survey_Complete_Survey_Record.pdf')
  })
})
