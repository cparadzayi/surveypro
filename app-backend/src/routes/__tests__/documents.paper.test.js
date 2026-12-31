/** GET /documents/paper reads only from the working directory of a project in the caller's own schema. */
import { describe, test, expect, jest, beforeAll, afterAll } from '@jest/globals'
import Fastify from 'fastify'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { buildApp } from './helpers/buildApp.js'

let wd
let schemaPresent = true
jest.unstable_mockModule('../../utils/schemaAuth.js', () => ({
  authenticateWithSchema: async (request) => {
    request.db = schemaPresent ? { query: async (_sql, [id]) => ({ rows: id === 3 ? [{ working_directory: wd }] : [] }) } : null
  },
  requireSchema: async (request, reply) => { if (!request.db) return reply.code(400).send({ error: 'no schema' }) },
}))
const { default: documentRoutes } = await import('../documents.js')

let app
beforeAll(async () => {
  wd = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-'))
  fs.mkdirSync(path.join(wd, 'input'))
  fs.writeFileSync(path.join(wd, 'input', 'permit.pdf'), '%PDF-x')
  app = buildApp(Fastify)
  await app.register(documentRoutes)
  await app.ready()
})
afterAll(async () => { await app.close(); fs.rmSync(wd, { recursive: true, force: true }) })
const get = (query) => app.inject({ method: 'GET', url: '/documents/paper', query })

describe('GET /documents/paper', () => {
  test('answers with the file', async () => {
    const res = await get({ projectId: '3', relDir: 'input', name: 'permit.pdf' })
    expect(res.statusCode).toBe(200)
    expect(res.body).toBe('%PDF-x')
  })
  test('refuses another surveyor\'s project, a path outside, and a caller with no schema', async () => {
    expect((await get({ projectId: '4', relDir: 'input', name: 'permit.pdf', workingDirectory: wd })).statusCode).toBe(404)
    expect((await get({ projectId: 'x', relDir: 'input', name: 'permit.pdf' })).statusCode).toBe(404)
    expect((await get({ projectId: '3', relDir: 'input/../..', name: 'a.pdf' })).statusCode).toBe(400)
    schemaPresent = false
    expect((await get({ projectId: '3', relDir: 'input', name: 'permit.pdf' })).statusCode).toBe(400)
  })
})
