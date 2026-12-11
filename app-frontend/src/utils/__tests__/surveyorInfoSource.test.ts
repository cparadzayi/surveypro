/**
 * A project reopens with the surveyor's details as edited in Project Setup, not a stale copy another step saved
 * (SR 236, Dec 2026: the assistant edited to "R.T. Mapamula (L.S.I.T)" came back as "R.T. Mapamula").
 */
import { describe, it, expect } from 'vitest'
import { surveyorInfoSource } from '../surveyorInfoSource'

describe('surveyorInfoSource', () => {
  // As PostgreSQL's jsonb returns SR 236's step_data: keys shorter-first, so Project Setup is not last.
  const sr236 = {
    'csv-import': { timestamp: '2026-12-08T10:00:00Z', surveyor_info: { assistedBy: 'R.T. Mapamula' } },
    'field-book': { timestamp: '2026-12-10T10:00:00Z', surveyor_info: { assistedBy: 'R.T. Mapamula' } },
    'project-setup': { last_modified: '2026-12-11T07:18:50Z', surveyor_info: { assistedBy: 'R.T. Mapamula (L.S.I.T)' } },
    'report-on-survey': { timestamp: '2026-12-10T19:00:00Z', surveyor_info: { assistedBy: 'R.T. Mapamula' } },
    'control-point-selection': { timestamp: '2026-11-01T10:00:00Z', surveyor_info: { assistedBy: 'R.T. Mapamula' } },
  }
  it('takes Project Setup\'s copy, wherever it sits among the steps', () => {
    expect(surveyorInfoSource(sr236)?.assistedBy).toBe('R.T. Mapamula (L.S.I.T)')
  })
  it('without Project Setup, takes the most recently saved step, not the last key', () => {
    const { ['project-setup']: _, ...rest } = sr236
    expect(surveyorInfoSource(rest)?.assistedBy).toBe('R.T. Mapamula')
    expect(surveyorInfoSource({
      'b-later': { timestamp: '2026-12-11T00:00:00Z', surveyor_info: { assistedBy: 'new' } },
      'a-older': { timestamp: '2026-12-01T00:00:00Z', surveyor_info: { assistedBy: 'old' } },
    })?.assistedBy).toBe('new')
  })
  it('gives nothing when no step holds the details', () => {
    expect(surveyorInfoSource({ 'csv-import': { points: [] } })).toBeNull()
    expect(surveyorInfoSource(null)).toBeNull()
  })
})
