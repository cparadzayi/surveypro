/**
 * The Surveyor-General's "Check list to be submitted with every survey record", filled in from the record's own check
 * (utils/recordChecklist.ts) for the Complete Survey Record. The items are the form's, in its order and numbers.
 *
 * A box is ticked only for an item the check passed, and marked N/A for one that does not arise. Every other box is left
 * empty for the surveyor's own hand, and so are the certificate's signature and date. With no check the form is blank.
 */
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { tally, type ChecklistItem, type ChecklistSection } from './recordChecklist'

export const FORM_ITEMS = {
  A: [
    'Field book cover completed and details checked.', 'Field book pages dated and numbered.',
    'Beacon description and party wall statements entered in field book.', 'No overwriting or erasures in field book.',
    'Co-ordinates on co-ordinate list checked from calculations and referenced to calculations and field notes.',
    'Descriptions of survey, system, unit of measure and constant checked on each page of co-ordinate list (Trigs and TSM may have different constant).',
    'Description of beacons and stations checked from field book and stated whether placed or found, and referenced.',
    'Co-ordinate list in alphabetical and numerical order (Trigs and TSM may be at the beginning).',
    'Description of adopted beacons checked and referenced.', 'Conversions from local origins checked.', 'Conversions to metric checked.',
    'Base reduction checked.', 'Reduction of measured distances checked and transcription from field book to calculations checked and referenced.',
    'Error figure checked.', 'Horizontal observations, means and transcriptions from field book to calculations checked and referenced.',
    'Traverses oriented and adjusted correctly.', 'Polars to beacons and stations, found or placed, checked and within limits.',
    'Comparison of co-ordinates (or sketch), Reg. 67(5).', 'Comparisons in terms of Reg. 5 (if any co-ordinates adopted).',
    'Consistency check and area given in calculations.', 'Planning approval (or permit) lodged and still in force.', 'Report signed and dated.',
  ],
  B: [
    'Description checked.', 'District checked.', 'True North checked.', 'Scale checked.', 'Co-ordinate axes and values.', 'Plot of co-ordinated points.',
    'Depiction of beacons and stations.', 'Surrounding properties.', 'Road names and width.', 'Roadway data by computation.', 'Statements for vested roads.',
    'Area of vested roads.', 'Curvilinear and Rectilinear Areas given plus Total Area.', 'Indicatory data.', 'Servitude designated and statements added.',
    'River reduction.', 'River name, flow.', 'Alignment statement.', 'Prescribed insets.', 'Should any fence be shown.', 'Signed and dated.',
  ],
  C: [
    'Directions or Angles deleted.', 'Trig system and constant.', 'Data: Co-ordinates etc.', 'Beacon names (if given).',
    'Data lettering agrees with figure and verbal definition.', 'Consistency.', 'Connections.', 'Area.',
    'Servitude depicted, data and statements (including Party Walls).', 'Radii of curves.', 'Co-ordinates of centres.', 'Indicatory data.',
    'Beacon descriptions.', 'Surrounding properties.', 'North pointer oriented.', 'Scale.', 'Plot of figure correct.', 'No new sides more than 6000 m.',
    'Plot of curvilinear boundary.', 'River name and flow.', 'Colour wash.', 'Roads colour washed, named and width.', 'Topo, if any on W.P./G.P.',
    'Size of figure if over 650 mm squared.', 'Common data agrees.', 'Lines defining difference in tenure.', 'Verbal definition.', 'Description.', 'District.',
    'Certificate date and signature.', 'Copies compared.', 'Amendments initialled.', 'No erasures.', 'Reg. 5 data.',
  ],
  D: [
    'Prescribed co-ordinates given and checked from co-ordinate list.', 'Trig system checked.', 'Constant checked.',
    'Consistency of outside figure checked and sides summed.', 'Consistency of blocks checked and sides summed.', 'Consistency of each stand checked.',
    'Prescribed connections given and checked.', 'Sum of sides on common line agree.', 'Area of stands checked.',
    'Servitude depicted, data and statements (including Party Walls) checked.', 'Roadway data and widths checked.', 'Radii of curves checked.',
    'Co-ordinates of centres checked.', 'Data for "indicatory lines" checked.', 'River reduction checked and direction of flow given.',
    'Beacon descriptions checked.', 'Heading checked.', 'Description checked.', 'District checked.', 'Stands numbered correctly on figure.',
    'All surrounding properties checked.', 'True North and zero meridian checked.', 'Scale checked.', 'Co-ordinate axes checked.',
    'Reference marks checked (co-ordinate and plot).', 'Plot of all co-ordinated points checked.', 'Sides checked by scaling.', 'Prescribed size of plan correct.',
    'Prescribed margins correct.', 'Signed.', 'Date of survey correct.', 'Certificates correct.', 'Amendments initialled.', 'Topography accords with working plan.',
    '', 'Are any lines necessary to define different conditions of tenure.',
    'Statement re co-ordinates in case of High Density Development Townships.', 'Every beacon and Reference Mark named.',
  ],
} as const

