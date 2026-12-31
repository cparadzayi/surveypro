/**
 * What a scanned subdivision permit says, picked out of the words read off it (`POST /documents/read-scan`), for the
 * permit check's form. Written on the City of Gweru's permit S05/2026, whose scan reads "2.0 Ela." for 2.0 Ha and once
 * S05/2020 for its own number: a thing said in several places is taken as most of them have it, and everything found is
 * a suggestion for the surveyor to hold against the paper. What cannot be read is left out, never guessed.
 */
import { blankPermit, parseArea, type PermitDetails } from './permitCheck'
import { toISODate } from './surveyDate'

export interface ScanLine { t: string; x: number; y: number; h: number; r: number }
/** Readings of the same scan, each a list of pages, each a list of lines. */
export type ScanReadings = ScanLine[][][]
// The deed's area is on the deed, not the permit.
export type PermitField = Exclude<keyof PermitDetails, 'settled' | 'deedArea'>

export interface PermitReading {
  found: Partial<Record<PermitField, string>>
  /** What the surveyor should look at first: an area not read, a year taken from the number. */
  doubts: string[]
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const NUMBERS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve']
const NUMBER = /\b[A-Z]{0,4}[ .]?\d{1,5}\s?\/\s?(?:\d{4}|\d{2})\b/i

const tidy = (s: string) => s.replace(/^[\s:;.]+|[\s:;,.]+$/g, '').replace(/\s+/g, ' ')

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length]
}

/** The reading nearest all the others: the commonest, or the least garbled where no two agree. */
function mostSupported(all: string[]): string | undefined {
  const sum = (a: string) => all.reduce((n, b) => n + distance(a.toUpperCase(), b.toUpperCase()), 0)
  return all.map((s) => ({ s, n: sum(s) })).sort((a, b) => a.n - b.n)[0]?.s
}

/** The value printed to the right of a label. A photographed page slopes, so it is the nearest row, not the same one. */
export function beside(page: ScanLine[], label: ScanLine): ScanLine | undefined {
  return page.filter((l) => l !== label && l.x > label.r - label.h && Math.abs(l.y - label.y) < 2 * Math.max(label.h, l.h))
    .sort((a, b) => Math.abs(a.y - label.y) - Math.abs(b.y - label.y))[0]
}

/** The page's lines as rows of text, pieces of one row joined left to right. */
function rows(page: ScanLine[]): string[] {
  const out: ScanLine[][] = []
  for (const l of [...page].sort((a, b) => a.y - b.y)) {
    const row = out.find((r) => Math.abs(r[0].y - l.y) < 0.9 * Math.max(r[0].h, l.h) && !r.some((o) => l.x < o.r && o.x < l.r))
    if (row) row.push(l)
    else out.push([l])
  }
  return out.map((r) => r.sort((a, b) => a.x - b.x).map((l) => l.t).join(' '))
}

const titled = (s: string) => s.trim().toLowerCase().replace(/(^|[\s-])[a-z]/g, (c) => c.toUpperCase())
const landOnly = (s: string) => tidy(tidy(s).replace(/[,;]?\s*(in the\s+)?[A-Za-z]+\s+distri\S*$/i, ''))
/** An area whose "ha" was misread ("2.0 Ela.", "2.0 1-la."): a decimal number and a short word ending in "a". */
const areaOf = (s: string) => {
  const m = /^[\s:]*(\d+[.,]\d+)\s*(\S{0,4}a)\b\.?/i.exec(s)
  if (m) return `${m[1].replace(',', '.')} ha`
  const whole = /^[\s:]*(\d[\d ,.]*\s*(?:ha|hectares?|m2|m²|square metres))\b/i.exec(s)
  return whole && parseArea(whole[1]) ? tidy(whole[1]) : null
}
const lotName = (word: string, n: string) => `${/^stand/i.test(word) ? 'Stand' : 'Lot'} ${/^[Il|]$/.test(n) ? '1' : n.toUpperCase()}`
const metres = (s: string) => { const m = /(\d[\d ,]*\d)\s*(?:[^\d\s]\S*)?\s*$/.exec(s); return m ? parseArea(m[1]) : null }

