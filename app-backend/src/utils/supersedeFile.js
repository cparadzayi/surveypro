/**
 * Move a generated product that has been replaced into a `superseded` folder beside it.
 *
 * When a diagram is redrawn after a re-import its file name can change (the scale is in the name), so the new
 * file does not overwrite the old one. Leaving the old one where it was would put an out-of-date diagram beside
 * the current one in output/diagrams, which is how stale figures reach a lodgement. Nothing is deleted: the old
 * file is moved, and a name already taken in `superseded` gets the time of the move added.
 */
import fs from 'fs'
import path from 'path'

export class SupersedeError extends Error {
  constructor(status, message) { super(message); this.status = status }
}

/**
 * @param {string} absWorkingDir the project's working directory, absolute
 * @param {string} relDir        the file's folder relative to it, e.g. "output/diagrams" (must be under output/)
 * @param {string} name          the file name (no path separators)
 * @returns {string} the absolute path the file was moved to
 */
export function supersedeOutputFile(absWorkingDir, relDir, name, now = new Date()) {
  const dir = folderUnder(absWorkingDir, 'output', relDir, name, 'Only files under output/ can be superseded')
  if (path.basename(dir) === 'superseded') throw new SupersedeError(400, 'The file is already superseded')
  return moveInto(dir, name, path.join(dir, 'superseded'), now)
}

/**
 * Take a paper the surveyor uploaded (a permit, a layout) out of the project's input/ folder, into `removed` beside
 * input/ and output/: the lodgement letter looks in those two, subfolders included, so a file kept under input/
 * would still be listed as enclosed. Nothing is deleted. Same arguments and result as `supersedeOutputFile`.
 */
export function removeInputFile(absWorkingDir, relDir, name, now = new Date()) {
  const dir = inputFolder(absWorkingDir, relDir, name)
  return moveInto(dir, name, path.resolve(absWorkingDir, 'removed'), now)
}

/** The absolute folder of a file under the project's input/; refused anywhere else. */
export function inputFolder(absWorkingDir, relDir, name) {
  return folderUnder(absWorkingDir, 'input', relDir, name, 'Only files under input/ can be used')
}

/** The absolute path of a project's paper (PDF or picture) under its input/ or output/, for the record to enclose. */
export function projectPaper(absWorkingDir, relDir, name) {
  const root = String(relDir ?? '').split(/[\\/]/)[0] === 'output' ? 'output' : 'input'
  const file = path.join(folderUnder(absWorkingDir, root, relDir, name, 'Only files under input/ or output/ can be used'), name)
  if (!/\.(pdf|jpe?g|png)$/i.test(name)) throw new SupersedeError(400, 'Only a PDF, JPG or PNG can be enclosed')
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) throw new SupersedeError(404, 'File not found')
  return file
}

function folderUnder(absWorkingDir, rootName, relDir, name, refusal) {
  if (typeof relDir !== 'string' || typeof name !== 'string' || !name || /[\\/]/.test(name) || name === '..' || name === '.') {
    throw new SupersedeError(400, 'A folder and a plain file name are required')
  }
  const root = path.resolve(absWorkingDir, rootName)
  const dir = path.resolve(absWorkingDir, relDir)
  if (dir !== root && !dir.startsWith(root + path.sep)) throw new SupersedeError(400, refusal)
  return dir
}

function moveInto(dir, name, destDir, now) {
  const src = path.join(dir, name)
  if (!fs.existsSync(src)) throw new SupersedeError(404, 'File not found')
  if (!fs.statSync(src).isFile()) throw new SupersedeError(400, 'Not a file')

  fs.mkdirSync(destDir, { recursive: true })
  let dest = path.join(destDir, name)
  if (fs.existsSync(dest)) {
    const ext = path.extname(name)
    const stamp = now.toISOString().replace(/[:.]/g, '-')
    dest = path.join(destDir, `${name.slice(0, name.length - ext.length)}_${stamp}${ext}`)
  }
  fs.renameSync(src, dest)
  return dest
}
