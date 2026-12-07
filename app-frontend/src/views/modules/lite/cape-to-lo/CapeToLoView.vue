<template>
  <ModuleScaffold
    title="Lite • Cape to Lo"
    :breadcrumbs="[{ label: 'Home', to: '/' }, { label: 'Lite', to: '/modules/lite' }, { label: 'Cape to Lo' }]"
    description="Legacy beacons in Cape roods or feet (or English feet), carried to metres and onto Lo (trig) through common points of a survey tied to trig."
    :tabs="ribbonTabs"
    @action="runRibbonAction"
  >
    <LiteLayerBar class="mb-3" />

    <!-- 1. Legacy points -->
    <section class="space-y-2">
      <h3 class="font-medium text-sm">1. Legacy beacons as recorded</h3>
      <div class="flex flex-wrap gap-4 text-xs text-gray-600">
        <label>Unit
          <select v-model="unit" class="block rounded border px-2 py-1 text-sm">
            <option value="rood">Cape roods (1 rood = 12 Cape feet = {{ CAPE.ROOD_M }} m)</option>
            <option value="foot">Cape feet (1 ft = {{ CAPE.FOOT_M }} m)</option>
            <option value="englishFoot">English feet (1 ft = {{ ENGLISH.FOOT_M }} m)</option>
            <option value="metre">Metres</option>
          </select>
        </label>
        <label>Columns
          <select v-model="frame" class="block rounded border px-2 py-1 text-sm">
            <option value="plan">As drawn on the plan: E (Y), N (X), north up</option>
            <option value="lo">Lo-signed: Y +west, X +south</option>
          </select>
        </label>
      </div>
      <textarea v-model="text" rows="6" class="w-full rounded border px-2 py-1 font-mono text-xs"
        placeholder="name, a, b   one beacon per line, e.g.&#10;40, 1865.29, 1029.83&#10;FS2, 2260.02, 756.72" aria-label="Legacy beacons" />
      <div class="flex flex-wrap items-center gap-2 text-xs">
        <label class="rounded border px-2 py-1 cursor-pointer hover:bg-gray-50">Load CSV…
          <input type="file" accept=".csv,.txt" class="hidden" @change="loadFile" />
        </label>
        <span v-if="parseError" class="text-red-600">{{ parseError }}</span>
        <span v-else-if="legacy.length" class="text-gray-500">{{ legacy.length }} beacon{{ legacy.length === 1 ? '' : 's' }} read</span>
      </div>
    </section>

    <!-- 2. Link to trig -->
    <section v-if="legacy.length" class="mt-5 space-y-2">
      <h3 class="font-medium text-sm">2. Common points linking the local system to trig</h3>
      <p class="text-xs text-gray-600">
        Tick at least two beacons with Lo co-ordinates: two give an exact fit (no check), three or more a least-squares
        fit with residuals. The search looks for the same beacon names in this session's working points and in the chosen
        survey project; search all your survey projects to look further.
      </p>
      <div class="flex flex-wrap items-center gap-2 text-xs">
        <button type="button" class="rounded border px-2 py-1 hover:bg-gray-50" @click="findLinks(false)">Find common points</button>
        <button type="button" class="rounded border px-2 py-1 hover:bg-gray-50" :disabled="searchingAll" @click="findLinks(true)">
          {{ searchingAll ? 'Searching your survey projects…' : 'Search all my survey projects' }}
        </button>
        <span v-if="linkNote" class="text-gray-600">{{ linkNote }}</span>
      </div>
      <table class="w-full text-xs border">
        <thead class="bg-gray-50">
          <tr>
            <th class="px-2 py-1 border-b text-left">Use</th><th class="px-2 py-1 border-b text-left">Beacon</th>
            <th class="px-2 py-1 border-b text-left">Lo Y (m)</th><th class="px-2 py-1 border-b text-left">Lo X (m)</th>
            <th class="px-2 py-1 border-b text-left">From</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="p in legacy" :key="p.name" class="odd:bg-white even:bg-slate-50">
            <td class="px-2 py-1"><input type="checkbox" v-model="ctl(p.name).use" :aria-label="`Use ${p.name} as a common point`" /></td>
            <td class="px-2 py-1 font-medium">{{ p.name }}</td>
            <td class="px-2 py-1"><input v-model="ctl(p.name).y" type="text" inputmode="decimal" class="w-32 rounded border px-1 font-mono" @input="ctl(p.name).from = 'typed'" /></td>
            <td class="px-2 py-1"><input v-model="ctl(p.name).x" type="text" inputmode="decimal" class="w-32 rounded border px-1 font-mono" @input="ctl(p.name).from = 'typed'" /></td>
            <td class="px-2 py-1">
              <span class="text-gray-600">{{ ctl(p.name).from }}</span>
              <span v-for="(c, i) in candidatesFor(p.name)" :key="i" class="ml-1">
                <button type="button" class="underline text-indigo-700" :title="`Y ${c.lo[0]}, X ${c.lo[1]}`" @click="useCandidate(c)">{{ c.from }}</button>
              </span>
            </td>
          </tr>
        </tbody>
      </table>
    </section>

    <div v-if="error" class="mt-4 text-sm text-red-600">{{ error }}</div>

    <!-- 3. Result -->
    <section v-if="result" class="mt-5 space-y-3">
      <h3 class="font-medium text-sm">3. Legacy beacons on Lo</h3>
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 p-3 rounded border bg-slate-50 text-sm">
        <div><div class="text-xs text-gray-500">Swing (local → Lo)</div><div class="font-mono">{{ fmtSwing(swingSeconds(result.sim)) }}</div></div>
        <div><div class="text-xs text-gray-500">Scale (fitted)</div><div class="font-mono">{{ result.sim.scale.toFixed(7) }} ({{ ppm(result.sim.scale) }})</div></div>
        <div><div class="text-xs text-gray-500">Grid scale at {{ (Math.abs(result.sim.cLo[0]) / 1000).toFixed(1) }} km from the CM</div><div class="font-mono">{{ result.kGrid.toFixed(7) }} ({{ ppm(result.kGrid) }})</div></div>
        <div><div class="text-xs text-gray-500">Common points</div><div>{{ result.sim.residuals.length }}{{ result.sim.residuals.length === 2 ? ' (exact fit, no check)' : '' }}</div></div>
      </div>

      <div class="flex flex-wrap items-center gap-3 text-xs text-gray-600" role="radiogroup" aria-label="Scale to apply">
        <span>Scale applied</span>
        <label class="inline-flex items-center gap-1"><input type="radio" value="fitted" v-model="scaleMode" /> Fitted to the common points</label>
        <label class="inline-flex items-center gap-1"><input type="radio" value="grid" v-model="scaleMode" /> Theoretical Lo grid scale</label>
      </div>

      <table v-if="result.sim.residuals.length > 2" class="w-full text-xs border">
        <thead class="bg-gray-50"><tr><th class="px-2 py-1 border-b text-left">Common point</th><th class="px-2 py-1 border-b text-right">Residual ΔY (m)</th><th class="px-2 py-1 border-b text-right">ΔX (m)</th><th class="px-2 py-1 border-b text-right">Total (m)</th></tr></thead>
        <tbody>
          <tr v-for="r in result.sim.residuals" :key="r.name" class="odd:bg-white even:bg-slate-50">
            <td class="px-2 py-1">{{ r.name }}</td>
            <td class="px-2 py-1 text-right font-mono">{{ r.dY.toFixed(3) }}</td><td class="px-2 py-1 text-right font-mono">{{ r.dX.toFixed(3) }}</td>
            <td class="px-2 py-1 text-right font-mono">{{ Math.hypot(r.dY, r.dX).toFixed(3) }}</td>
          </tr>
        </tbody>
      </table>

      <table class="w-full text-xs border">
        <thead class="bg-gray-50">
          <tr>
            <th class="px-2 py-1 border-b text-left">Beacon</th><th class="px-2 py-1 border-b text-right">Lo Y (m)</th><th class="px-2 py-1 border-b text-right">Lo X (m)</th>
            <th class="px-2 py-1 border-b text-right" title="How far the beacon moves if the other scale were applied">Other scale moves it (m)</th>
            <th class="px-2 py-1 border-b text-left">This survey's beacon</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="p in outPoints" :key="p.name" class="odd:bg-white even:bg-slate-50">
            <td class="px-2 py-1 font-medium">{{ p.name }}<span v-if="p.isControl" class="ml-1 text-[10px] rounded px-1 bg-indigo-100 text-indigo-700">common</span></td>
            <td class="px-2 py-1 text-right font-mono">{{ p.y.toFixed(3) }}</td><td class="px-2 py-1 text-right font-mono">{{ p.x.toFixed(3) }}</td>
            <td class="px-2 py-1 text-right font-mono">{{ p.shift.toFixed(3) }}</td>
            <td class="px-2 py-1">
              <input v-model="match[p.name]" list="cape-survey-beacons" class="w-32 rounded border px-1" :aria-label="`This survey's beacon for ${p.name}`" placeholder="none" />
              <span v-if="match[p.name] && !surveyPoint(match[p.name])" class="ml-1 text-red-600">not found</span>
            </td>
          </tr>
        </tbody>
      </table>
      <datalist id="cape-survey-beacons"><option v-for="n in surveyNames" :key="n" :value="n" /></datalist>

      <div class="flex flex-wrap items-center gap-2 text-xs">
        <button type="button" class="rounded border px-3 py-1 hover:bg-gray-50" @click="addWorkingPoints">Add to working points</button>
        <button type="button" class="rounded border px-3 py-1 hover:bg-gray-50" @click="downloadCsv">Download CSV</button>
        <button type="button" class="rounded border px-3 py-1 bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50" :disabled="comparisonRows.length < 3" @click="openComparison">
          Compare with this survey ({{ comparisonRows.length }})
        </button>
        <span v-if="note" class="text-gray-600">{{ note }}</span>
      </div>
      <p class="text-xs text-gray-500">
        Working points are named "&lt;beacon&gt;{{ LEGACY_SUFFIX }}", so Join, Polar and Intersections can use them to set out or
        reconstruct a beacon. The comparison takes each beacon matched to one of this survey's, with the legacy position
        on Lo as the historical co-ordinates; it needs at least three.
      </p>
    </section>
  </ModuleScaffold>
