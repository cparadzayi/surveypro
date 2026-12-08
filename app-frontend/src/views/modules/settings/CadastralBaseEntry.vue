<template>
  <details class="bg-white rounded-lg shadow-md p-4 mb-6" :open="open" @toggle="open = ($event.target as HTMLDetailsElement).open">
    <summary class="cursor-pointer text-sm font-medium text-gray-900">
      Enter a parcel from a data search, or a road or State Land by hand
    </summary>

    <form class="mt-4 space-y-4 text-sm" @submit.prevent="submit">
      <fieldset class="flex flex-wrap gap-4">
        <legend class="sr-only">Where the parcel comes from</legend>
        <label class="flex items-center gap-2"><input v-model="source" type="radio" value="data_search" /> A data search (an S.G. diagram or General Plan)</label>
        <label class="flex items-center gap-2"><input v-model="source" type="radio" value="manual" /> A road reserve or State Land with no diagram</label>
      </fieldset>

      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label class="block text-gray-700" for="cbe-kind">Kind</label>
          <select id="cbe-kind" v-model="kind" class="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5">
            <option v-for="k in kinds" :key="k.value" :value="k.value">{{ k.label }}</option>
          </select>
        </div>
        <template v-if="kind === 'road'">
          <div>
            <label class="block text-gray-700" for="cbe-road">Road name</label>
            <input id="cbe-road" v-model="roadName" class="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5" placeholder="Hughes Road" />
          </div>
          <div>
            <label class="block text-gray-700" for="cbe-width">Width (m), if known</label>
            <input id="cbe-width" v-model="roadWidth" inputmode="decimal" class="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5" />
          </div>
        </template>
        <template v-else-if="kind !== 'state_land'">
          <div>
            <label class="block text-gray-700" for="cbe-stand">Stand number</label>
            <input id="cbe-stand" v-model="stand" class="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5" placeholder="1315" />
          </div>
          <div>
            <label class="block text-gray-700" for="cbe-town">Township</label>
            <input id="cbe-town" v-model="township" class="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5" placeholder="Sebanga Park Township" />
          </div>
        </template>
        <div v-if="kind !== 'road' && kind !== 'state_land'" class="sm:col-span-3">
          <label class="block text-gray-700" for="cbe-desig">Designation as printed</label>
          <input id="cbe-desig" v-model="designation" class="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5"
            :placeholder="stand ? `Stand ${stand}${township ? ' ' + township : ''} (made from the stand and township if left blank)` : 'Remainder of Stand 87 Brackenhurst Township'" />
        </div>
      </div>

      <div v-if="source === 'data_search'" class="grid grid-cols-1 sm:grid-cols-4 gap-3">
        <div>
          <label class="block text-gray-700" for="cbe-sg">S.G. diagram no.</label>
          <input id="cbe-sg" v-model="sgNo" class="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5" placeholder="112/2021" />
        </div>
        <div>
          <label class="block text-gray-700" for="cbe-gp">General Plan no.</label>
          <input id="cbe-gp" v-model="gpNo" class="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5" />
        </div>
        <div>
          <label class="block text-gray-700" for="cbe-sr">S.R. no.</label>
          <input id="cbe-sr" v-model="srNo" class="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5" />
        </div>
        <div>
          <label class="block text-gray-700" for="cbe-ref">Search reference</label>
          <input id="cbe-ref" v-model="ref_" class="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5" />
        </div>
        <p class="sm:col-span-4 text-xs text-gray-500">
          Entered as <strong>{{ status }}</strong>: a parcel with its diagram or General Plan number is approved; without one it is lodged.
        </p>
      </div>

      <div class="flex flex-wrap items-end gap-4">
        <fieldset v-if="source === 'data_search'" class="flex gap-4">
          <legend class="block text-gray-700 mb-1">Co-ordinates</legend>
          <label class="flex items-center gap-2"><input v-model="datum" type="radio" value="lo" /> Lo co-ordinate list</label>
          <label class="flex items-center gap-2"><input v-model="datum" type="radio" value="cape" /> Cape measure (converted to Lo)</label>
        </fieldset>
        <div>
          <label class="block text-gray-700" for="cbe-zone">Lo zone</label>
          <select id="cbe-zone" v-model.number="zone" class="mt-1 rounded-md border border-gray-300 px-2 py-1.5">
            <option :value="null">{{ projectId ? 'as the project' : 'choose' }}</option>
            <option v-for="z in [25, 27, 29, 31, 33]" :key="z" :value="z">Lo {{ z }}</option>
          </select>
        </div>
        <div v-if="datum === 'lo'">
          <label class="block text-gray-700" for="cbe-proj">Beacons named from</label>
          <select id="cbe-proj" v-model.number="projectId" class="mt-1 rounded-md border border-gray-300 px-2 py-1.5">
            <option :value="null">the base only</option>
            <option v-for="p in projects" :key="p.id" :value="p.id">{{ p.name }}</option>
          </select>
        </div>
      </div>

      <div v-if="datum === 'lo'">
        <label class="block text-gray-700" for="cbe-corners">Corners, in order round the parcel</label>
        <textarea id="cbe-corners" v-model="cornersText" rows="6" class="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5 font-mono text-xs"
          placeholder="One per line: name, Y, X  (or the name alone for a beacon the base or the chosen project holds)&#10;SLE&#10;1345A&#10;R1, -103512.40, 2176480.11" />
      </div>

      <div v-else class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label class="block text-gray-700" for="cbe-cape">The search's points, in Cape measure</label>
          <textarea id="cbe-cape" v-model="capePoints" rows="6" class="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5 font-mono text-xs"
            placeholder="name, a, b (one per line), the corners and the common points" />
          <div class="mt-2 flex gap-3">
            <select v-model="capeUnit" aria-label="Unit" class="rounded-md border border-gray-300 px-2 py-1">
              <option value="foot">Cape feet</option>
              <option value="rood">Cape roods</option>
              <option value="englishFoot">English feet</option>
              <option value="metre">metres</option>
            </select>
            <select v-model="capeFrame" aria-label="Frame" class="rounded-md border border-gray-300 px-2 py-1">
              <option value="plan">as drawn (E, N)</option>
              <option value="lo">Lo-signed (Y, X)</option>
            </select>
          </div>
        </div>
        <div class="space-y-2">
          <div>
            <label class="block text-gray-700" for="cbe-common">Common points with their Lo co-ordinates (two or more)</label>
            <textarea id="cbe-common" v-model="capeCommon" rows="3" class="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5 font-mono text-xs"
              placeholder="name, Y, X" />
          </div>
          <div>
            <label class="block text-gray-700" for="cbe-ring">The parcel's corners, in order</label>
            <input id="cbe-ring" v-model="capeRing" class="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5 font-mono text-xs" placeholder="A B C D" />
          </div>
        </div>
      </div>

      <div class="rounded-md bg-gray-50 p-3 text-xs text-gray-700" role="status">
        <template v-if="prepared.error">{{ prepared.error }}</template>
        <template v-else>
          {{ prepared.corners.length }} corner{{ prepared.corners.length === 1 ? '' : 's' }}<template v-if="byNameCount">, {{ byNameCount }} by name (looked up when saved)</template>.
          <template v-if="summary"> Area {{ summary.areaM2.toFixed(2) }} m², perimeter {{ summary.perimeterM.toFixed(2) }} m.</template>
          <template v-if="prepared.cape"> {{ prepared.cape.note }}; recorded precision {{ precision.toFixed(3) }} m.</template>
        </template>
      </div>

      <p v-if="error" class="rounded-md border border-red-200 bg-red-50 p-2 text-red-800" role="alert">{{ error }}</p>
      <p v-if="done" class="rounded-md border border-green-200 bg-green-50 p-2 text-green-900" role="status">Added {{ done }}.</p>

      <button type="submit" :disabled="saving || !!prepared.error || prepared.corners.length < 3"
        class="rounded-md bg-blue-600 px-4 py-2 text-white disabled:opacity-50">
        {{ saving ? 'Adding...' : 'Add to base' }}
      </button>
    </form>
  </details>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { createBaseParcel, baseError, type BaseKind, type BaseParcel, type NewBaseParcel } from '@/services/cadastralBase'
