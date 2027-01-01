<template>
  <div class="max-w-7xl">
    <div class="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 class="text-2xl font-bold text-gray-900">Beacon receipt</h1>
        <p class="mt-1 text-sm text-gray-600">The letter your client signs to say the beacons were handed over. The signed copy is lodged with the survey record.</p>
      </div>
      <router-link to="/modules/cadastral-standard/workflow" class="btn">← Survey workflow</router-link>
    </div>

    <p v-if="error" class="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="alert">{{ error }}</p>

    <div class="card mb-4">
      <label class="label" for="beacon-receipt-project">Project</label>
      <select id="beacon-receipt-project" :value="projectId ?? ''" class="field" @change="choose(Number(($event.target as HTMLSelectElement).value))">
        <option value="" disabled>Choose a survey project</option>
        <option v-for="p in projects" :key="p.id" :value="p.id">{{ p.name }}{{ p.sr_no ? ` (S.R. ${p.sr_no})` : '' }}</option>
      </select>
    </div>

    <p v-if="loading" class="py-8 text-center text-gray-600">Loading...</p>
    <div v-else-if="project && !stands.length" class="card text-sm text-gray-700" data-testid="beacon-receipt-no-stands">
      This project has no stands yet, so there are no beacons to list. Digitise them in the Areas step of the survey workflow, then come back here.
    </div>

    <template v-else-if="project">
      <ol class="mb-4 grid gap-2 sm:grid-cols-3" aria-label="Progress">
        <li v-for="(s, i) in progress" :key="s.label" class="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm"
          :class="s.done ? 'border-green-300 bg-green-50 text-green-800' : 'border-gray-200 bg-white text-gray-700'">
          <span aria-hidden="true" class="font-semibold">{{ s.done ? '✓' : i + 1 }}</span>
          <span>{{ s.label }}<span class="sr-only">{{ s.done ? ' (done)' : ' (to do)' }}</span></span>
        </li>
      </ol>

      <div class="grid gap-4 lg:grid-cols-2">
        <div class="space-y-4">
          <section class="card space-y-4" aria-labelledby="br-fill">
            <div class="flex items-baseline justify-between">
              <h2 id="br-fill" class="heading">1. Fill in the letter</h2>
              <span class="text-xs text-gray-500" role="status">{{ saveState }}</span>
            </div>

            <fieldset>
              <legend class="label">What are you handing over?</legend>
              <label class="choice"><input v-model="form.kind" type="radio" value="handover" @change="save" /> Beacons of this survey</label>
              <label class="choice"><input v-model="form.kind" type="radio" value="relocation" @change="save" /> Existing beacons I relocated and pointed out</label>
            </fieldset>

            <div>
              <label class="label" for="beacon-receipt-client">Client</label>
              <input id="beacon-receipt-client" v-model="clientName" type="text" class="field" placeholder="Person or company" @change="saveClientName" />
              <p class="hint">Leave it blank to print a line and write the name by hand.</p>
            </div>

            <fieldset>
              <legend class="label">Who signs?</legend>
              <label class="choice"><input v-model="form.byRepresentative" type="radio" :value="false" @change="save" /> The client</label>
              <label class="choice"><input v-model="form.byRepresentative" type="radio" :value="true" @change="save" /> Someone on the client's behalf</label>
              <input v-if="form.byRepresentative" v-model="form.representativeName" type="text" class="field mt-1" aria-label="Representative's name"
                placeholder="Their name, or blank to write it by hand" @change="save" />
            </fieldset>

            <div>
              <label class="label" for="beacon-receipt-date">Date handed over</label>
              <div class="flex gap-2">
                <DateInputDDMMYYYY id="beacon-receipt-date" v-model="form.handoverDate" class="field" @update:model-value="save" />
                <button type="button" class="btn" @click="form.handoverDate = toISODate(new Date()); save()">Today</button>
              </div>
              <p class="hint">Leave it blank to write the date by hand.</p>
            </div>

            <details :open="!!(form.addressee || form.instructionDate)">
              <summary class="cursor-pointer text-sm font-medium text-blue-700">More details (optional)</summary>
              <div class="mt-3 space-y-3">
                <div>
                  <label class="label" for="beacon-receipt-to">Address the letter to</label>
                  <textarea id="beacon-receipt-to" v-model="form.addressee" rows="3" class="field" placeholder="Name&#10;Organisation&#10;Town" @change="save" />
                </div>
                <div>
                  <label class="label" for="beacon-receipt-instruction">Date of the survey instruction</label>
                  <DateInputDDMMYYYY id="beacon-receipt-instruction" v-model="form.instructionDate" class="field" @update:model-value="save" />
                </div>
              </div>
            </details>

            <fieldset v-if="stands.length > 1">
              <legend class="label">Stands this client signs for ({{ chosen.length }} of {{ stands.length }})</legend>
              <button type="button" class="link" @click="toggleAll">{{ allChosen ? 'Clear all' : 'Choose all' }}</button>
              <div class="chips">
                <label v-for="s in stands" :key="s.stand" class="chip"><input v-model="chosen" type="checkbox" :value="s.stand" @change="save" /> {{ s.stand }}</label>
              </div>
            </fieldset>

            <fieldset v-if="beaconNames.length">
              <legend class="label">Beacons handed over ({{ beaconNames.length - leftOutHere.length }} of {{ beaconNames.length }})</legend>
              <p class="hint">Untick any beacon you did not show the client.</p>
              <div class="chips" data-testid="beacon-receipt-beacons">
                <label v-for="n in beaconNames" :key="n" class="chip" :title="adoptedFrom[n]">
                  <input type="checkbox" :checked="!leftOut.includes(n)" @change="toggleBeacon(n)" /> {{ n }}<span v-if="adoptedFrom[n]" class="text-amber-700">*</span>
                </label>
              </div>
              <p v-if="beaconNames.some((n) => adoptedFrom[n])" class="mt-1 text-xs text-amber-700">* Adopted from an earlier survey, not visited in this one. Check that you pointed it out.</p>
            </fieldset>
          </section>

          <section class="card" aria-labelledby="br-print">
            <h2 id="br-print" class="heading">2. Print it and sign</h2>
            <p v-if="problems.length" class="my-2 rounded-md bg-amber-50 p-2 text-sm text-amber-800" data-testid="beacon-receipt-problems">{{ problems.join(' ') }}</p>
            <p v-else class="my-2 text-sm text-gray-600">You and the client both sign the printed letter by hand.</p>
            <button type="button" class="btn-primary" :disabled="!receipt || busy" @click="make">Download the letter</button>
          </section>

          <section class="card" aria-labelledby="br-upload">
            <h2 id="br-upload" class="heading">3. Upload the signed copy</h2>
            <p v-if="!workingDirectory" class="my-2 text-sm text-amber-700">Set the project's working directory in Project Setup first.</p>
            <p v-else class="my-2 text-sm text-gray-600">A scan or a clear photo: PDF, JPG or PNG. The cover letter then lists the receipt as enclosed.</p>
            <button type="button" class="btn-primary" :disabled="!workingDirectory || busy || !chosen.length" @click="fileInput?.click()">Upload signed copy</button>
            <input ref="fileInput" type="file" class="hidden" accept=".pdf,.jpg,.jpeg,.png" aria-label="Signed beacon receipt" @change="upload" />
            <ul v-if="signedFiles.length" class="mt-2 break-all text-sm text-green-700" data-testid="beacon-receipt-signed">
              <li v-for="f in signedFiles" :key="f.relDir + f.name">
                ✓ {{ f.name }}
                <button type="button" :disabled="busy" class="ml-1 text-red-700 underline disabled:opacity-50" @click="remove(f)">Remove<span class="sr-only"> {{ f.name }}</span></button>
              </li>
            </ul>
          </section>
        </div>

        <section class="card self-start lg:sticky lg:top-4" aria-labelledby="br-preview">
          <div class="mb-2 flex items-baseline justify-between gap-2">
            <h2 id="br-preview" class="heading">Preview</h2>
            <router-link to="/modules/settings/letterhead" class="link">Change letterhead</router-link>
          </div>
          <iframe v-if="previewUrl" :src="`${previewUrl}#toolbar=0&navpanes=0&view=FitH`" title="Beacon receipt preview" class="h-[75vh] w-full rounded border border-gray-200" />
          <p v-else class="py-16 text-center text-sm text-gray-500">The letter appears here once the details above are complete.</p>
        </section>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import api from '@/services/api'
