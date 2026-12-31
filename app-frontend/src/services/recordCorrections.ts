import api from './api'
import { loadPermitCheck, savePermit } from './permitCheck'
import { checkPermit } from '@/utils/permitCheck'
import { withRoadDetails, type NumberField, type RoadEntry } from '@/utils/recordCorrections'

/**
 * Save what the record checklist asked for, and stamp the survey as changed: Survey Plan then makes the record again, and
 * the saved diagrams and working plan with it (cadastral-standard/landRename.ts). With nothing to save it only stamps.
 * Returns the project as it now stands. A diagram deed read off the title deed (`diagramDeed`) is not the permit's, which
 * is the owners' own deed: that difference in the permit check is marked as left, so it is not raised against the surveyor.
 */
export async function saveRecordCorrections(projectId: number, numbers: Partial<Record<NumberField, string>>, roads: RoadEntry[], diagramDeed = false): Promise<any> {
  if (Object.keys(numbers).length) await api.put(`/survey-projects/${projectId}`, numbers)
  // Read now, not when the screen was opened: the sides are saved as one list, and another tab may have added to it.
  const steps = (await api.get(`/survey-projects/${projectId}/workflow`)).data?.workflow_state?.step_data
  const { sideAnnotations, changed } = withRoadDetails(steps?.['survey-plan']?.sideAnnotations ?? {}, roads)
  await api.patch(`/survey-projects/${projectId}/workflow`, {
    step: 'survey-plan', action: 'update', metadata: { ...(changed && { sideAnnotations }), corrected_at: new Date().toISOString() },
  })
  if (diagramDeed) {
    // The numbers are saved by now: failing here only leaves the question in the permit check.
    try {
      const { permit, survey } = await loadPermitCheck(projectId)
      const open = permit && checkPermit(permit, survey).find((f) => f.topic === 'Title deed' && f.level === 'differs' && !f.settled)
      if (permit && open) await savePermit(projectId, { ...permit, settled: [...permit.settled, open.key] })
    } catch (e) { console.warn('[RecordCorrections] permit check:', e) }
  }
  return (await api.get(`/survey-projects/${projectId}`)).data?.project
}
