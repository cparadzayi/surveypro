/**
 * Which saved files the Complete Survey Record takes in, so that everything the cover letter ticks is in the one PDF.
 *
 * The record draws most of its documents itself. The rest come from the project's folders: what the app generated
 * earlier (a General Plan takes minutes a sheet) and the papers submitted with the survey (checklist, permit and
 * layout, signed beacon receipt, searches). Pure: services/recordEnclosures.ts reads the files.
 */
import { filesForDocument, lodgementDocumentsFor, RECORD_ENCLOSED_SECTIONS, type LodgementDocumentStatus } from './lodgementDocuments'
import { classifyPlanFile, planKey, type ManifestFile } from './planFileClassifier'
import type { RecordComposition } from './recordComposition'

/** The letter's rows that come from outside the app: they close the record, after its own documents. */
export const SUBMITTED_PAPERS = ['Checklist', 'Permit/Instruction and layout', 'Beacon receipt', 'Searches']
const PLAN_ROWS = ['Diagram', 'General Plan', 'Working Plan']

export interface EnclosureChoice { label: string; file: ManifestFile }
export interface Enclosure { label: string; name: string; pages: number; blob: Blob }

const time = (f: ManifestFile) => f.mtimeMs ?? 0
const newestFirst = (a: ManifestFile, b: ManifestFile) => time(b) - time(a)
const isPdf = (f: ManifestFile) => /\.pdf$/i.test(f.name)

/** The newest copy of each plan, whatever scale each was saved at, in name order: what the letter counts. */
function latestPlans(files: ManifestFile[], family: 'diagram' | 'general'): ManifestFile[] {
  const latest = new Map<string, ManifestFile>()
  for (const f of files) {
    if (classifyPlanFile(f, family)?.role !== 'sheet') continue
    const held = latest.get(planKey(f.name))
    if (!held || time(f) >= time(held)) latest.set(planKey(f.name), f)
  }
  return [...latest.values()].sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }))
}

/**
 * The latest of the papers uploaded for one row. The app never writes over an upload, it numbers the next one, so of
 * those a PDF replaces what was uploaded before it, while photos are pages and are all kept. A paper named by hand is a
 * paper of its own, and so is every search.
 */
function latestPapers(label: string, files: ManifestFile[]): { use: ManifestFile[]; replaced: ManifestFile[] } {
  const groups = new Map<string, ManifestFile[]>()
  for (const f of files) {
    const own = label === 'Searches' ? null : /_(Permit_Instruction|Layout|Beacon_Receipt_signed|Checklist)(?:_and_Layout)?(?:_\d+)?\.\w+$/i.exec(f.name)
    const key = own ? `app:${own[1].toLowerCase()}` : `${f.relDir}/${f.name}`
    groups.set(key, [...(groups.get(key) ?? []), f])
  }
  const use: ManifestFile[] = []
  const replaced: ManifestFile[] = []
  for (const group of groups.values()) {
    const inOrder = [...group].sort((a, b) => time(a) - time(b) || a.name.localeCompare(b.name, 'en', { numeric: true }))
    const from = Math.max(0, inOrder.map(isPdf).lastIndexOf(true))
    use.push(...inOrder.slice(from))
    replaced.push(...inOrder.slice(0, from))
  }
  return { use, replaced }
}

/**
 * The files to enclose, in the letter's order, each once. `drawn` names the rows the record draws itself; the Field book
 * and the Co-ordinate List and Calculations always are. `changedAt`: when the co-ordinates or the land's name last
 * changed; a plan saved before that is still taken, and named in `problems`.
 */
