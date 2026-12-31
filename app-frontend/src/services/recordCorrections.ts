import api from './api'
import { withRoadDetails, type NumberField, type RoadEntry } from '@/utils/recordCorrections'

/**
 * Save what the record checklist asked for, and stamp the survey as changed: Survey Plan then makes the record again, and
 * the saved diagrams and working plan with it (cadastral-standard/landRename.ts). With nothing to save it only stamps.
 * Returns the project as it now stands.
 */
export async function saveRecordCorrections(projectId: number, numbers: Partial<Record<NumberField, string>>, roads: RoadEntry[]): Promise<any> {
  if (Object.keys(numbers).length) await api.put(`/survey-projects/${projectId}`, numbers)
  // Read now, not when the screen was opened: the sides are saved as one list, and another tab may have added to it.
  const steps = (await api.get(`/survey-projects/${projectId}/workflow`)).data?.workflow_state?.step_data
  const { sideAnnotations, changed } = withRoadDetails(steps?.['survey-plan']?.sideAnnotations ?? {}, roads)
  await api.patch(`/survey-projects/${projectId}/workflow`, {
    step: 'survey-plan', action: 'update', metadata: { ...(changed && { sideAnnotations }), corrected_at: new Date().toISOString() },
  })
  return (await api.get(`/survey-projects/${projectId}`)).data?.project
}
