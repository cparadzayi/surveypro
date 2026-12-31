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
import { SupersedeError, inputFolder, projectPaper } from './supersedeFile.js'

const SCRIPTS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../scripts')
export const READ_WIDTHS = [1700, 2600]

const runScript = (script, args) => new Promise((resolve, reject) => {
  execFile('powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(SCRIPTS, script), ...args],
    { timeout: 120_000, maxBuffer: 32 * 1024 * 1024, windowsHide: true },
    (error, stdout, stderr) => (error ? reject(new Error(String(stderr || error.message).trim().split('\n')[0])) : resolve(stdout)))
})

const powershell = (file, width) => runScript('readScan.ps1', ['-Path', file, '-Width', String(width)])
const drawPage = (file, page) => runScript('scanPage.ps1', ['-Path', file, '-Page', String(page)])

/** Pages of lines, `{ t, x, y, h, r }`, one entry of `readings` per size; `widths` has each page's width in pixels likewise. The file must be in the project's input/. */
export async function readInputScan(absWorkingDir, relDir, name, { run = powershell, platform = process.platform } = {}) {
  const file = path.join(inputFolder(absWorkingDir, relDir, name), name)
  if (!/\.(pdf|jpe?g|png)$/i.test(name)) throw new SupersedeError(400, 'Only a PDF, JPG or PNG can be read')
  if (!fs.existsSync(file)) throw new SupersedeError(404, 'File not found')
  if (platform !== 'win32') throw new SupersedeError(501, 'Reading a scan needs the app to run on Windows')
  const outputs = await Promise.all(READ_WIDTHS.map((w) => run(file, w)))
  const read = outputs.map((o) => JSON.parse(o))
  return { readings: read.map((r) => r.pages), widths: read.map((r) => r.widths) }
}

/** A page of one of the project's papers as a picture, for the surveyor to read what the app cannot. A photo is its own. */
export async function paperPage(absWorkingDir, relDir, name, page, { run = drawPage, platform = process.platform } = {}) {
  const file = projectPaper(absWorkingDir, relDir, name)
  if (!/\.pdf$/i.test(name)) return { type: /\.png$/i.test(name) ? 'image/png' : 'image/jpeg', bytes: await fs.promises.readFile(file) }
  const n = Number(page)
  if (!Number.isInteger(n) || n < 1) throw new SupersedeError(400, 'A page number is required')
  if (platform !== 'win32') throw new SupersedeError(501, 'Showing a page needs the app to run on Windows')
  return { type: 'image/jpeg', bytes: Buffer.from(await run(file, n), 'base64') }
}