</template>

<script setup lang="ts">
/**
 * Cape to Lo: legacy beacons recorded in Cape roods or feet (as drawn on the plan, or Lo-signed) are put into
 * metres, linked to trig through common points whose Lo co-ordinates a survey tied to trig gives (swing, scale and
 * shift: exact for two, least squares for more), and carried onto Lo. The result feeds the Beacon Comparison
 * (legacy on Lo as the historical position, this survey's beacon as the survey position) and the working points.
 * The arithmetic is utils/capeToLo.ts.
 */
import { ref, computed, watch, reactive } from 'vue'
import { useRouter } from 'vue-router'
import ModuleScaffold from '../../../../components/scaffold/ModuleScaffold.vue'
import { group, btn, type RibbonTab } from '../../../../components/ribbon/types'
import LiteLayerBar from '../../../../components/lite/LiteLayerBar.vue'
import api from '../../../../services/api'
import { listCoordinatePoints } from '../../../../services/spatial'
import { useLiteWorkingPointsStore, LEGACY_SUFFIX, HISTORICAL_SUFFIX } from '../../../../stores/liteWorkingPoints'
import { useSurveyAdjustmentStore } from '../../../../stores/surveyAdjustmentStore'
import {
  CAPE, ENGLISH, deriveLo, parseLegacyPoints, findLinkPoints, swingSeconds,
  type CapeUnit, type Frame, type Pt, type LoCandidate,
} from '../../../../utils/capeToLo'