/** The four numbers, in the order each list gives them: project field, wording, the item of section C it is. */
const PARENT_DIAGRAM = ['parent_diagram_no', 'Immediate Parent Diagram Number', 'C-deed1'] as const
const PARENT_DEED = ['deed_of_transfer_no', 'Immediate Parent Title Deed Number', 'C-deed2'] as const
const ORIGINAL_DIAGRAM = ['original_title_diagram_no', 'Original Title Diagram Number', 'C-deed3'] as const
const ORIGINAL_DEED = ['original_title_deed_no', 'Original Title Deed Number', 'C-deed4'] as const

type Mark = 'tick' | 'na' | ''
type Row = [no: string, text: string, mark: Mark]
export interface ChecklistFormInput {
  /** "LOTS 1-4 OF ...": the land, as the cover letter names it. */
  surveyOf: string
  district?: string
  /** The check's sections; null leaves every box empty. */
  sections: ChecklistSection[] | null
  /** The project row, for the deed and diagram numbers. */
  project?: Record<string, any> | null
}

/** The rows of each list with their marks. Exported for its test. */
export function checklistFormRows({ sections, project }: Pick<ChecklistFormInput, 'sections' | 'project'>): Record<'A' | 'B' | 'C' | 'D', Row[]> {
  const items = new Map<string, ChecklistItem>((sections ?? []).flatMap((s) => s.items.map((i) => [i.key, i] as const)))
  const markOf = (key: string): Mark => ({ passed: 'tick', na: 'na' } as Record<string, Mark>)[items.get(key)?.status ?? ''] ?? ''
  const list = (id: keyof typeof FORM_ITEMS): Row[] => FORM_ITEMS[id].map((text, i) => [String(i + 1), text, markOf(`${id}${i + 1}`)])
  const inUse = (id: string) => !sections || sections.some((s) => s.id === id)
  const number = ([field, label]: readonly [string, string, string], no: string, mark: Mark, used: boolean): Row => {
    const value = used ? String(project?.[field] ?? '').trim() : ''
    return [no, value ? `${label}: ${value}` : `${label}.`, value ? mark : '']
  }
  const d = list('D')
  d.splice(34, 1, ...[ORIGINAL_DEED, ORIGINAL_DIAGRAM, PARENT_DIAGRAM, PARENT_DEED].map((n, i) => number(n, i ? '' : '35', markOf('D35'), inUse('D'))))
  return {
    A: list('A'), B: list('B'), D: d,
    C: [...list('C'), ...[PARENT_DIAGRAM, PARENT_DEED, ORIGINAL_DIAGRAM, ORIGINAL_DEED].map((n) => number(n, '', markOf(n[2]), inUse('C')))],
  }
}

const LEFT = 14, WIDTH = 182, FONT = 'times'