import DateInputDDMMYYYY from '@/components/DateInputDDMMYYYY.vue'
import { notifyFailure, notifySuccess, notifyWarning } from '@/composables/useNotifications'
import { removeInputFile } from '@/composables/useRemoveInputFile'
import { listAdoptedBeacons } from '@/services/adoptedBeacons'
import { getOutputManifest, saveDocument, saveScan } from '@/services/documentStorage'
import { listCoordinatePoints } from '@/services/spatial'
import { useProjectSelectionStore } from '@/stores/projectSelection'
import { withAdoptedPoints } from '@/utils/adoptedPoints'
import {
  beaconReceiptFileName, beaconReceiptProblems, buildBeaconReceipt, parseBeaconList, scanExtension, standsWithBeacons,
  type BeaconReceiptInput, type BeaconReceiptKind,
} from '@/utils/beaconReceipt'
import { generateBeaconReceiptPDF } from '@/utils/beaconReceiptPdf'
import { compareBeaconNames } from '@/utils/coordinate-list'
import { loadCoverLetterhead, type CoverLetterhead } from '@/utils/letterheadInfo'
import { resolveLodgementDocuments, type ManifestFile } from '@/utils/lodgementDocuments'
import { issuedSrNumber } from '@/utils/srNumber'
import { toISODate } from '@/utils/surveyDate'
import { loadBaseMapParcels } from '@/utils/surveyParcels'
import { surveyorInfoSource } from '@/utils/surveyorInfoSource'