export function readPermit(readings: ScanReadings): PermitReading {
  const seen: Record<'number' | 'authority' | 'land' | 'deedNo' | 'owners' | 'area' | 'date' | 'lodgeMonths', string[]> =
    { number: [], authority: [], land: [], deedNo: [], owners: [], area: [], date: [], lodgeMonths: [] }
  const lots = new Map<string, number[]>()
  const letterDates: { day: number; month: number; rest: string }[] = []
  const lot = (name: string, area: number | null) => { lots.set(name, [...(lots.get(name) ?? []), ...(area ? [area] : [])]) }

  for (const pages of readings) {
    pages.forEach((page, p) => {
      const lines = page.map((l) => l.t)
      const text = lines.join('\n')

      if (p === 0) for (const t of lines) {
        // The letterhead: a line that is the authority's name and nothing more.
        const head = /^(?:the\s+)?(city|town|municipality)\s+of\s+([a-z][a-z' -]+)$/i.exec(t.trim()) ?? /^([a-z][a-z' -]*?)\s+((?:rural district|town|city|municipal) council)$/i.exec(t.trim())
        if (head) seen.authority.push(/^(city|town|municipality)$/i.test(head[1]) ? `${titled(head[1])} of ${titled(head[2])}` : `${titled(head[1])} ${titled(head[2])}`)
      }

      for (const label of page) {
        const value = beside(page, label)
        if (!value) continue
        if (/^permit\s+n/i.test(label.t) && NUMBER.test(value.t)) seen.number.push(NUMBER.exec(value.t)![0])
        if (/^file\b/i.test(label.t) && /\bof\b/i.test(value.t)) seen.land.push(landOnly(value.t))
        if (/^measur/i.test(label.t) && areaOf(value.t)) seen.area.push(areaOf(value.t)!)
        if (label.t.length < 14 && /(owner|winer)\S?$/i.test(label.t)) {
          // The owners are followed by the land they own.
          const names = tidy(value.t.split(/[,;]?\s*\b(?:subdi|lots?\b|stands?\b|remainder)/i)[0])
          if (names) seen.owners.push(names.replace(/([A-Za-z]{3})s(?= [A-Z]\.)/g, '$1,'))
        }
      }
      for (const m of text.matchAll(/permit\s+(?:no|number)\b[\s.:]*([^\n]*)/gi)) if (NUMBER.test(m[1])) seen.number.push(NUMBER.exec(m[1])![0])
      for (const m of text.matchAll(/title\s+deed\s*(?:no\b\.?|number)?[\s:.]*([A-Z]{0,3}\s?\d+\s?\/\s?\d{2,4})/gi)) seen.deedNo.push(tidy(m[1]))
      for (const m of text.matchAll(/within\s+(?:the\s+)?(\w+)\s*(?:\((\d+)\)\s*)?\S*(?:month|onths)/gi)) {
        const n = Number(m[2] ?? m[1]) || NUMBERS.indexOf(m[1].toLowerCase()) + 1
        if (n) seen.lodgeMonths.push(String(n))
      }

      lines.forEach((t, i) => {
        const next = lines[i + 1] ?? ''
        const title = /subdivision\s+of\s+((?:subdivision|lot|stand|remainder|farm)\b.*\bof\b.*)/i.exec(t)
        if (p === 0 && title) seen.land.push(landOnly(title[1]))
        if (/^piece of land/i.test(t) && /\bof\b/i.test(next)) seen.land.push(landOnly(next))

        // "Lot 1 of ... measuring 4000 m2", its area sometimes on the next line.
        const piece = /^(lot|stand)\s+(\d+[A-Z]?|[A-Z|])\s*of\b/i.exec(t)
        const rem = /^(the\s+)?remainder\s+of\b/i.test(t)
        if (piece || rem) {
          const measures = /asu\S{0,2}[rti]\S*(.*)$/i
          const here = measures.exec(t) ?? (/^measur/i.test(next) ? measures.exec(next) : null)
          if (here) lot(rem ? 'Remainder' : lotName(piece![1], piece![2]), metres(here[1]))
        }
        // The layout letters each lot with its area under it.
        const drawn = /^(lot|stand)\s+(\d+[A-Z]?|[Il|])$/i.exec(t.trim())
        const drawnRem = /^rem(ainder)?\s?[/.]?$/i.test(t.trim())
        const under = /^[±+tT]?\s*(\d[\d ,]*)\s*(sq|m2|m²)/i.exec(next)
        if (under && (drawn || drawnRem)) lot(drawn ? lotName(drawn[1], drawn[2]) : 'Remainder', parseArea(under[1]))
      })

      // The letter is dated on a line of its own; "held on 9 November 2026" within a sentence is another date.
      if (p === 0) for (const row of rows(page)) {
        const m = /^\s*(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3})[A-Za-z]*\.?\s*(.*)$/.exec(row)
        const month = m ? MONTHS.indexOf(m[2].toLowerCase()) : -1
        if (m && month >= 0 && Number(m[1]) >= 1 && Number(m[1]) <= 31) letterDates.push({ day: Number(m[1]), month, rest: m[3] })
      }
    })
  }

  const found: PermitReading['found'] = {}
  const doubts: string[] = []
  for (const k of ['number', 'authority', 'land', 'deedNo', 'owners', 'area', 'lodgeMonths'] as const) {
    const best = mostSupported(seen[k])
    if (best) found[k] = best
  }
  if (found.number) found.number = found.number.replace(/\s+/g, '').toUpperCase()

  // The year in full, or what is left of it if it ends as the permit number's year does.
  const permitYear = /\/(\d{4})$/.exec(found.number ?? '')?.[1]
  for (const d of letterDates) {
    const full = /^[^\d]*(20\d\d)\b/.exec(d.rest)?.[1]
    const partly = !full && permitYear && d.rest.replace(/\D/g, '').endsWith(permitYear.slice(2)) ? permitYear : null
    const year = full ?? partly
    if (!year) continue
    found.date = toISODate(new Date(Number(year), d.month, d.day)) as string
    if (partly) doubts.push(`The year of the date is not clear on the scan; ${year} is from the permit number.`)
    else { doubts.length = 0; break }
  }

  if (lots.size) {
    const order = [...lots.keys()].sort((a, b) => Number(a === 'Remainder') - Number(b === 'Remainder') || a.localeCompare(b, undefined, { numeric: true }))
    found.lots = order.map((name) => {
      const areas = lots.get(name)!
      if (!areas.length) { doubts.push(`The area of ${name} could not be read.`); return name }
      const best = Number(mostSupported(areas.map(String)))
      const others = [...new Set(areas.filter((a) => a !== best))]
      if (others.length) doubts.push(`${name} reads as ${[best, ...others].join(' and ')} m² in different places.`)
      return `${name}, ${best}`
    }).join('\n')
  }
  const missing = (Object.keys(blankPermit()) as (keyof PermitDetails)[]).filter((k): k is PermitField => k !== 'settled' && k !== 'deedArea' && !found[k as PermitField])
  if (missing.length && Object.keys(found).length) doubts.push(`Not found: ${missing.map((k) => FIELD_NAMES[k]).join(', ')}.`)
  return { found, doubts }
}

export const FIELD_NAMES: Record<PermitField, string> = {
  number: 'permit number', authority: 'issuing authority', date: 'date of issue', land: 'land', deedNo: 'title deed number', owners: 'owners',
  area: 'area of the land', lots: 'lots and areas', lodgeMonths: 'months to lodge',
}
