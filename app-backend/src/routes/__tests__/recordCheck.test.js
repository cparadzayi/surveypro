import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals'
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Fastify from 'fastify'
import PDFDocument from 'pdfkit'

let dir, project
const query = jest.fn(async (sql, params) => {
  if (/FROM survey_projects/.test(sql)) return { rows: params[0] === 1 ? [project] : [] }
  if (/coordinate_points/.test(sql)) return { rows: [{ name: 'A1', status: 'P', y: -85000.123, x: 2144000.456, description: 'peg', adopted_from: null, survey_date: null }] }
  return { rows: [] }
})
jest.unstable_mockModule('../../utils/schemaAuth.js', () => ({
  authenticateWithSchema: async (request) => { request.db = request.headers['x-no-schema'] ? null : { query } },
  requireSchema: async (request, reply) => { if (!request.db) return reply.code(400).send({ ok: false }) },
}))
const { buildApp, rejectAll } = await import('./helpers/buildApp.js')
const { default: routes } = await import('../recordCheck.js')
const { readPdf } = await import('../../utils/printVerify.js')
const { FIGURE_GREEN, ROAD_COLOR } = await import('../../services/diagram/washColours.js')

const pdf = (file, lines) => new Promise((resolve) => {
  const doc = new PDFDocument(); const parts = []
  doc.on('data', (b) => parts.push(b)); doc.on('end', () => { writeFileSync(file, Buffer.concat(parts)); resolve() })
  lines.forEach((l) => doc.text(l)); doc.end()
})

let app
beforeAll(async () => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'record-check-'))
  project = { id: 1, sr_no: null, working_directory: dir, workflow_state: null }
  app = buildApp(Fastify)
  await app.register(routes)
})
afterAll(async () => { await app.close(); rmSync(dir, { recursive: true, force: true }) })
const get = (id, headers = {}) => app.inject({ url: `/survey-projects/${id}/record-check`, headers: { authorization: 'Bearer test', ...headers } })

it('reads a diagram\'s colour washes: what is painted, not a colour that is only set', async () => {
  const file = path.join(dir, 'wash.pdf')
  const doc = new PDFDocument(); const parts = []
  const done = new Promise((resolve) => doc.on('end', resolve))
  doc.on('data', (b) => parts.push(b))
  doc.text('diagram one')
  doc.save().fillColor(FIGURE_GREEN).rect(50, 200, 90, 4).fill().restore()
  doc.save().fillColor(ROAD_COLOR).fillOpacity(1).rect(50, 220, 90, 4).fill().rect(50, 240, 90, 4).fill().restore()
  doc.rect(50, 260, 9, 9).fill()
  doc.addPage().text('diagram two').fillColor(FIGURE_GREEN).fillColor('black').rect(50, 200, 9, 9).fill()
  doc.addPage().text('another page').fillColor(FIGURE_GREEN).rect(50, 200, 9, 9).fill()
  doc.end(); await done
  writeFileSync(file, Buffer.concat(parts))
  expect((await readPdf(file, (text) => /^diagram/.test(text))).washes).toEqual([{ figure: 1, road: 2 }, { figure: 0, road: 0 }, null])
})

it('takes the conversion to metric, as recorded and in metres, as figures of the record', async () => {
  const file = path.join(dir, 'conversion.pdf')
  await pdf(file, ['CALCULATIONS', 'A10 +51921.48 +47112.37 +16347.77 +14833.59'])
  const { checkRecord } = await import('../../utils/recordCheck.js')
  const strange = async (step_data) => (await checkRecord({ query, project: { id: 1, workflow_state: { step_data } }, pdf: file })).findings.filter((f) => /5192|4711|1634|1483/.test(f.message)).length
  const lists = [{ source: 'Plan', unit: 'foot', points: [{ name: 'A10', y: 51921.48, x: 47112.37 }] }]
  expect(await strange({})).toBeGreaterThan(0)
  expect(await strange({ 'report-on-survey': { report_data: { beaconComparison: { metricConversion: { lists } } } } })).toBe(0)
})

describe('GET /survey-projects/:id/record-check', () => {
  it('needs a signed-in user', async () => {
    const shut = buildApp(Fastify, { authenticate: rejectAll() })
    await shut.register(routes)
    expect((await shut.inject('/survey-projects/1/record-check')).statusCode).toBe(401)
    await shut.close()
  })
  it('needs a schema, and answers 404 for a project that is not the caller\'s', async () => {
    expect((await get(1, { 'x-no-schema': '1' })).statusCode).toBe(400)
    expect((await get(2)).statusCode).toBe(404)
    expect((await get('abc')).statusCode).toBe(404)
  })
  it('says there is no record before one is made', async () => {
    expect((await get(1)).json()).toEqual({ ok: true, record: null })
  })
  it('reads back the newest record and holds it to the points', async () => {
    const calcs = path.join(dir, 'output', 'calculations')
    mkdirSync(calcs, { recursive: true })
    await pdf(path.join(calcs, 'Old_Complete_Survey_Record.pdf'), ['old'])
    utimesSync(path.join(calcs, 'Old_Complete_Survey_Record.pdf'), 1, 1)
    await pdf(path.join(calcs, 'New_Complete_Survey_Record.pdf'), ['CO-ORDINATE LIST', 'A1 -85 000.13 +2 144 000.46'])
    const body = (await get(1)).json()
    expect(body.record.name).toBe('New_Complete_Survey_Record.pdf')
    expect(body.pages).toHaveLength(1)
    expect(body.findings).toEqual([expect.objectContaining({ level: 'error', code: 'NEAR_MISS' })])
    expect(body.generalPlan).toBeNull()
  })
})
