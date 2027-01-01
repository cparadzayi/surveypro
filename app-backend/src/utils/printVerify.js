/**
 * Pre-print verification: reads what a generated document PRINTS and holds it to the project's data.
 *
 * Comparing stores (field book, calculations, database, parcels) cannot catch a document that was generated from
 * other data -- the Brackenhurst pack went to the Surveyor-General with template beacons (BM 001 - BM 008) in its
 * Beacon Comparison and Report on Survey, and coordinates 0.01 m off the diagrams. So this reads the finished PDF's
 * text and checks it against the coordinate points, rounded the way the record rounds them (banker's, 2 dp, from
 * the 3 dp calculations to the list and diagrams).
 *
 * Findings are { level: 'error' | 'warning', code, message }. An error means the document must not be printed.
 */
import { FIGURE_GREEN, ROAD_COLOR } from '../services/diagram/washColours.js'
import { bankersRound } from './zim-geo.js'
import { describeAlignment } from '../../../app-shared/beaconAlignment.js'
import { sideBearing } from '../../../app-shared/straightLine.js'
import { withStandWord } from '../../../app-shared/standSubject.js'
import { mostProbablePositions } from '../../../app-shared/coordinateComparison67.js'

/** Names the template and sample data use. They are never a real beacon. */
const TEMPLATE_NAME = /^BM\s?\d{3}$/i

/** A coordinate as a document prints it: "-85 633.03", "-85 633,03" (diagrams), "+2 144 068.00", "-85633.030". */
const NUMBER = /[-+−]?\s?(?:\d{1,3}(?: \d{3})+|\d{5,})[.,]\d{2,3}(?!\d)/g

const abs = (v) => Math.abs(v)
const fix = (v, d) => abs(v).toFixed(d)

/** Every printed figure of 10 000 or more (a coordinate; sides, distances and areas are smaller), as numbers. */
export function printedCoordinates(text) {
  const out = []
  for (const m of String(text ?? '').matchAll(NUMBER)) {
    const raw = m[0].replace(/[−+\s-]/g, '').replace(',', '.')
    const value = Number(raw)
    if (Number.isFinite(value) && value >= 10000) out.push({ raw: m[0].trim(), value, decimals: raw.split('.')[1].length })
  }
  return out
}

/** The values a coordinate may legitimately print as: the stored 3 dp, and its banker's 2 dp. */
export function allowedFigures(points) {
  const set = new Map()
  for (const p of points) {
    for (const v of [p.y, p.x]) {
      if (!Number.isFinite(v)) continue
      set.set(fix(v, 3), p.name)
      set.set(fix(bankersRound(abs(v), 2), 2), p.name)
    }
  }
  return set
}

/**
 * The connections the record's Calculations print ("Connecting data"): each is headed
 * "Stand 403: SD2 to 87C" ("LOT B: R1 to FSB" for a parcel that is not a stand) and closes with "Direction 224 53 07  Distance 59.32 m".
 */
export function printedConnections(text) {
  const lines = String(text ?? '').split('\n')
  const out = []
  for (let i = 0; i < lines.length; i++) {
    const head = lines[i].trim().match(/^(?:Stand\s+)?(\S[^:]*):\s+(\S+)\s+to\s+(\S+)$/)
    if (!head) continue
    for (let k = i + 1; k < Math.min(i + 6, lines.length); k++) {
      const d = lines[k].match(/Direction\s+(\d+)\s+(\d+)\s+(\d+)\s+Distance\s+(\d+(?:\.\d+)?)\s*m/)
      if (!d) continue
      out.push({ stand: head[1], from: head[2], to: head[3], directionSec: (+d[1]) * 3600 + (+d[2]) * 60 + (+d[3]), distance: Number(d[4]) })
      break
    }
  }
  return out
}

/** Distances lettered on a diagram's connection ray: "59,32m", "2 303,81m" (comma decimals, metres). */
export function letteredDistances(text) {
  return [...String(text ?? '').matchAll(/(?<![\d,])((?:\d{1,3}(?: \d{3})+|\d{1,4}),\d{2})\s?m\b/g)]
    .map((m) => Number(m[1].replace(/ /g, '').replace(',', '.')))
}

