import fs from 'fs'
import path from 'path'
import { exec } from 'child_process'
import { promisify } from 'util'
import { classifyFsWriteError } from '../utils/fsWriteErrors.js'
import { writeFileWithRetry } from '../utils/fsWriteRetry.js'
import { collectOutputManifest, attachPageCounts } from '../utils/outputManifest.js'
import { projectPaper, removeInputFile, supersedeOutputFile, SupersedeError } from '../utils/supersedeFile.js'
import { authenticateWithSchema, requireSchema } from '../utils/schemaAuth.js'
import { paperPage, readInputScan } from '../utils/readScan.js'
import { resolveWorkingDirectory } from '../utils/workingDirectory.js'

const execAsync = promisify(exec)

export default async function documentRoutes(fastify, options) {
  // Every route in this plugin writes to, lists, or opens files on the server
  // filesystem, and /documents/save-pdf shells out to LibreOffice. All of that
  // was reachable without a token, so an anonymous request could write an
  // arbitrary executable anywhere the service account could reach and then have
  // it run. Requiring a valid JWT is the minimum bar; per-project ownership of
  // workingDirectory is a separate gap (still open -- see the route handlers).
  const auth = { preHandler: [fastify.authenticate] }

  // Move a file aside with `move` (see supersedeFile.js), for the two routes that do.
  const setAside = (move, tag) => async (request, reply) => {
    const { workingDirectory, relDir, name } = request.body ?? {}
    if (!workingDirectory) return reply.code(400).send({ ok: false, error: 'Working directory required' })
    try {
      const movedTo = move(resolveWorkingDirectory(workingDirectory), relDir, name)
      fastify.log.info(`[${tag}] ${relDir}/${name} -> ${movedTo}`)
      return { ok: true, movedTo }
    } catch (error) {
      if (error instanceof SupersedeError) return reply.code(error.status).send({ ok: false, error: error.message })
      fastify.log.error(error)
      const classified = classifyFsWriteError(error, name)
      return reply.code(classified.status).send({ ok: false, error: classified.message, code: classified.code })
    }
  }

  // Save document to project folder
  fastify.post('/documents/save', auth, async (request, reply) => {
    // Declared out here (not inside try) so the catch block can name the file
    // when classifying a write error (e.g. a locked target file).
    let fileBuffer = null
    let fileName = null
    let filePath = null
    let overwrite = false
    try {
      // Process multipart form data
      const parts = request.parts()

      for await (const part of parts) {
        if (part.type === 'file') {
          // This is the file
          fileName = part.filename
          const chunks = []
          for await (const chunk of part.file) {
            chunks.push(chunk)
          }
          fileBuffer = Buffer.concat(chunks)
          fastify.log.info(`[SAVE] File received: ${fileName} (${fileBuffer.length} bytes)`)
        } else {
          // This is a field
          if (part.fieldname === 'filePath') {
            filePath = part.value
            fastify.log.info(`[SAVE] File path: ${filePath}`)
          } else if (part.fieldname === 'overwrite') {
            overwrite = part.value === 'true'
          }
        }
      }
      
      if (!fileBuffer) {
        fastify.log.error('[SAVE] No file provided in request')
        return reply.code(400).send({ ok: false, error: 'No file provided' })
      }
      
      if (!filePath) {
        fastify.log.error('[SAVE] No file path provided')
        return reply.code(400).send({ ok: false, error: 'No file path provided' })
      }

      // Resolve to absolute path
      const absolutePath = resolveWorkingDirectory(filePath)
      fastify.log.info(`[SAVE] Saving document to: ${absolutePath}`)

      // Ensure directory exists
      const dir = path.dirname(absolutePath)
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true })
        fastify.log.info(`[SAVE] Created directory: ${dir}`)
      }

      // Overwrite gate: never silently clobber an existing product. The caller
      // must opt in with overwrite=true (driven by a user prompt).
      if (!overwrite && fs.existsSync(absolutePath)) {
        fastify.log.info(`[SAVE] Exists, overwrite not set: ${absolutePath}`)
        return reply.code(409).send({
          ok: false, code: 'EXISTS', error: 'File already exists', filePath: absolutePath,
        })
      }

      // Write file, tolerating transient Windows locks (antivirus/indexer) that
      // briefly hold a handle right after a nearby write. A genuine viewer lock
      // persists past the retries and is rethrown → classified as FILE_LOCKED.
      await writeFileWithRetry(() => fs.writeFileSync(absolutePath, fileBuffer), {
        onRetry: (code, attempt) =>
          fastify.log.warn(`[SAVE] transient write lock (${code}) on ${absolutePath}, retry ${attempt}`),
      })

      fastify.log.info(`[SAVE] ✅ Document saved: ${absolutePath} (${fileBuffer.length} bytes)`)

      return {
        ok: true,
        filePath: absolutePath,
        size: fileBuffer.length
      }
    } catch (error) {
      fastify.log.error('[SAVE] Error:', error)
      fastify.log.error('[SAVE] Error details:', {
        message: error.message,
        stack: error.stack,
        code: error.code
      })
      // A locked target file (e.g. the doc is open in a PDF viewer) becomes a
      // clear, actionable 409 instead of a cryptic 500 EBUSY.
      const classified = classifyFsWriteError(error, fileName)
      return reply.code(classified.status).send({
        ok: false,
        error: 'Failed to save document',
        message: classified.message,
        code: classified.code
      })
    }
  })

  // List documents in project folder
  fastify.get('/documents/list', auth, async (request, reply) => {
    try {
      const { workingDirectory } = request.query
      
      if (!workingDirectory) {
        return reply.code(400).send({ ok: false, error: 'Working directory required' })
      }

      const absolutePath = resolveWorkingDirectory(workingDirectory)
      
      if (!fs.existsSync(absolutePath)) {
        return { ok: true, documents: [] }
      }

      const documents = []
      
      // Scan output folder
      const outputDir = path.join(absolutePath, 'output')
      if (fs.existsSync(outputDir)) {
        const scanFolder = (folder, type) => {
          if (!fs.existsSync(folder)) return
          
          const files = fs.readdirSync(folder)
          files.forEach(file => {
            if (file.endsWith('.pdf')) {
              const filePath = path.join(folder, file)
              const stats = fs.statSync(filePath)
              documents.push({
                name: file,
                path: filePath,
                type,
                size: stats.size,
                modified: stats.mtime
              })
            }
          })
        }

        scanFolder(path.join(outputDir, 'field-book'), 'field-book')
        scanFolder(path.join(outputDir, 'calculations'), 'calculations')
        scanFolder(path.join(outputDir, 'coordinate-list'), 'coordinate-list')
        scanFolder(path.join(outputDir, 'complete-reports'), 'complete-reports')
        scanFolder(path.join(outputDir, 'reports'), 'reports')
        scanFolder(path.join(outputDir, 'certificates'), 'certificates')
        scanFolder(path.join(outputDir, 'calibration'), 'calibration')
      }

      return { ok: true, documents }
    } catch (error) {
      fastify.log.error(error)
      return reply.code(500).send({ ok: false, error: 'Failed to list documents' })
    }
  })

  // Recursive manifest of every file under output/ and input/ (all extensions).
  // Used by the comprehensive-record letter to tick enclosed documents that exist.
  fastify.get('/documents/output-manifest', auth, async (request, reply) => {
    try {
      const { workingDirectory } = request.query
      if (!workingDirectory) {
        return reply.code(400).send({ ok: false, error: 'Working directory required' })
      }
      const absolutePath = resolveWorkingDirectory(workingDirectory)
      const files = await attachPageCounts(absolutePath, collectOutputManifest(absolutePath))
      return { ok: true, files }
    } catch (error) {
      fastify.log.error(error)
      return reply.code(500).send({ ok: false, error: 'Failed to build output manifest' })
    }
  })

  // Save PDF from base64 string (for merged PDFs)
  fastify.post('/documents/save-pdf', auth, async (request, reply) => {
    try {
      const { pdfBase64, filePath } = request.body
      
      if (!pdfBase64) {
        fastify.log.error('[SAVE-PDF] No PDF data provided')
        return reply.code(400).send({ 
          success: false, 
          message: 'No PDF data provided' 
        })
      }
      
      if (!filePath) {
        fastify.log.error('[SAVE-PDF] No file path provided')
        return reply.code(400).send({ 
          success: false, 
          message: 'No file path provided' 
        })
      }

      // Decode base64 to buffer
      const pdfBuffer = Buffer.from(pdfBase64, 'base64')
      fastify.log.info(`[SAVE-PDF] Decoded PDF: ${pdfBuffer.length} bytes`)

      // Resolve to absolute path
      const absolutePath = resolveWorkingDirectory(filePath)
      fastify.log.info(`[SAVE-PDF] Target path: ${absolutePath}`)

      // Ensure directory exists
      const dir = path.dirname(absolutePath)
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true })
        fastify.log.info(`[SAVE-PDF] Created directory: ${dir}`)
      }

      // Write PDF file
      fs.writeFileSync(absolutePath, pdfBuffer)
      
      fastify.log.info(`[SAVE-PDF] ✅ PDF saved: ${absolutePath} (${pdfBuffer.length} bytes)`)

      return {
        success: true,
        filePath: absolutePath,
        size: pdfBuffer.length
      }
    } catch (error) {
      fastify.log.error('[SAVE-PDF] Error:', error)
      const classified = classifyFsWriteError(error)
      return reply.code(classified.status).send({
        success: false,
        message: classified.message,
        code: classified.code
      })
    }
  })

  // Save ZIP archive from base64 string (for batch export)
  fastify.post('/documents/save-zip', auth, async (request, reply) => {
    try {
      const { zipBase64, filePath } = request.body
      
      if (!zipBase64) {
        fastify.log.error('[SAVE-ZIP] No ZIP data provided')
        return reply.code(400).send({ 
          success: false, 
          message: 'No ZIP data provided' 
        })
      }
      
      if (!filePath) {
        fastify.log.error('[SAVE-ZIP] No file path provided')
        return reply.code(400).send({ 
          success: false, 
          message: 'No file path provided' 
        })
      }

      // Decode base64 to buffer
      const zipBuffer = Buffer.from(zipBase64, 'base64')
      fastify.log.info(`[SAVE-ZIP] Decoded ZIP: ${zipBuffer.length} bytes`)

      // Resolve to absolute path
      const absolutePath = resolveWorkingDirectory(filePath)
      fastify.log.info(`[SAVE-ZIP] Target path: ${absolutePath}`)

      // Ensure directory exists
      const dir = path.dirname(absolutePath)
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true })
        fastify.log.info(`[SAVE-ZIP] Created directory: ${dir}`)
      }

      // Write ZIP file
      fs.writeFileSync(absolutePath, zipBuffer)
      
      fastify.log.info(`[SAVE-ZIP] ✅ ZIP saved: ${absolutePath} (${zipBuffer.length} bytes)`)

      return {
        success: true,
        filePath: absolutePath,
        size: zipBuffer.length
      }
    } catch (error) {
      fastify.log.error('[SAVE-ZIP] Error:', error)
      const classified = classifyFsWriteError(error)
      return reply.code(classified.status).send({
        success: false,
        message: classified.message,
        code: classified.code
      })
    }
  })

  // Move a replaced product (e.g. a diagram redrawn at another scale after a re-import) into a `superseded`
  // folder beside it, so an out-of-date copy never sits next to the current one. Nothing is deleted.
  fastify.post('/documents/supersede', auth, setAside(supersedeOutputFile, 'SUPERSEDE'))

  // Take a paper the surveyor uploaded out of input/, into the project's `removed` folder. Nothing is deleted.
  fastify.post('/documents/remove-input', auth, setAside(removeInputFile, 'REMOVE-INPUT'))

  // The words on a scan the surveyor uploaded to the project's input/ (see readScan.js).
  fastify.post('/documents/read-scan', auth, async (request, reply) => {
    const { workingDirectory, relDir, name } = request.body ?? {}
    if (!workingDirectory) return reply.code(400).send({ ok: false, error: 'Working directory required' })
    try {
      return { ok: true, ...await readInputScan(resolveWorkingDirectory(workingDirectory), relDir, name) }
    } catch (error) {
      if (error instanceof SupersedeError) return reply.code(error.status).send({ ok: false, error: error.message })
      fastify.log.error(error)
      return reply.code(500).send({ ok: false, error: 'The scan could not be read' })
    }
  })

  // One of a project's papers, for the Complete Survey Record to enclose. It hands out file contents, so the folder is
  // the one saved on a project of the caller's own schema, never one named in the request.
  const own = { preHandler: [fastify.authenticate, authenticateWithSchema, requireSchema] }
  const sendPaper = (read) => async (request, reply) => {
    const { projectId, relDir, name, page } = request.query ?? {}
    try {
      const id = Number(projectId)
      const { rows } = Number.isInteger(id) && id > 0 ? await request.db.query('SELECT working_directory FROM survey_projects WHERE id = $1', [id]) : { rows: [] }
      if (!rows[0]?.working_directory) return reply.code(404).send({ ok: false, error: 'The project has no working directory' })
      const { type, bytes } = await read(resolveWorkingDirectory(rows[0].working_directory), relDir, name, page)
      return reply.type(type).send(bytes)
    } catch (error) {
      if (error instanceof SupersedeError) return reply.code(error.status).send({ ok: false, error: error.message })
      fastify.log.error(error)
      return reply.code(500).send({ ok: false, error: 'The file could not be read' })
    }
  }
  fastify.get('/documents/paper', own, sendPaper(async (dir, relDir, name) => (
    { type: 'application/octet-stream', bytes: await fs.promises.readFile(projectPaper(dir, relDir, name)) })))
  // One page of it as a picture (a search's old diagram, whose handwriting the surveyor must read).
  fastify.get('/documents/paper-page', own, sendPaper(paperPage))

  // Open document in system default viewer
  fastify.post('/documents/open', auth, async (request, reply) => {
    try {
      const { filePath } = request.body
      
      if (!filePath) {
        return reply.code(400).send({ ok: false, error: 'File path required' })
      }

      if (!fs.existsSync(filePath)) {
        return reply.code(404).send({ ok: false, error: 'File not found' })
      }

      // On Windows, cmd's `start` and most PDF viewers can't handle a path over
      // MAX_PATH (260). Node's fs.* accept it (libuv uses \\?\ internally), so the
      // existence check above passes — but the launch would silently fail. Fall back
      // to the file's 8.3 short path (which fits) for over-long paths.
      let openPath = filePath
      if (process.platform === 'win32' && filePath.length >= 256) {
        try {
          const { stdout } = await execAsync(`for %I in ("${filePath}") do @echo %~sI`)
          const short = stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).pop()
          if (short && short !== filePath && fs.existsSync(short)) {
            openPath = short
            fastify.log.info(`[OPEN] using 8.3 short path for over-long path: ${short}`)
          }
        } catch (e) {
          fastify.log.warn(`[OPEN] short-path fallback failed: ${e?.message}`)
        }
      }

      // Open file with default application
      let command
      if (process.platform === 'win32') {
        command = `start "" "${openPath}"`
      } else if (process.platform === 'darwin') {
        command = `open "${openPath}"`
      } else {
        command = `xdg-open "${openPath}"`
      }

      await execAsync(command)
      fastify.log.info(`[OPEN] Opened document: ${filePath}`)

      return { ok: true }
    } catch (error) {
      fastify.log.error(error)
      return reply.code(500).send({ ok: false, error: 'Failed to open document' })
    }
  })
}
