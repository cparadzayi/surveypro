// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick, type App } from 'vue'

const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), patch: vi.fn() }))
vi.mock('@/services/api', () => ({ default: api }))
vi.mock('../../../../services/api', () => ({ default: api }))
import RecordCorrections from '../RecordCorrections.vue'
import { documentsChangeOf } from '../landRename'

const gaps = {
  numbers: [{ field: 'originalTitleDeedNo' as const, label: 'Original title deed number', offered: { value: '810/74', from: 'maglas1686' } }],
  roads: [{ key: 'MAIN ROAD', name: 'Main Road', where: '405 side AB', sides: [{ subject: '2', side: 'AB' }], needsName: false, needsWidth: true }],
}
let app: App
let host: HTMLElement
const saved = vi.fn()
function open(over = {}) {
  host = document.body.appendChild(document.createElement('div'))
  app = createApp(RecordCorrections, { projectId: 5, gaps, remake: false, onSaved: saved, ...over })
  app.mount(host)
}
const go = () => host.querySelector<HTMLButtonElement>('button[type=submit]')!
const type = async (id: string, value: string) => { const i = host.querySelector<HTMLInputElement>(id)!; i.value = value; i.dispatchEvent(new Event('input')); await nextTick() }
const submit = async () => { host.querySelector('form')!.dispatchEvent(new Event('submit')); for (let i = 0; i < 10; i++) await Promise.resolve(); await new Promise((done) => setTimeout(done)) }
afterEach(() => { app?.unmount(); document.body.innerHTML = '' })

beforeEach(() => {
  saved.mockReset()
  api.put.mockReset().mockResolvedValue({}); api.patch.mockReset().mockResolvedValue({})
  api.get.mockReset().mockImplementation(async (url: string) => (/workflow/.test(url)
    ? { data: { workflow_state: { step_data: { 'survey-plan': { sideAnnotations: { 2: [{ side: 'AB', role: 'road', label: 'Main Road' }] } } } } } }
    : { data: { project: { id: 5, name: 'x' } } }))
})

describe('the corrections on the record checklist', () => {
  it('saves what was typed or taken, and stamps the change that has the record made again', async () => {
    open()
    expect(go().disabled).toBe(true)
    host.querySelector<HTMLButtonElement>('button.link')!.click()
    await nextTick()
    await type('#fix-width-0', '25,19')
    await submit()
    expect(api.put).toHaveBeenCalledWith('/survey-projects/5', { originalTitleDeedNo: '810/74' })
    const { step, metadata } = api.patch.mock.calls[0][1]
    expect(step).toBe('survey-plan')
    expect(metadata.sideAnnotations[2][0].widthM).toBe(25.19)
    expect(documentsChangeOf({ 'survey-plan': metadata })?.corrected).toBe(true)
    expect(saved).toHaveBeenCalledWith({ id: 5, name: 'x' })
  })

  it('does not save a width that is not a number', async () => {
    open()
    await type('#fix-width-0', 'wide')
    expect(go().disabled).toBe(true)
    expect(host.textContent).toContain('Type a width')
  })

  it('makes the record again with nothing typed, leaving the settings unsent', async () => {
    open({ remake: true })
    expect(go().textContent!.trim()).toBe('Make the record again')
    await submit()
    expect(api.put).not.toHaveBeenCalled()
    expect(Object.keys(api.patch.mock.calls[0][1].metadata)).toEqual(['corrected_at'])
  })

  it('stays open and says so when saving fails', async () => {
    api.patch.mockRejectedValue(new Error('offline'))
    open({ remake: true })
    await submit()
    expect(host.textContent).toContain('Not everything was saved: offline')
    expect(saved).not.toHaveBeenCalled()
  })

  it('takes the later of a rename and a correction', () => {
    const steps = (corrected_at?: string) => ({ 'project-setup': { land_changed_at: '2026-12-31T10:00:00Z', survey_of: 'Lot 7' }, 'survey-plan': { corrected_at } })
    expect(documentsChangeOf(steps())?.corrected).toBeUndefined()
    expect(documentsChangeOf(steps('2026-12-31T09:00:00Z'))?.at).toBe(Date.parse('2026-12-31T10:00:00Z'))
    expect(documentsChangeOf(steps('2026-12-31T11:00:00Z'))).toEqual({ at: Date.parse('2026-12-31T11:00:00Z'), land: 'Lot 7', corrected: true })
    expect(documentsChangeOf({})).toBeNull()
  })
})
