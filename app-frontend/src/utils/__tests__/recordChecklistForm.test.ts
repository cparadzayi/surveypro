import { describe, expect, it } from 'vitest'
import { buildChecklistForm, checklistFilledLines, checklistFormRows, FORM_ITEMS } from '../recordChecklistForm'
import type { ChecklistSection, ChecklistStatus } from '../recordChecklist'

const item = (key: string, status: ChecklistStatus, label = key) => ({ key, no: /deed/.test(key) ? null : Number(key.slice(1)), label, status, text: '' })
const sections: ChecklistSection[] = [
  { id: 'A', title: '', items: [item('A1', 'passed'), item('A9', 'na'), item('A21', 'attention'), item('A22', 'confirm')] },
  { id: 'C', title: '', items: [item('C8', 'passed'), item('C-deed1', 'passed'), item('C-deed2', 'attention', 'Immediate parent title deed')] },
]
const project = { parent_diagram_no: '8057/57' }

describe('the Surveyor-General\'s checklist form', () => {
  it('has the form\'s items', () => {
    expect([FORM_ITEMS.A, FORM_ITEMS.B, FORM_ITEMS.C, FORM_ITEMS.D].map((l) => l.length)).toEqual([22, 21, 34, 38])
    const rows = checklistFormRows({ sections: null })
    expect([rows.C.length, rows.D.length]).toEqual([38, 41])
    expect(rows.D.map((r) => r[0]).filter(Boolean)).toEqual(Array.from({ length: 38 }, (_, i) => String(i + 1)))
  })

  it('ticks only what the check passed and leaves the rest to the surveyor', () => {
    const { A, B, C, D } = checklistFormRows({ sections, project })
    expect([A[0][2], A[8][2], A[20][2], A[21][2]]).toEqual(['tick', 'na', '', ''])
    expect(C.filter((r) => r[2] === 'tick').map((r) => r[1])).toEqual(['Area.', 'Immediate Parent Diagram Number: 8057/57'])
    expect([...B, ...D].every((r) => r[2] === '')).toBe(true)
  })

  it('is blank without a check, and never dated', () => {
    expect(Object.values(checklistFormRows({ sections: null, project })).flat().every((r) => r[2] === '')).toBe(true)
    const text = buildChecklistForm({ surveyOf: 'LOTS 1-2 OF LOT 7', district: 'Gwelo', sections: null }).output()
    expect(text).toContain('Survey of: LOTS 1-2 OF LOT 7')
    expect(text).toContain('GWELO DISTRICT')
    expect(text).toContain('Date ....')
  })

  it('is two pages, with the certificate on the second, however long the heading and numbers', () => {
    const number = '12345/1987 and 12346/1987 (Section 24 of the Deeds Registries Act)'
    const doc = buildChecklistForm({
      surveyOf: `STANDS ${Array.from({ length: 30 }, (_, i) => 1200 + i * 3).join(', ')} MAGLAS TOWNSHIP OF SHABANI MINE SURFACE RIGHTS A, SHABANI DISTRICT`, district: 'Shabani',
      sections: [...sections, { id: 'D', title: '', items: [] }],
      project: { parent_diagram_no: number, deed_of_transfer_no: number, original_title_diagram_no: number, original_title_deed_no: number },
    })
    expect(doc.getNumberOfPages()).toBe(2)
    expect((doc as any).lastAutoTable.finalY).toBeLessThan(272)
    expect(doc.output().match(/SHABANI DISTRICT/g)).toHaveLength(1)
  })

  it('says what is left for the surveyor', () => {
    const lines = checklistFilledLines(sections)
    expect(lines[0]).toBe('Checklist filled in: 3 ticked, 1 not applicable')
    expect(lines[1]).toContain('A21, Immediate parent title deed')
    expect(lines[2]).toContain('A22')
  })
})
