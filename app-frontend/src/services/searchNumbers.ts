import api from './api'
import { getOutputManifest } from './documentStorage'
import { filesForDocument, type ManifestFile } from '@/utils/lodgementDocuments'
import type { ScanReadings } from '@/utils/permitExtract'
import { readSearch, type SearchReading } from '@/utils/searchExtract'

export interface SearchFile { relDir: string; name: string; reading: SearchReading }

// A scan reads the same every time, so one already read this session is not read again (a changed file is another key).
const alreadyRead = new Map<string, Promise<{ readings: ScanReadings; widths: number[][] }>>()

function readScan(workingDirectory: string, f: ManifestFile) {
  const key = [workingDirectory, f.relDir, f.name, f.mtimeMs].join('|')
  let reading = alreadyRead.get(key)
  if (!reading) {
    reading = api.post('/documents/read-scan', { workingDirectory, relDir: f.relDir, name: f.name }, { timeout: 150_000 }).then((r) => r.data)
    alreadyRead.set(key, reading!)
    reading!.catch(() => alreadyRead.delete(key))
  }
  return reading!
}

/** Read the project's searches for this land's numbers, one file at a time. `unread` names any that could not be read. */
export async function readSearches(workingDirectory: string, land: string): Promise<{ files: SearchFile[]; unread: string[] }> {
  const { files } = await getOutputManifest(workingDirectory)
  const out = { files: [] as SearchFile[], unread: [] as string[] }
  for (const f of filesForDocument('Searches', files as ManifestFile[]).filter((x) => /\.(pdf|jpe?g|png)$/i.test(x.name))) {
    try {
      const { readings, widths } = await readScan(workingDirectory, f)
      out.files.push({ relDir: f.relDir ?? '', name: f.name, reading: readSearch(readings, widths, land) })
    } catch (e) {
      console.warn('[SearchNumbers]', f.name, e)
      out.unread.push(f.name)
    }
  }
  return out
}

/** A page of one of the project's papers, as an address an <img> can show. The caller revokes it. */
export async function paperPageUrl(projectId: number, relDir: string, name: string, page: number): Promise<string> {
  const { data } = await api.get('/documents/paper-page', { params: { projectId, relDir, name, page }, responseType: 'blob', timeout: 60_000 })
  return URL.createObjectURL(data)
}