/**
 * What a connection's distance and direction must be: computed from the final co-ordinates rounded to 2 dp by
 * banker's rounding (the Co-ordinate List's figures, which an examiner works from), the distance rounded to 2 dp
 * the same way. Direction in seconds, south-oriented as the sides table prints it. The record prints the
 * direction as the Calculations do: the direction of the straight line of beacons the connection lies on, if any
 * (app-shared/straightLine.js, its ends at 2 dp), rounded half-to-even to 10" under 6000 m; that figure is
 * allowed too. A figure worked out from the stored 3 dp co-ordinates is no longer accepted.
 */
function connectionFigures(a, b, points = []) {
  const r2 = (v) => bankersRound(v, 2)
  const out = []
  const ay = r2(a.y), ax = r2(a.x), by = r2(b.y), bx = r2(b.x)
  const dy = by - ay, dx = bx - ax
  let own = Math.atan2(dy, dx) * 180 / Math.PI
  if (own < 0) own += 360
  const distance = bankersRound(Math.hypot(dy, dx), 2)
  out.push({ distance, directionSec: own * 3600 })
  const res = Math.hypot(dy, dx) < 6000 ? 10 : 1
  for (const deg of [own, sideBearing({ y: ay, x: ax }, { y: by, x: bx }, points, own, undefined, r2)]) {
    out.push({ distance: out[0].distance, directionSec: (bankersRound((deg * 3600) / res, 0) * res) % 1296000 })
  }
  return out
}

/**
 * @param {object} input
 * @param {string} input.text            the document's text
 * @param {{name:string,y:number,x:number,status?:string}[]} input.points   the project's coordinate points
 * @param {string[]} [input.comparisonNames] beacons in the project's saved Beacon Comparison (empty when none saved)
 * @param {{y:number,x:number}[]} [input.extraPoints] control points the document may also print (trig list)
 * @param {number[]} [input.extraFigures] other figures the document may print (control and calibration values)
 * @param {{stand:string,from:string,to:string}[]} [input.extraConnections] connections to hold a diagram to when
 *        the document has no Connecting data of its own (a diagram saved on its own, checked against the record)
 * @param {boolean} [input.listsAllPoints] the document should print every found and placed beacon (false for a
 *        single diagram, which prints only its own corners)
 */
