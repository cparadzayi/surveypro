<template>
  <details class="bg-white rounded-lg shadow-md p-4 mb-6" :open="open" @toggle="open = ($event.target as HTMLDetailsElement).open">
    <summary class="cursor-pointer text-sm font-medium text-gray-900">
      Add a data search: its co-ordinates are transformed onto your survey, then its parcels go into the base
    </summary>

    <div class="mt-4 space-y-5 text-sm">
      <!-- 1. The survey -->
      <section>
        <h3 class="font-medium text-gray-900">1. The survey that found its beacons</h3>
        <div class="mt-2 flex flex-wrap items-end gap-3">
          <div class="min-w-[16rem] flex-1">
            <label class="block text-gray-700" for="ds-project">Project</label>
            <select id="ds-project" v-model.number="projectId" class="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5">
              <option :value="null">none: use a field-book CSV</option>
              <option v-for="p in projects" :key="p.id" :value="p.id">{{ p.name }}</option>
            </select>
          </div>
          <div>
            <label class="block text-gray-700" for="ds-field">Field-book CSV (name, Y, X, status)</label>
            <input id="ds-field" type="file" accept=".csv,.txt" class="mt-1 text-xs" @change="readFieldFile" />
          </div>
          <div>
            <label class="block text-gray-700" for="ds-zone">Lo zone</label>
            <select id="ds-zone" v-model.number="zone" class="mt-1 rounded-md border border-gray-300 px-2 py-1.5">
              <option :value="null">choose</option>
              <option v-for="z in [25, 27, 29, 31, 33]" :key="z" :value="z">Lo {{ z }}</option>
            </select>
          </div>
        </div>
        <p class="mt-1 text-xs text-gray-600">
          <template v-if="fieldLoading">Reading the project's co-ordinates...</template>
          <template v-else-if="field.length">{{ field.length }} points from {{ fieldFrom }}; {{ foundCount }} found in the survey.</template>
          <template v-else>Choose the project, or a field-book CSV. Only beacons the survey found are used.</template>
        </p>
      </section>

      <!-- 2. The search -->
      <section>
        <h3 class="font-medium text-gray-900">2. The search</h3>
        <div class="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-4">
          <div class="sm:col-span-2">
            <label class="block text-gray-700" for="ds-file">The search as received (PDF or scan)</label>
            <input id="ds-file" type="file" accept=".pdf,.jpg,.jpeg,.png,.tif,.tiff" class="mt-1 text-xs" @change="pickSearchFile" />
            <p class="mt-1 text-xs text-gray-500">Filed in the project's input/searches folder when the parcels are added.</p>
          </div>
          <div class="sm:col-span-2">
            <label class="block text-gray-700" for="ds-ref">Reference</label>
            <input id="ds-ref" v-model="reference" class="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5" placeholder="Harben Park search, S.G. Office, Dec 2026" />
          </div>
          <div>
            <label class="block text-gray-700" for="ds-sg">S.G. diagram no.</label>
            <input id="ds-sg" v-model="sgNo" class="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5" />
          </div>
          <div>
            <label class="block text-gray-700" for="ds-gp">General Plan no.</label>
            <input id="ds-gp" v-model="gpNo" class="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5" />
          </div>
          <div>
            <label class="block text-gray-700" for="ds-sr">S.R. no.</label>
            <input id="ds-sr" v-model="srNo" class="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5" />
          </div>
          <div>
            <label class="block text-gray-700" for="ds-cls">Class (para 7(5))</label>
            <select id="ds-cls" v-model="cls" class="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5">
              <option value="A">A</option><option value="B">B</option><option value="C">C</option>
            </select>
          </div>
        </div>
        <p class="mt-1 text-xs text-gray-500">
          The parcels are entered <strong>{{ sgNo.trim() || gpNo.trim() ? 'approved' : 'lodged' }}</strong>: with the plan's diagram or General Plan
          number they are approved and named as abutting properties; without one they are lodged.
        </p>
      </section>

      <!-- 3. Its co-ordinate list -->
      <section>
        <h3 class="font-medium text-gray-900">3. Its co-ordinate list, as transcribed</h3>
        <div class="mt-2 flex flex-wrap items-end gap-3">
          <input type="file" accept=".csv,.txt" aria-label="Co-ordinate list CSV" class="text-xs" @change="readListFile" />
          <select v-model="unit" aria-label="Unit" class="rounded-md border border-gray-300 px-2 py-1">
            <option value="foot">Cape feet</option>
            <option value="rood">Cape roods</option>
            <option value="englishFoot">English feet</option>
            <option value="metre">metres</option>
          </select>
          <select v-model="frame" aria-label="Frame" class="rounded-md border border-gray-300 px-2 py-1">
            <option value="lo">Lo-signed (Y, X)</option>
            <option value="plan">as drawn (E, N)</option>
          </select>
        </div>
        <textarea v-model="listText" rows="6" aria-label="Co-ordinate list" class="mt-2 w-full rounded-md border border-gray-300 px-2 py-1.5 font-mono text-xs"
          placeholder="name, Y, X  (one point per line, as the search prints them)&#10;A1, 52277.34, 47692.25" />
        <p v-if="list.error" class="text-xs text-red-700" role="alert">{{ list.error }}</p>
        <p v-else-if="list.points.length" class="text-xs text-gray-600">{{ list.points.length }} points.</p>
      </section>

      <!-- 4. The transformation -->
      <section v-if="list.points.length && field.length">
        <h3 class="font-medium text-gray-900">4. The search on the survey</h3>
        <p v-if="result.error" class="mt-1 rounded-md border border-red-200 bg-red-50 p-2 text-red-800" role="alert">{{ result.error }}</p>
        <template v-else-if="result.t">
          <p class="mt-1 text-gray-700">{{ result.t.note }}.</p>
          <table class="mt-2 text-xs">
            <thead class="text-left text-gray-600"><tr><th class="pr-4">Beacon</th><th class="pr-4">Used</th><th>Misfit (m)</th></tr></thead>
            <tbody>
              <tr v-for="c in result.t.common" :key="c.name">
                <td class="pr-4 font-mono">{{ c.name }}</td>
                <td class="pr-4" :class="c.used ? 'text-green-800' : 'text-amber-800'">
                  {{ c.used ? 'yes' : c.reason === 'placed' ? 'no: placed in this survey' : 'no: set aside by para 7(5)' }}
                </td>
                <td>{{ c.residual != null ? c.residual.toFixed(3) : '' }}</td>
              </tr>
            </tbody>
          </table>
          <p v-if="result.t.unresolved.length" class="mt-1 text-xs text-amber-800">
            Over para 7(5), not attributable to one end: {{ result.t.unresolved.map(u => `${u.from}-${u.to}`).join(', ') }}. Judge these before adding.
          </p>
        </template>
      </section>

      <!-- 5. The parcels -->
      <section v-if="result.t">
        <h3 class="font-medium text-gray-900">5. Its parcels</h3>
        <textarea v-model="parcelsText" rows="6" aria-label="Parcels" class="mt-2 w-full rounded-md border border-gray-300 px-2 py-1.5 font-mono text-xs"
          placeholder="One per line: the designation, a colon, the corners in order round it&#10;Subdivision E of Lot 4 of The Umsungwe Block: A7 A21 A22 A5 A4&#10;Road: A10 A11 A12 ..." />
        <p v-if="defs.error" class="text-xs text-red-700" role="alert">{{ defs.error }}</p>
        <table v-else-if="parcels.length" class="mt-2 w-full text-xs">
          <thead class="text-left text-gray-600">
            <tr><th class="pr-3">Parcel</th><th class="pr-3">Area (ha)</th><th class="pr-3">By the search (ha)</th><th>Sides: search / transformed (m)</th></tr>
          </thead>
          <tbody>
            <tr v-for="p in parcels" :key="p.def.line" class="border-t border-gray-100 align-top">
              <td class="pr-3 py-1">{{ p.def.designation }}<div class="text-gray-500">{{ p.def.kind }}</div></td>
              <td class="pr-3 py-1">
                <span v-if="p.missing.length" class="text-red-700">not in the search: {{ p.missing.join(', ') }}</span>
                <template v-else>{{ (p.areaM2 / 10000).toFixed(4) }}</template>
              </td>
              <td class="pr-3 py-1">{{ p.missing.length ? '' : (searchArea(p) / 10000).toFixed(4) }}</td>
              <td class="py-1 font-mono text-gray-700">
                <span v-for="s in p.sides" :key="s.from + s.to" class="mr-3 whitespace-nowrap">{{ s.from }}-{{ s.to }} {{ s.search.toFixed(2) }} / {{ s.lo.toFixed(2) }}</span>
              </td>
            </tr>
          </tbody>
        </table>
        <p class="mt-1 text-xs text-gray-500">
          Check each parcel against the plan: its sides in the search's unit, and its area against the diagram's, before adding.
        </p>
      </section>

      <p v-if="error" class="rounded-md border border-red-200 bg-red-50 p-2 text-red-800" role="alert">{{ error }}</p>
      <div v-if="outcome.length" class="rounded-md border border-blue-200 bg-blue-50 p-2 text-blue-900" role="status">
        <p v-if="filed.length">Filed: {{ filed.join(', ') }}.</p>
        <ul class="list-disc pl-5">
          <li v-for="o in outcome" :key="o.label" :class="o.ok ? '' : 'text-red-800'">{{ o.label }}: {{ o.ok ? 'added' : o.error }}</li>
        </ul>
      </div>

      <button type="button" :disabled="!canAdd || saving" class="rounded-md bg-blue-600 px-4 py-2 text-white disabled:opacity-50" @click="addAll">
        {{ saving ? 'Adding...' : `Add ${parcels.length} parcel${parcels.length === 1 ? '' : 's'} to the base` }}
      </button>
      <p v-if="!zone && result.t" class="text-xs text-amber-800">Choose the Lo zone of the survey's co-ordinates.</p>
    </div>
  </details>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import api from '@/services/api'
