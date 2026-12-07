// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createApp, nextTick, defineComponent, h } from 'vue'
import { setActivePinia, createPinia } from 'pinia'

const flush = async () => { for (let i = 0; i < 5; i++) { await Promise.resolve(); await nextTick() } }
function mountView(component: any, pinia: any) {
  const el = document.createElement('div')
  document.body.appendChild(el)
  const app = createApp(component)
  app.use(pinia)
  app.component('ModuleScaffold', defineComponent({ setup: (_, { slots }) => () => h('div', slots.default?.()) }))
  app.mount(el)
  const button = (pred: (t: string) => boolean) => [...el.querySelectorAll('button')].find(b => pred(b.textContent!.trim()))!
  const setValue = async (input: HTMLInputElement | HTMLTextAreaElement, v: string) => { input.value = v; input.dispatchEvent(new Event('input')); await flush() }
  return { el, button, setValue, text: () => el.textContent!.replace(/\s+/g, ' ') }
}

const push = vi.fn()
vi.mock('vue-router', () => ({ useRouter: () => ({ push }) }))
vi.mock('../../../../../services/api', () => ({ default: { get: vi.fn(async () => ({ data: { projects: [] } })) } }))

import CapeToLoView from '../CapeToLoView.vue'
import { useLiteWorkingPointsStore } from '../../../../../stores/liteWorkingPoints'
import { useSurveyAdjustmentStore } from '../../../../../stores/surveyAdjustmentStore'

vi.mock('../../../../../components/lite/LiteLayerBar.vue', () => ({ default: { render: () => null } }))
vi.mock('../../../../../components/scaffold/ModuleScaffold.vue', () => ({ default: { setup: (_: any, { slots }: any) => () => h('div', slots.default?.()) } }))

describe('Cape to Lo screen', () => {
  let pinia: any
  beforeEach(() => { localStorage.clear(); pinia = createPinia(); setActivePinia(pinia); push.mockReset() })

  it('finds the common points, carries Hertfordshire onto Lo and hands the network to the comparison', async () => {
    const working = useLiteWorkingPointsStore()
    // The survey tied to trig (40, FS2 by their legacy names) and this survey's beacons for o and n.
    working.add({ name: '40', y: -85263.68, x: 2140365.37, source: 'typed' })
    working.add({ name: 'FS2', y: -86750.13, x: 2141404.16, source: 'typed' })
    working.syncComparison([
      { name: 'RBNF', yH: 0, xH: 1, yS: -83030.07, xS: 2145133.34 },
      { name: 'NN-4', yH: 0, xH: 1, yS: -82440.62, xS: 2143158.13 },
    ])
    const w = mountView(CapeToLoView, pinia)
    await w.setValue(w.el.querySelector('textarea')!, 'Name,E,N\n40,1865.29,1029.83\nFS2,2260.02,756.72\no,1270.4833,-244.4\nn,1112.6333,277.1667\n')
    w.button(t => t === 'Find common points').click()
    await flush()
    expect(w.text()).toContain('Found 2 common points: 40, FS2.')
    expect(w.text()).toContain('+0° 16′ 06.1″')
    expect(w.text()).toContain('0.9999357')
    expect(w.text()).toContain('(exact fit, no check)')

    const inputs = [...w.el.querySelectorAll('input[list="cape-survey-beacons"]')] as HTMLInputElement[]
    expect(inputs.map(i => i.value)).toEqual(['40', 'FS2', '', ''])
    await w.setValue(inputs[2], 'RBNF')
    await w.setValue(inputs[3], 'NN-4')
    const go = w.button(t => t.startsWith('Compare with this survey'))
    expect(go.textContent!.trim()).toBe('Compare with this survey (4)')
    go.click()
    await flush()
    const cmp = useSurveyAdjustmentStore()
    expect(cmp.points.map(p => p.name)).toEqual(['40', 'FS2', 'RBNF', 'NN-4'])
    expect(cmp.handoff).toEqual({ from: 'Cape to Lo', count: 4 })
    expect(push).toHaveBeenCalledWith('/modules/lite/compare')

    w.button(t => t === 'Add to working points').click()
    await flush()
    expect(working.points.filter(p => p.source === 'legacy').map(p => p.name)).toEqual(['40 (legacy)', 'FS2 (legacy)', 'o (legacy)', 'n (legacy)'])
  })
})