export function verifyPrinted({
  text, points, comparisonNames = [], comparison = [], extraPoints = [], extraFigures = [],
  extraConnections = [], listsAllPoints = true,
}) {
  const findings = []
  const err = (code, message) => findings.push({ level: 'error', code, message })
  const warn = (code, message) => findings.push({ level: 'warning', code, message })
  const doc = String(text ?? '')
  if (comparison.length && comparisonNames.length === 0) comparisonNames = comparison.map((r) => r.name)

  // 0. The Beacon Comparison's survey column must be this survey's own co-ordinates, as the Co-ordinate List
  //    prints them (banker's 2 dp of the field 3 dp). Its historical column is the previous survey's, so it is
  //    a legitimate figure in the document and is not held to the field data.
  const byName = new Map(points.map((p) => [p.name, p]))
  for (const r of comparison) {
    const p = byName.get(r.name)
    if (!p) continue
    for (const [axis, survey, field] of [['Y', r.yS, p.y], ['X', r.xS, p.x]]) {
      if (!Number.isFinite(Number(survey)) || !Number.isFinite(field)) continue
      const listed = bankersRound(abs(field), 2)
      const off = Math.abs(abs(Number(survey)) - listed)
      if (off < 0.0005) continue
      const msg = `Beacon Comparison survey ${axis} of ${r.name} is ${Number(survey).toFixed(3)}, but the field book has ` +
        `${field.toFixed(3)} and the Co-ordinate List ${field < 0 ? '-' : ''}${listed.toFixed(2)}`
      const halfUp = Math.round(abs(field) * 100) / 100
      if (Math.abs(abs(Number(survey)) - halfUp) < 0.0005) {
        err('COMPARISON_SURVEY_ROUNDING', `${msg}: the field value was rounded half-up, not by banker's rounding, so the two documents disagree`)
      } else if (off > 0.0051) {
        err('COMPARISON_SURVEY_MISMATCH', `${msg} (${off.toFixed(3)} m apart): the comparison was run on other figures than the survey's`)
      } else {
        warn('COMPARISON_SURVEY_PRECISION', `${msg}: within rounding of the field value but not as the list prints it`)
      }
    }
  }

  // 1. Template / sample beacons anywhere in the document.
  const template = [...new Set((doc.match(/\bBM\s?\d{3}\b/gi) ?? []).map((s) => s.replace(/\s+/, ' ').toUpperCase()))]
  if (template.length) {
    err('TEMPLATE_DATA', `the document prints template beacon names (${template.join(', ')}); the Beacon Comparison and the Report on Survey were generated from sample data, not this survey`)
  }

  // 2. A Beacon Comparison section needs a saved comparison, and its beacons must be the project's.
  if (/BEACON COMPARISON REPORT/i.test(doc)) {
    if (comparisonNames.length === 0) {
      err('COMPARISON_NOT_SAVED', 'the document has a Beacon Comparison but the project has none saved: it was generated from something other than this survey')
    } else {
      const have = new Set(points.map((p) => p.name))
      const foreign = comparisonNames.filter((n) => TEMPLATE_NAME.test(n) || !have.has(n))
      if (foreign.length) warn('COMPARISON_BEACON_NOT_SURVEYED', `Beacon Comparison lists beacon(s) with no co-ordinate in the survey: ${foreign.join(', ')}`)
    }
  }

  // 3. Every printed coordinate must be a stored figure, rounded the way the record rounds it.
  const allowed = allowedFigures([...points, ...extraPoints.map((p, i) => ({ name: `control ${i + 1}`, ...p }))])
  // The comparison's own figures are printed in its table (to 3 dp); they are checked in step 0, not here.
  for (const r of comparison) for (const v of [r.yH, r.xH, r.yS, r.xS]) extraFigures = [...extraFigures, Number(v)]
  // So are its dY and dX, survey less previous at 2 dp: against an original in a local system they are as large as
  // a co-ordinate (Masunungure: dY -107842.74, dX +2133605.10 for A10).
  const c2 = (v) => Math.sign(v) * bankersRound(Math.abs(v), 2)
  for (const r of comparison) {
    const d = [[r.yS, r.yH], [r.xS, r.xH]].map(([sv, hv]) => c2(Number(sv)) - c2(Number(hv)))
    extraFigures = [...extraFigures, ...d]
  }
  for (const v of extraFigures) {
    if (!Number.isFinite(v)) continue
    allowed.set(fix(v, 3), 'control')
    allowed.set(fix(bankersRound(abs(v), 2), 2), 'control')
  }
  const seen = new Set()
  for (const c of printedCoordinates(doc)) {
    const key = `${c.decimals}:${c.value}`
    if (seen.has(key)) continue
    seen.add(key)
    const text = c.value.toFixed(c.decimals)
    if (allowed.has(text)) continue
    // A near miss is the failure that matters: a real beacon printed 0.01 m off, so two documents disagree.
    let near = null
    for (const p of points) {
      for (const v of [p.y, p.x]) {
        const d = Math.abs(abs(v) - c.value)
        if (d <= 0.025 && (!near || d < near.d)) near = { d, name: p.name, stored: abs(v) }
      }
    }
    if (near) {
      err('NEAR_MISS', `${c.raw} is printed, but ${near.name} is ${near.stored.toFixed(3)} (banker's ${bankersRound(near.stored, 2).toFixed(2)}): off by ${near.d.toFixed(3)} m`)
    } else {
      warn('UNKNOWN_FIGURE', `${c.raw} is printed but is no co-ordinate of this survey (check it is not sample or foreign data)`)
    }
  }

  // 4. Connections. A connection's distance is under 10 000 m, so step 3 never reads it; a diagram drawn before
  //    a re-import moved the beacon it ties to kept the old distance (Brackenhurst 403: SD2 -> 87C lettered
  //    59,37 m while the list gave 59,32 m). Each connection the Calculations print is worked out again from the
  //    stored coordinates, and every distance lettered on a diagram near one of them must equal it.
  const printed = printedConnections(doc)
  const connections = [...printed]
  for (const c of extraConnections) {
    if (!connections.some((p) => p.from === c.from && p.to === c.to)) connections.push(c)
  }
  const expected = []
  for (const c of connections) {
    const a = byName.get(c.from), b = byName.get(c.to)
    if (!a || !b) {
      warn('CONNECTION_UNKNOWN_BEACON', `${withStandWord(c.stand)}: the connection ${c.from} to ${c.to} names a beacon with no co-ordinate in the survey`)
      continue
    }
    const figs = connectionFigures(a, b, [...byName.values()])
    const allowed = [...new Set(figs.map((f) => f.distance))]
    expected.push({ ...c, allowed })
    if (c.distance == null) continue   // given, not printed here
    if (!allowed.some((d) => Math.abs(d - c.distance) < 0.0005)) {
      err('CONNECTION_DISTANCE_MISMATCH', `${withStandWord(c.stand)}: Connecting data prints ${c.from} to ${c.to} as ${c.distance.toFixed(2)} m, but the co-ordinates give ${allowed.map((d) => d.toFixed(2)).join(' / ')} m`)
    }
    if (!figs.some((f) => Math.abs(f.directionSec - c.directionSec) <= 1.5)) {
      const dms = (s) => { const r = Math.round(s); return `${Math.floor(r / 3600)} ${String(Math.floor(r % 3600 / 60)).padStart(2, '0')} ${String(r % 60).padStart(2, '0')}` }
      err('CONNECTION_DIRECTION_MISMATCH', `${withStandWord(c.stand)}: Connecting data prints ${c.from} to ${c.to} at ${dms(c.directionSec)}, but the co-ordinates give ${dms(figs[0].directionSec)}`)
    }
  }
  if (/DEDUCTIONS FROM THIS DIAGRAM/i.test(doc) && expected.length) {
    const lettered = letteredDistances(doc)
    const flagged = new Set()
    for (const v of lettered) {
      if (expected.some((e) => e.allowed.some((d) => Math.abs(d - v) < 0.0005))) continue
      const near = expected.find((e) => e.allowed.some((d) => Math.abs(d - v) <= 0.5))
      if (!near || flagged.has(v)) continue
      flagged.add(v)
      err('CONNECTION_LETTERED_MISMATCH', `a diagram letters a connection as ${v.toFixed(2).replace('.', ',')}m, but ${near.from} to ${near.to} (stand ${near.stand}) is ${near.allowed[0].toFixed(2)} m from the co-ordinates: the diagram was drawn from other figures`)
    }
    // Only when the document is the whole record (it prints the Connecting data): a diagram saved on its own
    // carries only its own stand's connection.
    if (printed.length) {
      for (const e of expected) {
        if (!lettered.some((v) => e.allowed.some((d) => Math.abs(d - v) < 0.0005))) {
          warn('CONNECTION_NOT_LETTERED', `${withStandWord(e.stand)}: the connection ${e.from} to ${e.to} (${e.allowed[0].toFixed(2)} m) is not lettered on any diagram`)
        }
      }
    }
  }

  // 5. Every point of the survey that the document should list must be there (found and placed beacons).
  for (const p of listsAllPoints ? points : []) {
    const wanted = [fix(bankersRound(abs(p.y), 2), 2), fix(bankersRound(abs(p.x), 2), 2)]
    let flat = doc.replace(/,/g, '.')
    for (let prev = ''; prev !== flat;) { prev = flat; flat = flat.replace(/(\d) (\d{3})/g, '$1$2') }   // "2 144 068" -> "2144068"
    if (!/^(F|P)/i.test(String(p.status ?? ''))) continue
    if (!flat.includes(wanted[0]) && !flat.includes(wanted[1])) {
      warn('POINT_NOT_PRINTED', `${p.name} (${wanted.join(' / ')}) does not appear in the document`)
    }
  }

  return findings
}