export function buildChecklistForm(input: ChecklistFormInput): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const rows = checklistFormRows(input)
  const underlined = (text: string, x: number, y: number, size: number, maxWidth = WIDTH) => {
    doc.setFont(FONT, 'bold').setFontSize(size)
    const lines: string[] = doc.splitTextToSize(text, maxWidth)
    lines.forEach((line, i) => {
      const at = y + i * size * 0.42
      doc.text(line, x, at)
      doc.setLineWidth(0.25).line(x, at + 0.8, x + doc.getTextWidth(line), at + 0.8)
    })
    return y + lines.length * size * 0.42
  }
  const table = (left: Row[], right: Row[], startY: number) => {
    const blank: Row = ['', '', '']
    const body = Array.from({ length: Math.max(left.length, right.length) }, (_, i) => [...(left[i] ?? blank), ...(right[i] ?? blank)])
    autoTable(doc, {
      startY, body: body.map((r) => r.map((v) => (v === 'tick' ? '' : v === 'na' ? 'N/A' : v))), theme: 'grid', margin: { left: LEFT, right: LEFT }, tableWidth: WIDTH,
      styles: { font: FONT, fontSize: 9, textColor: 0, lineColor: 0, lineWidth: 0.2, cellPadding: { top: 0.65, bottom: 0.65, left: 1.2, right: 1 }, valign: 'middle' },
      columnStyles: { 0: { cellWidth: 8 }, 1: { cellWidth: 73 }, 2: { cellWidth: 10, halign: 'center', fontSize: 8 }, 3: { cellWidth: 8 }, 4: { cellWidth: 73 }, 5: { cellWidth: 10, halign: 'center', fontSize: 8 } },
      didDrawCell: ({ cell, column, row }) => {
        if (body[row.index][column.index] !== 'tick') return
        // Drawn: the built-in fonts have no tick.
        const x = cell.x + cell.width / 2, y = cell.y + cell.height / 2
        doc.setLineWidth(0.45).line(x - 1.6, y + 0.1, x - 0.5, y + 1.3).line(x - 0.5, y + 1.3, x + 1.8, y - 1.4)
      },
    })
    return (doc as any).lastAutoTable.finalY as number
  }
  const unused = (id: string) => (input.sections && !input.sections.some((s) => s.id === id) ? ': N/A' : '')
  const half = LEFT + WIDTH / 2

  underlined('CHECK LIST TO BE SUBMITTED WITH EVERY SURVEY RECORD', LEFT, 22, 13)
  let y = underlined(`Survey of: ${input.surveyOf.replace(/^SURVEY OF:?\s*/i, '')}`, LEFT, 32, 12)
  const district = String(input.district ?? '').trim().toUpperCase().replace(/\s+DISTRICT$/, '')
  // The land is often named with its district already.
  if (district && !input.surveyOf.toUpperCase().includes(`${district} DISTRICT`)) y = underlined(`${district} DISTRICT`, LEFT, y + 1, 12)
  const headings = y + 6
  underlined('A.  FIELD NOTES, CO-ORDINATE LISTS, CALCULATIONS AND REPORT', LEFT, headings, 10, 84)
  underlined('B.  WORKING PLAN', half, headings, 10)
  table(rows.A, rows.B, headings + 7)

  doc.addPage()
  underlined(`C.  DIAGRAM${unused('C')}`, LEFT, 16, 11)
  underlined(`D.  GENERAL PLAN${unused('D')}`, half, 16, 11)
  const end = table(rows.C, rows.D, 19) + 7
  doc.setFont(FONT, 'normal').setFontSize(11)
  doc.text('I certify that I have personally carried out the above checks.', LEFT, end)
  doc.text('LAND SURVEYOR ...........................................................', LEFT, end + 13)
  doc.text('Date .......................................', half + 25, end + 13)
  return doc
}

export const checklistFormBlob = (input: ChecklistFormInput): Blob => buildChecklistForm(input).output('blob')

/** What the app filled in and what it left, for the message shown when the record is made. */
export function checklistFilledLines(sections: ChecklistSection[]): string[] {
  const n = tally(sections)
  const listed = (status: string) => sections.flatMap((s) => s.items).filter((i) => i.status === status).map((i) => (i.no ? i.key : i.label)).join(', ')
  return [
    `Checklist filled in: ${n.passed} ticked, ${n.na} not applicable`,
    ...(n.attention ? [`⚠ Checklist items that need attention, left blank: ${listed('attention')}`] : []),
    ...(n.confirm ? [`Checklist items for you to check and tick by hand: ${listed('confirm')}`] : []),
    'Sign and date the checklist. The Record checklist screen gives the reason for each item.',
  ]
}
