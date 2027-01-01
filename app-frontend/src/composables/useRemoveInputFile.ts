import { confirmDialog, notifyFailure, notifySuccess } from '@/composables/useNotifications'
import { removeInputDocument } from '@/services/documentStorage'
import type { ManifestFile } from '@/utils/lodgementDocuments'

/**
 * Ask, then move an uploaded paper from the project's input folder to its `removed` folder (never deleted).
 * `effect` follows the file's name in the question. `busy` is called with true once the surveyor has agreed.
 */
export async function removeInputFile(workingDirectory: string, f: ManifestFile, effect: string, busy: (on: boolean) => void, refresh: () => Promise<unknown>) {
  if (!await confirmDialog({
    title: 'Remove this file?',
    message: `"${f.name}" ${effect} It is moved to the project's "removed" folder, not deleted.`,
    confirmLabel: 'Remove', tone: 'danger',
  })) return
  busy(true)
  try {
    const done = await removeInputDocument(workingDirectory, f.relDir, f.name)
    if (!done.ok) throw new Error(done.error)
    notifySuccess(`${f.name} is now in the project's "removed" folder.`, { title: 'File removed' })
  } catch (e) {
    notifyFailure('The file was not removed', e)
  } finally {
    await refresh()
    busy(false)
  }
}
