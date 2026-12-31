<!-- The permit's details typed once, and how the survey's documents compare. Saved by its own button, not with the setup form round it. -->
<template>
  <details class="rounded-lg border border-gray-200 p-3" data-testid="permit-check" :open="opened" @input.stop="unsaved.mark()" @change.stop @toggle="onToggle">
    <summary class="cursor-pointer text-sm font-medium text-gray-700">
      Permit check
      <span v-if="toSettle" class="ml-2 rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-800">{{ toSettle }} to settle</span>
      <span v-else-if="saved" class="ml-2 rounded bg-green-100 px-2 py-0.5 text-xs text-green-800">Nothing to settle</span>
    </summary>

    <p v-if="!projectId" class="mt-2 text-sm text-gray-500">Choose a saved project first.</p>
    <p v-else-if="failed" class="mt-2 text-sm text-red-700">{{ failed }}</p>
    <template v-else>
      <p class="my-2 text-sm text-gray-600">Uploading the permit fills these in from the scan. Check each one against the paper, then save. An empty deed number or client in the project is then filled in from it, and the saved Report on Survey cites it. The app lists where the survey's documents differ, here and before the Complete Survey Record is made.</p>
      <button type="button" class="mb-3 rounded-md border border-blue-200 bg-blue-50 px-4 py-2 text-sm font-medium text-blue-700 hover:bg-blue-100 disabled:opacity-50" :disabled="busy || reading || !loaded || !workingDirectory.trim()" @click="readScan">{{ reading ? 'Reading the permit…' : 'Read the uploaded permit' }}</button>
      <div v-if="scan" class="mb-3 rounded-md bg-blue-50 p-2 text-sm text-blue-900" role="status" data-testid="permit-scan">
        <p>{{ scan.text }}</p>
        <ul v-if="scan.points.length" class="ml-5 list-disc"><li v-for="t in scan.points" :key="t">{{ t }}</li></ul>
      </div>
      <div class="grid gap-3 sm:grid-cols-2" @keydown.enter="keepFormFromSubmitting">
        <label class="lbl">Permit number<input v-model="form.number" class="fld" placeholder="e.g. S05/2026" /></label>
        <label class="lbl">Issued by<input v-model="form.authority" class="fld" placeholder="e.g. City of Gweru" /></label>
        <label class="lbl">Date of issue<DateInputDDMMYYYY v-model="form.date" class="fld" /></label>
        <label class="lbl sm:col-span-2">Land being subdivided, without the district<input v-model="form.land" class="fld" placeholder="e.g. Subdivision C of Lot 4 of the Umsungwe Block" /></label>
        <label class="lbl">Area of the land on the permit<input v-model="form.area" class="fld" placeholder="e.g. 2.0 ha" /></label>
        <label class="lbl">Title deed number<input v-model="form.deedNo" class="fld" /></label>
        <label class="lbl">Area on the title deed<input v-model="form.deedArea" class="fld" placeholder="from the deed, e.g. 2.0234 ha" /></label>
        <label class="lbl">Owners<input v-model="form.owners" class="fld" placeholder="separated by commas" /></label>
        <label class="lbl">Months allowed to lodge<input v-model="form.lodgeMonths" class="fld" inputmode="numeric" placeholder="as the permit says; blank if none" /></label>
        <label class="lbl sm:col-span-2">Lots and areas, one per line
          <textarea v-model="form.lots" class="fld font-mono" rows="4" placeholder="Lots 1-4, 4000&#10;Remainder, 4000" />
        </label>
      </div>
      <p v-if="problems.length" class="mt-2 text-sm text-red-700" data-testid="permit-problems">{{ problems.join(' ') }}</p>
      <div class="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" class="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50" :disabled="busy || reading || !loaded || problems.length > 0" @click="save()">Save and check</button>
        <span v-if="stale" class="text-sm text-amber-700">Not saved yet</span>
      </div>

      <p v-if="taken" class="mt-3 rounded-md bg-blue-50 p-2 text-sm text-blue-900" role="status" data-testid="permit-taken">{{ taken }}</p>
      <ul v-if="findings.length" class="mt-3 space-y-2" data-testid="permit-findings">
        <li v-for="f in findings" :key="f.key + f.text" class="rounded-md p-2 text-sm" :class="f.level === 'differs' && !f.settled ? 'bg-amber-50 text-amber-900' : f.level === 'agrees' ? 'bg-green-50 text-green-900' : 'bg-gray-50 text-gray-700'">
          <strong>{{ f.settled ? 'Left as it is' : LABEL[f.level] }} · {{ f.topic }}.</strong> {{ f.text }}
          <button v-if="f.level === 'differs'" type="button" class="ml-1 underline disabled:opacity-50" :disabled="busy || stale" @click="settle(f)">{{ f.settled ? 'Bring back' : 'Leave as it is' }}</button>
          <button v-if="f.use && !f.settled" type="button" class="ml-2 underline disabled:opacity-50" :disabled="busy || stale" @click="usePermit(f)">Use the permit's</button>
          <template v-if="f.topic === 'Name of the land' && f.level === 'differs' && !f.settled">
            <button type="button" class="ml-2 underline disabled:opacity-50" :disabled="busy || stale" @click="emit('correctLand', saved!.land)">Use the permit's</button>
            <button type="button" class="ml-2 underline disabled:opacity-50" :disabled="busy" @click="emit('correctLand', null)">Type it from the title deed</button>
          </template>
        </li>
      </ul>
      <p v-if="findings.length" class="mt-2 text-xs text-gray-500">Neighbours, road widths and the permit's other conditions are not checked: compare them with the layout by eye.</p>
    </template>
  </details>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import DateInputDDMMYYYY from '@/components/DateInputDDMMYYYY.vue'