const STORAGE_KEY = 'lite-cape-to-lo'
interface Ctl { use: boolean; y: string; x: string; from: string }
const saved = (() => { try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null') || {} } catch { return {} } })()

const working = useLiteWorkingPointsStore()
const comparison = useSurveyAdjustmentStore()
const router = useRouter()

const unit = ref<CapeUnit>(saved.unit ?? 'rood')
const frame = ref<Frame>(saved.frame ?? 'plan')
const text = ref<string>(saved.text ?? '')
const controls = reactive<Record<string, Ctl>>(saved.controls ?? {})
const match = reactive<Record<string, string>>(saved.match ?? {})
const scaleMode = ref<'fitted' | 'grid'>(saved.scaleMode ?? 'fitted')
const candidates = ref<LoCandidate[]>([])
const searchingAll = ref(false)
const linkNote = ref('')
const note = ref('')
const error = ref('')

watch([unit, frame, text, controls, match, scaleMode], () => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ unit: unit.value, frame: frame.value, text: text.value, controls, match, scaleMode: scaleMode.value }))
  } catch { /* quota or private mode */ }
}, { deep: true })

const parsed = computed<{ points: Pt[]; error: string }>(() => {
  if (!text.value.trim()) return { points: [], error: '' }
  try { return { points: parseLegacyPoints(text.value), error: '' } } catch (e: any) { return { points: [], error: e.message } }
})
const legacy = computed(() => parsed.value.points)
const parseError = computed(() => parsed.value.error)

const blankCtl = (): Ctl => ({ use: false, y: '', x: '', from: '' })
/** A beacon's common-point row; created when the beacons are read, so reading it in a template changes nothing. */
function ctl(name: string): Ctl { return controls[name] ?? blankCtl() }
watch(legacy, (pts) => { for (const p of pts) if (!controls[p.name]) controls[p.name] = blankCtl() }, { immediate: true })
const num = (s: string) => (String(s).trim() === '' ? NaN : Number(String(s).trim()))