export function chooseEnclosures(
  files: ManifestFile[], composition: RecordComposition | null | undefined, drawn: Iterable<string>, changedAt = 0,
): { choices: EnclosureChoice[]; replaced: string[]; problems: string[] } {
  const own = new Set<string>([...RECORD_ENCLOSED_SECTIONS, ...drawn])
  const taken = new Set<string>()
  const choices: EnclosureChoice[] = []
  const replaced: string[] = []
  const problems: string[] = []
  for (const label of lodgementDocumentsFor(composition)) {
    if (own.has(label)) continue
    const found = filesForDocument(label, files).filter((f) => !taken.has(`${f.relDir}/${f.name}`))
    let use: ManifestFile[]
    if (SUBMITTED_PAPERS.includes(label)) {
      for (const f of found.filter((f) => !/\.(pdf|jpe?g|png)$/i.test(f.name))) problems.push(`${f.name} is not a PDF, JPG or PNG. Save it as a PDF in the input folder.`)
      const papers = latestPapers(label, found.filter((f) => /\.(pdf|jpe?g|png)$/i.test(f.name)))
      use = papers.use
      replaced.push(...papers.replaced.map((f) => f.name))
    } else if (label === 'Diagram' || label === 'General Plan') {
      use = latestPlans(found, label === 'Diagram' ? 'diagram' : 'general')
    } else {
      const wanted = label === 'Report on Survey' ? /on.?survey/i : /./
      use = found.filter((f) => isPdf(f) && wanted.test(f.name) && !/superseded/i.test(f.relDir)).sort(newestFirst).slice(0, 1)
    }
    for (const file of use) {
      taken.add(`${file.relDir}/${file.name}`)
      choices.push({ label, file })
      if (PLAN_ROWS.includes(label) && time(file) && time(file) < changedAt) problems.push(`${file.name} was made before the co-ordinates or the land's name last changed. Generate it again first.`)
    }
  }
  return { choices, replaced, problems }
}

/** For a record that draws no diagrams itself: the surveyed stands that have no saved one, or nothing. */
export function missingDiagramWarning(standCount: number, enclosures: Enclosure[], composition: RecordComposition | null | undefined): string[] {
  const held = enclosures.filter((e) => e.label === 'Diagram').length
  if (!held || held >= standCount || !lodgementDocumentsFor(composition).includes('Diagram')) return []
  return [`Only ${held} saved diagram${held === 1 ? '' : 's'} for ${standCount} stands. Make the record from the Survey Plan step, which draws every stand's diagram.`]
}

/**
 * The letter's rows once the files are read: a row not drawn by the record is ticked only when its paper is in it.
 * The Checklist always is: the surveyor's own where one was uploaded, else the form the app fills in (recordChecklistForm.ts).
 */
export function withEnclosures(documents: LodgementDocumentStatus[], enclosures: Enclosure[], drawn: Iterable<string>): LodgementDocumentStatus[] {
  const own = new Set<string>([...RECORD_ENCLOSED_SECTIONS, ...drawn])
  const held = new Set(enclosures.map((e) => e.label))
  return documents.map((d) => (own.has(d.label) ? d : { ...d, present: d.label === 'Checklist' || held.has(d.label) }))
}

/** The record's plans in order: the diagrams, the General Plan, the Working Plan, drawn now or taken from the folders. */
export function plansInOrder(drawn: { label: string; blob: Blob }[], enclosures: Enclosure[]): { label: string; blob: Blob }[] {
  const rank = (label: string) => (label.startsWith('Diagram') ? 0 : label.startsWith('General Plan') ? 1 : 2)
  return [...drawn, ...enclosures.filter((e) => PLAN_ROWS.includes(e.label))].sort((a, b) => rank(a.label) - rank(b.label))
}

export const submittedPapers = (enclosures: Enclosure[]) => enclosures.filter((e) => SUBMITTED_PAPERS.includes(e.label))
/** Certificates and the report, taken from their saved PDF because their step holds nothing to draw them from. */
export const savedCertificates = (enclosures: Enclosure[]) => enclosures.filter((e) => !SUBMITTED_PAPERS.includes(e.label) && !PLAN_ROWS.includes(e.label))
