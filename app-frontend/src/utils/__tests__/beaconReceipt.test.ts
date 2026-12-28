import { describe, expect, it } from 'vitest'
import {
  beaconReceiptFileName, beaconReceiptProblems, buildBeaconReceipt, numberInWords, parseBeaconList, scanExtension, standsWithBeacons,
} from '../beaconReceipt'
import { generateBeaconReceiptPDF } from '../beaconReceiptPdf'
import { resolveLodgementDocuments } from '../lodgementDocuments'
import { resolveTargetFolder } from '../../services/documentStorage'
import { getProjectDirectoryStructure } from '../project-directory'

const parcel = (stand: string, ids: string[]) => ({ stand, designation: stand, metadata: { cape_lo_points: ids.map((id) => ({ id })) } })
const base = { clientName: 'A Client (Pvt) Ltd', surveyorName: 'C. Paradzayi', township: 'SHURUGWI TOWNSHIP', district: 'SELUKWE' }

describe('beacon receipt', () => {
  it('states the count, the land and the surveyor as the sample form does', () => {
    const r = buildBeaconReceipt({ ...base, clientOf: 'of 1 Main Street', stands: [{ stand: '973', beacons: ['973B', '973A', '97Z', 'SLE'] }] })
    expect(r.statement).toBe('I/We, A Client (Pvt) Ltd of 1 Main Street, do hereby certify that the beacons, FOUR (4) in number, '
      + 'of STAND 973 SHURUGWI TOWNSHIP, SELUKWE DISTRICT, have been pointed out to me/us by Land Surveyor C. Paradzayi.')
    expect(r.beacons).toEqual(['97Z', '973A', '973B', 'SLE'])
  })

  it('counts a corner two stands share once', () => {
    const r = buildBeaconReceipt({ ...base, stands: [{ stand: '1', beacons: ['A', 'B', 'C'] }, { stand: '2', beacons: ['B', 'C', 'D'] }] })
    expect(r.count).toBe(4)
    expect(r.statement).toContain('of STANDS 1-2 SHURUGWI TOWNSHIP')
    expect(r.rows.map((x) => x.label)).toEqual(['Stand 1', 'Stand 2'])
  })

  it('takes the new stands only, not the remainder, a road or the Outside Figure', () => {
    const s = standsWithBeacons([parcel('LOT 1', ['A', 'B', 'C']), parcel('REM', ['A', 'B', 'D']), parcel('ROAD', ['B', 'C', 'D']), parcel('Outside Figure', ['A', 'C', 'D'])])
    expect(s).toEqual([{ stand: 'LOT 1', beacons: ['A', 'B', 'C'] }])
    expect(buildBeaconReceipt({ ...base, stands: s }).statement).toContain('of LOT 1 OF SHURUGWI TOWNSHIP')
  })

  it('leaves off the beacons not pointed out, and refuses one that is not a beacon of the stands', () => {
    const stands = [{ stand: '1', beacons: ['A', '87D New', 'C'] }]
    expect(buildBeaconReceipt({ ...base, stands, leftOut: parseBeaconList('87D New') }).beacons).toEqual(['A', 'C'])
    expect(beaconReceiptProblems({ ...base, stands, leftOut: ['X'] })).toEqual(['Not a beacon of the chosen stands: X.'])
    expect(() => buildBeaconReceipt({ ...base, stands, leftOut: ['A', '87D New', 'C'] })).toThrow('Every beacon')
  })

  it('is not made without a client, or when a stand has no beacon names to count', () => {
    expect(beaconReceiptProblems({ ...base, clientName: ' ', stands: [{ stand: '1', beacons: ['A', 'B', 'C'] }] })).toEqual(["Enter the client's name."])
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
