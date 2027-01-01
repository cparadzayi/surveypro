<template>
  <form class="card" aria-labelledby="rc-fix" @submit.prevent="save">
    <h2 id="rc-fix" class="text-base font-semibold text-gray-900">Put right here</h2>
    <p class="mt-1 text-sm text-gray-600">
      <template v-if="hasGaps">Fill in what you have and leave the rest blank. What you type is saved to the project. </template>
      The Complete Survey Record is then made again, with the saved diagrams and working plan.
    </p>

    <fieldset v-if="rows.length || checkDeed" class="mt-4">
      <legend class="legend">Diagram and deed numbers</legend>
      <div class="grid gap-3 sm:grid-cols-2">
        <div v-for="g in rows" :key="g.field">
          <label class="label" :for="`fix-${g.field}`">{{ g.label }}</label>
          <input :id="`fix-${g.field}`" v-model="numbers[g.field]" class="field" type="text" autocomplete="off" />
          <p v-if="g.field === 'deedOfTransferNo' && fromSearch && numbers[g.field] === fromSearch" class="hint">From the title deed in the searches{{ deedNow ? `, in place of ${deedNow}` : '' }}.</p>
          <p v-else-if="g.known && numbers[g.field] === g.known.value" class="hint">From {{ g.known.from }}.</p>
          <p v-else-if="g.offered && !numbers[g.field]" class="hint">
            {{ g.offered.from }}, of the same land, has {{ g.offered.value }}.
            <button type="button" class="link" @click="numbers[g.field] = g.offered.value">Use it</button>
          </p>
        </div>
      </div>
      <SearchNumbers v-if="(gaps.numbers.length || checkDeed) && workingDirectory" :project-id="projectId" :working-directory="workingDirectory" :land="land ?? ''" :deed-no="numbers.deedOfTransferNo || deedNow" @use="takeDeed" />
    </fieldset>

    <fieldset v-if="gaps.roads.length" class="mt-4">
      <legend class="legend">Roads</legend>
      <div v-for="(g, i) in gaps.roads" :key="g.key" class="mb-3 flex flex-wrap items-start gap-3">
        <p class="w-64 text-sm text-gray-800 sm:pt-7"><strong>{{ g.name || 'Unnamed road' }}</strong><br><span class="text-gray-600">{{ g.where }}</span></p>
        <div>
          <template v-if="g.needsName">
            <label class="label" :for="`fix-name-${i}`">Name</label>
            <input :id="`fix-name-${i}`" v-model="roads[g.key].name" class="field" type="text" autocomplete="off" />
            <p v-if="g.knownName && roads[g.key].name === g.knownName.value" class="hint">From {{ g.knownName.from }}.</p>
          </template>
        </div>
        <div v-if="g.needsWidth">
          <label class="label" :for="`fix-width-${i}`">Width (m)</label>
          <input :id="`fix-width-${i}`" v-model="roads[g.key].width" class="field" type="text" inputmode="decimal" autocomplete="off"
            :aria-invalid="badWidth(g.key)" />
          <p v-if="badWidth(g.key)" class="hint bad" role="alert">Type a width such as 25,19.</p>
          <p v-else-if="g.knownWidth && roads[g.key].width === g.knownWidth.value" class="hint">From {{ g.knownWidth.from }}.</p>
        </div>
      </div>
    </fieldset>

    <p v-if="error" class="mt-3 text-sm text-red-800" role="alert">{{ error }}</p>
    <button type="submit" class="go" :disabled="saving || invalid || (!filled && !remake)">
      {{ saving ? 'Saving...' : filled ? 'Save and make the record again' : 'Make the record again' }}
    </button>
  </form>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import SearchNumbers from '@/components/cadastral/SearchNumbers.vue'
import { saveRecordCorrections } from '@/services/recordCorrections'
import { parseWidth, type NumberField, type RecordGaps } from '@/utils/recordCorrections'

// Mounted anew for each project (:key), so what is typed is never carried to another survey.
const props = defineProps<{
  projectId: number; gaps: RecordGaps; remake: boolean
  /** The land's name and folder, for its searches, and the parent diagram's deed as entered. */
  land?: string; workingDirectory?: string; deedNow?: string
  /** That deed is the permit's own: the searches are read to check it. */
  checkDeed?: boolean
}>()
const emit = defineEmits<{ saved: [project: any] }>()

const numbers = reactive<Partial<Record<NumberField, string>>>(Object.fromEntries(props.gaps.numbers.map((g) => [g.field, g.known?.value ?? ''])))
const roads = reactive<Record<string, { name: string; width: string }>>(
  Object.fromEntries(props.gaps.roads.map((g) => [g.key, { name: g.knownName?.value ?? '', width: g.knownWidth?.value ?? '' }])))
const saving = ref(false)
/** The diagram deed read off the title deed, once taken. It may replace the one entered, which then gets a box here too. */
const fromSearch = ref('')
const rows = computed(() => (fromSearch.value && !props.gaps.numbers.some((g) => g.field === 'deedOfTransferNo')
  ? [...props.gaps.numbers, { field: 'deedOfTransferNo' as const, label: 'Immediate parent title deed number', known: undefined, offered: undefined }] : props.gaps.numbers))
function takeDeed(value: string) {
  fromSearch.value = value
  numbers.deedOfTransferNo = value
}
const error = ref('')

const hasGaps = computed(() => props.gaps.numbers.length + props.gaps.roads.length > 0)
const badWidth = (key: string) => !!roads[key].width.trim() && parseWidth(roads[key].width) === null
const invalid = computed(() => Object.keys(roads).some(badWidth))
const filled = computed(() => Object.values(numbers).some((v) => v?.trim()) || Object.values(roads).some((r) => r.name.trim() || r.width.trim()))

async function save() {
  if (saving.value) return
  saving.value = true
  error.value = ''
  try {
    const typed = Object.fromEntries(Object.entries(numbers).map(([k, v]) => [k, v?.trim()]).filter(([, v]) => v))
    emit('saved', await saveRecordCorrections(props.projectId, typed,
      props.gaps.roads.map((g) => ({ sides: g.sides, name: roads[g.key].name, widthM: parseWidth(roads[g.key].width) })),
      !!fromSearch.value && typed.deedOfTransferNo === fromSearch.value))
  } catch (e: any) {
    error.value = `Not everything was saved: ${e?.response?.data?.error ?? e?.message ?? 'the server did not answer'}. Try again.`
  } finally {
    saving.value = false
  }
}
</script>

<style scoped>
.card { background: #fff; border-radius: 0.5rem; padding: 1rem; margin-bottom: 1rem; box-shadow: 0 1px 4px rgb(0 0 0 / 0.12); }
.legend { margin-bottom: 0.5rem; font-size: 0.875rem; font-weight: 600; color: #111827; }
.label { display: block; font-size: 0.875rem; font-weight: 500; color: #374151; margin-bottom: 0.25rem; }
.field { width: 100%; padding: 0.5rem 0.75rem; border: 1px solid #d1d5db; border-radius: 0.375rem; font-size: 0.875rem; }
.field[aria-invalid='true'] { border-color: #b91c1c; }
.hint { margin-top: 0.25rem; font-size: 0.8125rem; color: #4b5563; }
.hint.bad { color: #991b1b; }
.link { color: #1d4ed8; text-decoration: underline; }
.go { margin-top: 1rem; padding: 0.5rem 1rem; border-radius: 0.375rem; background: #2563eb; color: #fff; font-size: 0.875rem; font-weight: 500; }
.go:hover:not(:disabled) { background: #1d4ed8; }
.go:disabled { opacity: 0.5; }
</style>