import { listCoordinatePoints } from '@/services/spatial'
import { listAdoptedBeacons } from '@/services/adoptedBeacons'
import { loadBeaconComparisonPoints } from '@/services/beaconComparisonPersistence'
import { compareCoordinates67 } from '../../../../../app-shared/coordinateComparison67'
import { createBaseParcel, baseError, type BaseParcel } from '@/services/cadastralBase'
import type { CapeUnit, Frame } from '@/utils/capeToLo'
import {
  parseFieldCsv, parseSearchPoints, safeFileName, transformSearch, parseParcelLines, searchParcel, searchParcelBody, searchAreaM2, isFoundStatus,
  type FieldPoint, type SearchTransform, type SearchParcel,
} from '@/utils/dataSearch'

const emit = defineEmits<{ (e: 'added', p: BaseParcel): void }>()

interface ProjectRow { id: number; name: string; working_directory?: string | null; central_meridian?: string | number | null }
const projects = ref<ProjectRow[]>([])
const open = ref(false)
const projectId = ref<number | null>(null)
const zone = ref<number | null>(null)
const field = ref<FieldPoint[]>([])
const fieldFrom = ref('')
const fieldLoading = ref(false)
const searchFile = ref<File | null>(null)
const listFile = ref<File | null>(null)
const reference = ref(''), sgNo = ref(''), gpNo = ref(''), srNo = ref('')
const cls = ref<'A' | 'B' | 'C'>('B')
/** the project's own Beacon Comparison network, when one is saved: the beacons it sets aside keep the search's figure */
const surveyComparison = ref<{ name: string; yH: number; xH: number; yS: number; xS: number }[] | null>(null)
const surveySetAside = computed<string[] | null>(() => surveyComparison.value
  ? [...(compareCoordinates67(surveyComparison.value, cls.value).setAside ?? [])] : null)
