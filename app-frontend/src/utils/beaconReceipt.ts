/**
 * The beacon receipt: a letter on the surveyor's letterhead in two parts, the surveyor's declaration that the beacons
 * were handed over (or relocated and pointed out), and the client's acknowledgement. The signed copy is lodged with
 * the survey record.
 *
 * The layout and wording are the surveyor's own letters (Stand 9723 Gweru Township for a new survey; Stand 1214
 * Hertfordshire and Stand 1480 Gwelo for beacons relocated). The beacons are listed as well, so the number the
 * client signs for can be checked, and the S.R. number is stated once issued.
 *
 * Both signatures are always left for the hand; a name or date not given is left as a line to write on.
 */
import { compareBeaconNames } from './coordinate-list'
import { designationStandNames } from './designationParcels'
import { buildPlanDesignation, composeSurveySource } from './planDesignation'
import { srFileStem } from './srNumber'
import { parseSurveyDate } from './surveyDate'
import { placeCase } from '../../../app-shared/placeCase'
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

/** Beacons of a new survey handed over, or existing beacons relocated and pointed out. */
export type BeaconReceiptKind = 'handover' | 'relocation'

export interface BeaconReceiptInput {
  kind: BeaconReceiptKind
  stands: StandBeacons[]
  /** Beacons that were not pointed out, left off the receipt. */
  leftOut?: string[]
  /** Beacon descriptions by name: "in concrete" is stated only when every beacon listed is. */
  descriptions?: Record<string, string>
  /** The person or company the survey is for. Blank leaves a line to write on. */
  clientName?: string
  /** Someone signs for the client; their name may be left blank to write in. */
  byRepresentative?: boolean
  representativeName?: string
  /** Who the letter is addressed to, one line each. Blank addresses the client, or "To Whom It May Concern". */
  addressee?: string
  /** The day the beacons were handed over; blank leaves a line. */
  handoverDate?: string
  instructionDate?: string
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
  /** The letter's date, or a line to write it on. */
  date: string
  addressee: string[]
  heading: string
  /** The surveyor's part, a paragraph each. */
  declaration: string[]
  acknowledgement: string
  count: number
  /** Every beacon once, in ascending order: a corner two stands share is one beacon. */
  beacons: string[]
  rows: Array<{ label: string; beacons: string[] }>
  surveyorName: string
}

const NAME_LINE = '_'.repeat(38)
const DATE_LINE = '_'.repeat(20)

/** "30 December 2024", or '' when there is no readable date. */
function longDate(value: string | undefined): string {
  const d = value ? parseSurveyDate(value) : null
  return d ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : ''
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
  if (input.byRepresentative && !input.clientName?.trim()) out.push("Enter the client's name: the receipt states whom the representative signs for.")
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

  const place = placeCase(land)
  const client = String(input.clientName ?? '').trim()
  const surveyorName = input.surveyorName.trim()
  const words = numberInWords(count)
  const beaconWord = count === 1 ? 'beacon' : 'beacons'
  const were = count === 1 ? 'was' : 'were'
  const concrete = beacons.every((n) => /\bin concrete\b/i.test(input.descriptions?.[n] ?? '')) ? ' in concrete' : ''
  const handedOver = longDate(input.handoverDate)
  const instructed = longDate(input.instructionDate)
  const relocation = input.kind === 'relocation'
  const signer = input.byRepresentative
    ? `${String(input.representativeName ?? '').trim() || NAME_LINE}, the designated representative of ${client}`
    : client || NAME_LINE
  const typed = String(input.addressee ?? '').split('\n').map((l) => l.trim()).filter(Boolean)

  return {
    srNumber: String(input.srNumber ?? '').trim(),
    date: handedOver || DATE_LINE,
    addressee: typed.length ? typed : [client || 'To Whom It May Concern'],
    heading: relocation ? `RELOCATION AND POINTING OUT OF BEACONS OF ${land}` : `BEACON RECEIPT FOR SURVEY OF: ${land}`,
    declaration: [
      `I, Land Surveyor ${surveyorName}, declare that I ${relocation ? 'relocated and pointed out' : 'handed over'} the ${beaconWord} of ${place} to ${client || NAME_LINE}.`,
      `${words.charAt(0).toUpperCase()}${words.slice(1)} (${count}) ${beaconWord}${concrete} ${were} ${relocation ? 'pointed out' : 'handed over'} to the client on ${handedOver || DATE_LINE}`
        + `${instructed ? `, in accordance with the requirements of the survey instruction dated ${instructed}` : ''}.`,
    ],
    acknowledgement: relocation
      ? `I, ${signer}, acknowledge that Land Surveyor ${surveyorName} has pointed out to me the ${words} (${count}) ${beaconWord} of ${place}.`
      : `I, ${signer}, acknowledge receipt of the ${words} (${count}) ${beaconWord}${concrete} of ${place}, handed over to me by Land Surveyor ${surveyorName}.`,
    count, beacons, rows, surveyorName,
  }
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
