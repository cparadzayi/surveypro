/**
 * The papers a survey is done under: the permit or instruction, and the layout. They come from outside the app, so
 * they are filed in the project's `input` folder, named so that the lodgement letter's "Permit/Instruction and
 * layout" row finds them (`lodgementDocuments.ts`, which matches those words in the file name).
 */
import type { ManifestFile } from './lodgementDocuments'
import { srFileStem } from './srNumber'

export type SurveyPaper = 'permit' | 'layout'

export const SURVEY_PAPERS: { kind: SurveyPaper; label: string; fileTag: string; matches: RegExp }[] = [
  { kind: 'permit', label: 'Permit or instruction', fileTag: 'Permit_Instruction', matches: /permit|instruction/i },
  { kind: 'layout', label: 'Layout', fileTag: 'Layout', matches: /layout/i },
]

/** `withLayout`: the permit holds the layout too, so its name says both and it counts for both. */
export function surveyPaperFileName(kind: SurveyPaper, srNumber: string, projectName: string, ext: string, withLayout = false): string {
  const fileTag = SURVEY_PAPERS.find((p) => p.kind === kind)!.fileTag + (kind === 'permit' && withLayout ? '_and_Layout' : '')
  return `${srFileStem(srNumber, srFileStem(projectName, 'Survey'))}_${fileTag}.${ext}`
}

/** The files already held for each paper, however they were named or put there; one file may serve for both. */
export function surveyPapersHeld(files: ManifestFile[]): Record<SurveyPaper, ManifestFile[]> {
  const input = files.filter((f) => (f.relDir || '').split('/').filter(Boolean)[0] === 'input')
  return Object.fromEntries(SURVEY_PAPERS.map((p) => [p.kind, input.filter((f) => p.matches.test(f.name))])) as Record<SurveyPaper, ManifestFile[]>
}
