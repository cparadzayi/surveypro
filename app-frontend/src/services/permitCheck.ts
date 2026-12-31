import api from './api'
import { checkPermit, permitFrom, permitWarnings, surveyFacts, type PermitDetails, type PermitProjectFields, type SurveyFacts } from '@/utils/permitCheck'
import { getOutputManifest } from './documentStorage'
import { readPermit, type PermitReading } from '@/utils/permitExtract'
import { surveyPapersHeld } from '@/utils/surveyPapers'
import { loadBaseMapParcels } from '@/utils/surveyParcels'

/** The permit's saved details (`step_data.permit`) and what the survey says now, both read fresh. */
export async function loadPermitCheck(projectId: number): Promise<{ permit: PermitDetails | null; survey: SurveyFacts; workingDirectory: string }> {
  const [p, w, parcels] = await Promise.all([
    api.get(`/survey-projects/${projectId}`), api.get(`/survey-projects/${projectId}/workflow`), loadBaseMapParcels(projectId),
  ])
  const steps = w.data?.workflow_state?.step_data
  return { permit: permitFrom(steps?.permit), survey: surveyFacts(p.data?.project, steps, parcels), workingDirectory: String(p.data?.project?.working_directory ?? '') }
}

export async function savePermit(projectId: number, permit: PermitDetails): Promise<void> {
  await api.patch(`/survey-projects/${projectId}/workflow`, { step: 'permit', action: 'update', metadata: permit })
}

export async function saveProjectFields(projectId: number, fields: PermitProjectFields): Promise<void> {
  await api.put(`/survey-projects/${projectId}`, fields)
}

// A scan reads the same every time, so one already read this session is not read again (a changed file is another key).
const alreadyRead = new Map<string, PermitReading>()

/** Read the project's newest uploaded permit; null when none is uploaded. The server takes about 20 seconds over it. */
export async function readUploadedPermit(workingDirectory: string): Promise<{ file: string; reading: PermitReading } | null> {
  const { files } = await getOutputManifest(workingDirectory)
  const newest = [...surveyPapersHeld(files).permit].sort((a, b) => (b.mtimeMs ?? 0) - (a.mtimeMs ?? 0))[0]
  if (!newest) return null
  const key = [workingDirectory, newest.relDir, newest.name, newest.mtimeMs].join('|')
  const before = alreadyRead.get(key)
  if (before) return { file: newest.name, reading: before }
  const { data } = await api.post('/documents/read-scan', { workingDirectory, relDir: newest.relDir, name: newest.name }, { timeout: 150_000 })
  const reading = readPermit(data.readings)
  alreadyRead.set(key, reading)
  return { file: newest.name, reading }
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
