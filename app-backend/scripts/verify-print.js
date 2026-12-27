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
import { existsSync, readdirSync, statSync } from 'node:fs'
import { verifyPrinted, extractPdfText, mostProbableFigures, printedConnections, alignmentFindings, srNumberFindings } from '../src/utils/printVerify.js'
import { beaconAlignment } from '../../app-shared/beaconAlignment.js'
import { recordFreshness } from '../../app-shared/recordFreshness.js'
import { bankersRound } from '../src/utils/zim-geo.js'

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

  // The survey's own points and the beacons it adopted from earlier records (never in coordinate_points, but
  // printed in the Co-ordinate List's ADOPTED BEACONS section, on the diagrams as corners, and as the far end
  // of a connection: SR 237's SLE -> DB). A name the survey has itself is the survey's.
  const points = (await client.query(
    `select name, status, ST_X(geom)::float8 as y, ST_Y(geom)::float8 as x from ${found.sc}.coordinate_points where project_id = $1
     union all
     select a.point_name, a.status, a.y::float8, a.x::float8 from ${found.sc}.project_adopted_beacons a
      where a.project_id = $1
        and not exists (select 1 from ${found.sc}.coordinate_points c where c.project_id = $1 and c.name = a.point_name)`,
    [found.id],
  )).rows

  const comparison = found.workflow_state?.step_data?.['beacon-comparison']?.points ?? []
  const comparisonNames = comparison.map((p) => p.name)

  // The control points the survey tied to are printed too (trig list); they are not in coordinate_points.
  const extraPoints = (await client.query(
    `select c.y_gauss::float8 as y, c.x_gauss::float8 as x
       from ${found.sc}.project_control_points pcp join public.zim_control_points c on c.id = pcp.control_point_id
      where pcp.project_id = $1`,
    [found.id],
  ).catch(() => ({ rows: [] }))).rows

  // The Complete Survey Record is saved as <S.R. number>_Complete_Survey_Record.pdf (Comprehensive_Latest.pdf
  // before Dec 2026): the newest of those in output/calculations, else the old name.
  const calcDir = path.join(os.homedir(), found.working_directory ?? '', 'output', 'calculations')
  const records = existsSync(calcDir)
    ? readdirSync(calcDir).filter((n) => /_Complete_Survey_Record\.pdf$/i.test(n))
      .map((n) => ({ n, t: statSync(path.join(calcDir, n)).mtimeMs })).sort((x, y) => y.t - x.t)
    : []
  const pdf = flag('--pdf') ?? path.join(calcDir, records[0]?.n ?? 'Comprehensive_Latest.pdf')
  if (!existsSync(pdf)) { console.error(`document not found: ${pdf}`); process.exit(2) }

  const text = await extractPdfText(pdf)
  // The trig list and the site calibration print their own figures: take every number of 10 000 or more in those
  // steps (the control selection and the calibration pairs) as legitimate.
  const stepData = found.workflow_state?.step_data ?? {}
  const extraFigures = []
  const collect = (o) => {
    if (typeof o === 'number') { if (Math.abs(o) >= 10000) extraFigures.push(o) }
    else if (Array.isArray(o)) o.forEach(collect)
    else if (o && typeof o === 'object') Object.values(o).forEach(collect)
  }
  collect(stepData['control-point-selection'])
  collect(stepData['site-calibration'])
  // The Calculations' most-probable-position page prints figures computed from the comparison (the carried
  // co-ordinates and the shift), worked out again here.
  extraFigures.push(...mostProbableFigures(text, comparison))
  const findings = verifyPrinted({ text, points, comparisonNames, comparison, extraPoints, extraFigures })

  // SI 727 para (5): new beacons on the parent boundary, from the parcels' rings and the record's connections.
  const rings = (await client.query(
    `select metadata->'cape_lo_points' as p from ${found.sc}.land_parcels where project_id = $1`, [found.id],
  )).rows.map((r) => (Array.isArray(r.p) ? r.p.map((v) => String(v?.id ?? '')).filter(Boolean) : [])).filter((r) => r.length >= 3)
  const byName = new Map(points.map((p) => [p.name, p]))
  const alignment = beaconAlignment({
    rings, points: byName, isParent: (n) => /^F/i.test(byName.get(n)?.status ?? ''),
    connections: printedConnections(text).map((c) => ({ fromBeacon: c.from, toBeacon: c.to })),
    // Beacons the surveyor stated are corners (Survey Plan settings), as the record's own check leaves them.
    corners: Array.isArray(stepData['survey-plan']?.alignmentCorners) ? stepData['survey-plan'].alignmentCorners : [],
  })
  findings.push(...alignmentFindings(alignment, text))
  // The S.R. number, once issued, in place of the ".... / year" left for it.
  findings.push(...srNumberFindings(found.sr_no, text))

  // What the record copies from earlier steps (the Report on Survey's beacons, the servitudes) must still be true of
  // the survey (app-shared/recordFreshness.js, the check the app runs before it makes the record). The DSG
  // Certificate's stands are checked by the app only: its line is composed in the browser.
  const parcelIds = (await client.query(`select id, stand from ${found.sc}.land_parcels where project_id = $1`, [found.id]))
    .rows.flatMap((r) => [r.id, r.stand].filter((v) => v != null))
  const fresh = recordFreshness({
    points: points,
    reportBeacons: stepData['report-on-survey']?.report_data?.beacons ?? null,
    servitudes: stepData.servitudes?.servitudes ?? null,
    parcelIds,
  }, { round2: (v) => bankersRound(v, 2) })
  findings.push(...fresh.problems.map((message) => ({ level: 'error', code: 'stale-copy', message })))

  console.log(`Project: ${found.name} (${found.sc}, id ${found.id})`)
  console.log(`Document: ${pdf}`)
  console.log(`S.R. number: ${found.sr_no || 'not issued yet'}`)
  console.log(`Points: ${points.length}, saved comparison beacons: ${comparisonNames.length}, connections: ${printedConnections(text).length}`)
  console.log(`Beacons on the parent boundary (SI 727, Section 16(5)): ${alignment.map((r) => `${r.beacon} ${(r.offset * 1000).toFixed(0)} mm / ${(r.limit * 1000).toFixed(0)} mm ${r.band}`).join(', ') || 'none'}\n`)
  const report = (list) => {
    for (const f of list.filter((x) => x.level === 'error')) console.log(`ERROR   [${f.code}] ${f.message}`)
    for (const f of list.filter((x) => x.level === 'warning')) console.log(`warning [${f.code}] ${f.message}`)
  }
  report(findings)
  let errors = findings.filter((f) => f.level === 'error').length
  let warnings = findings.filter((f) => f.level === 'warning').length

  // The diagrams saved on their own (output/diagrams) are lodged too: hold each to the same coordinates and to
  // the connections the record's Calculations print. Skipped with --pdf (a document checked on its own).
  const diagramsDir = path.join(path.dirname(path.dirname(pdf)), 'diagrams')
  if (!flag('--pdf') && existsSync(diagramsDir)) {
    const connections = printedConnections(text).map(({ stand, from, to }) => ({ stand, from, to }))
    const files = readdirSync(diagramsDir).filter((f) => /\.pdf$/i.test(f) && statSync(path.join(diagramsDir, f)).isFile())
    console.log(`\nDiagrams in ${diagramsDir}: ${files.length}`)
    for (const f of files) {
      const own = verifyPrinted({
        text: await extractPdfText(path.join(diagramsDir, f)), points, extraPoints, extraFigures,
        extraConnections: connections, listsAllPoints: false,
      })
      const e = own.filter((x) => x.level === 'error').length
      console.log(`  ${f}: ${e ? `${e} error(s)` : 'OK'}`)
      report(own.map((x) => ({ ...x, message: `${f}: ${x.message}` })))
      errors += e
      warnings += own.length - e
    }
  }
  console.log(errors ? `\nFAIL: ${errors} error(s). Do not print.` : `\nPASS: no errors${warnings ? ` (${warnings} warning(s) to review)` : ''}.`)
  process.exitCode = errors ? 1 : 0
} finally {
  await client.end()
}
