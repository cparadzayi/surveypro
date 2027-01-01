import { beforeEach, expect, it, vi } from 'vitest'
const m = vi.hoisted(() => ({ confirmDialog: vi.fn(), notifyFailure: vi.fn(), notifySuccess: vi.fn(), removeInputDocument: vi.fn() }))
vi.mock('@/composables/useNotifications', () => m)
vi.mock('@/services/documentStorage', () => m)
import { removeInputFile } from '../useRemoveInputFile'

const file = { relDir: 'input', name: 'X_Beacon_Receipt_signed.pdf' } as any
const busy = vi.fn(), refresh = vi.fn(async () => {})
const run = () => removeInputFile('dir', file, 'will no longer be lodged.', busy, refresh)
beforeEach(() => vi.clearAllMocks())

it('does nothing unless the surveyor agrees', async () => {
  m.confirmDialog.mockResolvedValue(false)
  await run()
  expect(m.confirmDialog.mock.calls[0][0].message).toBe('"X_Beacon_Receipt_signed.pdf" will no longer be lodged. It is moved to the project\'s "removed" folder, not deleted.')
  expect(m.removeInputDocument).not.toHaveBeenCalled()
  expect(busy).not.toHaveBeenCalled()
})
it('moves the one file, then lists the folder again', async () => {
  m.confirmDialog.mockResolvedValue(true); m.removeInputDocument.mockResolvedValue({ ok: true })
  await run()
  expect(m.removeInputDocument).toHaveBeenCalledWith('dir', 'input', 'X_Beacon_Receipt_signed.pdf')
  expect(refresh).toHaveBeenCalled()
  expect(busy.mock.calls).toEqual([[true], [false]])
})
it('says so when the file could not be moved', async () => {
  m.confirmDialog.mockResolvedValue(true); m.removeInputDocument.mockResolvedValue({ ok: false, error: 'locked' })
  await run()
  expect(m.notifyFailure).toHaveBeenCalled()
  expect(m.notifySuccess).not.toHaveBeenCalled()
  expect(busy).toHaveBeenLastCalledWith(false)
})
