<template>
  <div class="cadastral-base max-w-6xl">
    <div class="mb-6">
      <h1 class="text-2xl font-bold text-gray-900">Cadastral base</h1>
      <p class="mt-1 text-sm text-gray-600">
        Parcels already on the ground: your lodged and approved stands, parcels from data searches, and road
        reserves and State Land entered by hand.
        The abutting properties of a new survey will be read from them instead of typed side by side.
        A parcel taken from a project is a copy: re-importing the project does not move it.
      </p>
    </div>

    <!-- Add to base -->
    <form class="bg-white rounded-lg shadow-md p-4 mb-6 flex flex-wrap items-end gap-3" @submit.prevent="add">
      <div class="flex-1 min-w-[16rem]">
        <label class="block text-sm font-medium text-gray-700" for="cb-project">Add a project's parcels</label>
        <select id="cb-project" v-model.number="projectId" class="mt-1 w-full rounded-md border border-gray-300 px-3 py-2">
          <option :value="null" disabled>Choose a survey project</option>
          <option v-for="p in projects" :key="p.id" :value="p.id">{{ p.name }}</option>
        </select>
      </div>
      <button type="submit" :disabled="!projectId || adding" class="rounded-md bg-blue-600 px-4 py-2 text-white disabled:opacity-50">
        {{ adding ? 'Adding...' : 'Add to base' }}
      </button>
      <p class="w-full text-xs text-gray-500">
        Each stand is added as <strong>lodged</strong>, with the project's S.R. number. Outside figures are left out:
        they are the land being subdivided, not parcels on the register.
      </p>
    </form>

    <DataSearchImport @added="load" />

    <CadastralBaseEntry :projects="projects" @added="load" />

    <div v-if="report" class="mb-6 rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm" role="status">
      <p class="font-medium text-blue-900">Added {{ report.added.length }} parcel{{ report.added.length === 1 ? '' : 's' }}.</p>
      <ul v-if="report.review.length" class="mt-2 list-disc pl-5 text-amber-800">
        <li v-for="r in report.review" :key="'r' + r.parcel_id">{{ r.label }}: {{ r.note }}</li>
      </ul>
      <details v-if="report.skipped.length" class="mt-2 text-gray-700">
        <summary>{{ report.skipped.length }} not added</summary>
        <ul class="mt-1 list-disc pl-5">
          <li v-for="s in report.skipped" :key="'s' + s.parcel_id">{{ s.label ?? `Parcel ${s.parcel_id}` }}: {{ s.reason }}</li>
        </ul>
      </details>
    </div>

    <p v-if="error" class="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="alert">{{ error }}</p>

    <div class="mb-3 flex flex-wrap items-center gap-3 text-sm">
      <label for="cb-status" class="text-gray-700">Show</label>
      <select id="cb-status" v-model="statusFilter" class="rounded-md border border-gray-300 px-2 py-1" @change="load">
        <option value="">all</option>
        <option value="lodged">lodged</option>
        <option value="approved">approved</option>
        <option value="superseded">superseded</option>
      </select>
      <span class="text-gray-500">{{ parcels.length }} parcel{{ parcels.length === 1 ? '' : 's' }}</span>
    </div>

    <div v-if="loading" class="py-8 text-center text-gray-600">Loading the base...</div>
    <p v-else-if="!parcels.length" class="rounded-lg bg-white p-6 text-center text-gray-600 shadow-md">
      The base is empty. Add a project's parcels, or enter a parcel, above.
    </p>
    <div v-else class="overflow-x-auto rounded-lg bg-white shadow-md">
      <table class="min-w-full text-sm">
        <thead class="bg-gray-50 text-left text-gray-700">
          <tr>
            <th class="px-3 py-2">Designation</th>
            <th class="px-3 py-2">Kind</th>
            <th class="px-3 py-2">Status</th>
            <th class="px-3 py-2">S.R. / S.G. no.</th>
            <th class="px-3 py-2">From</th>
            <th class="px-3 py-2"><span class="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="p in parcels" :key="p.id" class="border-t border-gray-100 align-top">
            <td class="px-3 py-2 text-gray-900">{{ p.designation }}</td>
            <td class="px-3 py-2">{{ kindLabel(p.kind) }}</td>
            <td class="px-3 py-2">
              <span :class="statusClass(p.status)" class="rounded px-2 py-0.5 text-xs">{{ p.status }}</span>
            </td>
            <td class="px-3 py-2 text-gray-700">
              <div v-if="p.sr_no">S.R. {{ p.sr_no }}</div>
              <div v-if="p.sg_diagram_no">S.G. {{ p.sg_diagram_no }}</div>
              <div v-if="p.general_plan_no">G.P. {{ p.general_plan_no }}</div>
            </td>
            <td class="px-3 py-2 text-gray-600">{{ sourceLabel(p) }}</td>
            <td class="px-3 py-2 whitespace-nowrap text-right">
              <template v-if="p.status === 'lodged'">
                <button class="text-blue-700 underline" @click="approve(p)">Approve</button>
                <button v-if="p.source_kind === 'project'" class="ml-3 text-blue-700 underline" @click="refresh(p)">Refresh</button>
                <button class="ml-3 text-red-700 underline" @click="remove(p)">Remove</button>
              </template>
              <template v-else-if="p.status === 'approved'">
                <button class="text-gray-700 underline" @click="supersede(p)">Superseded...</button>
                <button v-if="p.source_kind !== 'project'" class="ml-3 text-red-700 underline" @click="remove(p)">Remove</button>
              </template>
              <span v-else-if="p.superseded_by?.length" class="text-xs text-gray-500">by {{ p.superseded_by.map(designationOf).join(', ') }}</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import api from '@/services/api'
