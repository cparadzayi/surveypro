import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PDFDocument } from 'pdf-lib'

const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('../api', () => ({ default: api }))
vi.mock('@/services/api', () => ({ default: api }))

import { collectEnclosures } from '../recordEnclosures'
import { appendSubmittedPapers } from '@/composables/useComprehensivePDF'

const pdf = async (pages: number) => { const d = await PDFDocument.create(); for (let i = 0; i < pages; i++) d.addPage(); return d.save() }
let disk: Record<string, Uint8Array>
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  api.get.mockReset().mockImplementation(async (url: string, { params }: any) => {
    if (url === '/documents/output-manifest') return { data: { files: Object.keys(disk).map((p, i) => ({ name: p.split('/').pop(), relDir: p.split('/').slice(0, -1).join('/'), mtimeMs: i + 1 })) } }
    expect(params.projectId).toBe(7)
    return { data: disk[`${params.relDir}/${params.name}`] }
  })
})
const collect = () => collectEnclosures({ projectId: 7, workingDirectory: 'jobs/x', drawn: ['Working Plan'] })

describe('collectEnclosures', () => {
  it('reads the papers and counts their pages', async () => {
    disk = { 'input/permit.pdf': await pdf(3), 'input/searches/a.pdf': await pdf(2) }
    const r = await collect()
    expect(r.enclosures.map((e) => [e.label, e.pages])).toEqual([['Permit/Instruction and layout', 3], ['Searches', 2]])
    expect(r.problems).toEqual([])
  })

  it('does not take the unsigned form for a signed receipt', async () => {
    const form = await pdf(1)
    disk = { 'output/certificates/J_Beacon_Receipt_for_signature.pdf': form, 'input/J_Beacon_Receipt_signed.pdf': form.slice() }
    const r = await collect()
    expect(r.enclosures).toEqual([])
    expect(r.problems[0]).toContain('is the unsigned form')
    disk['input/J_Beacon_Receipt_signed.pdf'] = await pdf(2)
    expect((await collect()).enclosures).toHaveLength(1)
  })

  it('names a damaged file and carries on', async () => {
    disk = { 'input/permit.pdf': new Uint8Array([1, 2, 3]), 'input/searches/a.pdf': await pdf(1) }
    const r = await collect()
    expect(r.enclosures.map((e) => e.label)).toEqual(['Searches'])
    expect(r.problems).toEqual(['permit.pdf was left out: it could not be opened.'])
  })

  it('closes the record with the submitted papers and notes their pages', async () => {
    const blob = async (n: number) => { const b = await pdf(n); return { arrayBuffer: async () => b.buffer } as unknown as Blob }
    const out = await PDFDocument.load(await appendSubmittedPapers(await pdf(4), [{ label: 'a', blob: await blob(2) }, { label: 'b', blob: await blob(1) }]))
    expect(out.getPageCount()).toBe(7)
    expect(out.getKeywords()).toBe('submitted-papers:5-7')
  })
})
