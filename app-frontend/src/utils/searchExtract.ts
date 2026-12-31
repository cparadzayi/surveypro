/**
 * What a data search says about the land's diagram and deeds, picked out of the words read off it
 * (`POST /documents/read-scan`). Printed numbers are read: a title deed's "Diagram Deed Number", the deed the land's own
 * diagram is annexed to. An old S.G. diagram's numbers are written by hand and come out wrong (355/16 as "355746"), so
 * they are never read: only where they stand on the page is found, for the surveyor to be shown (SearchNumbers.vue).
 */
import { parseArea } from './permitCheck'
import { beside, type ScanLine, type ScanReadings } from './permitExtract'

/** Part of a page, all in fractions of its WIDTH (the height is not known to the reading). */
export interface PageBox { x: number; y: number; w: number; h: number }
export interface DiagramPage {
  page: number
  /** Where the S.G. number, the land's name, and the panel of deed and original title numbers stand. */
  parts: { number: PageBox; land?: PageBox; panel: PageBox }
}
export interface SearchReading {
  /** The deed the land's diagram is annexed to, from a title deed of this land. */
  deed?: { value: string; page: number }
  /** The land's area on that title deed, as "2.0234 ha". */
  area?: string
  diagrams: DiagramPage[]
}

const words = (s: string) => s.toUpperCase().match(/[A-Z0-9]+/g) ?? []
const SMALL = /^(OF|THE|A|AND|PORTION|LAND)$/

/** One letter wrong is allowed in a word of five or more; a lot's number or letter must be right. */
function near(a: string, b: string): boolean {
  if (a === b) return true
  if (a.length < 5 || a.length !== b.length) return false
  return [...a].filter((c, i) => c !== b[i]).length <= 1
}

/** The description names this land: every word of the name, in order, "of", "the" and "portion" apart. */
function namesLand(description: string, land: string): boolean {
  const wanted = words(land).filter((w) => !SMALL.test(w))
  const have = words(description)
  let at = 0
  for (const w of wanted) {
    const i = have.findIndex((h, n) => n >= at && near(h, w))
    if (i < 0) return false
    at = i + 1
  }
  return wanted.length > 1
}

/** "Deed of Tran8fer No. i 174/48 dated" -> 1174/48: a 1 read as a letter, or a gap, inside the number only. */
function deedNumber(line: string): string | null {
  const m = /\bNo\S{0,2}\s+(.{3,16}?)\s+dated\b/i.exec(line)
  const n = m?.[1].replace(/\s/g, '').replace(/[iIl|!]/g, '1').replace(/[oO]/g, '0')
  return n && /^\d{1,5}\/\d{2}(\d{2})?$/.test(n) ? n : null
}

function titleDeed(page: ScanLine[], land: string): { value: string; area?: string } | null {
  const label = page.find((l) => /diagram\s+deed\s+n/i.test(l.t))
  const property = page.find((l) => /property\s+descr/i.test(l.t))
  const line = label && beside(page, label)
  const value = line && deedNumber(line.t)
  if (!label || !property || !value) return null
  const about = page.filter((l) => l.x > property.r - property.h && l.y > property.y - property.h && l.y < label.y - label.h).sort((a, b) => a.y - b.y).map((l) => l.t).join(' ')
  if (!namesLand(about, land)) return null
  // The year is said again in the date, on this line or the next: a number that disagrees with it was misread.
  const below = page.filter((l) => l !== line && l.y > line!.y && l.y < line!.y + 4 * line!.h && Math.abs(l.x - line!.x) < 4 * line!.h).sort((a, b) => a.y - b.y)[0]
  const year = /\b(1[89]\d\d|20\d\d)\b/.exec(`${line!.t.split(/dated/i)[1] ?? ''} ${below?.t ?? ''}`)?.[1]
  if (year && !year.endsWith(value.split('/')[1])) return null
  const extent = /extent\s+(\d+[.,]\d+)\s*hect/i.exec(about)?.[1].replace(',', '.')
  return { value, ...(extent && parseArea(`${extent} ha`) && { area: `${extent} ha` }) }
}

const MARKS = [/annexed to de/i, /of land called/i, /deductions from this diagram/i, /original\s+tit\S+\s+(deed|diagram)/i, /situate in the district/i]

function diagramOn(page: ScanLine[], width: number): Omit<DiagramPage, 'page'> | null {
  if (MARKS.filter((m) => page.some((l) => m.test(l.t))).length < 3) return null
  const at = (re: RegExp) => page.filter((l) => re.test(l.t)).sort((a, b) => a.y - b.y)
  const panel = at(/annexed to de|original\s+tit\S+\s+(deed|diagram)/i)[0]
  if (!panel) return null
  const box = (x: number, y: number, w: number, h: number): PageBox => ({ x: Math.max(0, x), y: Math.max(0, y), w, h })
  const approved = at(/^approved/i).find((l) => l.x > width / 2)
  const land = [at(/of land called/i)[0], at(/situate in the district/i)[0]]
  return {
    parts: {
      number: approved ? box(approved.x / width - 0.03, approved.y / width - 0.06, 1 - approved.x / width + 0.03, 0.09) : box(0.6, 0, 0.4, 0.2),
      ...(land[0] && land[1] && { land: box(0, land[0].y / width - 0.01, 1, (land[1].y - land[0].y) / width + 0.04) }),
      panel: box(0, panel.y / width - 0.03, 1, 0.19),
    },
  }
}

/** `widths` are the pages' widths in pixels, by reading and page. */
export function readSearch(readings: ScanReadings, widths: number[][], land: string): SearchReading {
  const out: SearchReading = { diagrams: [] }
  const pages = Math.max(0, ...readings.map((r) => r.length))
  for (let p = 0; p < pages; p++) {
    const deeds = readings.map((r) => titleDeed(r[p] ?? [], land))
    // Every reading must say the same: a number is not taken on one reading's word.
    if (!out.deed && deeds[0] && deeds.every((d) => d?.value === deeds[0]!.value)) {
      out.deed = { value: deeds[0].value, page: p + 1 }
      if (deeds[0].area && deeds.every((d) => d?.area === deeds[0]!.area)) out.area = deeds[0].area
    }
    // The larger reading finds the labels best.
    const found = readings.map((r, i) => diagramOn(r[p] ?? [], widths[i][p])).reverse().find(Boolean)
    if (found) out.diagrams.push({ page: p + 1, ...found })
  }
  return out
}
