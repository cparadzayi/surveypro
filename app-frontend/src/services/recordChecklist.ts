import api from './api'
import { getOutputManifest } from './documentStorage'
import { checkPermit, permitFillsProject, permitFrom, surveyFacts, type PermitProjectFields } from '@/utils/permitCheck'
import { checkRecordAgainstForm, type ChecklistInput, type RecordCheck } from '@/utils/recordChecklist'
import { normalizeComposition } from '@/utils/recordComposition'
import { loadBaseMapParcels } from '@/utils/surveyParcels'

export interface ProjectChecklist {
  project: any
  steps: any
  parcels: any[]
  /** What the permit gives for details the project has none of. */
  permitFields: PermitProjectFields
  record: RecordCheck['record']
  form: ReturnType<typeof checkRecordAgainstForm>
}

/** Read the project and its newest Complete Survey Record, and work through the form. Saves nothing. */
export async function loadRecordChecklist(projectId: number): Promise<ProjectChecklist> {
  const [p, w, parcels, checked] = await Promise.all([
    api.get(`/survey-projects/${projectId}`), api.get(`/survey-projects/${projectId}/workflow`), loadBaseMapParcels(projectId),
    // A record of a few hundred stands takes some seconds to read back.
    api.get(`/survey-projects/${projectId}/record-check`, { timeout: 120_000 }),
  ])
  const project = p.data?.project
  const steps = w.data?.workflow_state?.step_data ?? {}
  const permit = permitFrom(steps.permit)
  const input: ChecklistInput = {
    project, steps, parcels, check: checked.data,
    files: project?.working_directory ? (await getOutputManifest(project.working_directory)).files : [],
    composition: normalizeComposition(steps['record-composition']),
    permit: permit ? checkPermit(permit, surveyFacts(project, steps, parcels)) : null,
  }
  return { project, steps, parcels, permitFields: permitFillsProject(input.permit ?? []), record: checked.data.record, form: checkRecordAgainstForm(input) }
}