/**
 * SI 727 para (5) findings for a record: an error for a new beacon whose alignment must be corrected (beyond
 * 0,06 + 0,000 5d m), a warning for one off the true boundary that need not be moved, and a warning when the
 * record carries results but does not state them (it was generated before the check, or from other data).
 * @param {import('../../../app-shared/beaconAlignment.js').AlignmentResult[]} results  beaconAlignment() output
 * @param {string} text  the document's text
 */
export function alignmentFindings(results, text) {
  const out = []
  for (const r of results ?? []) {
    if (r.band === 'correct') out.push({ level: 'error', code: 'ALIGNMENT_CORRECT', message: `SI 727, Section 16(5): ${describeAlignment(r)}` })
    else if (r.band === 'may-stay') out.push({ level: 'warning', code: 'ALIGNMENT_MAY_STAY', message: `SI 727, Section 16(5): ${describeAlignment(r)}` })
  }
  if ((results ?? []).length && !/Beacons on line/i.test(String(text ?? ''))) {
    out.push({ level: 'warning', code: 'ALIGNMENT_NOT_STATED', message: `the record does not state the SI 727, Section 16(5) check of ${results.map((r) => r.beacon).join(', ')} (no "Beacons on line" in the Calculations or the Report on Survey): regenerate it` })
  }
  return out
}

