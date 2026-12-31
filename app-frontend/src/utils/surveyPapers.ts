/**
 * The papers submitted with a survey that come from outside the app: the permit or instruction, the layout, the
 * searches and the checklist. They are filed in the project's `input` folder, named so that the lodgement letter's
 * rows find them (`lodgementDocuments.ts`, which matches those words in the file name), and the Complete Survey Record
 * takes them in.
 */
import { filesForDocument, type ManifestFile } from './lodgementDocuments'
import { srFileStem } from './srNumber'

export type SurveyPaper = 'permit' | 'layout' | 'searches' | 'checklist'

export const SURVEY_PAPERS: { kind: SurveyPaper; label: string; fileTag: string; row?: string; matches?: RegExp }[] = [
  { kind: 'permit', label: 'Permit or instruction', fileTag: 'Permit_Instruction', matches: /permit|instruction/i },
  { kind: 'layout', label: 'Layout', fileTag: 'Layout', matches: /layout/i },
  { kind: 'searches', label: 'Searches', fileTag: 'Searches', row: 'Searches' },
  { kind: 'checklist', label: 'Checklist', fileTag: 'Checklist', row: 'Checklist' },
]

/** `withLayout`: the permit holds the layout too, so its name says both and it counts for both. */
export function surveyPaperFileName(kind: SurveyPaper, srNumber: string, projectName: string, ext: string, withLayout = false): string {
  const fileTag = SURVEY_PAPERS.find((p) => p.kind === kind)!.fileTag + (kind === 'permit' && withLayout ? '_and_Layout' : '')
  return `${srFileStem(srNumber, srFileStem(projectName, 'Survey'))}_${fileTag}.${ext}`
}

/** The files already held for each paper, however they were named or put there; one file may serve for both. */
export function surveyPapersHeld(files: ManifestFile[]): Record<SurveyPaper, ManifestFile[]> {
  return Object.fromEntries(SURVEY_PAPERS.map((p) => [p.kind,
    filesForDocument(p.row ?? 'Permit/Instruction and layout', files).filter((f) => !p.matches || p.matches.test(f.name))])) as Record<SurveyPaper, ManifestFile[]>
}
