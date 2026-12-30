import api from './api'
import { checkPermit, permitFrom, permitWarnings, surveyFacts, type PermitDetails, type SurveyFacts } from '@/utils/permitCheck'
import { loadBaseMapParcels } from '@/utils/surveyParcels'

/** The permit's saved details (`step_data.permit`) and what the survey says now, both read fresh. */
export async function loadPermitCheck(projectId: number): Promise<{ permit: PermitDetails | null; survey: SurveyFacts }> {
  const [p, w, parcels] = await Promise.all([
    api.get(`/survey-projects/${projectId}`), api.get(`/survey-projects/${projectId}/workflow`), loadBaseMapParcels(projectId),
  ])
  const steps = w.data?.workflow_state?.step_data
  return { permit: permitFrom(steps?.permit), survey: surveyFacts(p.data?.project, steps, parcels) }
}

export async function savePermit(projectId: number, permit: PermitDetails): Promise<void> {
  await api.patch(`/survey-projects/${projectId}/workflow`, { step: 'permit', action: 'update', metadata: permit })
}

/** For the question asked before a Complete Survey Record is made. A check that cannot be run says so; it stops nothing. */
export async function permitRecordWarnings(projectId: number | null | undefined): Promise<string[]> {
  if (!projectId) return []
  try {
    const { permit, survey } = await loadPermitCheck(Number(projectId))
    return permit ? permitWarnings(checkPermit(permit, survey)) : []
  } catch (e) {
    console.warn('[PermitCheck] not run:', e)
    return ['The permit check could not be run.']
  }
}