/**
 * The S.R. number, once the Surveyor-General's office has issued it (saved with the project): the document must
 * print it, and must not still print the ".... / <year>" space left for it before it was issued.
 * @param {string|null|undefined} srNo  the project's issued S.R. number ('' or null when none yet)
 * @param {string} text  the document's text
 */
export function srNumberFindings(srNo, text) {
  const sr = String(srNo ?? '').trim()
  if (!sr) return []
  const doc = String(text ?? '')
  const out = []
  const placeholders = (doc.match(/\.\.\.\.\s*\/\s*\d{4}/g) ?? []).length
  if (placeholders) {
    out.push({ level: 'error', code: 'SR_NOT_INSERTED', message: `the S.R. number ${sr} has been issued, but the document still prints the space for it (".... / year") ${placeholders} time(s): regenerate it` })
  }
  if (!doc.includes(sr)) {
    out.push({ level: 'warning', code: 'SR_NOT_PRINTED', message: `the issued S.R. number ${sr} does not appear in the document` })
  }
  return out
}

/**
 * The pages of a record that hold papers submitted with it (permit, searches, ...), as the app notes them in the PDF's
 * keywords ("submitted-papers:41-58", app-frontend useComprehensivePDF). Their figures are other surveys' own.
 */
export function submittedPages(keywords) {
  const m = /submitted-papers:(\d+)-(\d+)/.exec(String(keywords ?? ''))
  return m ? { from: Number(m[1]), to: Number(m[2]) } : null
}

/** The text of a PDF, page by page, with each visual line on its own line, submitted papers left out. Needs pdfjs-dist (a backend dependency). */
export async function extractPdfText(path) {
  return (await extractPdfPages(path)).join('\n')
}

export async function extractPdfPages(path) {
  return (await readPdf(path)).pages
}

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join()

/** How often a page paints an area in the figure's band colour and in the road colour (diagram/washColours.js). */
async function washOf(page, OPS) {
  const { fnArray, argsArray } = await page.getOperatorList()
  const wash = { figure: 0, road: 0 }
  const fills = new Set([OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke])
  const kept = []
  let colour = ''
  fnArray.forEach((fn, i) => {
    if (fn === OPS.save) kept.push(colour)
    else if (fn === OPS.restore) colour = kept.pop() ?? ''
    else if (fn === OPS.setFillRGBColor) colour = Array.from(argsArray[i]).join()
    else if (fills.has(fn)) {
      if (colour === rgb(FIGURE_GREEN)) wash.figure++
      else if (colour === rgb(ROAD_COLOR)) wash.road++
    }
  })
  return wash
}

