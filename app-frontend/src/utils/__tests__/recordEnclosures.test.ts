import { describe, expect, it } from 'vitest'
import { chooseEnclosures, missingDiagramWarning, plansInOrder, withEnclosures, type Enclosure } from '../recordEnclosures'
import { resolveLodgementDocuments } from '../lodgementDocuments'
import type { RecordComposition } from '../recordComposition'

const f = (path: string, mtimeMs = 1) => ({ name: path.split('/').pop()!, relDir: path.split('/').slice(0, -1).join('/'), mtimeMs })
const chosen = (files: ReturnType<typeof f>[], drawn: string[] = [], comp: any = null, at = 0) =>
  chooseEnclosures(files, comp, drawn, at)
const names = (r: ReturnType<typeof chooseEnclosures>) => r.choices.map((c) => `${c.label}: ${c.file.name}`)
const confirmed = (over: Partial<RecordComposition>) => ({ source: 'confirmed', includesDiagrams: true, includesGeneralPlans: false, ...over }) as RecordComposition

describe('what the Complete Survey Record takes in', () => {
  it('takes every checklisted document it does not draw, in the letter\'s order, and nothing twice', () => {
    const files = [
      f('input/searches/S.R. 3411.pdf'), f('input/searches/S.R. 3411 co-ordinate list.csv'), f('input/searches/layout of 1947.pdf'),
      f('input/Job_Permit_Instruction_and_Layout.pdf'), f('input/Job_Beacon_Receipt_signed.jpg'), f('input/checklist.pdf'),
      f('output/general-plans/general-developed-X_1-750.pdf'), f('output/working-plans/working-plan-X_1-2500.pdf'),
      f('output/diagrams/diagram-LOT_1_1-1000.pdf'), f('output/field-book/FieldBook.pdf'), f('output/certificates/Job_Beacon_Receipt_for_signature.pdf'),
      f('output/certificates/Job_DSG_Certificate.pdf'),
    ]
    expect(names(chosen(files, ['Diagram', 'Working Plan', 'DSG Certificate (1/96)']))).toEqual([
      'General Plan: general-developed-X_1-750.pdf', 'Checklist: checklist.pdf', 'Permit/Instruction and layout: Job_Permit_Instruction_and_Layout.pdf',
      'Beacon receipt: Job_Beacon_Receipt_signed.jpg', 'Searches: S.R. 3411.pdf', 'Searches: layout of 1947.pdf',
    ])
    // A record that draws no plans takes the saved ones and the saved certificate.
    expect(names(chosen(files)).slice(0, 4)).toEqual(['Diagram: diagram-LOT_1_1-1000.pdf', 'General Plan: general-developed-X_1-750.pdf', 'Working Plan: working-plan-X_1-2500.pdf', 'Checklist: checklist.pdf'])
    expect(names(chosen(files))).toContain('DSG Certificate (1/96): Job_DSG_Certificate.pdf')
    expect(names(chosen(files, ['Diagram'], confirmed({})))).not.toContain('General Plan: general-developed-X_1-750.pdf')
  })

  it('takes the latest copy of a plan, whatever its scale, and never a summary or a superseded one', () => {
    const files = [
      f('output/general-plans/general-developed-X_1-1000.pdf', 1), f('output/general-plans/general-developed-X_1-750_1-1000.pdf', 5),
      f('output/general-plans/general-developed-X_1-750_1-1000-summary.pdf', 6), f('output/general-plans/superseded/general-developed-X_1-500.pdf', 9),
      f('output/working-plans/superseded/working-plan-X.pdf', 9), f('output/working-plans/working-plan-X_1-2500.pdf', 2), f('output/working-plans/working-plan-Y_1-2500.pdf', 4),
    ]
    expect(names(chosen(files))).toEqual(['General Plan: general-developed-X_1-750_1-1000.pdf', 'Working Plan: working-plan-Y_1-2500.pdf'])
  })

  it('lets a later PDF replace an upload, keeps photos as pages, and keeps every search', () => {
    const r = chosen([
      f('input/Job_Permit_Instruction.pdf', 1), f('input/Job_Permit_Instruction_and_Layout.pdf', 2), f('input/council letter permit.pdf', 0),
      f('input/Job_Beacon_Receipt_signed.jpg', 1), f('input/Job_Beacon_Receipt_signed_2.jpg', 2), f('input/Job_Searches.pdf', 1), f('input/Job_Searches_2.pdf', 2),
    ])
    expect(names(r)).toEqual([
      'Permit/Instruction and layout: Job_Permit_Instruction_and_Layout.pdf', 'Permit/Instruction and layout: council letter permit.pdf',
      'Beacon receipt: Job_Beacon_Receipt_signed.jpg', 'Beacon receipt: Job_Beacon_Receipt_signed_2.jpg', 'Searches: Job_Searches.pdf', 'Searches: Job_Searches_2.pdf',
    ])
    expect(r.replaced).toEqual(['Job_Permit_Instruction.pdf'])
  })

  it('names a paper that cannot be enclosed and a plan older than the survey', () => {
    const r = chosen([f('input/permit.docx'), f('output/general-plans/general-developed-X.pdf', 5)], [], null, 10)
    expect(names(r)).toEqual(['General Plan: general-developed-X.pdf'])
    expect(r.problems).toHaveLength(2)
    expect(r.problems.join(' ')).toMatch(/general-developed-X\.pdf was made before.*permit\.docx is not a PDF/)
  })

  it('ticks a row only when its paper is in the record', () => {
    const rows = resolveLodgementDocuments([f('input/permit.pdf'), f('input/searches/a.pdf')], null)
    const enclosed = [{ label: 'Searches', name: 'a.pdf', pages: 1, blob: null as any }] as Enclosure[]
    const ticked = withEnclosures(rows, enclosed, ['Working Plan']).filter((d) => d.present).map((d) => d.label)
    expect(ticked).toEqual(['Checklist', 'Searches'])
  })

  it('says when a record of saved diagrams lacks some stand\'s', () => {
    const saved = [{ label: 'Diagram', name: 'd', pages: 1, blob: null as any }]
    expect(missingDiagramWarning(2, saved, null)[0]).toContain('Only 1 saved diagram for 2 stands')
    expect(missingDiagramWarning(1, saved, null)).toEqual([])
    expect(missingDiagramWarning(2, saved, confirmed({ includesDiagrams: false, includesGeneralPlans: true }))).toEqual([])
  })

  it('puts the General Plan between the diagrams and the Working Plan', () => {
    const p = (label: string) => ({ label, blob: null as any })
    expect(plansInOrder([p('Diagram of stand 1'), p('Working Plan')], [{ ...p('General Plan'), name: 'g', pages: 2 }, { ...p('Searches'), name: 's', pages: 1 }]).map((x) => x.label))
      .toEqual(['Diagram of stand 1', 'General Plan', 'Working Plan'])
  })
})
