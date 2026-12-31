/** The Complete Survey Record read back for the checklist screen (utils/recordCheck.js). Reads only. */
import { existsSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { authenticateWithSchema, requireSchema } from '../utils/schemaAuth.js'
import { checkRecord, newestRecord } from '../utils/recordCheck.js'
import { extractPdfPages } from '../utils/printVerify.js'
import { resolveWorkingDirectory } from '../utils/workingDirectory.js'

/** The newest General Plan saved in the project, which a record made before Dec 2026 does not hold. */
async function savedGeneralPlan(dir) {
  const folder = path.join(dir, 'output', 'general-plans')
  if (!existsSync(folder)) return null
  const newest = readdirSync(folder).filter((n) => /\.pdf$/i.test(n) && !/-summary\.pdf$/i.test(n))
    .map((file) => ({ file, mtimeMs: statSync(path.join(folder, file)).mtimeMs })).sort((a, b) => b.mtimeMs - a.mtimeMs)[0]
  return newest ? { ...newest, pages: await extractPdfPages(path.join(folder, newest.file)) } : null
}

export default async function recordCheckRoutes(app) {
  const guard = { preHandler: [app.authenticate, authenticateWithSchema, requireSchema] }

  app.get('/survey-projects/:id/record-check', guard, async (request, reply) => {
    const id = Number(request.params.id)
    const { rows } = Number.isInteger(id) && id > 0
      ? await request.db.query('SELECT id, sr_no, working_directory, workflow_state FROM survey_projects WHERE id = $1', [id])
      : { rows: [] }
    if (!rows[0]) return reply.code(404).send({ ok: false, error: 'Project not found' })
    // The folder is the one saved on the caller's own project, never one named in the request.
    const dir = rows[0].working_directory ? resolveWorkingDirectory(rows[0].working_directory) : null
    const pdf = dir ? newestRecord(dir) : null
    if (!pdf || !existsSync(pdf)) return { ok: true, record: null }
    try {
      const result = await checkRecord({
        query: (sql, params) => request.db.query(sql, params), project: rows[0], pdf, diagramsDir: path.join(dir, 'output', 'diagrams'),
      })
      return { ok: true, record: { name: path.basename(pdf), mtimeMs: statSync(pdf).mtimeMs }, ...result, generalPlan: await savedGeneralPlan(dir) }
    } catch (error) {
      app.log.error(error)
      return reply.code(500).send({ ok: false, error: `${path.basename(pdf)} could not be read. Make the record again, or close it if it is open in another program.` })
    }
  })
}