import { notifyFailure } from '@/composables/useNotifications'
import { useUnsavedWork } from '@/composables/useUnsavedWork'
import { bringReportUpToPermit, loadPermitCheck, readUploadedPermit, savePermit, saveProjectFields } from '@/services/permitCheck'
import { blankPermit, checkPermit, parseArea, parsePermitLots, permitFillsProject, permitFrom, type PermitDetails, type PermitFinding, type PermitProjectFields, type SurveyFacts } from '@/utils/permitCheck'
import { FIELD_NAMES, type PermitField } from '@/utils/permitExtract'

const LABEL = { differs: 'Differs', note: 'Note', agrees: 'Agrees' }
const props = defineProps<{ projectId: number | null; workingDirectory: string }>()
const emit = defineEmits<{
  projectFilled: [fields: PermitProjectFields]
  /** Take the surveyor to the setup's boxes for the land's name, filled with this wording unless null. */
  correctLand: [wording: string | null]
}>()

const unsaved = useUnsavedWork('permit-check', 'Permit details')
const form = reactive<PermitDetails>(blankPermit())
const saved = ref<PermitDetails | null>(null)
const survey = ref<SurveyFacts | null>(null)
const opened = ref(false)
const loaded = ref(false)
const failed = ref('')
const busy = ref(false)
const reading = ref(false)
const taken = ref('')
const scan = ref<{ text: string; points: string[] } | null>(null)

const findings = computed(() => (saved.value && survey.value ? checkPermit(saved.value, survey.value) : []))
const toSettle = computed(() => findings.value.filter((f) => f.level === 'differs' && !f.settled).length)
const typed = (p: PermitDetails | null) => JSON.stringify({ ...blankPermit(), ...p, settled: [] })
const stale = computed(() => loaded.value && typed(permitFrom(form)) !== typed(saved.value))
const problems = computed(() => {
  const { unread } = parsePermitLots(form.lots)
  return [
    ...(unread.length ? [`Not read: "${unread.join('", "')}". Write a lot as "Lot 1, 4000".`] : []),
    ...([form.area, form.deedArea].some((a) => a.trim() && !parseArea(a)) ? ['Write the area as "2.0 ha" or "20000 m²".'] : []),
    ...(form.lodgeMonths.trim() && !/^[1-9]\d{0,2}$/.test(form.lodgeMonths.trim()) ? ['Months allowed to lodge must be a whole number.'] : []),
  ]
})

function show(permit: PermitDetails | null) {
  saved.value = permit
  Object.assign(form, blankPermit(), permit ?? {})
  unsaved.clear()
}

watch(() => props.projectId, async (id) => {
  loaded.value = false
  failed.value = ''
  survey.value = null
  scan.value = null
  taken.value = ''
  areaWaiting = ''
  show(null)
  if (!id) return
  try {
    const got = await loadPermitCheck(id)
    if (id !== props.projectId) return
    survey.value = got.survey
    show(got.permit)
    loaded.value = true
    if (areaWaiting) takeDeedArea(areaWaiting)
  } catch (e) {
    console.error('[PermitCheck]', e)
    if (id === props.projectId) failed.value = 'The permit details could not be loaded. Reload the page to try again.'
  }
}, { immediate: true })