const unit = ref<CapeUnit>('foot'), frame = ref<Frame>('lo')
const listText = ref(''), parcelsText = ref('')
const saving = ref(false), error = ref('')
const outcome = ref<{ label: string; ok: boolean; error?: string }[]>([])
const filed = ref<string[]>([])

const foundCount = computed(() => field.value.filter(f => isFoundStatus(f.status)).length)
const zoneOf = (cm: unknown) => { const m = String(cm ?? '').match(/(25|27|29|31|33)/); return m ? Number(m[1]) : null }

onMounted(async () => {
  try {
    const r = await api.get('/survey-projects')
    projects.value = ((r.data?.projects ?? []) as any[]).map(p => ({ id: Number(p.id), name: String(p.name ?? `Project ${p.id}`), working_directory: p.working_directory, central_meridian: p.central_meridian }))
  } catch { projects.value = [] }
})

watch(projectId, async (id) => {
  error.value = ''
  surveyComparison.value = null
  if (id == null) { if (fieldFrom.value !== 'the CSV') { field.value = []; fieldFrom.value = '' } return }
  loadBeaconComparisonPoints(id).then(p => { if (projectId.value === id) surveyComparison.value = p as any }).catch(() => {})
  const p = projects.value.find(x => x.id === id)
  zone.value = zoneOf(p?.central_meridian) ?? zone.value
  fieldLoading.value = true
  try {
    const [pts, adopted] = await Promise.all([listCoordinatePoints(id), listAdoptedBeacons(id).catch(() => [])])
    const own: FieldPoint[] = (pts as any[]).map(q => ({ name: String(q.name), y: Number(q.y), x: Number(q.x), status: q.status ?? null }))
    const names = new Set(own.map(q => q.name.toLowerCase()))
    // An adopted beacon is found in the adopting survey (never placed); a survey point of the same name wins.
    const extra = adopted.filter(a => !names.has(a.point_name.toLowerCase())).map(a => ({ name: a.point_name, y: Number(a.y), x: Number(a.x), status: 'F' }))
    field.value = [...own, ...extra].filter(q => Number.isFinite(q.y) && Number.isFinite(q.x))
    fieldFrom.value = p?.name ?? `project ${id}`
  } catch (e) {
    error.value = baseError(e, 'Could not read the project\'s co-ordinates')
    field.value = []
  } finally {
    fieldLoading.value = false
  }
})

