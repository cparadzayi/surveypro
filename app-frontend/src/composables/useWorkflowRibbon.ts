import { computed } from 'vue'
import {
  CADASTRAL_STEPS,
  getNextStep,
  getPreviousStep,
  getStepActions,
} from '../config/cadastralWorkflow'
import { group, sep, type RibbonItem, type RibbonTab, type RibbonTone } from '../components/ribbon/types'

/** A step's state in words. The current step is reported as current even if it was completed before. */
export function workflowStepStatus(completed: boolean, active: boolean): string {
  return active ? 'current step' : completed ? 'completed' : 'not started'
}

/**
 * The line under "All Steps": how far the project is, then how the steps may be used.
 * Progress is counted from the steps that actually exist, so a stale id in a saved
 * project can never push it past the total.
 */
export function workflowProgressNote(completedIds: string[], knownIds: string[]): string {
  const known = new Set(knownIds)
  const done = new Set(completedIds.filter((id) => known.has(id))).size
  return `${done} of ${known.size} steps complete. Open any step at any time; each one reports what it still needs.`
}

/**
 * Builds the workflow ribbon for the Cadastral Standard module — the QGIS-style
 * command surface for the 14-step production workflow.
 *
 * Tabs:
 *   - Step      every step as a tile (active/completed states) + the
 *               actions (Start / View / Edit / Download / Proceed) for the
 *               current step.
 *   - Documents export shortcuts for the documents that exist.
 *
 * Emitted ids are namespaced so the view can route them without a huge switch:
 *   - `wf-step:<dbKey>`             jump to a step
 *   - `wf-action:<dbKey>:<action>`  run that step's action (start/view/edit/…)
 *   - `wf-prev` / `wf-next`         previous / next step
 *   - `wf-export-all`               the ZIP bundle export
 *   - `wf-beacon-receipt`           the client's beacon receipt screen
 *   - `wf-record-checklist`         the record checked against the Surveyor-General's checklist
 *   - `wf-service-docs`             help / reference PDFs
 */
export function useWorkflowRibbon(opts: {
  /** Reads the current dbKey step, e.g. 'csv-import'. Getter, not a snapshot. */
  currentStep: () => string
  completedStepIds: () => string[] // step ids, e.g. ['import_csv']
  stepData: () => Record<string, any>
  isExporting: () => boolean
}) {
  const completedWorkflowDocs = computed(() =>
    Object.values(CADASTRAL_STEPS)
      .filter(s => opts.stepData()[s.id]?.document_url)
      .sort((a, b) => a.order - b.order),
  )

  const statusTone = (completed: boolean, active: boolean): RibbonTone =>
    active ? 'primary' : completed ? 'success' : 'accent'

  /** Status of every workflow step, driving active/completed tile tones. */
  const stepItems = computed<RibbonItem[]>(() =>
    Object.values(CADASTRAL_STEPS)
      .sort((a, b) => a.order - b.order)
      .map(step => {
        const completed = opts.completedStepIds().includes(step.id)
        const active = opts.currentStep() === step.dbKey

        const status = workflowStepStatus(completed, active)
        return {
          id: `wf-step:${step.dbKey}`,
          icon: step.icon,
          label: step.label.replace(' & Digitization', '').replace(' Assessment', ''),
          title: `${step.description} (${status})`,
          tone: statusTone(completed, active),
          active,
          // Status that does not depend on colour: a tick on a completed step, and the
          // state said aloud for everyone else.
          badge: completed ? '✓' : null,
          status,
          current: active,
        }
      }),
  )

  const stepTabs = computed<RibbonTab[]>(() => {
    const current = Object.values(CADASTRAL_STEPS).find(s => s.dbKey === opts.currentStep())
    const currentStepId = current?.id ?? 'project_setup'
    const stepActions = getStepActions(
      currentStepId,
      opts.completedStepIds(),
      !!opts.stepData()[currentStepId]?.document_url,
    )
    const canEdit = current?.canEdit ?? false
    const prev = getPreviousStep(currentStepId)
    const next = getNextStep(currentStepId)

    const actionItems: RibbonItem[] = stepActions
      .filter(a => (a.action === 'edit' ? canEdit : true))
      .map(a => ({
        id: `wf-action:${current?.dbKey}:${a.action}`,
        icon: a.icon || '▶️',
        label: a.label,
        tone: a.variant === 'success' ? ('success' as const) : a.type === 'primary' ? ('primary' as const) : ('default' as const),
        disabled: a.action === 'download' && !opts.stepData()[currentStepId]?.document_url,
      }))

    return [
      {
        id: 'step',
        label: 'Step',
        icon: current?.icon ?? '📋',
        groups: [
          // Nothing to do beyond what the step tiles do: no group, rather than an empty one.
          ...(actionItems.length > 0 ? [group('Current Step', actionItems, current?.description ?? '')] : []),
          group('All Steps', stepItems.value, workflowProgressNote(opts.completedStepIds(), Object.keys(CADASTRAL_STEPS))),
        ],
        trailing: [
          {
            id: 'wf-prev',
            icon: '◀',
            label: 'Previous',
            title: prev ? `Back to ${prev.label}` : 'Already at the first step',
            disabled: !prev,
          },
          sep,
          {
            id: 'wf-next',
            icon: '▶',
            label: 'Next',
            title: next ? `Forward to ${next.label}` : 'Already at the final step',
            disabled: !next,
          },
        ],
      },
    ]
  })

  const docTabs = computed<RibbonTab[]>(() => {
    const docs = completedWorkflowDocs.value.map<RibbonItem>(step => ({
      id: `wf-action:${step.dbKey}:download`,
      icon: step.icon,
      label: step.label.replace(' & Digitization', ''),
      title: `Download the ${step.label} document`,
      active: opts.currentStep() === step.dbKey,
    }))

    return [
      {
        id: 'documents',
        label: 'Documents',
        icon: '📄',
        groups: [
          group('For the client', [
            {
              id: 'wf-beacon-receipt',
              icon: '✍️',
              label: 'Beacon Receipt',
              title: 'Make the beacon receipt for the client to sign, and upload the signed copy',
              tone: 'primary',
            },
          ]),
          group('Generated', docs, 'Documents appear here once their step has produced a file.'),
          group('Before lodging', [
            {
              id: 'wf-record-checklist',
              icon: '✅',
              label: 'Record Checklist',
              title: "Check the Complete Survey Record against the Surveyor-General's checklist",
            },
          ]),
          group('Export', [
            {
              id: 'wf-export-all',
              icon: '📦',
              label: 'Export All (ZIP)',
              title: 'Download every generated document as a ZIP bundle',
              tone: 'success',
              badge: opts.isExporting() ? '⏳' : null,
              disabled: opts.isExporting() || docs.length === 0,
            },
            {
              id: 'wf-service-docs',
              icon: '🧾',
              label: 'Service Docs',
              title: 'User manual, supplements and other reference PDFs',
            },
          ], 'Everything the client will need, in one archive.'),
        ],
        trailing: [],
      },
    ]
  })

  const tabs = computed<RibbonTab[]>(() => [...stepTabs.value, ...docTabs.value])

  return {
    tabs,
    /** Prefix-matches an emitted id back to a routing decision. */
    parse: (id: string) => {
      if (id.startsWith('wf-step:')) return { kind: 'step' as const, dbKey: id.slice(8) }
      if (id.startsWith('wf-action:')) {
        const [dbKey, action] = id.slice(10).split(':')
        return { kind: 'action' as const, dbKey, action }
      }
      return { kind: 'other' as const, id }
    },
  }
}