/**
 * The beacon receipt ("Receipt for Beacons"): the client signs that the beacons of their land were pointed out to
 * them by the land surveyor, and the signed copy is lodged with the survey record.
 *
 * The wording is the surveyor's own form (RECEIPT FOR BEACONS.docx): who certifies, how many beacons, of which
 * land, pointed out by whom, then the client's signature, the date and the land surveyor's signature. The beacons
 * themselves are listed as well, so the number the client signs for can be checked.
 *
 * The date and both signatures are always left for the hand: nothing here signs, or dates, for anyone.
 */
import { compareBeaconNames } from './coordinate-list'
import { designationStandNames } from './designationParcels'
import { buildPlanDesignation, composeSurveySource } from './planDesignation'
import { srFileStem } from './srNumber'
import { withStandWord } from '../../../app-shared/standSubject'
import { ringNames } from '../views/modules/cadastral-standard/workingPlanSpec'

export interface StandBeacons { stand: string; beacons: string[] }

/** The surveyed stands with their corner beacons; the remainder, roads and the Outside Figure are not the client's stands. */
export function standsWithBeacons(parcels: any[]): StandBeacons[] {
  return designationStandNames(parcels).map((stand) => {
    const parcel = (parcels || []).find((p) => String(p?.stand ?? p?.designation ?? '').trim() === stand)
    return { stand, beacons: ringNames(parcel) }
  }).sort((a, b) => compareBeaconNames(a.stand, b.stand))
}

/** Beacon names typed in a box, separated by commas, semicolons or line breaks (a name may hold a space: "87D New"). */
export function parseBeaconList(text: string): string[] {
  return String(text ?? '').split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean)
}

export interface BeaconReceiptInput {
  stands: StandBeacons[]
  /** Beacons that were not pointed out, left off the receipt. */
  leftOut?: string[]
  clientName: string
  /** "of ...": the client's address or land, as on the surveyor's form. Optional. */
  clientOf?: string
  township?: string
  parentProperty?: string
  /** Authored designation, for a project with no township or parent property. */
  fallbackSurveyOf?: string
  district?: string
  surveyorName: string
  srNumber?: string
}

export interface BeaconReceipt {
  srNumber: string
  statement: string
  count: number
  /** Every beacon once, in ascending order: a corner two stands share is one beacon. */
  beacons: string[]
  rows: Array<{ label: string; beacons: string[] }>
  clientName: string
  surveyorName: string
}

const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen',
  'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']

/** A whole number from 1 to 9999 in words: 654 is "six hundred and fifty-four". */
export function numberInWords(n: number): string {
  if (n >= 1000) {
    const rest = n % 1000
    return `${numberInWords(Math.floor(n / 1000))} thousand${rest ? `${rest < 100 ? ' and' : ''} ${numberInWords(rest)}` : ''}`
  }
  if (n >= 100) return `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` and ${numberInWords(n % 100)}` : ''}`
  if (n >= 20) return `${TENS[Math.floor(n / 10)]}${n % 10 ? `-${ONES[n % 10]}` : ''}`
  return ONES[n]
}

/** What stops a receipt being made, in the surveyor's terms; [] when it can be. */
export function beaconReceiptProblems(input: BeaconReceiptInput): string[] {
  const out: string[] = []
  if (!input.clientName.trim()) out.push("Enter the client's name.")
  if (!input.surveyorName.trim()) out.push("The land surveyor's name is not set in Project Setup.")
  if (!input.stands.length) { out.push('Choose at least one stand.'); return out }
  const unnamed = input.stands.filter((s) => !s.beacons.length).map((s) => s.stand)
  if (unnamed.length) out.push(`No beacon names are recorded for ${withStandWord(unnamed.join(', '))}, so its beacons cannot be counted.`)
  const names = new Set(input.stands.flatMap((s) => s.beacons))
  const unknown = (input.leftOut ?? []).filter((n) => !names.has(n))
  if (unknown.length) out.push(`Not a beacon of the chosen stands: ${unknown.join(', ')}.`)
  if (names.size && [...names].every((n) => (input.leftOut ?? []).includes(n))) out.push('Every beacon has been left out.')
  return out
}

export function buildBeaconReceipt(input: BeaconReceiptInput): BeaconReceipt {
  const problems = beaconReceiptProblems(input)
  if (problems.length) throw new Error(problems.join(' '))
  const skip = new Set(input.leftOut ?? [])
  const rows = input.stands
    .map((s) => ({ label: withStandWord(s.stand), beacons: s.beacons.filter((n) => !skip.has(n)).sort(compareBeaconNames) }))
    .filter((r) => r.beacons.length)
  const beacons = [...new Set(rows.flatMap((r) => r.beacons))].sort(compareBeaconNames)
  const count = beacons.length

  const source = composeSurveySource(input.township ?? '', input.parentProperty) || input.fallbackSurveyOf || ''
  const district = String(input.district ?? '').trim().replace(/\s+district$/i, '')
  const land = [buildPlanDesignation(input.stands.map((s) => s.stand), source), district && `${district.toUpperCase()} DISTRICT`]
    .filter(Boolean).join(', ')
    .replace(/(\d) - (?=\d)/g, '$1-') // "1665-1737": a range is not broken over two lines

  const clientName = input.clientName.trim()
  const clientOf = String(input.clientOf ?? '').trim().replace(/^of\s+/i, '')
  const surveyorName = input.surveyorName.trim()
  const one = count === 1
  const statement = `I/We, ${clientName}${clientOf ? ` of ${clientOf}` : ''}, do hereby certify that the ${one ? 'beacon' : 'beacons'}, `
    + `${numberInWords(count).toUpperCase()} (${count}) in number, of ${land}, ${one ? 'has' : 'have'} been pointed out to me/us `
    + `by Land Surveyor ${surveyorName}.`
  return { srNumber: String(input.srNumber ?? '').trim(), statement, count, beacons, rows, clientName, surveyorName }
}

/**
 * File names. `Beacon_Receipt` must stay in the signed copy's name: the lodgement letter finds the receipt by it
 * (DOCUMENT_RULES in lodgementDocuments.ts), and only under input/, so the unsigned form never counts as enclosed.
 * A receipt for some of the stands carries their numbers, so two clients' receipts are two files.
 */
export function beaconReceiptFileName(
  kind: 'unsigned' | 'signed', srNumber: string, projectName: string, stands: string[], allStands: boolean, ext = 'pdf',
): string {
  const tag = srFileStem(srNumber, srFileStem(projectName, 'Survey'))
  const part = allStands ? '' : `_${srFileStem(stands.join('_'), 'part').slice(0, 40)}`
  return `${tag}_Beacon_Receipt${part}_${kind === 'signed' ? 'signed' : 'for_signature'}.${ext}`
}

/** The kind of scan a file is, read from its first bytes (a renamed file is not taken at its word), or null. */
export function scanExtension(head: Uint8Array): 'pdf' | 'jpg' | 'png' | null {
  const starts = (...b: number[]) => b.every((v, i) => head[i] === v)
  if (starts(0x25, 0x50, 0x44, 0x46)) return 'pdf'
  if (starts(0xff, 0xd8, 0xff)) return 'jpg'
  if (starts(0x89, 0x50, 0x4e, 0x47)) return 'png'
  return null
}
