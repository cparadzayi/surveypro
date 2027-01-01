/**
 * The generated Complete Survey Record, read back and held to its project's data: the checks behind
 * `npm run verify:print` and GET /survey-projects/:id/record-check. It reads and never writes.
 */
import path from 'node:path'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { verifyPrinted, extractPdfPages, readPdf, mostProbableFigures, printedConnections, alignmentFindings, srNumberFindings } from './printVerify.js'
import { beaconAlignment } from '../../../app-shared/beaconAlignment.js'
import { recordFreshness } from '../../../app-shared/recordFreshness.js'
import { METRES_PER } from '../../../app-shared/metricFactors.js'
import { bankersRound } from './zim-geo.js'

/**
 * The record in a project's folder: saved as <S.R. number>_Complete_Survey_Record.pdf (Comprehensive_Latest.pdf
 * before Dec 2026), the newest of those in output/calculations, else the old name.
 */
export function newestRecord(workingDir) {
  const dir = path.join(workingDir, 'output', 'calculations')
  const records = existsSync(dir)
    ? readdirSync(dir).filter((n) => /_Complete_Survey_Record\.pdf$/i.test(n))
      .map((n) => ({ n, t: statSync(path.join(dir, n)).mtimeMs })).sort((x, y) => y.t - x.t)
    : []
  return path.join(dir, records[0]?.n ?? 'Comprehensive_Latest.pdf')
}

/**
 * @param {object} input
 * @param {(sql: string, params: any[]) => Promise<{rows: any[]}>} input.query
 * @param {string} [input.schema]  the surveyor's schema when `query` does not run in it already
 * @param {{id: number, sr_no?: string|null, workflow_state?: any}} input.project
 * @param {string} input.pdf  the record, which must exist
 * @param {string|null} [input.diagramsDir]  the diagrams saved on their own, checked against the record too
 */
export async function checkRecord({ query, schema, project, pdf, diagramsDir = null }) {
  const own = schema ? `${schema}.` : ''
  // The survey's own points and the beacons it adopted from earlier records (never in coordinate_points, but
  // printed in the Co-ordinate List's ADOPTED BEACONS section, on the diagrams as corners, and as the far end
  // of a connection: SR 237's SLE -> DB). A name the survey has itself is the survey's.
  const points = (await query(
    `select name, status, ST_X(geom)::float8 as y, ST_Y(geom)::float8 as x, description, null as adopted_from,
            to_char(survey_date, 'YYYY-MM-DD') as survey_date
       from ${own}coordinate_points where project_id = $1
     union all
     select a.point_name, a.status, a.y::float8, a.x::float8, a.description, a.sr_number, null from ${own}project_adopted_beacons a
      where a.project_id = $1
        and not exists (select 1 from ${own}coordinate_points c where c.project_id = $1 and c.name = a.point_name)`,
    [project.id],
  )).rows

  const stepData = project.workflow_state?.step_data ?? {}
  const comparison = stepData['beacon-comparison']?.points ?? []
  const comparisonNames = comparison.map((p) => p.name)

  // The control points the survey tied to are printed too (trig list); they are not in coordinate_points.
  const extraPoints = (await query(
    `select c.y_gauss::float8 as y, c.x_gauss::float8 as x
       from ${own}project_control_points pcp join public.zim_control_points c on c.id = pcp.control_point_id
      where pcp.project_id = $1`,
    [project.id],
  ).catch(() => ({ rows: [] }))).rows

  const { pages, washes } = await readPdf(pdf, (text) => /DEDUCTIONS FROM THIS DIAGRAM/.test(text))
  const text = pages.join('\n')
  // The trig list and the site calibration print their own figures: take every number of 10 000 or more in those
  // steps (the control selection and the calibration pairs) as legitimate.
  const extraFigures = []
  const collect = (o) => {
    if (typeof o === 'number') { if (Math.abs(o) >= 10000) extraFigures.push(o) }
    else if (Array.isArray(o)) o.forEach(collect)
    else if (o && typeof o === 'object') Object.values(o).forEach(collect)
  }
  collect(stepData['control-point-selection'])
  collect(stepData['site-calibration'])
  // The Calculations' conversion to metric prints the old lists' figures as recorded and in metres.
  for (const list of stepData['report-on-survey']?.report_data?.beaconComparison?.metricConversion?.lists ?? []) {
    for (const p of list.points ?? []) for (const v of [p.y, p.x]) collect([v, bankersRound(v * (METRES_PER[list.unit] ?? 1), 2)])
  }
  // The Calculations' most-probable-position page prints figures computed from the comparison (the carried
  // co-ordinates and the shift), worked out again here.
  extraFigures.push(...mostProbableFigures(text, comparison))
  const findings = verifyPrinted({ text, points, comparisonNames, comparison, extraPoints, extraFigures })

  // SI 727 para (5): new beacons on the parent boundary, from the parcels' rings and the record's connections.
  const parcels = (await query(
    `select id, stand, metadata->'cape_lo_points' as p from ${own}land_parcels where project_id = $1`, [project.id],
  )).rows
  const rings = parcels.map((r) => (Array.isArray(r.p) ? r.p.map((v) => String(v?.id ?? '')).filter(Boolean) : [])).filter((r) => r.length >= 3)
  const byName = new Map(points.map((p) => [p.name, p]))
  const connections = printedConnections(text)
  const alignment = beaconAlignment({
    rings, points: byName, isParent: (n) => /^F/i.test(byName.get(n)?.status ?? ''),
    connections: connections.map((c) => ({ fromBeacon: c.from, toBeacon: c.to })),
    // Beacons the surveyor stated are corners (Survey Plan settings), as the record's own check leaves them.
    corners: Array.isArray(stepData['survey-plan']?.alignmentCorners) ? stepData['survey-plan'].alignmentCorners : [],
  })
  findings.push(...alignmentFindings(alignment, text))
  // The S.R. number, once issued, in place of the ".... / year" left for it.
  findings.push(...srNumberFindings(project.sr_no, text))

  // What the record copies from earlier steps (the Report on Survey's beacons, the servitudes) must still be true of
  // the survey (app-shared/recordFreshness.js, the check the app runs before it makes the record). The DSG
  // Certificate's stands are checked by the app only: its line is composed in the browser.
  const fresh = recordFreshness({
    points,
    reportBeacons: stepData['report-on-survey']?.report_data?.beacons ?? null,
    servitudes: stepData.servitudes?.servitudes ?? null,
    parcelIds: parcels.flatMap((r) => [r.id, r.stand].filter((v) => v != null)),
  }, { round2: (v) => bankersRound(v, 2) })
  findings.push(...fresh.problems.map((message) => ({ level: 'error', code: 'stale-copy', message })))

  // The diagrams saved on their own (output/diagrams) are lodged too: hold each to the same coordinates and to
  // the connections the record's Calculations print.
  const diagrams = []
  if (diagramsDir && existsSync(diagramsDir)) {
    const extraConnections = connections.map(({ stand, from, to }) => ({ stand, from, to }))
    for (const file of readdirSync(diagramsDir).filter((f) => /\.pdf$/i.test(f) && statSync(path.join(diagramsDir, f)).isFile())) {
      diagrams.push({ file, findings: verifyPrinted({
        text: (await extractPdfPages(path.join(diagramsDir, file))).join('\n'), points, extraPoints, extraFigures, extraConnections, listsAllPoints: false,
      }) })
    }
  }
  return { points, pages, washes, findings, alignment, connections, comparisonNames, diagrams }
}
