/** Reads the files a Complete Survey Record takes in (utils/recordEnclosures.ts chooses them) and makes a PDF of each. */
import { PDFDocument, PageSizes } from 'pdf-lib'
import api from './api'
import { getOutputManifest } from './documentStorage'
import { chooseEnclosures, type Enclosure } from '@/utils/recordEnclosures'
import type { ManifestFile } from '@/utils/planFileClassifier'
import type { RecordComposition } from '@/utils/recordComposition'

async function readPaper(projectId: number, file: ManifestFile): Promise<Uint8Array> {
  const { data } = await api.get('/documents/paper', { params: { projectId, relDir: file.relDir, name: file.name }, responseType: 'arraybuffer' })
  return new Uint8Array(data)
}

/** A photo as a JPEG the right way up (a phone notes the turn instead of making it) and no finer than 300 dpi on A4. */
async function uprightJpeg(bytes: Uint8Array): Promise<Uint8Array> {
  const image = await createImageBitmap(new Blob([bytes as any]), { imageOrientation: 'from-image' })
  const scale = Math.min(1, 3508 / Math.max(image.width, image.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(image.width * scale)
  canvas.height = Math.round(image.height * scale)
  const g = canvas.getContext('2d')!
  g.fillStyle = '#fff'
  g.fillRect(0, 0, canvas.width, canvas.height)
  g.drawImage(image, 0, 0, canvas.width, canvas.height)
  image.close()
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.88))
  if (!blob) throw new Error('the picture could not be read')
  return new Uint8Array(await blob.arrayBuffer())
}

async function pictureAsPdf(bytes: Uint8Array): Promise<PDFDocument> {
  const doc = await PDFDocument.create()
  const image = await doc.embedJpg(await uprightJpeg(bytes))
  const [w, h] = image.width > image.height ? [PageSizes.A4[1], PageSizes.A4[0]] : PageSizes.A4
  const fit = Math.min((w - 40) / image.width, (h - 40) / image.height)
  doc.addPage([w, h]).drawImage(image, { x: (w - image.width * fit) / 2, y: (h - image.height * fit) / 2, width: image.width * fit, height: image.height * fit })
  return doc
}

const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i])

export interface CollectedEnclosures { enclosures: Enclosure[]; replaced: string[]; problems: string[] }

/** A file that cannot be read is named in `problems` and left out, so the letter does not say it is enclosed. */
export async function collectEnclosures(input: {
  projectId: number; workingDirectory?: string; composition?: RecordComposition | null; drawn: Iterable<string>; changedAt?: number
}): Promise<CollectedEnclosures> {
  if (!input.workingDirectory || !input.projectId) return { enclosures: [], replaced: [], problems: [] }
  const { files } = await getOutputManifest(input.workingDirectory)
  const { choices, replaced, problems } = chooseEnclosures(files, input.composition, input.drawn, input.changedAt)
  const enclosures: Enclosure[] = []
  // The app's own form, waiting for the client's signature: filed again as the signed copy, it is not one.
  let blankForms: Uint8Array[] | null = null
  for (const { label, file } of choices) {
    try {
      const bytes = await readPaper(input.projectId, file)
      if (label === 'Beacon receipt') {
        blankForms ??= await Promise.all(files.filter((f) => /beacon_receipt_for_signature.*\.pdf$/i.test(f.name)).map((f) => readPaper(input.projectId, f)))
        if (blankForms.some((form) => same(form, bytes))) {
          problems.push(`${file.name} is the unsigned form, not a signed copy. Upload the scan the client signed.`)
          continue
        }
      }
      // Opened here, not while the record is put together, so a damaged or locked file is known before the letter is written.
      const doc = /\.pdf$/i.test(file.name) ? await PDFDocument.load(bytes) : await pictureAsPdf(bytes)
      const blob = /\.pdf$/i.test(file.name) ? new Blob([bytes as any]) : new Blob([await doc.save() as any])
      enclosures.push({ label, name: file.name, pages: doc.getPageCount(), blob })
    } catch (e: any) {
      console.error('[RecordEnclosures]', file.name, e)
      const why = /encrypted/i.test(String(e?.message)) ? 'it is locked with a password or against copying: print it to a new PDF' : 'it could not be opened'
      problems.push(`${file.name} was left out: ${why}.`)
    }
  }
  return { enclosures, replaced, problems }
}

/** For the question asked before the record is made. */
export const enclosureWarnings = (problems: string[]): string[] =>
  (problems.length ? [`The record's saved papers need attention:\n${problems.map((p) => `  • ${p}`).join('\n')}`] : [])