async function readFieldFile(ev: Event) {
  const f = (ev.target as HTMLInputElement).files?.[0]
  if (!f) return
  projectId.value = null
  field.value = parseFieldCsv(await f.text())
  fieldFrom.value = 'the CSV'
}
function pickSearchFile(ev: Event) { searchFile.value = (ev.target as HTMLInputElement).files?.[0] ?? null }
async function readListFile(ev: Event) {
  const f = (ev.target as HTMLInputElement).files?.[0]
  if (!f) return
  listFile.value = f
  listText.value = await f.text()
}

const list = computed(() => {
  if (!listText.value.trim()) return { points: [] as ReturnType<typeof parseSearchPoints> }
  try { return { points: parseSearchPoints(listText.value) } } catch (e: any) { return { points: [], error: e?.message as string } }
})
const result = computed<{ t?: SearchTransform; error?: string }>(() => {
  if (!list.value.points.length || !field.value.length) return {}
  try { return { t: transformSearch({ points: list.value.points, unit: unit.value, frame: frame.value, field: field.value, cls: cls.value, surveySetAside: surveySetAside.value }) } }
  catch (e: any) { return { error: e?.message ?? 'The search could not be placed on the survey' } }
})
const defs = computed(() => parseParcelLines(parcelsText.value))
const parcels = computed<SearchParcel[]>(() => {
  const t = result.value.t
  if (!t || defs.value.error) return []
  return defs.value.defs.map(d => searchParcel(t, d, list.value.points, unit.value))
})
const searchArea = (p: SearchParcel) => searchAreaM2(p, list.value.points, unit.value)
const canAdd = computed(() => !!result.value.t && !!zone.value && parcels.value.length > 0 && parcels.value.every(p => !p.missing.length) && !!reference.value.trim())

/** File one document into the project's input/searches folder; one already there is kept, not overwritten. */
async function fileIntoProject(file: Blob, name: string): Promise<string | null> {
  const wd = projects.value.find(p => p.id === projectId.value)?.working_directory
  if (!wd) return null
  const form = new FormData()
  form.append('file', file, name)
  form.append('filePath', `${wd}/input/searches/${name}`)
  try {
    await api.post('/documents/save', form)
    return name
  } catch (e: any) {
    if (e?.response?.data?.code === 'EXISTS') return `${name} (already there)`
    throw e
  }
}

async function addAll() {
  const t = result.value.t
  if (!t || !zone.value) return
  saving.value = true
  error.value = ''
  outcome.value = []
  filed.value = []
  try {
    if (projectId.value != null) {
      if (searchFile.value) { const n = await fileIntoProject(searchFile.value, searchFile.value.name); if (n) filed.value.push(n) }
      const listName = listFile.value?.name ?? `${searchFile.value ? searchFile.value.name.replace(/\.[^.]+$/, '') : safeFileName(reference.value)} - coordinate list.csv`
      const n = await fileIntoProject(new Blob([listText.value], { type: 'text/csv' }), listName)
      if (n) filed.value.push(n)
    }
  } catch (e) {
    error.value = baseError(e, 'Could not file the search in the project')
    saving.value = false
    return
  }
  const meta = { reference: reference.value, sgNo: sgNo.value, gpNo: gpNo.value, srNo: srNo.value, loZone: zone.value, unit: unit.value, frame: frame.value }
  const failed: string[] = []
  const lines = parcelsText.value.split(/\r?\n/)
  for (const p of [...parcels.value]) {
    try {
      const row = await createBaseParcel(searchParcelBody(t, p, list.value.points, meta))
      outcome.value.push({ label: p.def.designation, ok: true })
      emit('added', row)
    } catch (e) {
      outcome.value.push({ label: p.def.designation, ok: false, error: baseError(e, 'not added') })
      failed.push(lines[p.def.line - 1])
    }
  }
  // What was added leaves the list, so pressing again cannot add it twice; what failed stays to be corrected.
  parcelsText.value = failed.join('\n')
  saving.value = false
}
</script>
