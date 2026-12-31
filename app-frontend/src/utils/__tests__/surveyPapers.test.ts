import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ post: vi.fn() }))
vi.mock('@/services/api', () => ({ default: api }))

import { resolveTargetFolder, saveScan } from '@/services/documentStorage'
import { resolveLodgementDocuments } from '../lodgementDocuments'
import { getProjectDirectoryStructure } from '../project-directory'
import { surveyPaperFileName, surveyPapersHeld } from '../surveyPapers'

describe('permit/instruction and layout', () => {
  it('ticks only its own row of the lodgement letter, whichever paper it is', () => {
    const relDir = resolveTargetFolder('survey-paper', getProjectDirectoryStructure('p')).replace(/^p\//, '')
    for (const kind of ['permit', 'layout'] as const) {
      const name = surveyPaperFileName(kind, '', 'My job', 'pdf')
      expect(resolveLodgementDocuments([{ name, relDir }]).filter((d) => d.present).map((d) => d.label)).toEqual(['Permit/Instruction and layout'])
    }
    expect(surveyPaperFileName('permit', '237/2026', 'x', 'jpg')).toBe('237-2026_Permit_Instruction.jpg')
  })

  it('counts a permit that holds the layout for both', () => {
    const file = { name: surveyPaperFileName('permit', '', 'My job', 'pdf', true), relDir: 'input' }
    expect(file.name).toBe('My_job_Permit_Instruction_and_Layout.pdf')
    expect(surveyPapersHeld([file])).toEqual({ permit: [file], layout: [file], searches: [], checklist: [] })
    expect(surveyPaperFileName('layout', '', 'My job', 'pdf', true)).toBe('My_job_Layout.pdf')
  })

  it('counts files put in the input folder by hand, and nothing elsewhere', () => {
    const both = { name: 'permit and layout.pdf', relDir: 'input' }
    const held = surveyPapersHeld([both, { name: 'layout.pdf', relDir: 'output/diagrams' }])
    expect(held).toEqual({ permit: [both], layout: [both], searches: [], checklist: [] })
  })
})

describe('saveScan', () => {
  const scan = new Blob(['%PDF-1.7'])
  beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}) })

  it('numbers a second paper and never asks to overwrite', async () => {
    const held = new Set<string>()
    api.post.mockReset().mockImplementation(async (_url: string, body: FormData) => {
      expect(body.get('overwrite')).toBeNull()
      const filePath = String(body.get('filePath'))
      if (held.has(filePath)) throw { response: { data: { code: 'EXISTS', error: 'File already exists' } } }
      held.add(filePath)
      return { data: { filePath } }
    })
    const save = () => saveScan('jobs/x', 'survey-paper', 'My_job_Layout.pdf', scan)
    expect([await save(), await save(), await save()]).toEqual(
      ['My_job_Layout.pdf', 'My_job_Layout_2.pdf', 'My_job_Layout_3.pdf'].map((n) => `jobs/x/input/${n}`))
  })

  it('reports any other failure instead of trying again', async () => {
    api.post.mockReset().mockRejectedValue({ response: { data: { code: 'FILE_LOCKED', message: 'The file is open' } } })
    await expect(saveScan('jobs/x', 'survey-paper', 'a.pdf', scan)).rejects.toThrow('The file is open')
    expect(api.post).toHaveBeenCalledTimes(1)
  })
})
