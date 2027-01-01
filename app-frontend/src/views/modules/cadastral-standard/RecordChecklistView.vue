<template>
  <div class="max-w-5xl">
    <div class="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 class="text-2xl font-bold text-gray-900">Record checklist</h1>
        <p class="mt-1 text-sm text-gray-600">Reads your latest Complete Survey Record and works through the Surveyor-General's checklist. Nothing changes until you press a button to save.</p>
      </div>
      <router-link to="/modules/cadastral-standard/workflow" class="btn">← Survey workflow</router-link>
    </div>

    <p v-if="error" class="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="alert">{{ error }}</p>

    <div class="card mb-4 flex flex-wrap items-end gap-3">
      <div class="min-w-0 flex-1">
        <label class="label" for="record-checklist-project">Project</label>
        <select id="record-checklist-project" :value="projectId ?? ''" class="field" @change="choose(Number(($event.target as HTMLSelectElement).value))">
          <option value="" disabled>Choose a survey project</option>
          <option v-for="p in projects" :key="p.id" :value="p.id">{{ p.name }}{{ p.sr_no ? ` (S.R. ${p.sr_no})` : '' }}</option>
        </select>
      </div>
      <button v-if="projectId" type="button" class="btn" :disabled="loading" @click="load(projectId)">Check again</button>
    </div>

    <p v-if="loading" class="py-8 text-center text-gray-600" role="status">Reading the record...</p>

    <div v-else-if="result && !result.form" class="card text-sm text-gray-700" data-testid="record-checklist-no-record">
      <p>This project has no Complete Survey Record yet, so there is nothing to check.</p>
      <button type="button" class="btn mt-3" @click="openStep('survey-plan')">Make it in Survey Plan →</button>
    </div>

    <template v-else-if="result?.form">
      <p class="mb-3 text-sm text-gray-700">Checked: <strong>{{ result.record!.name }}</strong>, made {{ madeOn }}.</p>

      <ul v-if="result.form.notices.length" class="mb-4 space-y-2" aria-label="Before you lodge">
        <li v-for="n in result.form.notices" :key="n.text" class="rounded-md border p-3 text-sm"
          :class="n.level === 'attention' ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-gray-200 bg-white text-gray-700'">
          {{ n.text }}
          <button v-if="n.step" type="button" class="link" @click="openStep(n.step)">Open {{ stepLabel(n.step) }} →</button>
        </li>
      </ul>

      <RecordCorrections v-if="remake || gaps.numbers.length || gaps.roads.length" :key="`${projectId}-${loadedAt}`"
        :project-id="projectId!" :gaps="gaps" :remake="remake"
        :land="result.project?.designation || ''" :working-directory="result.project?.working_directory || ''" :deed-now="result.project?.deed_of_transfer_no || ''" :check-deed="deedIsPermits(result.project?.deed_of_transfer_no, result.steps?.permit?.deedNo)" @saved="corrected" />

      <div class="mb-4 flex flex-wrap gap-2" role="group" aria-label="Show">
        <button v-for="f in filters" :key="f.id" type="button" class="chip" :class="{ on: show === f.id }" :aria-pressed="show === f.id" @click="show = f.id">
          {{ f.label }} <span class="font-semibold">{{ f.count }}</span>
        </button>
      </div>

      <p v-if="!shown.length" class="card text-sm text-gray-700">Nothing here.</p>
      <section v-for="s in shown" :key="s.id" class="card mb-4" :aria-labelledby="`rc-${s.id}`">
        <h2 :id="`rc-${s.id}`" class="mb-2 text-base font-semibold text-gray-900">{{ s.id }}. {{ s.title }}</h2>
        <ul class="divide-y divide-gray-100">
          <li v-for="i in s.items" :key="i.key" class="flex gap-3 py-2 text-sm">
            <span class="w-6 shrink-0 text-right text-gray-500">{{ i.no ?? '' }}</span>
            <div class="min-w-0 flex-1">
              <p class="font-medium text-gray-900">{{ i.label }}</p>
              <p class="break-words text-gray-600">{{ i.text }}
                <button v-if="i.step" type="button" class="link" @click="openStep(i.step)">Open {{ stepLabel(i.step) }} →</button>
              </p>
            </div>
            <span class="badge" :class="LOOK[i.status].tone">{{ LOOK[i.status].mark }} {{ LOOK[i.status].label }}</span>
          </li>
        </ul>
      </section>
      <p class="text-sm text-gray-600">An item is ticked only where the app compared something. The form's certificate, that you have personally carried out the checks, stays yours to sign.</p>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import api from '@/services/api'
import { loadRecordChecklist, type ProjectChecklist } from '@/services/recordChecklist'
import { useProjectSelectionStore } from '@/stores/projectSelection'
import { getStepByDbKey } from '@/config/cadastralWorkflow'
import { tally, type ChecklistStatus } from '@/utils/recordChecklist'
import { deedIsPermits, findRecordGaps } from '@/utils/recordCorrections'
import RecordCorrections from './RecordCorrections.vue'

