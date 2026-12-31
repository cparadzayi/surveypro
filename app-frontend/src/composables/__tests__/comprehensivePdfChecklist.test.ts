import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PDFDocument } from 'pdf-lib'

// The checklist form is filled in from the record as saved, so the record is saved blank first and again filled in.
const saveDocument = vi.fn()
const loadRecordChecklist = vi.fn()
const onePage = async () => { const d = await PDFDocument.create(); d.addPage(); return d.save() }
vi.mock('../useAreaConsistencyPDF', () => ({ useAreaConsistencyPDF: () => ({ generateAreaConsistencyPDF: async () => ({ merged: await onePage(), areasOnly: new Blob(['a']) }) }) }))
vi.mock('@/services/documentStorage', () => ({ saveDocument: (...a: any[]) => saveDocument(...a) }))
vi.mock('@/services/spatial', () => ({ listCoordinatePoints: async () => [] }))
vi.mock('@/services/recordChecklist', () => ({ loadRecordChecklist: (...a: any[]) => loadRecordChecklist(...a) }))
// jsdom's Blob may lack arrayBuffer().
vi.mock('@/utils/recordChecklistForm', async (original) => {
  const real = await original<typeof import('@/utils/recordChecklistForm')>()
  return { ...real, checklistFormBlob: (i: any) => ({ arrayBuffer: async () => real.buildChecklistForm(i).output('arraybuffer') }) }
})
const { generateComprehensiveLatestPDF } = await import('../useComprehensivePDF')

const own = async () => { const bytes = await onePage(); return { label: 'Checklist', name: 'mine.pdf', pages: 1, blob: { arrayBuffer: async () => bytes } as any } }
const make = (over = {}) => generateComprehensiveLatestPDF({
  computedParcels: [{ designation: '1' }] as any, calcPart1Blob: new Blob(['x']), projectName: 'P', projectId: 1, lastDisplayedPageNumber: 3,
  workingDirectory: 'C:/p', checklist: { surveyOf: 'LOTS 1-2 OF X' }, ...over,
})
const checked = { record: { name: 'P_Complete_Survey_Record.pdf' }, project: {}, form: { notices: [], sections: [{ id: 'A', title: '', items: [{ key: 'A1', no: 1, label: '', status: 'passed', text: '' }] }] } }

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  saveDocument.mockReset().mockResolvedValue({ success: true, filePath: 'C:\\p\\P_Complete_Survey_Record.pdf' })
  loadRecordChecklist.mockReset().mockResolvedValue(checked)
})

describe('the checklist in the Complete Survey Record', () => {
  it('saves the record, checks it, and saves it again with the form filled in', async () => {
    const r = await make()
    expect(saveDocument).toHaveBeenCalledTimes(2)
    expect(loadRecordChecklist.mock.invocationCallOrder[0]).toBeGreaterThan(saveDocument.mock.invocationCallOrder[0])
    expect(r.success).toBe(true)
    expect(r.checklistNotes?.[0]).toBe('Checklist filled in: 1 ticked, 0 not applicable')
  })

  it('keeps the saved record, its form blank, when the check fails or reads another record', async () => {
    loadRecordChecklist.mockRejectedValueOnce(new Error('timeout'))
    const failed = await make()
    loadRecordChecklist.mockResolvedValueOnce({ ...checked, record: { name: 'Older_Complete_Survey_Record.pdf' } })
    const other = await make()
    expect(saveDocument).toHaveBeenCalledTimes(2)
    for (const r of [failed, other]) { expect(r.success).toBe(true); expect(r.checklistNotes?.[0]).toContain('The checklist is blank') }
  })

  it('says so when the filled-in form could not be saved', async () => {
    saveDocument.mockResolvedValueOnce({ success: true, filePath: 'P_Complete_Survey_Record.pdf' }).mockResolvedValueOnce({ success: false, error: 'open elsewhere' })
    const r = await make()
    expect(r.success).toBe(true)
    expect(r.checklistNotes?.[0]).toContain('open elsewhere')
  })

  it('leaves the surveyor\'s own uploaded form alone', async () => {
    const r = await make({ enclosures: [await own()] })
    expect(saveDocument).toHaveBeenCalledOnce()
    expect(loadRecordChecklist).not.toHaveBeenCalled()
    expect(r.checklistNotes).toBeUndefined()
  })
})
