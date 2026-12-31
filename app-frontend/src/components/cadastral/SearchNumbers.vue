<!-- What the project's data search says about the diagram and deed numbers. Printed numbers are read; an old diagram's
     handwritten ones are shown enlarged for the surveyor to type. Saves nothing: `use` hands a number to the form round it. -->
<template>
  <div class="text-sm" data-testid="search-numbers">
    <p v-if="reading" class="note" role="status">Reading the searches for the diagram and deed numbers. This can take a minute; you can carry on meanwhile.</p>
    <template v-else>
      <p v-if="failed" class="note" role="status">{{ failed }}</p>
      <p v-if="unread.length" class="note" role="status">Could not be read: {{ unread.join(', ') }}.</p>
      <div v-if="deed" class="note" role="status">
        The title deed on page {{ deed.page }} of {{ deed.file }} gives <strong>{{ deed.value }}</strong> as the diagram deed, the one the parent diagram is annexed to.
        <template v-if="same(deed.value, deedNo)">That is the number entered. Check it against the deed.</template>
        <template v-else>
          {{ deedNo ? `Yours is ${deedNo}.` : '' }}
          <button type="button" class="link" @click="emit('use', deed!.value)">Use {{ deed.value }}</button>
        </template>
      </div>
      <details v-for="(d, i) in diagrams" :key="d.file + d.page" class="note" :open="i === 0" @toggle="(e) => (e.target as HTMLDetailsElement).open && show(d)">
        <summary>Diagram on page {{ d.page }} of {{ d.file }}</summary>
        <p class="my-2">Numbers on an old diagram are written by hand, so the app does not read them. Check that this is your land's own diagram, then type them in.</p>
        <p v-if="d.failed" class="text-red-800">The page could not be shown. Open the search in the project's folder.</p>
        <p v-else-if="!d.url">Loading the page…</p>
        <template v-else>
          <figure v-for="part in partsOf(d)" :key="part.caption" class="mb-3">
            <figcaption class="mb-1 font-medium">{{ part.caption }}</figcaption>
            <div class="crop" :style="{ aspectRatio: `${part.box.w} / ${part.box.h}`, maxWidth: `${part.box.w * 60}rem` }">
              <img :src="d.url" alt="" :style="{ width: `${100 / part.box.w}%`, left: `${(-100 * part.box.x) / part.box.w}%`, top: `${(-100 * part.box.y) / part.box.h}%` }" />
            </div>
          </figure>
          <a :href="d.url" target="_blank" rel="noopener" class="link">See the whole page</a>
        </template>
      </details>
      <p v-if="nothing" class="note" role="status">The searches were read, but no title deed or diagram of this land was recognised in them.</p>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { paperPageUrl, readSearches } from '@/services/searchNumbers'
import type { DiagramPage } from '@/utils/searchExtract'

// Mounted anew for each project (:key).
const props = defineProps<{ projectId: number; workingDirectory: string; land: string; deedNo?: string }>()
const emit = defineEmits<{ use: [deed: string]; area: [area: string] }>()

type Shown = DiagramPage & { file: string; relDir: string; url: string; failed: boolean }
const reading = ref(false)
const failed = ref('')
const unread = ref<string[]>([])
const read = ref(0)
const deed = ref<{ value: string; page: number; file: string } | null>(null)
const diagrams = ref<Shown[]>([])
const nothing = computed(() => read.value > 0 && !deed.value && !diagrams.value.length)
let gone = false

const same = (a: string, b?: string) => a.replace(/^0+/, '') === String(b ?? '').trim().replace(/^0+/, '')
const partsOf = (d: Shown) => [
  { caption: 'S.G. No.: the Immediate Parent Diagram number', box: d.parts.number },
  ...(d.parts.land ? [{ caption: 'The land on this diagram', box: d.parts.land }] : []),
  { caption: '"This diagram is annexed to Deed of": the parent diagram\'s deed. On the right, the Original Title numbers', box: d.parts.panel },
]

async function show(d: Shown) {
  if (d.url || d.failed) return
  try {
    const url = await paperPageUrl(props.projectId, d.relDir, d.file, d.page)
    if (gone) URL.revokeObjectURL(url)
    else d.url = url
  } catch (e) {
    console.warn('[SearchNumbers] page:', e)
    d.failed = true
  }
}

onMounted(async () => {
  if (!props.workingDirectory.trim()) return
  reading.value = true
  try {
    const got = await readSearches(props.workingDirectory.trim(), props.land)
    if (gone) return
    unread.value = got.unread
    read.value = got.files.length
    const from = got.files.find((f) => f.reading.deed)
    if (from) deed.value = { ...from.reading.deed!, file: from.name }
    diagrams.value = got.files.flatMap((f) => f.reading.diagrams.map((d) => reactive({ ...d, file: f.name, relDir: f.relDir, url: '', failed: false })))
    if (from?.reading.area) emit('area', from.reading.area)
    // An empty box is filled in; one with a number in it is the surveyor's to change.
    if (deed.value && !props.deedNo?.trim()) emit('use', deed.value.value)
    if (diagrams.value[0]) void show(diagrams.value[0])
  } catch (e: any) {
    console.warn('[SearchNumbers]', e)
    failed.value = 'The searches could not be looked for in the project\'s folder.'
  } finally { reading.value = false }
})
onBeforeUnmount(() => {
  gone = true
  for (const d of diagrams.value) if (d.url) URL.revokeObjectURL(d.url)
})
</script>

<style scoped>
.note { margin-top: 0.5rem; padding: 0.5rem 0.75rem; border-radius: 0.375rem; background: #eff6ff; color: #1e3a8a; }
summary { cursor: pointer; font-weight: 500; }
.crop { position: relative; overflow: hidden; width: 100%; border: 1px solid #d1d5db; border-radius: 0.25rem; background: #fff; }
.crop img { position: absolute; max-width: none; height: auto; }
.link { color: #1d4ed8; text-decoration: underline; }
</style>