async function save(settled = form.settled) {
  const id = props.projectId
  if (!id) return
  busy.value = true
  taken.value = ''
  try {
    await savePermit(id, { ...blankPermit(), ...permitFrom(form), settled })
    await bringReportUpToPermit(id).catch((e) => notifyFailure('The Report on Survey was not updated from the permit', e))
    // Read back with the survey as it stands, which may have changed since the page opened.
    const got = await loadPermitCheck(id)
    if (id !== props.projectId) return
    survey.value = got.survey
    show(got.permit)
    scan.value = null
    await putOnProject(id, permitFillsProject(findings.value))
  } catch (e) {
    notifyFailure('The permit details were not saved', e)
  } finally { busy.value = false }
}

/** Put details from the permit on the project, then check again. */
async function putOnProject(id: number, fields: PermitProjectFields) {
  const said = [fields.deedOfTransferNo && `deed number ${fields.deedOfTransferNo}`, fields.clientName && `client ${fields.clientName}`].filter(Boolean)
  if (!said.length) return
  await saveProjectFields(id, fields)
  if (id !== props.projectId) return
  emit('projectFilled', fields)
  survey.value = (await loadPermitCheck(id)).survey
  taken.value = `Saved on the project from the permit: ${said.join('; ')}.`
}

async function usePermit(f: PermitFinding) {
  const id = props.projectId
  if (!id || !f.use) return
  busy.value = true
  try { await putOnProject(id, f.use.fields) } catch (e) { notifyFailure('The project was not changed', e) } finally { busy.value = false }
}

/** Fill the empty boxes from the uploaded permit. What the surveyor typed stays; where the scan reads otherwise it is said. Nothing is saved. */
async function readScan() {
  const id = props.projectId
  if (!id || !loaded.value || reading.value) return
  opened.value = true
  reading.value = true
  scan.value = { text: 'Reading the permit. This takes about 20 seconds.', points: [] }
  try {
    const got = await readUploadedPermit(props.workingDirectory.trim())
    if (id !== props.projectId) return
    if (!got) { scan.value = { text: 'No permit is uploaded yet.', points: [] }; return }
    const { found, doubts } = got.reading
    const filled: string[] = []
    const points = [...doubts]
    for (const [k, v] of Object.entries(found) as [PermitField, string][]) {
      if (!form[k].trim()) { form[k] = v; filled.push(FIELD_NAMES[k]) }
      else if (form[k].trim() !== v) points.push(`The scan reads the ${FIELD_NAMES[k]} as "${v.replace(/\n/g, '; ')}"; yours was kept.`)
    }
    if (filled.length) unsaved.mark()
    scan.value = {
      text: filled.length ? `Filled in from ${got.file}: ${filled.join(', ')}. A scan can be misread: check each against the paper, then save.`
        : Object.keys(found).length ? `Nothing to fill in from ${got.file}.`
          : `No permit details could be read from ${got.file}. Type them in, or upload a clearer scan.`,
      points,
    }
  } catch (e: any) {
    console.error('[PermitCheck] scan:', e)
    if (id === props.projectId) scan.value = { text: `The permit could not be read (${e?.response?.data?.error || e?.message || 'unknown error'}). Type its details in.`, points: [] }
  } finally { reading.value = false }
}
/** The area read off the title deed in the searches, where a permit is entered without one. Not saved until the surveyor saves. */
let areaWaiting = ''
function takeDeedArea(area: string) {
  if (!loaded.value) { areaWaiting = area; return }
  if (!saved.value || form.deedArea.trim()) return
  form.deedArea = area
  unsaved.mark()
  scan.value = { text: `Filled in from the title deed in the searches: area on the title deed, ${area}. Check it against the deed, then save.`, points: [] }
}
defineExpose({ readScan, takeDeedArea })

function settle(f: PermitFinding) {
  void save(f.settled ? form.settled.filter((k) => k !== f.key) : [...form.settled, f.key])
}

function onToggle(e: Event) { opened.value = (e.target as HTMLDetailsElement).open }
function keepFormFromSubmitting(e: KeyboardEvent) { if (e.target instanceof HTMLInputElement) e.preventDefault() }
</script>

<style scoped>
.lbl { display: block; font-size: 0.8rem; font-weight: 500; color: #374151; }
.fld { display: block; width: 100%; margin-top: 0.2rem; padding: 0.45rem 0.7rem; border: 1px solid #d1d5db; border-radius: 0.375rem; font-size: 0.875rem; font-weight: 400; }
</style>