async function loadFile(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (file) text.value = await file.text()
  input.value = ''
}

// ── Finding the link to trig ────────────────────────────────────────────────
/** This survey's beacons on Lo: the working points (not legacy or historical) and the chosen project's. */
function surveySources() {
  const sources: Array<{ from: string; points: Array<{ name: string; y: number; x: number }> }> = []
  const wp = working.points.filter((p) => p.source !== 'legacy' && p.source !== 'historical')
  if (wp.length) sources.push({ from: 'working points', points: wp })
  if (working.activeSurveyProjectId && working.surveyPoints.length) {
    sources.push({ from: working.surveyProjectName ?? 'survey project', points: working.surveyPoints })
  }
  return sources
}

async function findLinks(all: boolean) {
  linkNote.value = ''
  if (working.activeSurveyProjectId) await working.loadSurveyPoints()
  const sources = surveySources()
  if (all) {
    searchingAll.value = true
    try {
      const r = await api.get('/survey-projects')
      const projects = ((r.data?.projects ?? []) as any[]).map((p) => ({ id: Number(p.id), name: String(p.name ?? p.project_name ?? `Project ${p.id}`) }))
      for (const p of projects) {
        if (p.id === working.activeSurveyProjectId) continue
        try {
          const rows = await listCoordinatePoints(p.id)
          sources.push({ from: p.name, points: (rows || []).map((q: any) => ({ name: String(q.name ?? ''), y: Number(q.y), x: Number(q.x) })) })
        } catch { /* a project that cannot be read is skipped */ }
      }
    } catch {
      linkNote.value = 'Could not list your survey projects.'
    } finally {
      searchingAll.value = false
    }
  }
  candidates.value = findLinkPoints(legacy.value, sources)
  // A beacon found in exactly one place, not yet given co-ordinates, takes them and is ticked.
  for (const p of legacy.value) {
    const found = candidatesFor(p.name)
    const c = ctl(p.name)
    if (found.length === 1 && !c.y && !c.x) { c.y = String(found[0].lo[0]); c.x = String(found[0].lo[1]); c.from = found[0].from; c.use = true }
  }
  const names = new Set(candidates.value.map((c) => c.name))
  linkNote.value ||= names.size
    ? `Found ${names.size} common point${names.size === 1 ? '' : 's'}: ${[...names].join(', ')}.`
    : `None of these beacon names is in ${all ? 'your survey projects or ' : 'the chosen survey project or '}the working points.`
}

function candidatesFor(name: string) { return candidates.value.filter((c) => c.name === name) }
function useCandidate(c: LoCandidate) {
  const t = ctl(c.name)
  t.y = String(c.lo[0]); t.x = String(c.lo[1]); t.from = c.from; t.use = true
}

// ── The transformation ──────────────────────────────────────────────────────
const computed$ = computed(() => {
  const pts = legacy.value
  if (pts.length === 0) return { result: null, error: '' }
  const used = pts.map((p) => ({ p, c: controls[p.name] })).filter(({ c }) => c?.use)
  if (used.length < 2) return { result: null, error: used.length ? 'Tick at least two common points.' : '' }
  const bad = used.filter(({ c }) => !Number.isFinite(num(c.y)) || !Number.isFinite(num(c.x)))
  if (bad.length) return { result: null, error: `Give ${bad.map(({ p }) => p.name).join(', ')} a Lo Y and X.` }
  try {
    return { result: deriveLo(pts, unit.value, frame.value, used.map(({ p, c }) => ({ name: p.name, lo: [num(c.y), num(c.x)] as [number, number] }))), error: '' }
  } catch (e: any) {
    return { result: null, error: e.message }
  }
})
const result = computed(() => computed$.value.result)
watch(() => computed$.value.error, (e) => { error.value = e }, { immediate: true })

const outPoints = computed(() => (result.value?.points ?? []).map((p) => scaleMode.value === 'grid'
  ? { name: p.name, y: p.YGrid, x: p.XGrid, shift: p.shiftIfGridScale, isControl: p.isControl }
  : { name: p.name, y: p.Y, x: p.X, shift: p.shiftIfGridScale, isControl: p.isControl }))

const ppm = (k: number) => `${(k - 1) * 1e6 >= 0 ? '+' : ''}${((k - 1) * 1e6).toFixed(1)} ppm`
function fmtSwing(sec: number) {
  const sign = sec < 0 ? '−' : '+'
  let s = Math.abs(sec)
  const d = Math.floor(s / 3600); s -= d * 3600
  const m = Math.floor(s / 60); s -= m * 60
  return `${sign}${d}° ${String(m).padStart(2, '0')}′ ${s.toFixed(1).padStart(4, '0')}″`
}

