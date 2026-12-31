/**
 * Verify a generated Complete Survey Record (<S.R.>_Complete_Survey_Record.pdf) against the project's data before it is printed or lodged.
 *
 *   cd app-backend
 *   node scripts/verify-print.js "brackenhurst" [--pdf path/to/Comprehensive_Latest.pdf] [--schema surveyor_xxx]
 *
 * The project is found by name (or numeric id) in the surveyor schemas. The PDF defaults to
 * <Documents>/<project working directory>/output/calculations/Comprehensive_Latest.pdf. Exit code 1 when any error is
 * found (do not print), 0 otherwise; warnings are listed for review. See src/utils/printVerify.js.
 */
import 'dotenv/config'
import pg from 'pg'
import os from 'node:os'
import path from 'node:path'
import { existsSync } from 'node:fs'
import { checkRecord, newestRecord } from '../src/utils/recordCheck.js'

const args = process.argv.slice(2)
const flag = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null }
const query = args.find((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')))
if (!query) { console.error('usage: node scripts/verify-print.js <project name or id> [--pdf file] [--schema name]'); process.exit(2) }

const client = new pg.Client({ connectionString: process.env.DATABASE_URL })
await client.connect()
try {
  const schemas = flag('--schema')
    ? [flag('--schema')]
    : (await client.query("select schema_name from information_schema.schemata where schema_name like 'surveyor\\_%'")).rows.map((r) => r.schema_name)
  let found = null
  for (const sc of schemas) {
    const byId = /^\d+$/.test(query)
    const r = await client.query(
      `select id, name, working_directory, workflow_state, sr_no from ${sc}.survey_projects where ${byId ? 'id = $1' : 'name ilike $1'}
        ${byId ? '' : 'order by (lower(name) = lower($2)) desc, length(name), name'} limit 2`,
      byId ? [Number(query)] : [`%${query}%`, query],
    ).catch(() => ({ rows: [] }))
    // A name matching exactly wins ("scenic 1" is not "scenic 1 - SR237"); otherwise the shortest name, flagged.
    const exact = !byId && r.rows[0] && r.rows[0].name.toLowerCase() === query.toLowerCase()
    if (r.rows.length) { found = { sc, ...r.rows[0], many: r.rows.length > 1 && !exact }; break }
  }
  if (!found) { console.error(`no project matching "${query}"`); process.exit(2) }
  if (found.many) console.warn(`more than one project matches "${query}"; using "${found.name}"`)

  const pdf = flag('--pdf') ?? newestRecord(path.join(os.homedir(), found.working_directory ?? ''))
  if (!existsSync(pdf)) { console.error(`document not found: ${pdf}`); process.exit(2) }

  // Skipped with --pdf (a document checked on its own): the diagrams saved beside the record.
  const diagramsDir = path.join(path.dirname(path.dirname(pdf)), 'diagrams')
  const { points, findings, alignment, connections, comparisonNames, diagrams } = await checkRecord({
    query: (sql, params) => client.query(sql, params), schema: found.sc, project: found, pdf, diagramsDir: flag('--pdf') ? null : diagramsDir,
  })

  console.log(`Project: ${found.name} (${found.sc}, id ${found.id})`)
  console.log(`Document: ${pdf}`)
  console.log(`S.R. number: ${found.sr_no || 'not issued yet'}`)
  console.log(`Points: ${points.length}, saved comparison beacons: ${comparisonNames.length}, connections: ${connections.length}`)
  console.log(`Beacons on the parent boundary (SI 727, Section 16(5)): ${alignment.map((r) => `${r.beacon} ${(r.offset * 1000).toFixed(0)} mm / ${(r.limit * 1000).toFixed(0)} mm ${r.band}`).join(', ') || 'none'}\n`)
  const report = (list) => {
    for (const f of list.filter((x) => x.level === 'error')) console.log(`ERROR   [${f.code}] ${f.message}`)
    for (const f of list.filter((x) => x.level === 'warning')) console.log(`warning [${f.code}] ${f.message}`)
  }
  report(findings)
  let errors = findings.filter((f) => f.level === 'error').length
  let warnings = findings.filter((f) => f.level === 'warning').length

  if (!flag('--pdf') && existsSync(diagramsDir)) {
    console.log(`\nDiagrams in ${diagramsDir}: ${diagrams.length}`)
    for (const { file, findings: own } of diagrams) {
      const e = own.filter((x) => x.level === 'error').length
      console.log(`  ${file}: ${e ? `${e} error(s)` : 'OK'}`)
      report(own.map((x) => ({ ...x, message: `${file}: ${x.message}` })))
      errors += e
      warnings += own.length - e
    }
  }
  console.log(errors ? `\nFAIL: ${errors} error(s). Do not print.` : `\nPASS: no errors${warnings ? ` (${warnings} warning(s) to review)` : ''}.`)
  process.exitCode = errors ? 1 : 0
} finally {
  await client.end()
}
