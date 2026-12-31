import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn() }))
vi.mock('@/services/api', () => ({ default: api }))
vi.mock('../api', () => ({ default: api }))

import { bringReportUpToPermit } from '../permitCheck'
import { useCadastralWorkflow } from '@/composables/useCadastralWorkflow'

const workflow = (step_data: any) => api.get.mockResolvedValue({ data: { workflow_state: { step_data } } })
const report = { srNumber: '1/2026', beacons: [{ name: 'A' }], purpose: { type: 'private-land', reference: 'SD/06' } }
const { workflowState } = useCadastralWorkflow()

describe('bringReportUpToPermit', () => {
  beforeEach(() => { vi.clearAllMocks(); api.patch.mockResolvedValue({ data: {} }) })

  it('changes the reference alone, saved and open', async () => {
    workflow({ permit: { number: 'S05/2026' }, 'report-on-survey': { report_data: report } })
    ;(workflowState.projectInfo as any) = { projectId: 5 }
    ;(workflowState as any).reportOnSurvey = report
    expect(await bringReportUpToPermit(5)).toBe('S05/2026')
    expect(api.patch).toHaveBeenCalledWith('/survey-projects/5/workflow', {
      step: 'report-on-survey', action: 'update', metadata: { report_data: { ...report, purpose: { type: 'private-land', reference: 'S05/2026' } } },
    })
    expect((workflowState as any).reportOnSurvey.purpose.reference).toBe('S05/2026')
  })

  it('leaves the open report of another project alone', async () => {
    workflow({ permit: { number: 'S05/2026' }, 'report-on-survey': { report_data: report } })
    ;(workflowState.projectInfo as any) = { projectId: 6 }
    ;(workflowState as any).reportOnSurvey = report
    await bringReportUpToPermit(5)
    expect((workflowState as any).reportOnSurvey.purpose.reference).toBe('SD/06')
  })

  it('writes nothing without a saved permit or a saved report', async () => {
    workflow({ 'report-on-survey': { report_data: report } })
    expect(await bringReportUpToPermit(5)).toBeNull()
    workflow({ permit: { number: 'S05/2026' } })
    expect(await bringReportUpToPermit(5)).toBeNull()
    expect(api.patch).not.toHaveBeenCalled()
  })
})