const route = useRoute()
const router = useRouter()
const selection = useProjectSelectionStore()

const projects = ref<any[]>([])
const projectId = ref<number | null>(null)
const project = ref<any>(null)
const parcels = ref<any[]>([])
const points = ref<any[]>([])
const surveyorName = ref('')
const loading = ref(false)
const error = ref('')
const busy = ref(false)
const saveState = ref('')
const fileInput = ref<HTMLInputElement | null>(null)
const files = ref<ManifestFile[]>([])

const clientName = ref('')
const blankForm = () => ({
  kind: 'handover' as BeaconReceiptKind, byRepresentative: false, representativeName: '', addressee: '', handoverDate: '', instructionDate: '',
})
const form = reactive(blankForm())
const chosen = ref<string[]>([])
const leftOut = ref<string[]>([])

const srNumber = computed(() => issuedSrNumber(project.value?.sr_no))
const workingDirectory = computed(() => String(project.value?.working_directory ?? '').trim())
const stands = computed(() => standsWithBeacons(parcels.value))
const chosenStands = computed(() => stands.value.filter((s) => chosen.value.includes(s.stand)))
const allChosen = computed(() => chosen.value.length === stands.value.length)
const beaconNames = computed(() => [...new Set(chosenStands.value.flatMap((s) => s.beacons))].sort(compareBeaconNames))
const leftOutHere = computed(() => leftOut.value.filter((n) => beaconNames.value.includes(n)))
/** Beacon name -> where it was adopted from. */
const adoptedFrom = computed<Record<string, string>>(() => Object.fromEntries(points.value.filter((p) => p.adopted)
  .map((p) => [p.name, `Adopted${p.sr_number ? ` from S.R. ${p.sr_number}` : ''}`])))

const input = computed<BeaconReceiptInput>(() => ({
  ...form,
  stands: chosenStands.value,
  leftOut: leftOutHere.value,
  clientName: clientName.value,
  descriptions: Object.fromEntries(points.value.map((p) => [String(p?.name ?? '').trim(), String(p?.description ?? '')])),
  township: project.value?.township,
  parentProperty: project.value?.parent_property,
  fallbackSurveyOf: project.value?.designation,
  district: project.value?.district,
  surveyorName: surveyorName.value,
  srNumber: srNumber.value,
}))
const problems = computed(() => (project.value ? beaconReceiptProblems(input.value) : []))
const receipt = computed(() => (project.value && stands.value.length && !problems.value.length ? buildBeaconReceipt(input.value) : null))

// The lodgement letter's own rule decides what counts as the signed receipt, so the two cannot disagree.
const signedFiles = computed(() => files.value.filter((f) => resolveLodgementDocuments([f]).some((d) => d.label === 'Beacon receipt' && d.present)))
const printed = computed(() => files.value.some((f) => /beacon_receipt.*for_signature/i.test(f.name)))
const progress = computed(() => [
  { label: 'Fill in the letter', done: !!receipt.value && (printed.value || signedFiles.value.length > 0) },
  { label: 'Print it and sign', done: signedFiles.value.length > 0 },
  { label: 'Upload the signed copy', done: signedFiles.value.length > 0 },
])

