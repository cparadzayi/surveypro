/**
 * Which saved copy of the surveyor's details (Land Surveyor, Assisted by, firm, instruments ...) a project reopens
 * with. Every step's save stamps its own `surveyor_info` copy into `step_data`, so a project holds many, and the ones
 * saved before an edit in Project Setup keep the old values.
 *
 * The details are edited in Project Setup, so its copy is the one to take. Only when it has none is the most
 * recently saved step's copy used, by the time stamped on it -- never by the order of `step_data`'s keys:
 * PostgreSQL's jsonb stores object keys shorter-first, not in the order they were written, so "the last step" was
 * an arbitrary, often stale one (an assistant edited in Project Setup came back as the old name, Dec 2026).
 */
export interface SavedStep { surveyor_info?: Record<string, any>; timestamp?: string; last_modified?: string; [k: string]: any }

const savedAt = (s: SavedStep): number => {
  const t = Date.parse(s.last_modified ?? s.timestamp ?? '')
  return Number.isFinite(t) ? t : -Infinity
}

export function surveyorInfoSource(stepData: Record<string, SavedStep> | null | undefined): Record<string, any> | null {
  const steps = stepData ?? {}
  const setup = steps['project-setup']?.surveyor_info
  if (setup) return setup
  let best: SavedStep | null = null
  for (const s of Object.values(steps)) {
    if (s?.surveyor_info && (!best || savedAt(s) > savedAt(best))) best = s
  }
  return best?.surveyor_info ?? null
}
