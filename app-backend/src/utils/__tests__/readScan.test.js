import { jest } from '@jest/globals'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { READ_WIDTHS, paperPage, readInputScan } from '../readScan.js'

describe('readInputScan', () => {
  let dir
  const run = jest.fn(async (file, width) => JSON.stringify({ pages: [[{ t: `at ${width}` }]], widths: [width * 1.25] }))
  const read = (relDir, name, platform = 'win32') => readInputScan(dir, relDir, name, { run, platform })

  beforeEach(() => {
    run.mockClear()
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scan-'))
    fs.mkdirSync(path.join(dir, 'input'))
    for (const f of ['input/permit.pdf', 'input/notes.txt', 'secret.pdf']) fs.writeFileSync(path.join(dir, f), 'x')
  })
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

  it('reads the scan once at each size', async () => {
    await expect(read('input', 'permit.pdf')).resolves.toEqual({ readings: READ_WIDTHS.map((w) => [[{ t: `at ${w}` }]]), widths: READ_WIDTHS.map((w) => [w * 1.25]) })
    expect(run).toHaveBeenCalledWith(path.join(dir, 'input', 'permit.pdf'), READ_WIDTHS[0])
  })

  it('refuses a file outside input/, one it cannot read, and a missing one', async () => {
    for (const [rel, name, status] of [['', 'secret.pdf', 400], ['input/..', 'secret.pdf', 400], ['input', '../secret.pdf', 400], ['input', 'notes.txt', 400], ['input', 'none.pdf', 404]]) {
      await expect(read(rel, name)).rejects.toMatchObject({ status })
    }
    expect(run).not.toHaveBeenCalled()
  })

  it('gives one page of a paper as a picture, and a photo as it is', async () => {
    const draw = jest.fn(async () => Buffer.from('jpeg').toString('base64'))
    const page = (rel, name, n, platform = 'win32') => paperPage(dir, rel, name, n, { run: draw, platform })
    await expect(page('input', 'permit.pdf', '7')).resolves.toEqual({ type: 'image/jpeg', bytes: Buffer.from('jpeg') })
    expect(draw).toHaveBeenCalledWith(path.join(dir, 'input', 'permit.pdf'), 7)
    for (const [rel, name, n, status] of [['', 'secret.pdf', 1, 400], ['input', 'permit.pdf', '1; x', 400], ['input', 'permit.pdf', undefined, 400], ['input', 'none.pdf', 1, 404]]) {
      await expect(page(rel, name, n)).rejects.toMatchObject({ status })
    }
    await expect(page('input', 'permit.pdf', 1, 'linux')).rejects.toMatchObject({ status: 501 })
    fs.writeFileSync(path.join(dir, 'input/search.png'), 'png')
    await expect(page('input', 'search.png', 1)).resolves.toEqual({ type: 'image/png', bytes: Buffer.from('png') })
    expect(draw).toHaveBeenCalledTimes(1)
  })

  it('says so where Windows is not there to read it', async () => {
    await expect(read('input', 'permit.pdf', 'linux')).rejects.toMatchObject({ status: 501 })
  })
})
