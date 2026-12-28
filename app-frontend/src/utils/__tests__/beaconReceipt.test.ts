import { describe, expect, it } from 'vitest'
import {
  beaconReceiptFileName, beaconReceiptProblems, buildBeaconReceipt, numberInWords, parseBeaconList, scanExtension, standsWithBeacons,
} from '../beaconReceipt'
import { generateBeaconReceiptPDF } from '../beaconReceiptPdf'
import { resolveLodgementDocuments } from '../lodgementDocuments'
import { resolveTargetFolder } from '../../services/documentStorage'
import { getProjectDirectoryStructure } from '../project-directory'

const parcel = (stand: string, ids: string[]) => ({ stand, designation: stand, metadata: { cape_lo_points: ids.map((id) => ({ id })) } })
const base = { kind: 'handover' as const, clientName: 'A Client (Pvt) Ltd', surveyorName: 'C. Paradzayi', township: 'SHURUGWI TOWNSHIP', district: 'SELUKWE' }

describe('beacon receipt', () => {
  const stand973 = [{ stand: '973', beacons: ['SLC', 'SLB', '97Z', 'SLE'] }]
  const peg = '12mm iron peg in concrete'
  const inConcrete = { '97Z': peg, SLB: peg, SLC: peg, SLE: peg }

  it('hands over the beacons of a survey as the surveyor\'s letter does (Stand 9723)', () => {
    const r = buildBeaconReceipt({ ...base, clientName: 'Gweru City Council', byRepresentative: true, stands: stand973, descriptions: inConcrete,
      handoverDate: '2024-12-30', instructionDate: '2024-12-24', addressee: 'Mr B Mandima\nGweru City Council\n' })
    expect(r.heading).toBe('BEACON RECEIPT FOR SURVEY OF: STAND 973 SHURUGWI TOWNSHIP, SELUKWE DISTRICT')
    expect(r.date).toBe('30 December 2024')
    expect(r.addressee).toEqual(['Mr B Mandima', 'Gweru City Council'])
    expect(r.declaration).toEqual([
      'I, Land Surveyor C. Paradzayi, declare that I handed over the beacons of Stand 973 Shurugwi Township, Selukwe District to Gweru City Council.',
      'Four (4) beacons in concrete were handed over to the client on 30 December 2024, in accordance with the requirements of the survey instruction dated 24 December 2024.',
    ])
    expect(r.acknowledgement).toMatch(/^I, _+, the designated representative of Gweru City Council, acknowledge receipt of the four \(4\) beacons in concrete of Stand 973 /)
    expect(r.beacons).toEqual(['97Z', 'SLB', 'SLC', 'SLE'])
  })

  it('points out relocated beacons as the surveyor\'s letter does (Stand 1214)', () => {
    const r = buildBeaconReceipt({ ...base, kind: 'relocation', clientName: 'Z. Client', stands: stand973 })
    expect(r.heading).toMatch(/^RELOCATION AND POINTING OUT OF BEACONS OF STAND 973 /)
    expect(r.declaration[0]).toContain('declare that I relocated and pointed out the beacons of')
    expect(r.acknowledgement).toBe('I, Z. Client, acknowledge that Land Surveyor C. Paradzayi has pointed out to me the four (4) beacons of Stand 973 Shurugwi Township, Selukwe District.')
  })

  it('leaves a line for a name or date not given, and says "in concrete" only when every beacon is', () => {
    const r = buildBeaconReceipt({ ...base, clientName: '', stands: stand973, descriptions: { ...inConcrete, SLB: '12mm iron peg' } })
    expect(r.addressee).toEqual(['To Whom It May Concern'])
    expect(r.date).toMatch(/^_+$/)
    expect(r.declaration[0]).toMatch(/ to _+\.$/)
    expect(r.declaration[1]).toMatch(/^Four \(4\) beacons were handed over to the client on _+\.$/)
    expect(r.acknowledgement).toMatch(/^I, _+, acknowledge receipt/)
  })

  it('counts a corner two stands share once', () => {
    const r = buildBeaconReceipt({ ...base, stands: [{ stand: '1', beacons: ['A', 'B', 'C'] }, { stand: '2', beacons: ['B', 'C', 'D'] }] })
    expect(r.count).toBe(4)
    expect(r.heading).toContain('OF: STANDS 1-2 SHURUGWI TOWNSHIP')
    expect(r.rows.map((x) => x.label)).toEqual(['Stand 1', 'Stand 2'])
  })

  it('takes the new stands only, not the remainder, a road or the Outside Figure', () => {
    const s = standsWithBeacons([parcel('LOT 1', ['A', 'B', 'C']), parcel('REM', ['A', 'B', 'D']), parcel('ROAD', ['B', 'C', 'D']), parcel('Outside Figure', ['A', 'C', 'D'])])
    expect(s).toEqual([{ stand: 'LOT 1', beacons: ['A', 'B', 'C'] }])
    expect(buildBeaconReceipt({ ...base, stands: s }).heading).toContain('OF: LOT 1 OF SHURUGWI TOWNSHIP')
  })

  it('leaves off the beacons not pointed out, and refuses one that is not a beacon of the stands', () => {
    const stands = [{ stand: '1', beacons: ['A', '87D New', 'C'] }]
    expect(buildBeaconReceipt({ ...base, stands, leftOut: parseBeaconList('87D New') }).beacons).toEqual(['A', 'C'])
    expect(beaconReceiptProblems({ ...base, stands, leftOut: ['X'] })).toEqual(['Not a beacon of the chosen stands: X.'])
    expect(() => buildBeaconReceipt({ ...base, stands, leftOut: ['A', '87D New', 'C'] })).toThrow('Every beacon')
  })

  it('is not made for a representative of nobody, or when a stand has no beacon names to count', () => {
    expect(beaconReceiptProblems({ ...base, clientName: ' ', byRepresentative: true, stands: [{ stand: '1', beacons: ['A', 'B', 'C'] }] })[0]).toContain("Enter the client's name")
    expect(beaconReceiptProblems({ ...base, stands: [{ stand: '1', beacons: [] }] })[0]).toContain('Stand 1')
  })

  it('writes numbers in words', () => {
    expect([4, 13, 40, 100, 654, 1005].map(numberInWords)).toEqual(
      ['four', 'thirteen', 'forty', 'one hundred', 'six hundred and fifty-four', 'one thousand and five'])
  })

  it('ticks the letter for the signed copy only', () => {
    const dirs = getProjectDirectoryStructure('p')
    const enclosed = (kind: 'signed' | 'unsigned', type: 'signed-beacon-receipt' | 'beacon-receipt') => resolveLodgementDocuments([{
      name: beaconReceiptFileName(kind, '237/2026', 'x', ['973'], true), relDir: resolveTargetFolder(type, dirs).replace(/^p\//, ''),
    }]).filter((d) => d.present).map((d) => d.label)
    expect(enclosed('signed', 'signed-beacon-receipt')).toEqual(['Beacon receipt'])
    expect(enclosed('unsigned', 'beacon-receipt')).toEqual([])
    expect(beaconReceiptFileName('signed', '', 'My job', ['1', '2'], false, 'jpg')).toBe('My_job_Beacon_Receipt_1_2_signed.jpg')
  })

  it('reads the kind of scan from its bytes', () => {
    expect(scanExtension(new TextEncoder().encode('%PDF-1.7'))).toBe('pdf')
    expect(scanExtension(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpg')
    expect(scanExtension(new TextEncoder().encode('MZ......'))).toBeNull()
  })

  it('prints one page for a stand and runs on for a township', () => {
    const one = buildBeaconReceipt({ ...base, stands: [{ stand: '973', beacons: ['A', 'B', 'C', 'D'] }] })
    expect(generateBeaconReceiptPDF(one).pageCount).toBe(1)
    const many = Array.from({ length: 265 }, (_, i) => ({ stand: String(1686 + i), beacons: ['A', 'B', 'C', 'D'].map((l) => `${1686 + i}${l}`) }))
    expect(generateBeaconReceiptPDF(buildBeaconReceipt({ ...base, stands: many })).pageCount).toBeGreaterThan(1)
  })
})
