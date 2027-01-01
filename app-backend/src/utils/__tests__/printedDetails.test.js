import { afterAll, describe, expect, it, jest } from '@jest/globals'
import { changedDetails } from '../printedDetails.js'
import SurveyProject from '../../models/SurveyProject.js'
import pool from '../../config/db.js'

afterAll(async () => { await (pool.end?.() ?? pool.pool?.end?.()) })

describe('printed details', () => {
  it('names what changed; a blank, a null and spacing are no change', () => {
    const date = () => new Date('2026-12-24T00:00:00Z')
    expect(changedDetails({ parent_diagram_no: null, district: 'Gwelo', survey_date: date() }, { parent_diagram_no: '195/48', district: ' Gwelo ', survey_date: date() })).toEqual(['parent_diagram_no'])
    expect(changedDetails({ township: null }, { township: '', sr_no: '5/2026', client_name: 'X' })).toEqual([])
  })

  // The row as the database would hold it: enough of a client to run update() itself.
  const save = async (row, data) => {
    const sql = []
    const client = { release: jest.fn(), query: jest.fn(async (q, v) => {
      sql.push(q)
      if (/information_schema/.test(q)) return { rows: Object.keys(row).map((column_name) => ({ column_name })) }
      if (/^\s*SELECT/.test(q)) return { rows: [{ ...row }] }
      if (/details_changed_at/.test(q)) return { rows: [{ ...row, stamped: v[0] }] }
      if (/^\s*UPDATE/.test(q)) return { rows: [{ ...row, parent_diagram_no: v[0] }] }
      return { rows: [] }
    }) }
    const project = await SurveyProject.update({ connect: async () => client }, 16, data)
    return { project, sql }
  }

  it('stamps the project when a save changes one, and not when it changes nothing', async () => {
    const row = { id: 16, parent_diagram_no: null, workflow_state: {} }
    const changed = await save(row, { parentDiagramNo: '195/48' })
    expect(Date.parse(changed.project.stamped)).toBeGreaterThan(0)
    expect(changed.sql.at(-1)).toBe('COMMIT')
    const same = await save({ ...row, parent_diagram_no: '195/48' }, { parentDiagramNo: '195/48' })
    expect(same.sql.some((q) => /details_changed_at/.test(q))).toBe(false)
  })
})
