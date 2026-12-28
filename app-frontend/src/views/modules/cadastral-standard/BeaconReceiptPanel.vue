<template>
  <div class="config-group" role="group" aria-labelledby="cfg-beacon-receipt-label">
    <span class="config-label" id="cfg-beacon-receipt-label">Beacon receipt</span>
    <p class="text-xs text-gray-500 mb-1">A letter on your letterhead: you declare the beacons handed over and the client acknowledges them. Print it, both sign, then upload the signed copy for the Surveyor-General.</p>

    <label class="text-xs" for="beacon-receipt-kind">Receipt for</label>
    <select id="beacon-receipt-kind" v-model="kind" class="config-input mb-1" @change="saveDetails">
      <option value="handover">Beacons of this survey, handed over</option>
      <option value="relocation">Existing beacons, relocated and pointed out</option>
    </select>

    <label class="text-xs" for="beacon-receipt-client">Client (blank leaves a line to write on)</label>
    <input id="beacon-receipt-client" v-model="clientName" type="text" class="config-input mb-1" placeholder="Person or company" @change="saveClientName" />
    <label class="text-xs"><input type="checkbox" v-model="byRepresentative" @change="saveDetails" /> A representative signs for the client</label>
    <input v-if="byRepresentative" v-model="representativeName" type="text" class="config-input mb-1" aria-label="Representative's name"
      placeholder="Representative's name, or blank to write in" @change="saveDetails" />

    <label class="text-xs" for="beacon-receipt-to">Addressed to (optional, one line each)</label>
    <textarea id="beacon-receipt-to" v-model="addressee" rows="3" class="config-input mb-1" placeholder="Mr B Mandima&#10;Gweru City Council&#10;Gweru" @change="saveDetails" />

    <label class="text-xs" for="beacon-receipt-date">Date handed over or pointed out</label>
    <DateInputDDMMYYYY id="beacon-receipt-date" v-model="handoverDate" class="config-input mb-1" @update:model-value="saveDetails" />
    <label class="text-xs" for="beacon-receipt-instruction">Date of survey instruction (optional)</label>
    <DateInputDDMMYYYY id="beacon-receipt-instruction" v-model="instructionDate" class="config-input mb-1" @update:model-value="saveDetails" />

    <fieldset v-if="stands.length > 1" class="mb-1">
      <legend class="text-xs">Stands this client signs for</legend>
      <button type="button" class="text-xs underline text-blue-700" @click="toggleAll">{{ allChosen ? 'Clear all' : 'Choose all' }}</button>
      <div class="stand-list">
        <label v-for="s in stands" :key="s.stand" class="text-xs"><input type="checkbox" :value="s.stand" v-model="chosen" /> {{ s.stand }}</label>
      </div>
    </fieldset>

    <label class="text-xs" for="beacon-receipt-leftout">Beacons not pointed out (optional)</label>
    <input id="beacon-receipt-leftout" v-model="leftOutText" type="text" class="config-input mb-1" placeholder="Names separated by commas" @change="saveDetails" />

    <p class="text-xs mb-1" data-testid="beacon-receipt-count">{{ receipt ? `${receipt.count} ${receipt.count === 1 ? 'beacon' : 'beacons'}: ${shortList}` : problems.join(' ') }}</p>

    <button type="button" class="receipt-btn" :disabled="!receipt || busy" @click="make">Make beacon receipt</button>
    <button type="button" class="receipt-btn" :disabled="!workingDirectory || busy || !chosen.length" @click="fileInput?.click()">Upload signed receipt</button>
    <input ref="fileInput" type="file" class="hidden" accept=".pdf,.jpg,.jpeg,.png" aria-label="Signed beacon receipt" @change="upload" />

    <p v-if="!workingDirectory" class="text-xs text-amber-700 mt-1">Set the project's working directory in Project Setup to upload the signed copy.</p>
    <p v-else-if="!signedFiles.length" class="text-xs text-gray-500 mt-1">No signed receipt uploaded yet.</p>
    <ul v-else class="text-xs text-green-700 mt-1" data-testid="beacon-receipt-signed">
      <li v-for="f in signedFiles" :key="f.relDir + f.name">✓ {{ f.name }}</li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import api from '@/services/api'
