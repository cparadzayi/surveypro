/**
 * A replaced product is moved into `superseded` beside it, never deleted, and only under output/.
 * Run: cd app-backend && node --experimental-vm-modules node_modules/jest/bin/jest.js supersedeFile
 */
import { describe, test, expect, beforeEach, afterEach } from '@jest/globals'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { collectOutputManifest } from '../outputManifest.js'
import { projectPaper, removeInputFile, supersedeOutputFile, SupersedeError } from '../supersedeFile.js'

let wd
beforeEach(() => {
  wd = fs.mkdtempSync(path.join(os.tmpdir(), 'supersede-'))
  fs.mkdirSync(path.join(wd, 'output', 'diagrams'), { recursive: true })
  fs.writeFileSync(path.join(wd, 'output', 'diagrams', 'diagram-STAND_404_1-500.pdf'), 'old')
})
afterEach(() => fs.rmSync(wd, { recursive: true, force: true }))

describe('supersedeOutputFile', () => {
  test('moves the file into superseded beside it', () => {
    const dest = supersedeOutputFile(wd, 'output/diagrams', 'diagram-STAND_404_1-500.pdf')
    expect(dest).toBe(path.join(wd, 'output', 'diagrams', 'superseded', 'diagram-STAND_404_1-500.pdf'))
    expect(fs.readFileSync(dest, 'utf8')).toBe('old')
    expect(fs.existsSync(path.join(wd, 'output', 'diagrams', 'diagram-STAND_404_1-500.pdf'))).toBe(false)
  })

  test('keeps an earlier superseded copy, adding the time to the new one', () => {
    supersedeOutputFile(wd, 'output/diagrams', 'diagram-STAND_404_1-500.pdf')
    fs.writeFileSync(path.join(wd, 'output', 'diagrams', 'diagram-STAND_404_1-500.pdf'), 'newer')
    const dest = supersedeOutputFile(wd, 'output/diagrams', 'diagram-STAND_404_1-500.pdf', new Date('2026-11-20T12:00:00Z'))
    expect(path.basename(dest)).toBe('diagram-STAND_404_1-500_2026-11-20T12-00-00-000Z.pdf')
    expect(fs.readdirSync(path.join(wd, 'output', 'diagrams', 'superseded'))).toHaveLength(2)
  })

  test('refuses anything outside output/, a path in the name, or a missing file', () => {
    fs.mkdirSync(path.join(wd, 'input'))
    fs.writeFileSync(path.join(wd, 'input', 'a.csv'), 'x')
    expect(() => supersedeOutputFile(wd, 'input', 'a.csv')).toThrow(SupersedeError)
    expect(() => supersedeOutputFile(wd, 'output/../input', 'a.csv')).toThrow(SupersedeError)
    expect(() => supersedeOutputFile(wd, 'output/diagrams', '../x.pdf')).toThrow(SupersedeError)
    expect(() => supersedeOutputFile(wd, 'output/diagrams', 'nope.pdf')).toThrow(/not found/)
  })
})

describe('removeInputFile', () => {
  const put = (text) => {
    fs.mkdirSync(path.join(wd, 'input', 'searches'), { recursive: true })
    fs.writeFileSync(path.join(wd, 'input', 'Job_Permit.pdf'), text)
  }

  test('moves the paper out of the folders the lodgement letter reads, keeping every copy', () => {
    put('first')
    const dest = removeInputFile(wd, 'input', 'Job_Permit.pdf')
    expect(dest).toBe(path.join(wd, 'removed', 'Job_Permit.pdf'))
    expect(fs.readFileSync(dest, 'utf8')).toBe('first')
    expect(collectOutputManifest(wd).filter((f) => /permit/i.test(f.name))).toEqual([])
    put('second')
    removeInputFile(wd, 'input', 'Job_Permit.pdf')
    expect(fs.readdirSync(path.join(wd, 'removed'))).toHaveLength(2)
  })

  test('refuses anything outside input/, a path in the name, a folder, or a missing file', () => {
    put('x')
    expect(() => removeInputFile(wd, 'output/diagrams', 'diagram-STAND_404_1-500.pdf')).toThrow(SupersedeError)
    expect(() => removeInputFile(wd, 'input/../output/diagrams', 'diagram-STAND_404_1-500.pdf')).toThrow(SupersedeError)
    expect(() => removeInputFile(wd, 'input', '../output')).toThrow(SupersedeError)
    expect(() => removeInputFile(wd, 'input', 'searches')).toThrow(/not a file/i)
    expect(() => removeInputFile(wd, 'input', 'nope.pdf')).toThrow(/not found/)
  })
})

describe('projectPaper', () => {
  test('finds a paper under input/ or output/ and refuses anything else', () => {
    fs.mkdirSync(path.join(wd, 'input'))
    fs.writeFileSync(path.join(wd, 'input', 'permit.pdf'), 'x')
    fs.writeFileSync(path.join(wd, 'secret.pdf'), 'x')
    fs.writeFileSync(path.join(wd, 'input', 'data.csv'), 'x')
    expect(projectPaper(wd, 'input', 'permit.pdf')).toBe(path.join(wd, 'input', 'permit.pdf'))
    expect(projectPaper(wd, 'output/diagrams', 'diagram-STAND_404_1-500.pdf')).toContain('diagram-STAND_404')
    for (const [dir, name] of [['.', 'secret.pdf'], ['input/..', 'secret.pdf'], ['output/../..', 'x.pdf'], ['input', '../secret.pdf'], ['input', 'data.csv'], ['input', 'nope.pdf'], [undefined, 'permit.pdf']]) {
      expect(() => projectPaper(wd, dir, name)).toThrow(SupersedeError)
    }
  })
})