// ── Using the result ────────────────────────────────────────────────────────
const surveyCandidates = computed(() => {
  const list = [...working.points.filter((p) => p.source !== 'legacy' && p.source !== 'historical'), ...working.surveyPoints]
  const byName = new Map<string, { name: string; y: number; x: number }>()
  for (const p of list) if (!byName.has(p.name.toLowerCase())) byName.set(p.name.toLowerCase(), p)
  return byName
})
const surveyNames = computed(() => [...surveyCandidates.value.values()].map((p) => p.name)
  .filter((n) => !n.endsWith(HISTORICAL_SUFFIX)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })))
const surveyPoint = (name: string) => surveyCandidates.value.get(String(name ?? '').trim().toLowerCase())

// A legacy beacon whose name this survey also uses is matched to it until the surveyor says otherwise.
watch([legacy, surveyCandidates], () => {
  for (const p of legacy.value) if (match[p.name] === undefined && surveyPoint(p.name)) match[p.name] = surveyPoint(p.name)!.name
}, { immediate: true })

const comparisonRows = computed(() => outPoints.value.flatMap((p) => {
  const s = match[p.name] ? surveyPoint(match[p.name]) : undefined
  return s ? [{ name: s.name, yH: p.y, xH: p.x, yS: s.y, xS: s.x }] : []
}))

function addWorkingPoints() {
  for (const p of outPoints.value) working.add({ name: p.name + LEGACY_SUFFIX, y: p.y, x: p.x, source: 'legacy' })
  note.value = `Added ${outPoints.value.length} working point${outPoints.value.length === 1 ? '' : 's'} named "…${LEGACY_SUFFIX}".`
}

function openComparison() {
  if (comparisonRows.value.length < 3) return
  comparison.setPoints(comparisonRows.value, 'Cape to Lo')
  router.push('/modules/lite/compare')
}

function downloadCsv() {
  if (!result.value) return
  const r = result.value
  const head = [
    `# Cape to Lo: unit ${unit.value}, columns ${frame.value}, scale applied ${scaleMode.value}`,
    `# swing ${swingSeconds(r.sim).toFixed(1)} sec, fitted scale ${r.sim.scale.toFixed(7)}, grid scale ${r.kGrid.toFixed(7)}, common points ${r.sim.residuals.map((q) => q.name).join(' ')}`,
    'Beacon,Lo_Y,Lo_X,Common,Other_scale_shift_m,Survey_beacon',
  ]
  const rows = outPoints.value.map((p) => [p.name, p.y.toFixed(3), p.x.toFixed(3), p.isControl ? 'yes' : '', p.shift.toFixed(3), match[p.name] ?? ''].join(','))
  const blob = new Blob([[...head, ...rows].join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'cape-to-lo.csv'
  a.click()
  URL.revokeObjectURL(url)
}

function clearAll() {
  text.value = ''
  for (const k of Object.keys(controls)) delete controls[k]
  for (const k of Object.keys(match)) delete match[k]
  candidates.value = []
  linkNote.value = ''; note.value = ''
}

const ribbonTabs = computed<RibbonTab[]>(() => [
  {
    id: 'solve',
    label: 'Solve',
    icon: '🧮',
    groups: [
      group('Link', [
        btn({ id: 'cape-find', icon: '🔎', label: 'Find common points', disabled: !legacy.value.length }),
        btn({ id: 'cape-find-all', icon: '🗂️', label: 'Search all projects', disabled: !legacy.value.length || searchingAll.value }),
      ], 'Beacons of a survey tied to trig with the same names.'),
      group('Results', [
        btn({ id: 'cape-working', icon: '📍', label: 'To working points', disabled: !result.value }),
        btn({ id: 'cape-compare', icon: '🔍', label: 'Compare', tone: 'primary', disabled: comparisonRows.value.length < 3 }),
        btn({ id: 'cape-csv', icon: '⬇️', label: 'CSV', disabled: !result.value }),
        btn({ id: 'cape-clear', icon: '🗑️', label: 'Clear', tone: 'danger' }),
      ]),
    ],
  },
])

function runRibbonAction(id: string) {
  if (id === 'cape-find') findLinks(false)
  else if (id === 'cape-find-all') findLinks(true)
  else if (id === 'cape-working') addWorkingPoints()
  else if (id === 'cape-compare') openComparison()
  else if (id === 'cape-csv') downloadCsv()
  else if (id === 'cape-clear') clearAll()
}
</script>