const fileName = (which: 'unsigned' | 'signed', ext?: string) => beaconReceiptFileName(
  which, srNumber.value, project.value?.name ?? '', chosenStands.value.map((s) => s.stand), allChosen.value, ext)

// ---- loading ----
function choose(id: number) {
  if (String(route.query.project ?? '') !== String(id)) void router.replace({ query: { ...route.query, project: String(id) } })
  projectId.value = id
  void load(id)
}

async function load(id: number) {
  project.value = null
  error.value = saveState.value = ''
  files.value = []
  loading.value = true
  try {
    await saving // a detail just typed for this project is on the server before it is read back
    const [p, w, stored, own, adopted] = await Promise.all([
      api.get(`/survey-projects/${id}`), api.get(`/survey-projects/${id}/workflow`),
      loadBaseMapParcels(id), listCoordinatePoints(id), listAdoptedBeacons(id),
    ])
    if (id !== projectId.value) return
    const steps = w.data?.workflow_state?.step_data
    const saved = steps?.['survey-plan']?.beaconReceipt
    parcels.value = stored.map((x: any) => ({ ...x, designation: x?.designation ?? x?.stand ?? null }))
    points.value = withAdoptedPoints(own as any[], adopted)
    // Project Setup's name, as the record takes it.
    surveyorName.value = String(surveyorInfoSource(steps)?.landSurveyor ?? '').trim()
    clientName.value = p.data.project.client_name ?? ''
    Object.assign(form, blankForm())
    for (const k of ['representativeName', 'addressee', 'handoverDate', 'instructionDate'] as const) form[k] = String(saved?.[k] ?? '')
    form.kind = saved?.kind === 'relocation' ? 'relocation' : 'handover'
    form.byRepresentative = saved?.byRepresentative === true
    leftOut.value = parseBeaconList(String(saved?.leftOut ?? ''))
    // Every stand, unless some were chosen before and are still in the survey.
    const all = stands.value.map((s) => s.stand)
    const kept = Array.isArray(saved?.stands) ? all.filter((s) => saved.stands.includes(s)) : []
    chosen.value = kept.length ? kept : all
    project.value = p.data.project
    void refreshFiles()
  } catch (e: any) {
    if (id === projectId.value) error.value = e?.response?.data?.error ?? e?.message ?? 'The project could not be opened.'
  } finally {
    if (id === projectId.value) loading.value = false
  }
}

