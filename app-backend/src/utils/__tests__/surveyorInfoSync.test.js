import { syncSurveyorInfo } from '../surveyorInfoSync.js'

const state = () => ({
  step_data: {
    'csv-import': { points: [], surveyor_info: { assistedBy: 'R.T. Mapamula' } },
    'field-book': { surveyor_info: { assistedBy: 'R.T. Mapamula' } },
    'project-setup': { surveyor_info: { assistedBy: 'R.T. Mapamula' } },
    'survey-plan': { scale: '1:750' },
  },
})

describe('syncSurveyorInfo', () => {
  it('gives every step that holds a copy Project Setup\'s details when Project Setup is saved', () => {
    const s = state()
    const synced = syncSurveyorInfo(s, 'project-setup', { surveyor_info: { assistedBy: 'R.T. Mapamula (L.S.I.T)' } })
    expect(synced.sort()).toEqual(['csv-import', 'field-book'])
    expect(s.step_data['csv-import'].surveyor_info.assistedBy).toBe('R.T. Mapamula (L.S.I.T)')
    expect(s.step_data['field-book'].surveyor_info.assistedBy).toBe('R.T. Mapamula (L.S.I.T)')
    expect(s.step_data['csv-import'].points).toEqual([])
    expect(s.step_data['survey-plan'].surveyor_info).toBeUndefined()
  })
  it('leaves the copies alone when another step is saved, or Project Setup is saved without details', () => {
    const s = state()
    expect(syncSurveyorInfo(s, 'field-book', { surveyor_info: { assistedBy: 'X' } })).toEqual([])
    expect(syncSurveyorInfo(s, 'project-setup', { project_name: 'x' })).toEqual([])
    expect(s.step_data['csv-import'].surveyor_info.assistedBy).toBe('R.T. Mapamula')
  })
})