import CadastralBaseEntry from './CadastralBaseEntry.vue'
import DataSearchImport from './DataSearchImport.vue'
import {
  listBase, addFromProject, updateBaseParcel, refreshBaseParcel, deleteBaseParcel, baseError,
  type BaseParcel, type BaseKind, type BaseStatus, type AddFromProjectResult,
} from '@/services/cadastralBase'

const parcels = ref<BaseParcel[]>([])
const projects = ref<{ id: number; name: string }[]>([])
const projectId = ref<number | null>(null)
const statusFilter = ref<'' | BaseStatus>('')
const loading = ref(false)
const adding = ref(false)
const error = ref('')
const report = ref<AddFromProjectResult | null>(null)

const KIND_LABELS: Record<BaseKind, string> = {
  stand: 'Stand', remainder: 'Remainder', road: 'Road', state_land: 'State Land', servitude: 'Servitude', other: 'Other',
}
const kindLabel = (k: BaseKind) => KIND_LABELS[k] ?? k
const statusClass = (s: BaseStatus) => ({
  lodged: 'bg-amber-100 text-amber-900', approved: 'bg-green-100 text-green-900', superseded: 'bg-gray-200 text-gray-700',
}[s])
function sourceLabel(p: BaseParcel) {
  if (p.source_kind === 'project') return projects.value.find((x) => x.id === p.source_project)?.name ?? (p.source_project ? `Project ${p.source_project}` : 'Project (deleted)')
  return p.source_kind === 'data_search' ? `Data search${p.source_ref ? `: ${p.source_ref}` : ''}` : 'Entered by hand'
}
const designationOf = (id: number) => parcels.value.find((p) => p.id === id)?.designation ?? `#${id}`

async function load() {
  loading.value = true
  error.value = ''
  try {
    parcels.value = await listBase(statusFilter.value ? { status: statusFilter.value } : {})
  } catch (e) {
    error.value = baseError(e, 'Could not load the cadastral base')
  } finally {
    loading.value = false
  }
}

async function loadProjects() {
  try {
    const r = await api.get('/survey-projects')
    projects.value = ((r.data?.projects ?? []) as any[]).map((p) => ({ id: Number(p.id), name: String(p.name ?? `Project ${p.id}`) }))
  } catch {
    projects.value = []
  }
}

async function add() {
  if (!projectId.value) return
  adding.value = true
  error.value = ''
  report.value = null
  try {
    report.value = await addFromProject(projectId.value)
    await load()
  } catch (e) {
    error.value = baseError(e, 'Could not add the project\'s parcels')
  } finally {
    adding.value = false
  }
}

async function act(fn: () => Promise<unknown>, fallback: string) {
  error.value = ''
  try {
    await fn()
    await load()
  } catch (e) {
    error.value = baseError(e, fallback)
  }
}

function approve(p: BaseParcel) {
  const sg = window.prompt(`S.G. diagram number (or General Plan number) approving ${p.designation}:`, p.sg_diagram_no ?? '')
  if (sg == null || !sg.trim()) return
  const isGp = /^g\.?\s*p\b/i.test(sg.trim())
  act(() => updateBaseParcel(p.id, { status: 'approved', ...(isGp ? { general_plan_no: sg.trim() } : { sg_diagram_no: sg.trim() }) }), 'Could not approve the parcel')
}

function supersede(p: BaseParcel) {
  const typed = window.prompt(
    `${p.designation} was subdivided or consolidated by a later survey. Name the parcels that replace it, as they are listed here (comma separated), or leave blank:`,
    '')
  if (typed == null) return
  const names = typed.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)
  const ids = names.map((n) => parcels.value.find((x) => x.designation.toLowerCase() === n || x.stand?.toLowerCase() === n)?.id)
  if (ids.some((i) => i == null)) { error.value = `Not in the base: ${names.filter((_, i) => ids[i] == null).join(', ')}`; return }
  if (!window.confirm(`Mark ${p.designation} superseded? It will no longer be named as an abutting property, and it cannot be undone.`)) return
  act(() => updateBaseParcel(p.id, { status: 'superseded', superseded_by: ids as number[] }), 'Could not mark the parcel superseded')
}

function refresh(p: BaseParcel) {
  act(() => refreshBaseParcel(p.id), 'Could not refresh the parcel')
}

function remove(p: BaseParcel) {
  if (!window.confirm(`Remove ${p.designation} from the base?${p.source_kind === 'project' ? '' : ' It is your typed copy: the record itself is not affected.'}`)) return
  act(() => deleteBaseParcel(p.id), 'Could not remove the parcel')
}

onMounted(() => { loadProjects(); load() })
</script>
