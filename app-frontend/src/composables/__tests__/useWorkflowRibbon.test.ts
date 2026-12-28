import { describe, expect, it } from 'vitest'
import { useWorkflowRibbon, workflowProgressNote, workflowStepStatus } from '../useWorkflowRibbon'
import { createPinia, setActivePinia } from 'pinia'
import { useModulesStore } from '../../stores/modules'
import { CADASTRAL_STEPS } from '../../config/cadastralWorkflow'

const ids = Object.keys(CADASTRAL_STEPS)

describe('workflowProgressNote', () => {
  it('counts completed steps against the steps that exist', () => {
    expect(workflowProgressNote(['project_setup', 'import_csv'], ids)).toMatch(/^2 of 14 steps complete\./)
    expect(workflowProgressNote([], ids)).toMatch(/^0 of 14 steps complete\./)
  })

  it('ignores a stale id and a repeated one, so progress cannot pass the total', () => {
    expect(workflowProgressNote(['project_setup', 'project_setup', 'removed_step'], ids)).toMatch(/^1 of 14 steps complete\./)
    expect(workflowProgressNote(['a', 'b', 'c'], ['a', 'b'])).toMatch(/^2 of 2 steps complete\./)
  })

  it('still says steps may be opened in any order', () => {
    expect(workflowProgressNote([], ids)).toMatch(/any step at any time/i)
  })
})

describe('step state, in more than colour', () => {
  it('says the state in words', () => {
    expect(workflowStepStatus(false, false)).toBe('not started')
    expect(workflowStepStatus(true, false)).toBe('completed')
    expect(workflowStepStatus(false, true)).toBe('current step')
    expect(workflowStepStatus(true, true)).toBe('current step')   // being on a finished step is still "current"
  })

  it('gives each step tile a tick, a spoken status and aria-current, not just a colour', () => {
    const ribbon = useWorkflowRibbon({
      currentStep: () => 'csv-import',
      completedStepIds: () => ['project_setup'],
      stepData: () => ({}),
      isExporting: () => false,
    })
    const group = ribbon.tabs.value.find((t) => t.id === 'step')!.groups.find((g) => g.label === 'All Steps')!
    const byId = (key: string) => group.items.find((i: any) => i.id === `wf-step:${key}`) as any

    const done = byId('project-setup')
    expect(done).toMatchObject({ badge: '✓', status: 'completed', current: false })
    expect(done.title.endsWith('(completed)')).toBe(true)

    const current = byId('csv-import')
    expect(current).toMatchObject({ status: 'current step', current: true, badge: null })

    const todo = byId('field-book')
    expect(todo).toMatchObject({ status: 'not started', current: false, badge: null })
  })
})

describe('the ribbon', () => {
  it('shows the progress under "All Steps"', () => {
    const ribbon = useWorkflowRibbon({
      currentStep: () => 'csv-import',
      completedStepIds: () => ['project_setup'],
      stepData: () => ({}),
      isExporting: () => false,
    })
    const step = ribbon.tabs.value.find((t) => t.id === 'step')!
    const allSteps = step.groups.find((g) => g.label === 'All Steps')!
    expect(allSteps.note).toMatch(/^1 of 14 steps complete\./)
  })
})

describe('the beacon receipt can be found without opening the Survey Plan', () => {
  it('is on the workflow ribbon\'s Documents tab, whatever has been generated', () => {
    const ribbon = useWorkflowRibbon({ currentStep: () => 'csv-import', completedStepIds: () => [], stepData: () => ({}), isExporting: () => false })
    const items = ribbon.tabs.value.find((t) => t.id === 'documents')!.groups.flatMap((g) => g.items) as any[]
    const tile = items.find((i) => i.id === 'wf-beacon-receipt')
    expect(tile?.label).toBe('Beacon Receipt')
    expect(tile.disabled).toBeFalsy()
  })

  it('is in the side menu of the cadastral module, and every item there has a screen', () => {
    setActivePinia(createPinia())
    const items = useModulesStore().getBySlug('cadastral-standard')!.sections!.flatMap((x) => x.items)
    expect(items.map((i) => i.slug)).toContain('beacon-receipt')
    const views = Object.keys(import.meta.glob('../../views/modules/cadastral-standard/*View.vue'))
    for (const i of items) {
      const name = i.slug.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join('')
      expect(views.some((v) => v.endsWith(`/${name}View.vue`)), i.slug).toBe(true)
    }
  })
})
