/**
 * What has to be made again when the land under survey is renamed in Project Setup.
 *
 * Completing the setup with another name stamps `step_data['project-setup'].land_changed_at`. A document written
 * before that time still carries the old name. As with the diagrams after a re-import (diagramFreshness.ts), nothing
 * has to be cleared afterwards: a document made again is newer than the change.
 */
import { DIAGRAM_DIR, type ManifestEntry } from './diagramFreshness'

export interface LandChange { at: number; land: string; /** Details were corrected; the name did not change. */ corrected?: true }

const RECORD_DIR = 'output/calculations'
const WORKING_PLAN_DIR = 'output/working-plans'
const norm = (s: unknown) => String(s ?? '').trim().replace(/\s+/g, ' ').toUpperCase()

/** The land is renamed: it had a name, and the new one is not the same words. A first naming is not a rename. */
export function landRenamed(before: unknown, now: unknown): boolean {
  return !!norm(before) && !!norm(now) && norm(before) !== norm(now)
}

export const sameLand = (a: unknown, b: unknown): boolean => norm(a) === norm(b)

export function landChangeOf(stepData: any): LandChange | null {
  const setup = stepData?.['project-setup']
  const at = Date.parse(setup?.land_changed_at ?? '')
  return Number.isFinite(at) ? { at, land: String(setup?.survey_of ?? '') } : null
}

/**
 * The latest thing that put the documents out of date: the land renamed, details corrected on the record checklist
 * (`step_data['survey-plan'].corrected_at`, services/recordCorrections.ts), or a detail they print saved from any screen
 * (`details_changed_at`, stamped by the server: app-backend/src/utils/printedDetails.js). All are made good the same way.
 */
export function documentsChangeOf(stepData: any): LandChange | null {
  const land = landChangeOf(stepData)
  const times = [stepData?.['survey-plan']?.corrected_at, stepData?.['project-setup']?.details_changed_at].map((t) => Date.parse(t ?? '')).filter(Number.isFinite)
  const corrected = Math.max(...times)
  if (!times.length || (land && land.at >= corrected)) return land
  return { at: corrected, land: String(stepData?.['project-setup']?.survey_of ?? ''), corrected: true }
}

/**
 * The DSG Certificate was last saved before the land was renamed. The record's own check of the certificate leaves out
 * words such as "Portion" and "of" (a surveyor may reword the line), so it cannot see "Portion of Lot 4" become "Lot 4".
 */
export function certificateBeforeRename(stepData: any): boolean {
  const change = landChangeOf(stepData)
  const step = stepData?.['dsg-certificate']
  const saved = Date.parse(step?.last_modified ?? step?.timestamp ?? '')
  return !!change && !!step && !(saved >= change.at)
}

const before = (f: ManifestEntry, at: number) => !!f.mtimeMs && f.mtimeMs < at

export function outdatedRecords(files: ManifestEntry[], at: number): ManifestEntry[] {
  return files.filter((f) => f.relDir === RECORD_DIR && /(_Complete_Survey_Record|^Comprehensive_Latest)\.pdf$/i.test(f.name) && before(f, at))
}

/** A Complete Survey Record was made under the old name and none has been made since. */
export function recordIsDue(files: ManifestEntry[], change: LandChange | null): boolean {
  if (!change) return false
  const old = outdatedRecords(files, change.at)
  const madeSince = files.some((f) => f.relDir === RECORD_DIR && /_Complete_Survey_Record\.pdf$/i.test(f.name) && (f.mtimeMs ?? 0) >= change.at)
  return old.length > 0 && !madeSince
}

/** Working plans saved under the old name, and how the newest was made, so that it is made again the same way. */
export function outdatedWorkingPlans(files: ManifestEntry[], at: number): { files: ManifestEntry[]; formats: { pdf: boolean; dxf: boolean; gpkg: boolean }; scale: string | null } {
  const old = files.filter((f) => f.relDir === WORKING_PLAN_DIR && /\.(pdf|dxf|gpkg)$/i.test(f.name) && before(f, at))
  const has = (ext: string) => old.some((f) => f.name.toLowerCase().endsWith(ext))
  const newest = [...old].sort((a, b) => (b.mtimeMs ?? 0) - (a.mtimeMs ?? 0))[0]
  const scale = newest?.name.match(/_1-(\d+)\.\w+$/)
  return { files: old, formats: { pdf: has('.pdf'), dxf: has('.dxf'), gpkg: has('.gpkg') }, scale: scale ? `1:${scale[1]}` : null }
}

/** Other plans made under the old name, which are not made again here (a General Plan takes minutes a sheet). */
export function otherOutdatedPlans(files: ManifestEntry[], at: number): string[] {
  return files.filter((f) => /^output\/[^/]*plans?$/.test(f.relDir) && f.relDir !== WORKING_PLAN_DIR && f.relDir !== DIAGRAM_DIR && /\.pdf$/i.test(f.name) && before(f, at)).map((f) => f.name)
}

// Tried once while the app is open: a record the surveyor declined, or one that cannot be made yet, is not started
// again at every visit to the step. Opening the app again tries once more.
const tried = new Set<string>()
export const triedAlready = (projectId: unknown, change: LandChange) => tried.has(`${projectId}@${change.at}`)
export const markTried = (projectId: unknown, change: LandChange) => { tried.add(`${projectId}@${change.at}`) }
/** The surveyor left the screen before it was done: the next visit tries again. */
export const unmarkTried = (projectId: unknown, change: LandChange) => { tried.delete(`${projectId}@${change.at}`) }