import { parseCorners, capeEntry, entryPrecision, ringSummary, type Corner, type CapeEntry } from '@/utils/baseParcelEntry'
import type { CapeUnit, Frame } from '@/utils/capeToLo'

defineProps<{ projects: { id: number; name: string }[] }>()
const emit = defineEmits<{ (e: 'added', p: BaseParcel): void }>()

const open = ref(false)
const source = ref<'data_search' | 'manual'>('data_search')
const kind = ref<BaseKind>('stand')
const stand = ref(''), township = ref(''), designation = ref('')
const roadName = ref(''), roadWidth = ref('')
const sgNo = ref(''), gpNo = ref(''), srNo = ref(''), ref_ = ref('')
const datum = ref<'lo' | 'cape'>('lo')
const zone = ref<number | null>(null)
const projectId = ref<number | null>(null)
const cornersText = ref('')
const capePoints = ref(''), capeCommon = ref(''), capeRing = ref('')
const capeUnit = ref<CapeUnit>('foot'), capeFrame = ref<Frame>('plan')
const saving = ref(false), error = ref(''), done = ref('')

const kinds = computed(() => source.value === 'manual'
  ? [{ value: 'road', label: 'Road reserve' }, { value: 'state_land', label: 'State Land' }]
  : [{ value: 'stand', label: 'Stand' }, { value: 'remainder', label: 'Remainder' }, { value: 'other', label: 'Other' }])