const LOOK: Record<ChecklistStatus, { label: string; mark: string; tone: string }> = {
  attention: { label: 'Needs attention', mark: '!', tone: 'bg-amber-100 text-amber-900' },
  confirm: { label: 'Yours to confirm', mark: '?', tone: 'bg-blue-50 text-blue-800' },
  passed: { label: 'Passed', mark: '✓', tone: 'bg-green-50 text-green-800' },
  na: { label: 'Not applicable', mark: '–', tone: 'bg-gray-100 text-gray-600' },
}

const route = useRoute()
const router = useRouter()
const selection = useProjectSelectionStore()
const projects = ref<any[]>([])
const projectId = ref<number | null>(null)
const result = ref<ProjectChecklist | null>(null)
const loading = ref(false)
const error = ref('')
const show = ref<ChecklistStatus | 'all'>('attention')

const madeOn = computed(() => new Date(result.value!.record!.mtimeMs).toLocaleString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }))
const filters = computed(() => {
  const n = tally(result.value?.form?.sections ?? [])
  return [
    ...(Object.keys(LOOK) as ChecklistStatus[]).map((id) => ({ id, label: LOOK[id].label, count: n[id] })),
    { id: 'all' as const, label: 'All', count: Object.values(n).reduce((a, b) => a + b, 0) },
  ]
})
const shown = computed(() => (result.value?.form?.sections ?? [])
  .map((s) => ({ ...s, items: s.items.filter((i) => show.value === 'all' || i.status === show.value) }))
  .filter((s) => s.items.length))

const loadedAt = ref(0)
/** Only what the checklist found wanting: the numbers are the diagrams' and the General Plan's. */
const gaps = computed(() => {
  const r = result.value
  if (!r?.form) return { numbers: [], roads: [] }
  const all = findRecordGaps({ project: r.project, steps: r.steps, parcels: r.parcels, projects: projects.value, permit: r.permitFields })
  const plans = r.form.sections.some((s) => s.id === 'C' || s.id === 'D')
  return { numbers: plans ? all.numbers : [], roads: all.roads }
})
/** Something is wrong that making the documents again answers. */
const remake = computed(() => !!result.value?.form && (
  result.value.form.notices.some((n) => n.level === 'attention' && n.step === 'survey-plan')
  || result.value.form.sections.some((s) => s.items.some((i) => i.status === 'attention' && i.step === 'survey-plan'))))

/** Survey Plan makes the documents again when it opens, because the corrections were stamped. */
function corrected(project: any) {
  projects.value = projects.value.map((p) => (p.id === project?.id ? { ...p, ...project } : p))
  openStep('survey-plan')
}

const stepLabel = (dbKey: string) => getStepByDbKey(dbKey)?.label ?? 'the workflow'

function choose(id: number) {
  if (String(route.query.project ?? '') !== String(id)) void router.replace({ query: { ...route.query, project: String(id) } })
  projectId.value = id
  void load(id)
}

async function load(id: number) {
  result.value = null
  error.value = ''
  loading.value = true
  try {
    const loaded = await loadRecordChecklist(id)
    if (id !== projectId.value) return
    result.value = loaded
    loadedAt.value = Date.now()
    show.value = loaded.form && tally(loaded.form.sections).attention === 0 ? 'all' : 'attention'
  } catch (e: any) {
    if (id === projectId.value) error.value = e?.response?.data?.error ?? e?.message ?? 'The record could not be checked.'
  } finally {
    if (id === projectId.value) loading.value = false
  }
}

/** The workflow opens the selected project, at the step named in the address. */
function openStep(step: string) {
  const project = projects.value.find((p) => p.id === projectId.value)
  if (project) selection.selectProject(project)
  void router.push({ path: '/modules/cadastral-standard/workflow', query: { step } })
}

onMounted(async () => {
  try {
    const { data } = await api.get('/survey-projects')
    projects.value = data.projects ?? []
    const wanted = Number(route.query.project) || selection.selectedProjectId
    if (projects.value.some((p) => p.id === wanted)) choose(wanted as number)
  } catch (e: any) {
    error.value = e?.response?.data?.error ?? e?.message ?? 'Your projects could not be loaded.'
  }
})
</script>

<style scoped>
.card { background: #fff; border-radius: 0.5rem; padding: 1rem; box-shadow: 0 1px 4px rgb(0 0 0 / 0.12); }
.label { display: block; font-size: 0.875rem; font-weight: 500; color: #374151; margin-bottom: 0.25rem; }
.field { width: 100%; padding: 0.5rem 0.75rem; border: 1px solid #d1d5db; border-radius: 0.375rem; font-size: 0.875rem; }
.btn { flex-shrink: 0; padding: 0.45rem 0.9rem; border: 1px solid #d1d5db; border-radius: 0.375rem; background: #fff; font-size: 0.875rem; }
.btn:hover:not(:disabled) { background: #f9fafb; }
.btn:disabled { opacity: 0.5; }
.link { color: #1d4ed8; text-decoration: underline; }
.chip { padding: 0.35rem 0.8rem; border: 1px solid #d1d5db; border-radius: 999px; background: #fff; font-size: 0.875rem; color: #374151; }
.chip:hover { background: #f9fafb; }
.chip.on { border-color: #2563eb; background: #2563eb; color: #fff; }
.badge { flex-shrink: 0; height: fit-content; padding: 0.1rem 0.5rem; border-radius: 999px; font-size: 0.75rem; font-weight: 500; white-space: nowrap; }
</style>
