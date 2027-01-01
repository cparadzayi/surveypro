<template>
  <div class="space-y-6">
    <div class="bg-white shadow rounded-lg p-6">
      <div class="flex items-center justify-between mb-2">
        <div>
          <h2 class="text-xl font-semibold text-gray-900">Found Beacons Assessment</h2>
          <p class="text-sm text-gray-600 mt-1">
            SI 727 Section 67(5) — upload a comparison CSV
            (<code>Beacon, Hist_Y, Hist_X, Survey_Y, Survey_X</code>) and choose the comparison check:
            co-ordinates vide §67(5), edge compliance with the SI 727 classes, or the iterative Baarda W-test.
          </p>
        </div>
      </div>
    </div>

    <!-- The survey(s) the original co-ordinates come from: printed as "Original Survey: S.R. ..." in the Beacon
         Comparison and as "between S.R. ... and this survey" in the Report on Survey's found beacons. -->
    <div class="bg-white shadow rounded-lg p-4">
      <label for="original-sr" class="block text-sm font-medium text-gray-900">Original survey S.R. number(s)</label>
      <p class="text-xs text-gray-500 mt-0.5">
        The survey record the original co-ordinates were taken from; several are separated by commas.
      </p>
      <input
        id="original-sr"
        v-model="originalSr"
        type="text"
        class="mt-2 w-full max-w-md px-3 py-2 text-sm border border-gray-300 rounded-md"
        placeholder="e.g. 10367, 70/94"
      />
      <p v-if="originalSr.trim()" class="text-xs text-gray-600 mt-1">
        Prints as: Original Survey: {{ srReference(originalSr) }}
      </p>
    </div>

    <MetricConversionEntry :saved="existingConversion" :points="points" @change="conversion = $event" @apply="useConverted" />

    <!-- Shared comparison engine, embedded (no lite scaffold chrome) -->
    <CompareView embedded :project-id="projectId" />

    <div v-if="saveError" class="p-4 bg-red-50 border border-red-200 rounded-md text-sm text-red-800">
      {{ saveError }}
    </div>

    <div class="flex justify-between pt-2">
      <button
        @click="emit('back')"
        class="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50"
      >
        ← Back
      </button>
      <button
        @click="saveAssessment"
        :disabled="!canSave || saving"
        class="px-4 py-2 text-sm font-medium text-white bg-blue-600 border border-transparent rounded-md hover:bg-blue-700 disabled:bg-gray-400 disabled:cursor-not-allowed"
      >
        {{ saving ? 'Saving…' : 'Save beacon assessment & continue' }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { storeToRefs } from 'pinia'
import type { FoundBeacon } from '../../../types/cadastral'
import { importHistoricalSurveyPoints } from '../../../services/historicalSurveyPoints'
import { loadBeaconComparisonPoints } from '../../../services/beaconComparisonPersistence'
import { useSurveyAdjustmentStore } from '../../../stores/surveyAdjustmentStore'
import {
  buildFoundBeacons, buildComparisonConfig, toHistoricalRows, pointsFromExistingBeacons,
} from '../../../composables/useFoundBeaconsComparison'
import MetricConversionEntry from './MetricConversionEntry.vue'
import type { MetricConversion } from '../../../utils/metricConversion'
import CompareView from '../lite/compare/CompareView.vue'
import { sampleRowsIn, sampleDataProblem } from '../../../utils/sampleBeacons'
import { srReference } from '../../../utils/srNumber'

interface Props {
  fixedPoints?: Array<{ id: string; original: { y: number; x: number }; description: string }>
  existingBeacons?: FoundBeacon[]
  /** The original survey's S.R. number(s) saved with the comparison before (beaconComparison.originalSRNumber). */
  existingOriginalSr?: string
  /** The old lists those co-ordinates were converted from, saved with the comparison before. */
  existingConversion?: MetricConversion
  projectId?: number
}
const props = defineProps<Props>()
const emit = defineEmits<{
  (e: 'save', data: { beacons: FoundBeacon[]; comparisonConfig: any }): void
  (e: 'back'): void
}>()

const store = useSurveyAdjustmentStore()
const { points, result } = storeToRefs(store)

const saving = ref(false)
const originalSr = ref(props.existingOriginalSr ?? '')
const saveError = ref<string | null>(null)
const conversion = ref<{ conversion: MetricConversion | null; error: string }>({ conversion: null, error: '' })

/** Take the converted co-ordinates into the comparison, which is then worked out again. */
function useConverted(rows: { name: string; y: number; x: number }[]) {
  const by = new Map(rows.map((r) => [r.name, r]))
  const ran = !!result.value
  store.setPoints(points.value.map((p: any) => { const r = by.get(p.name); return { ...p, ...(r && { yH: r.y, xH: r.x }) } }))
  if (ran) store.compute()
  const sources = conversion.value.conversion?.lists.map((l) => l.source) ?? []
  if (!originalSr.value.trim() && !sources.some((s) => /[,;]/.test(s))) originalSr.value = sources.join(', ')
}
const canSave = computed(() => !!result.value && points.value.length >= 3)

// Reset the shared singleton store on entry so lite-tool state cannot bleed in:
// reload the prior comparison from saved beacons, else fall back to the DB copy
// of the last uploaded CSV, else start empty (user uploads a CSV).
onMounted(async () => {
  // The comparison CSV the surveyor last loaded comes FIRST. It used to be read only when the report held no
  // beacons, so once a report had been saved (even with the tool's sample data in it) every later upload was
  // ignored on the next visit and the old rows were saved again.
  if (props.projectId) {
    try {
      const saved = await loadBeaconComparisonPoints(props.projectId)
      if (saved && saved.length >= 3 && sampleRowsIn(saved).length === 0) {
        store.setPoints(saved.map((r) => ({ name: r.name, yH: r.yH, xH: r.xH, yS: r.yS, xS: r.xS })))
        return
      }
    } catch (e: any) {
      console.warn('[FoundBeacons] DB load failed:', e?.message)
    }
  }
  // Else the report's saved beacons -- never the sample network, which is placeholder data, not a survey.
  const rows = pointsFromExistingBeacons(props.existingBeacons)
  store.setPoints(sampleRowsIn(rows).length ? [] : rows) // [] → empty table, awaiting CSV upload
})

async function saveAssessment() {
  if (!canSave.value) return
  saveError.value = sampleDataProblem(points.value as any, 'The comparison')
  if (!saveError.value && conversion.value.error) saveError.value = `Original co-ordinates in Cape feet or roods: ${conversion.value.error}`
  if (saveError.value) return
  saving.value = true
  try {
    const pts = points.value as any
    const res = result.value as any
    const beacons = buildFoundBeacons(pts, res)
    const comparisonConfig = buildComparisonConfig(pts, res, { originalSRNumber: originalSr.value, metricConversion: conversion.value.conversion ?? undefined })

    if (props.projectId) {
      try {
        await importHistoricalSurveyPoints(props.projectId, toHistoricalRows(pts), 'beacon-comparison.csv')
      } catch (e: any) {
        // Non-fatal: the Report on Survey data (emit below) is the primary output.
        console.warn('[FoundBeacons] historical-points DB import failed:', e?.message)
      }
    }
    emit('save', { beacons, comparisonConfig })
  } catch (e: any) {
    saveError.value = e?.message || 'Failed to save beacon assessment'
  } finally {
    saving.value = false
  }
}
</script>