watch(source, (s) => {
  kind.value = s === 'manual' ? 'road' : 'stand'
  if (s === 'manual') datum.value = 'lo'
})

const status = computed(() => source.value === 'manual' || sgNo.value.trim() || gpNo.value.trim() ? 'approved' : 'lodged')

const prepared = computed<{ corners: Corner[]; cape?: CapeEntry; error?: string }>(() => {
  if (datum.value === 'lo') {
    const r = parseCorners(cornersText.value)
    return r.error ? { corners: r.corners, error: r.error } : { corners: r.corners }
  }
  if (!capePoints.value.trim()) return { corners: [] }
  try {
    const cape = capeEntry({ pointsText: capePoints.value, unit: capeUnit.value, frame: capeFrame.value, commonText: capeCommon.value, ringText: capeRing.value })
    return { corners: cape.corners, cape }
  } catch (e: any) {
    return { corners: [], error: e?.message ?? 'The search could not be read' }
  }
})
const byNameCount = computed(() => prepared.value.corners.filter(c => c.y == null).length)
const summary = computed(() => byNameCount.value ? null : ringSummary(prepared.value.corners))
const precision = computed(() => entryPrecision(prepared.value.cape?.residualMaxM))

async function submit() {
  error.value = ''
  done.value = ''
  const cape = prepared.value.cape
  const ref = [ref_.value.trim(), cape?.note].filter(Boolean).join('; ')
  const body: NewBaseParcel = {
    source_kind: source.value,
    kind: kind.value,
    ...(kind.value === 'road' ? { road_name: roadName.value.trim(), ...(roadWidth.value.trim() ? { road_width_m: Number(roadWidth.value.replace(',', '.')) } : {}) } : {}),
    ...(kind.value !== 'road' && kind.value !== 'state_land' ? { stand: stand.value.trim() || undefined, township: township.value.trim() || undefined, designation: designation.value.trim() || undefined } : {}),
    status: status.value,
    ...(source.value === 'data_search' ? { sg_diagram_no: sgNo.value.trim() || undefined, general_plan_no: gpNo.value.trim() || undefined, sr_no: srNo.value.trim() || undefined } : {}),
    ...(ref ? { source_ref: ref } : {}),
    ...(cape ? { source_datum: `Cape (${capeUnit.value}) -> Lo${zone.value ?? ''}`, original_ring: cape.original } : {}),
    coord_precision_m: precision.value,
    ...(zone.value ? { lo_zone: zone.value } : {}),
    ...(datum.value === 'lo' && projectId.value ? { project_id: projectId.value } : {}),
    ring: prepared.value.corners.map(c => ({ name: c.name, ...(c.y != null && c.x != null ? { y: c.y, x: c.x } : {}) })),
  }
  saving.value = true
  try {
    const row = await createBaseParcel(body)
    done.value = row.designation
    emit('added', row)
    cornersText.value = ''; capePoints.value = ''; capeCommon.value = ''; capeRing.value = ''
    stand.value = ''; designation.value = ''; roadName.value = ''; roadWidth.value = ''; sgNo.value = ''; gpNo.value = ''; srNo.value = ''; ref_.value = ''
  } catch (e) {
    error.value = baseError(e, 'Could not add the parcel')
  } finally {
    saving.value = false
  }
}
</script>
