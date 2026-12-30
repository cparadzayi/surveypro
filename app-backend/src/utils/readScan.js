/**
 * The words on a scanned paper (a permit), read by Windows' own text recognition through `scripts/readScan.ps1`.
 * Nothing is installed and the scan never leaves this computer. Only a Windows server can do it: elsewhere it
 * refuses with 501 and the surveyor types the details.
 *
 * The scan is read at two sizes. Each reading makes its own mistakes, so what both say is worth more than either.
 */
import { execFile } from 'child_process'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { SupersedeError, inputFolder } from './supersedeFile.js'

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../scripts/readScan.ps1')
export const READ_WIDTHS = [1700, 2600]

const powershell = (file, width) => new Promise((resolve, reject) => {
  execFile('powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT, '-Path', file, '-Width', String(width)],
    { timeout: 120_000, maxBuffer: 32 * 1024 * 1024, windowsHide: true },
    (error, stdout, stderr) => (error ? reject(new Error(String(stderr || error.message).trim().split('\n')[0])) : resolve(stdout)))
})

/** Pages of lines, `{ t, x, y, h, r }`, one entry of `readings` per size. The file must be in the project's input/. */
export async function readInputScan(absWorkingDir, relDir, name, { run = powershell, platform = process.platform } = {}) {
  const file = path.join(inputFolder(absWorkingDir, relDir, name), name)
  if (!/\.(pdf|jpe?g|png)$/i.test(name)) throw new SupersedeError(400, 'Only a PDF, JPG or PNG can be read')
  if (!fs.existsSync(file)) throw new SupersedeError(404, 'File not found')
  if (platform !== 'win32') throw new SupersedeError(501, 'Reading a scan needs the app to run on Windows')
  const outputs = await Promise.all(READ_WIDTHS.map((w) => run(file, w)))
  return { readings: outputs.map((o) => JSON.parse(o).pages) }
}
