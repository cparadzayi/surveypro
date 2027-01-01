<template>
  <section class="bg-white shadow rounded-lg p-4" aria-labelledby="mc-title">
    <h3 id="mc-title" class="text-sm font-medium text-gray-900">Original co-ordinates in Cape feet or roods</h3>
    <p class="mt-0.5 text-xs text-gray-600">
      If the earlier survey is not in metres, enter its list as it is written. The app converts it with the Surveyor-General's factors, and the Calculations show the working.
    </p>

    <div v-for="(l, i) in drafts" :key="l.id" class="mt-4 rounded-md border border-gray-200 p-3">
      <div class="flex flex-wrap items-end gap-3">
        <div class="min-w-[14rem] flex-1">
          <label class="label" :for="`mc-source-${l.id}`">Survey record number or plan</label>
          <input :id="`mc-source-${l.id}`" v-model="l.source" class="field" type="text" autocomplete="off" />
        </div>
        <div>
          <label class="label" :for="`mc-unit-${l.id}`">Unit</label>
          <select :id="`mc-unit-${l.id}`" v-model="l.unit" class="field">
            <option v-for="u in UNITS" :key="u" :value="u">{{ UNIT_NAME[u].many }}</option>
          </select>
        </div>
        <button type="button" class="btn" @click="drafts.splice(i, 1)">Remove</button>
      </div>
      <label class="label mt-3" :for="`mc-points-${l.id}`">Beacons, one on each line: name, Y, X</label>
      <textarea :id="`mc-points-${l.id}`" v-model="l.text" class="field font-mono" rows="6" spellcheck="false" />
      <label class="mt-1 inline-block cursor-pointer text-sm text-blue-700 underline">
        Read a CSV file
        <input class="sr-only" type="file" accept=".csv,.txt" @change="readFile(l, $event)" />
      </label>
      <template v-if="i > 0">
        <label class="label mt-3" :for="`mc-common-${l.id}`">Beacons also in the first list</label>
        <input :id="`mc-common-${l.id}`" v-model="l.common" class="field" type="text" autocomplete="off" />
        <p class="mt-1 text-xs text-gray-600">
          Needed if this survey has an origin of its own: at least two, such as SW = FY, SE = AX (the name here, then the name in the first list). Leave it blank if both lists are on one system.
        </p>
      </template>
    </div>
    <button type="button" class="btn mt-3" @click="add">{{ drafts.length ? 'Add another survey' : 'Enter a list' }}</button>

    <p v-if="state.error" class="mt-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="alert">{{ state.error }}</p>
    <template v-else-if="state.rows.length">
      <div class="mt-4 overflow-x-auto">
        <table class="min-w-full text-sm">
          <caption class="mb-1 text-left text-sm font-medium text-gray-900">In metres</caption>
          <thead><tr class="text-left text-gray-700"><th class="pr-4">Beacon</th><th class="pr-4">From</th><th class="pr-4 text-right">Y</th><th class="pr-4 text-right">X</th><th>In the comparison now</th></tr></thead>
          <tbody>
            <tr v-for="r in state.rows" :key="r.name" class="border-t border-gray-100">
              <td class="pr-4">{{ r.name }}</td><td class="pr-4">{{ r.from }}</td>
              <td class="pr-4 text-right tabular-nums">{{ r.y.toFixed(2) }}</td><td class="pr-4 text-right tabular-nums">{{ r.x.toFixed(2) }}</td>
              <td>{{ r.same ? 'The same' : `${r.yH.toFixed(2)}, ${r.xH.toFixed(2)}` }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-if="state.missing.length" class="mt-2 text-sm text-amber-900">In no list: {{ state.missing.join(', ') }}. Their original co-ordinates stay as they are.</p>
      <button v-if="changes" type="button" class="apply" @click="$emit('apply', state.rows)">Use these in the comparison</button>
      <p v-else class="mt-2 text-sm text-gray-700">The comparison uses these figures.</p>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { parseLegacyPoints, type CapeUnit } from '@/utils/capeToLo'
import { commonText, convertOriginals, parseCommon, toOldPoints, UNIT_NAME, type MetricConversion } from '@/utils/metricConversion'
import { listCoordinate } from '@/utils/comparisonPrecision'

interface Draft { id: number; source: string; unit: CapeUnit; text: string; common: string }
const props = defineProps<{ saved?: MetricConversion; points: { name: string; yH: number; xH: number }[] }>()
/** `change` carries the lists to save: null while none is entered, and the problem while they cannot be used. */
const emit = defineEmits<{
  apply: [rows: { name: string; y: number; x: number }[]]
  change: [value: { conversion: MetricConversion | null; error: string }]
}>()

const UNITS: CapeUnit[] = ['foot', 'rood', 'englishFoot', 'metre']
let next = 1
const drafts = ref<Draft[]>((props.saved?.lists ?? []).map((l) => ({
  id: next++, source: l.source, unit: l.unit, text: l.points.map((p) => `${p.name}, ${p.y}, ${p.x}`).join('\n'), common: commonText(l.common),
})))
const add = () => drafts.value.push({ id: next++, source: '', unit: 'foot', text: '', common: '' })

const state = computed(() => {
  const blank = { conversion: null as MetricConversion | null, error: '', rows: [] as { name: string; from: string; y: number; x: number; yH: number; xH: number; same: boolean }[], missing: [] as string[] }
  const used = drafts.value.filter((d) => d.source.trim() || d.text.trim())
  if (!used.length) return blank
  try {
    const conversion: MetricConversion = { lists: used.map((d, i) => {
      if (!d.source.trim()) throw new Error('Enter the survey record number or plan of each list.')
      const common = i ? parseCommon(d.common) : []
      return { source: d.source.trim(), unit: d.unit, points: toOldPoints(parseLegacyPoints(d.text)), ...(common.length && { common }) }
    }) }
    const lists = convertOriginals(conversion, props.points.map((p) => p.name))
    const now = new Map(props.points.map((p) => [p.name, p]))
    const rows = lists.flatMap((l) => l.rows.map((r) => {
      const p = now.get(r.name)!
      return { name: r.name, from: l.source, y: r.yC, x: r.xC, yH: p.yH, xH: p.xH, same: listCoordinate(p.yH) === r.yC && listCoordinate(p.xH) === r.xC }
    }))
    const has = new Set(rows.map((r) => r.name))
    return { conversion, error: '', rows, missing: props.points.map((p) => p.name).filter((n) => !has.has(n)) }
  } catch (e: any) {
    return { ...blank, error: e?.message ?? 'The list could not be read.' }
  }
})
const changes = computed(() => state.value.rows.some((r) => !r.same))
watch(() => [state.value.conversion, state.value.error] as const, ([conversion, error]) => emit('change', { conversion, error }), { immediate: true })

async function readFile(d: Draft, event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (file) d.text = await file.text()
  input.value = ''
}
</script>

<style scoped>
.label { display: block; font-size: 0.875rem; font-weight: 500; color: #374151; margin-bottom: 0.25rem; }
.field { width: 100%; padding: 0.5rem 0.75rem; border: 1px solid #d1d5db; border-radius: 0.375rem; font-size: 0.875rem; background: #fff; }
.btn { padding: 0.45rem 0.9rem; border: 1px solid #d1d5db; border-radius: 0.375rem; background: #fff; font-size: 0.875rem; }
.btn:hover { background: #f9fafb; }
.apply { margin-top: 0.75rem; padding: 0.5rem 1rem; border-radius: 0.375rem; background: #2563eb; color: #fff; font-size: 0.875rem; font-weight: 500; }
.apply:hover { background: #1d4ed8; }
label:focus-within { outline: 2px solid #2563eb; outline-offset: 2px; }
</style>