/**
 * The pages' text, without the submitted papers', and for a page `washOn` accepts by its text its colour washes
 * (null for the others).
 */
export async function readPdf(path, washOn = () => false) {
  const { readFileSync } = await import('node:fs')
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const data = new Uint8Array(readFileSync(path))
  const doc = await pdfjs.getDocument({ data, useSystemFonts: true, verbosity: 0 }).promise
  const pages = []
  const washes = []
  const skip = submittedPages((await doc.getMetadata().catch(() => null))?.info?.Keywords)
  for (let n = 1; n <= doc.numPages; n++) {
    if (skip && n >= skip.from && n <= skip.to) continue
    const page = await doc.getPage(n)
    const content = await page.getTextContent()
    const rows = new Map()
    for (const it of content.items) {
      if (!('str' in it) || !it.str.trim()) continue
      const y = Math.round(it.transform[5] / 3)
      ;(rows.get(y) ?? rows.set(y, []).get(y)).push({ x: it.transform[4], s: it.str })
    }
    const lines = [...rows.entries()].sort((a, b) => b[0] - a[0]).map(([, r]) => r.sort((a, b) => a.x - b.x).map((i) => i.s).join('  '))
    pages.push(lines.join('\n'))
    washes.push(washOn(pages[pages.length - 1]) ? await washOf(page, pdfjs.OPS) : null)
  }
  return { pages, washes }
}

/**
 * The figures the Calculations' "Most probable position of beacons set aside" page prints, worked out again from
 * the saved comparison: the common shift, each adopted beacon's carried co-ordinates and each set-aside beacon's
 * most probable position. They are computed, not survey co-ordinates, so they differ from the survey's by design
 * (Masunungure: A4 carried to +2148770.46 against the survey's +2148770.48), and without them the check read them
 * as the survey's figures printed a centimetre or two off. The beacons the page lists as adopted are the fit; the
 * rest of the comparison is set aside. Co-ordinates at 2 dp, banker's, as the record compares them. Only a figure
 * this recomputation gives is accepted, so a page drawn from other data is still reported.
 *
 * @returns {number[]} the figures, unrounded; empty when the page is absent or cannot be reproduced.
 */
export function mostProbableFigures(doc, comparison) {
  const text = String(doc ?? '')
  const at = text.search(/Most probable position of beacons set aside/i)
  if (at < 0 || !Array.isArray(comparison) || comparison.length === 0) return []
  const page = text.slice(at)
  const end = page.search(/\bOriginal\b/)
  const table = end > 0 ? page.slice(0, end) : page
  const names = new Set(comparison.map((p) => String(p.name)))
  const num = String.raw`[-+]?\d[\d.]*`
  const row = new RegExp(String.raw`(?:^|\s)(\S+)\s+${num}\s+${num}\s+${num}\s+${num}`, 'g')
  const adopted = new Set()
  for (const m of table.matchAll(row)) if (names.has(m[1])) adopted.add(m[1])
  if (adopted.size < 2) return []
  const r2 = (v) => Math.sign(v) * bankersRound(Math.abs(v), 2)
  const pts = comparison.map((p) => ({
    name: String(p.name), yH: r2(Number(p.yH)), xH: r2(Number(p.xH)), yS: r2(Number(p.yS)), xS: r2(Number(p.xS)),
  }))
  const fit = mostProbablePositions(pts, pts.filter((p) => !adopted.has(p.name)).map((p) => p.name))
  if (!fit) return []
  return [
    fit.shift.dY, fit.shift.dX,
    ...fit.kept.flatMap((k) => [k.yF, k.xF]),
    ...fit.positions.flatMap((p) => [p.yP, p.xP]),
  ]
}