async function refreshFiles() {
  const dir = workingDirectory.value
  const found = dir ? (await getOutputManifest(dir)).files : []
  if (dir === workingDirectory.value) files.value = found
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

// ---- saving as you go: one request at a time, so an older one never lands last ----
let saving: Promise<void> = Promise.resolve()
function queue(send: () => Promise<unknown>) {
  const id = projectId.value
  saveState.value = 'Saving...'
  saving = saving.then(async () => {
    try {
      await send()
      if (id === projectId.value) saveState.value = 'Saved'
    } catch (e) {
      if (id === projectId.value) saveState.value = 'Not saved'
      notifyFailure('The beacon receipt details were not saved', e)
    }
  })
}
function save() {
  const id = projectId.value
  const beaconReceipt = { ...form, leftOut: leftOut.value.join(', '), stands: allChosen.value ? null : [...chosen.value] }
  queue(() => api.patch(`/survey-projects/${id}/workflow`, { step: 'survey-plan', action: 'update', metadata: { beaconReceipt } }))
}
function saveClientName() {
  const id = projectId.value
  const name = clientName.value.trim() || null
  queue(() => api.put(`/survey-projects/${id}`, { clientName: name }))
}
function toggleAll() { chosen.value = allChosen.value ? [] : stands.value.map((s) => s.stand); save() }
function toggleBeacon(n: string) {
  leftOut.value = leftOut.value.includes(n) ? leftOut.value.filter((x) => x !== n) : [...leftOut.value, n]
  save()
}

// ---- the letter ----
let letterhead: Promise<CoverLetterhead> | null = null
const letter = async (r: NonNullable<typeof receipt.value>) => generateBeaconReceiptPDF(r, await (letterhead ??= loadCoverLetterhead())).blob

const previewUrl = ref('')
let timer: ReturnType<typeof setTimeout> | undefined
let drawn = 0
function showPreview(blob: Blob | null) {
  if (previewUrl.value) URL.revokeObjectURL(previewUrl.value)
  previewUrl.value = blob ? URL.createObjectURL(blob) : ''
}
watch(receipt, (r) => {
  clearTimeout(timer)
  const n = ++drawn
  if (!r) { showPreview(null); return }
  timer = setTimeout(async () => {
    try {
      const blob = await letter(r)
      if (n === drawn) showPreview(blob)
    } catch (e) { notifyFailure('Could not draw the preview', e) }
  }, 400)
})
onBeforeUnmount(() => { clearTimeout(timer); drawn++; showPreview(null) })

async function make() {
  if (!receipt.value) return
  busy.value = true
  try {
    const blob = await letter(receipt.value)
    const name = fileName('unsigned')
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
    if (!workingDirectory.value) return
    const saved = await saveDocument({ workingDirectory: workingDirectory.value, documentType: 'beacon-receipt', fileName: name, pdfBlob: blob, overwrite: true })
    if (saved.success) notifySuccess(`Saved: ${saved.filePath}`, { title: 'Beacon receipt ready to sign' })
    else notifyWarning(`Downloaded, but not saved to the project folder: ${saved.error}`, { title: 'Beacon receipt' })
    await refreshFiles()
  } catch (e) {
    notifyFailure('Could not make the beacon receipt', e)
  } finally { busy.value = false }
}

const remove = (f: ManifestFile) => removeInputFile(workingDirectory.value, f, 'will no longer be lodged as a signed beacon receipt.', (on) => { busy.value = on }, refreshFiles)

async function upload(event: Event) {
  const el = event.target as HTMLInputElement
  const file = el.files?.[0]
  el.value = '' // the same file can be chosen again
  if (!file) return
  busy.value = true
  try {
    const ext = scanExtension(new Uint8Array(await file.slice(0, 8).arrayBuffer()))
    if (!ext) { notifyWarning('Choose a PDF, JPG or PNG of the signed receipt.', { title: 'Not uploaded' }); return }
    const path = await saveScan(workingDirectory.value, 'signed-beacon-receipt', fileName('signed', ext), file)
    notifySuccess(`Saved: ${path}`, { title: 'Signed beacon receipt uploaded' })
    await refreshFiles()
  } catch (e) {
    notifyFailure('The signed receipt was not uploaded', e)
  } finally { busy.value = false }
}
</script>

<style scoped>
.card { background: #fff; border-radius: 0.5rem; padding: 1rem; box-shadow: 0 1px 4px rgb(0 0 0 / 0.12); }
.heading { font-weight: 600; color: #111827; }
.label { display: block; font-size: 0.875rem; font-weight: 500; color: #374151; margin-bottom: 0.25rem; }
.field { width: 100%; padding: 0.5rem 0.75rem; border: 1px solid #d1d5db; border-radius: 0.375rem; font-size: 0.875rem; }
.hint { margin-top: 0.25rem; font-size: 0.75rem; color: #6b7280; }
.choice { display: flex; align-items: center; gap: 0.5rem; padding: 0.2rem 0; font-size: 0.875rem; }
.chips { display: flex; flex-wrap: wrap; gap: 0.35rem; max-height: 11rem; overflow-y: auto; margin-top: 0.35rem; }
.chip { display: inline-flex; align-items: center; gap: 0.3rem; padding: 0.2rem 0.5rem; border: 1px solid #d1d5db; border-radius: 0.375rem; font-size: 0.8rem; cursor: pointer; }
.btn { flex-shrink: 0; padding: 0.45rem 0.9rem; border: 1px solid #d1d5db; border-radius: 0.375rem; background: #fff; font-size: 0.875rem; }
.btn:hover { background: #f9fafb; }
.btn-primary { padding: 0.55rem 1.1rem; border-radius: 0.375rem; background: #2563eb; color: #fff; font-size: 0.875rem; font-weight: 500; }
.btn-primary:hover:not(:disabled) { background: #1d4ed8; }
.btn-primary:disabled { opacity: 0.5; cursor: not-allowed; }
.link { font-size: 0.8rem; color: #1d4ed8; text-decoration: underline; }
</style>
