/**
 * The surveyor's details (Land Surveyor, Assisted by, firm, instruments ...) are edited in Project Setup, but every
 * step's save stamps its own `surveyor_info` copy into `step_data`. Those copies went stale when the details were
 * edited later: SR 236's assistant was changed to "R.T. Mapamula (L.S.I.T)" in Project Setup while six other steps
 * kept "R.T. Mapamula", and a reader that took a step's copy printed the old name on the field book cover and the
 * Report on Survey (Dec 2026).
 *
 * When Project Setup is saved with details, every other step that holds a copy is given the same details, so there
 * is one value whichever copy a reader takes. Steps without a copy are not given one.
 */
export function syncSurveyorInfo(state, step, metadata) {
  const info = metadata?.surveyor_info
  if (step !== 'project-setup' || !info || typeof info !== 'object' || !state?.step_data) return []
  const synced = []
  for (const [name, data] of Object.entries(state.step_data)) {
    if (name === 'project-setup' || !data || typeof data !== 'object' || !data.surveyor_info) continue
    data.surveyor_info = { ...info }
    synced.push(name)
  }
  return synced
}
