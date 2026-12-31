<!-- The permit/instruction, layout, searches and checklist, filed in the project's input folder. Its events stay here: the form round it marks itself unsaved on any change. -->
<template>
  <div class="space-y-3" @input.stop @change.stop>
    <p class="text-sm text-gray-600">
      Upload a scan or a clear photo (PDF, JPG or PNG). It is saved in the project's <code>input</code> folder, listed on
      the cover letter and put into the Complete Survey Record. A newer PDF takes the place of the one before it; photos are
      kept together as pages, and every search is kept.
    </p>
    <p v-if="!workingDirectory.trim()" class="text-sm text-amber-700">Set the working directory above first.</p>
    <div
      v-for="p in SURVEY_PAPERS" :key="p.kind" :data-testid="`survey-paper-${p.kind}`"
      class="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-gray-200 p-3"
    >
      <div class="min-w-0 flex-1">
        <div class="text-sm font-medium text-gray-700">{{ p.label }}</div>
        <ul v-if="held[p.kind].length" class="break-all text-sm text-green-700">
          <li v-for="f in held[p.kind]" :key="f.relDir + f.name">
            ✓ {{ f.name }}
            <button type="button" :disabled="busy" class="ml-1 text-red-700 underline disabled:opacity-50" @click="remove(f)">Remove<span class="sr-only"> {{ f.name }}</span></button>
          </li>
        </ul>
        <div v-else class="text-sm text-gray-500">{{ p.kind === 'layout' && withLayout ? 'Will come with the permit' : 'Not uploaded yet' }}</div>
        <label v-if="p.kind === 'permit'" class="mt-1 flex items-center gap-2 text-sm text-gray-700">
          <input v-model="withLayout" type="checkbox" /> The file I am uploading includes the layout
        </label>
      </div>
      <button
        type="button" :disabled="busy || !workingDirectory.trim()"
        class="rounded-md border border-blue-200 bg-blue-50 px-4 py-2 text-sm font-medium text-blue-700 hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-50"
        @click="pick(p.kind)"
      >{{ held[p.kind].length ? 'Upload another' : 'Upload' }}<span class="sr-only"> {{ p.label }}</span></button>
    </div>
    <input ref="fileInput" type="file" class="hidden" accept=".pdf,.jpg,.jpeg,.png" aria-label="Permit, layout, searches or checklist" @change="upload" />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { confirmDialog, notifyFailure, notifySuccess, notifyWarning } from '@/composables/useNotifications'
import { getOutputManifest, removeInputDocument, saveScan } from '@/services/documentStorage'
import { scanExtension } from '@/utils/beaconReceipt'
import type { ManifestFile } from '@/utils/lodgementDocuments'
import { issuedSrNumber } from '@/utils/srNumber'
import { SURVEY_PAPERS, surveyPaperFileName, surveyPapersHeld, type SurveyPaper } from '@/utils/surveyPapers'

const props = defineProps<{ workingDirectory: string; projectName: string; srNumber?: string | null }>()

const emit = defineEmits<{ permitUploaded: [] }>()

const files = ref<ManifestFile[]>([])
const held = computed(() => surveyPapersHeld(files.value))
const busy = ref(false)
const fileInput = ref<HTMLInputElement | null>(null)
const withLayout = ref(false)
let picking: SurveyPaper = 'permit'

async function refresh() {
  const dir = props.workingDirectory.trim()
  const found = dir ? (await getOutputManifest(dir)).files : []
  if (dir === props.workingDirectory.trim()) files.value = found
}
// The directory may be typed a letter at a time.
let timer: ReturnType<typeof setTimeout> | undefined
watch(() => props.workingDirectory, () => {
  files.value = []
  withLayout.value = false
  clearTimeout(timer)
  timer = setTimeout(refresh, 400)
}, { immediate: true })
onBeforeUnmount(() => clearTimeout(timer))

function pick(kind: SurveyPaper) {
  picking = kind
  fileInput.value?.click()
}

async function remove(f: ManifestFile) {
  const dir = props.workingDirectory.trim()
  const both = held.value.permit.includes(f) && held.value.layout.includes(f)
  if (!await confirmDialog({
    title: 'Remove this file?',
    message: `"${f.name}"${both ? ' counts as both the permit and the layout. It' : ''} will no longer be listed with the survey's papers. It is moved to the project's "removed" folder, not deleted.`,
    confirmLabel: 'Remove', tone: 'danger',
  })) return
  busy.value = true
  try {
    const done = await removeInputDocument(dir, f.relDir, f.name)
    if (!done.ok) throw new Error(done.error)
    notifySuccess(`${f.name} is now in the project's "removed" folder.`, { title: 'File removed' })
  } catch (e) {
    notifyFailure('The file was not removed', e)
  } finally {
    await refresh()
    busy.value = false
  }
}

async function upload(event: Event) {
  const el = event.target as HTMLInputElement
  const file = el.files?.[0]
  el.value = '' // the same file can be chosen again
  if (!file) return
  const kind = picking
  busy.value = true
  try {
    const ext = scanExtension(new Uint8Array(await file.slice(0, 8).arrayBuffer()))
    if (!ext) { notifyWarning('Choose a PDF, JPG or PNG.', { title: 'Not uploaded' }); return }
    const name = surveyPaperFileName(kind, issuedSrNumber(props.srNumber), props.projectName, ext, withLayout.value)
    const path = await saveScan(props.workingDirectory.trim(), 'survey-paper', name, file)
    notifySuccess(`Saved: ${path}`, { title: `${SURVEY_PAPERS.find((p) => p.kind === kind)!.label} uploaded` })
    if (kind === 'permit') withLayout.value = false // said of that file only
    await refresh()
    if (kind === 'permit') emit('permitUploaded')
  } catch (e) {
    notifyFailure('The file was not uploaded', e)
  } finally { busy.value = false }
}
</script>