import DateInputDDMMYYYY from '@/components/DateInputDDMMYYYY.vue'
import { loadCoverLetterhead } from '@/utils/letterheadInfo'
import { getOutputManifest, saveDocument } from '@/services/documentStorage'
import { resolveLodgementDocuments, type ManifestFile } from '@/utils/lodgementDocuments'
import { notifyFailure, notifySuccess, notifyWarning } from '@/composables/useNotifications'
import {
  beaconReceiptFileName, beaconReceiptProblems, buildBeaconReceipt, parseBeaconList, scanExtension, standsWithBeacons,
  type BeaconReceiptInput, type BeaconReceiptKind,
} from '@/utils/beaconReceipt'
import { surveyorInfoSource } from '@/utils/surveyorInfoSource'
import { generateBeaconReceiptPDF } from '@/utils/beaconReceiptPdf'

const props = defineProps<{
  projectId: number
  projectInfo: any
  parcels: any[]
  points: any[]
  surveyorName: string
  srNumber: string
}>()

const clientName = ref('')
const kind = ref<BeaconReceiptKind>('handover')
const byRepresentative = ref(false)
const representativeName = ref('')
const addressee = ref('')
const handoverDate = ref('')
const instructionDate = ref('')
// Project Setup's name, as the record takes it; the screen's copy only when that step holds none.
const setupSurveyor = ref('')
const leftOutText = ref('')
const chosen = ref<string[]>([])
const signedFiles = ref<ManifestFile[]>([])
const busy = ref(false)
const fileInput = ref<HTMLInputElement | null>(null)

const workingDirectory = computed(() => String(props.projectInfo?.workingDirectory ?? '').trim())
const stands = computed(() => standsWithBeacons(props.parcels))
const allChosen = computed(() => chosen.value.length === stands.value.length)
// Every stand is chosen to begin with, and again when the survey's stands change.
watch(() => stands.value.map((s) => s.stand).join('|'), () => { chosen.value = stands.value.map((s) => s.stand) }, { immediate: true })
const toggleAll = () => { chosen.value = allChosen.value ? [] : stands.value.map((s) => s.stand) }

const input = computed<BeaconReceiptInput>(() => ({
  stands: stands.value.filter((s) => chosen.value.includes(s.stand)),
  leftOut: parseBeaconList(leftOutText.value),
  clientName: clientName.value,
  kind: kind.value,
  byRepresentative: byRepresentative.value,
  representativeName: representativeName.value,
  addressee: addressee.value,
  handoverDate: handoverDate.value,
  instructionDate: instructionDate.value,
  descriptions: Object.fromEntries((props.points ?? []).map((p) => [String(p?.name ?? '').trim(), String(p?.description ?? '')])),
  township: props.projectInfo?.township,
  parentProperty: props.projectInfo?.parentProperty,
  fallbackSurveyOf: props.projectInfo?.surveyOf || props.projectInfo?.designation,
  district: props.projectInfo?.district,
  surveyorName: setupSurveyor.value || props.surveyorName || '',
  srNumber: props.srNumber,
}))
const problems = computed(() => beaconReceiptProblems(input.value))
const receipt = computed(() => (problems.value.length ? null : buildBeaconReceipt(input.value)))
const shortList = computed(() => {
  const b = receipt.value?.beacons ?? []
  return b.length > 20 ? `${b.slice(0, 20).join(', ')} and ${b.length - 20} more` : b.join(', ')
})
const fileName = (kind: 'unsigned' | 'signed', ext?: string) => beaconReceiptFileName(
  kind, props.srNumber, props.projectInfo?.name ?? '', input.value.stands.map((s) => s.stand), allChosen.value, ext)

function restore(saved: any) {
  kind.value = saved?.kind === 'relocation' ? 'relocation' : 'handover'
  byRepresentative.value = saved?.byRepresentative === true
  representativeName.value = String(saved?.representativeName ?? '')
  addressee.value = String(saved?.addressee ?? '')
  handoverDate.value = String(saved?.handoverDate ?? '')
  instructionDate.value = String(saved?.instructionDate ?? '')
  leftOutText.value = String(saved?.leftOut ?? '')
}

async function load() {
  const id = props.projectId
  clientName.value = leftOutText.value = setupSurveyor.value = ''
  restore(null)
  signedFiles.value = []
  if (!id) return
  try {
    const [project, workflow] = await Promise.all([api.get(`/survey-projects/${id}`), api.get(`/survey-projects/${id}/workflow`)])
    if (id !== props.projectId) return
    clientName.value = project.data?.project?.client_name ?? ''
    setupSurveyor.value = String(surveyorInfoSource(workflow.data?.workflow_state?.step_data)?.landSurveyor ?? '').trim()
    const saved = workflow.data?.workflow_state?.step_data?.['survey-plan']?.beaconReceipt
    restore(saved)
  } catch (e) {
    notifyFailure('Could not load the beacon receipt details', e)
  }
}
watch(() => props.projectId, load, { immediate: true })

async function refreshSigned() {
  const dir = workingDirectory.value
  const files = dir ? (await getOutputManifest(dir)).files : []
  // The lodgement letter's own rule decides what counts as the receipt, so the two cannot disagree.
  if (dir === workingDirectory.value) {
    signedFiles.value = files.filter((f) => resolveLodgementDocuments([f]).some((d) => d.label === 'Beacon receipt' && d.present))
  }
}
watch([() => props.projectId, workingDirectory], refreshSigned, { immediate: true })

async function saveClientName() {
  try {
    await api.put(`/survey-projects/${props.projectId}`, { clientName: clientName.value.trim() || null })
  } catch (e) { notifyFailure("The client's name was not saved", e) }
}
async function saveDetails() {
  try {
    await api.patch(`/survey-projects/${props.projectId}/workflow`, {
      step: 'survey-plan', action: 'update',
      metadata: {
        beaconReceipt: {
          kind: kind.value, byRepresentative: byRepresentative.value, representativeName: representativeName.value,
          addressee: addressee.value, handoverDate: handoverDate.value, instructionDate: instructionDate.value,
          leftOut: leftOutText.value,
        },
      },
    })
  } catch (e) { notifyFailure('The beacon receipt details were not saved', e) }
}

async function make() {
  if (!receipt.value) return
  busy.value = true
  try {
    const { blob } = generateBeaconReceiptPDF(receipt.value, await loadCoverLetterhead())
    const name = fileName('unsigned')
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
    if (!workingDirectory.value) return
    const saved = await saveDocument({ workingDirectory: workingDirectory.value, documentType: 'beacon-receipt', fileName: name, pdfBlob: blob, overwrite: true })
    if (saved.success) notifySuccess(`Saved: ${saved.filePath}`, { title: 'Beacon receipt ready for signature' })
    else notifyWarning(`Downloaded, but not saved to the project folder: ${saved.error}`, { title: 'Beacon receipt' })
  } catch (e) {
    notifyFailure('Could not make the beacon receipt', e)
  } finally { busy.value = false }
}

async function upload(event: Event) {
  const el = event.target as HTMLInputElement
  const file = el.files?.[0]
  el.value = '' // the same file can be chosen again
  if (!file) return
  busy.value = true
  try {
    const ext = scanExtension(new Uint8Array(await file.slice(0, 8).arrayBuffer()))
    if (!ext) { notifyWarning('Choose a PDF, JPG or PNG of the signed receipt.', { title: 'Not uploaded' }); return }
    // A signed paper is never overwritten: a second one is saved beside the first.
    const base = fileName('signed', ext)
    for (let n = 1; ; n++) {
      const name = n === 1 ? base : base.replace(/(\.\w+)$/, `_${n}$1`)
      const saved = await saveDocument({ workingDirectory: workingDirectory.value, documentType: 'signed-beacon-receipt', fileName: name, pdfBlob: file })
      if (saved.success) { notifySuccess(`Saved: ${saved.filePath}`, { title: 'Signed beacon receipt uploaded' }); break }
      if (saved.code !== 'EXISTS' || n >= 50) throw new Error(saved.error)
    }
    await refreshSigned()
  } catch (e) {
    notifyFailure('The signed receipt was not uploaded', e)
  } finally { busy.value = false }
}
</script>

<style scoped>
.stand-list { display: flex; flex-wrap: wrap; gap: 2px 10px; max-height: 110px; overflow-y: auto; }
/* The Survey Plan screen's own control styles are scoped to it and do not reach in here. */
.config-label { display: block; font-size: 0.8rem; font-weight: 500; color: #374151; margin-bottom: 0.15rem; }
.config-input { width: 100%; padding: 0.3rem 0.5rem; border: 1px solid #d1d5db; border-radius: 4px; font-size: 0.875rem; }
.receipt-btn { width: 100%; margin-top: 4px; padding: 0.35rem; border: 1px solid #1d4ed8; border-radius: 4px; background: #fff; color: #1d4ed8; font-size: 0.8rem; font-weight: 500; cursor: pointer; }
.receipt-btn:hover:not(:disabled) { background: #eff6ff; }
.receipt-btn:disabled { opacity: 0.5; cursor: not-allowed; }
</style>
