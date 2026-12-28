import PDFDocument from 'pdfkit'
import { deriveSubjectGeometry } from './diagram/subjectGeometry.js'
import { normalizeCapeLoYX } from './pdfkitGeoPDF/geometry.js'
import { parcelExtent, pickDiagramScale, makeTransform, beaconRadiusPt } from './diagram/diagramScale.js'
import { buildSidesTable, buildFigureRepresents, formatDiagramArea } from './diagram/sidesTable.js'
import { resolveStatementDesignation, statementDesignation } from './diagram/designation.js'
import { placeCase } from '../utils/placeCase.js'
import { buildReferenceGrid } from './diagram/referenceGrid.js'
import {
  computeDiagramLayout, pageDimsPt, marginsPt, northArrowGeometryPt, DIAGRAM_FONTS,
  DEDUCTIONS_NOTE, BINDING_MARGIN_NOTE, TABLE_GEOM, tableBottomY, FURNITURE_FONT_PT, DEDUCTIONS_GAP_PT, BINDING_NOTE_OFFSET_PT, APPROVED_ROWS, APPROVED_CONTENT_H,
} from './diagram/diagramLayout.js'
import { offsetPolygonPt } from './diagram/offsetPolygon.js'
import { recordPdfOps } from './diagram/pdfOps.js'
import { blackInk } from './diagram/blackInk.js'
import { bufferRing, clipRingToPolygon, ringExtent, isOutsideFigureFeature, isRemainderFeature, neighbourBoundaryEdges, sharesSide, sharedStretch, contactPoints } from './diagram/neighbourBuffer.js'
import { sharpVertices, insetDenominator, planDetailInset, segmentHitsBox, boxesOverlap } from './diagram/detailInset.js'
import { placeVertexLabel } from './diagram/vertexLabel.js'
import { edgeStrip } from './diagram/edgeStrip.js'
import {
  contiguousMarks, continuedStubTip, CONTIG_STUB_MM, dashSegments,
  ADJOINING_DASH_ON_MM, ADJOINING_DASH_OFF_MM,
} from './diagram/contiguousMarks.js'
import { resolveConnections } from './diagram/connections.js'
import {
  connectionMark, alreadyDrawnAlong, CONNECTION_STUB_MM, CONNECTION_ARROW_MM,
  CONNECTION_ARROW_HALF_MM, CONNECTION_LABEL_PAD_MM, CONNECTION_LABEL_STANDOFF_MM,
  CONNECTION_TEXT_TO_HEAD_MM, CONNECTION_TIP_LETTER_GAP_MM,
  COINCIDENT_TOL_MM,
} from './diagram/connectionMark.js'
import { roadBandRibbon } from './diagram/roadBandRibbon.js'
import { offsetPolyline, clearLayoutAlongPath, glyphHits } from './diagram/textAlongPath.js'
import { buildBeaconDescription } from './diagram/beaconDescription.js'
import { formatSI } from './diagram/numberFormat.js'
import { resolveLoSystem } from '../../../app-shared/block-definitions.js'
import { parentOrPart } from '../../../app-shared/abutters.js'
import { scaleBarLayout, scaleBarFrame } from '../../../app-shared/scaleBar.js'

// SI 727 figure styling.
const PT_PER_MM = 72 / 25.4
const FIGURE_GREEN = '#5EE481'                 // inner-border band: the template's hatch colour, RGB 94,228,129 (lot 1 CORR.dwg)
const INNER_BAND_PT = 1.3 * PT_PER_MM          // ≈ 3.69 pt (~1.3 mm), page-relative band width
// Adjoining features (SI 727): roads orange, servitudes blue, contiguous dashed.
// The road colour is the surveyor's template hatch colour, RGB 255,173,92 (lot 1 CORR.dwg).
const ROAD_COLOR = '#FFAD5C'
const SERVITUDE_BLUE = '#1F6FB2'
const ROAD_STRIP_PT = 1.3 * PT_PER_MM          // nominal, like the inner band
/** A road's or servitude's name is set at this fraction of the lettering size: a little smaller, so the name fits
 *  between the corner letters that stand at each end of its side. */
const ROAD_NAME_SCALE = 0.9
/** The smallest a road name is set, in points, when it must shrink to stay between its side's ends. */
const LABEL_FLOOR_PT = 6
/** The daylight a vertex letter keeps from the colour band and from a name, in points (placeVertexLabel's). */
const VERTEX_CLEARANCE_PT = 2.2
const STRIP_FILL_OPACITY = 0.6                 // colour must not obscure detail
const ROAD_FILL_OPACITY = 1                    // the road reads as the template's solid hatch
const CONTIG_STUB_PT = CONTIG_STUB_MM * PT_PER_MM
// Perpendicular clearance a contiguous-parcel label keeps from the abutting boundary.
const CONTIG_LABEL_MARGIN = 5

function docToBuffer(doc) {
  const chunks = []
  return new Promise((resolve, reject) => {
    doc.on('data', (c) => chunks.push(c))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)
  })
}

/** Draw one parcel ring (already transformed to pt). */
function drawRing(doc, ptRing, { color, width }) {
  if (ptRing.length < 3) return
  doc.save().lineWidth(width).strokeColor(color)
  doc.moveTo(ptRing[0].px, ptRing[0].py)
  for (let i = 1; i < ptRing.length; i++) doc.lineTo(ptRing[i].px, ptRing[i].py)
  doc.closePath().stroke()
  doc.restore()
}

function centroidPt(ptRing) {
  const n = ptRing.length || 1
  return {
    px: ptRing.reduce((a, p) => a + p.px, 0) / n,
    py: ptRing.reduce((a, p) => a + p.py, 0) / n,
  }
}

// The ruled table's actual bottom Y for a given data-row count. Mirrors drawTable's
// internal layout (Constants row at tableY+30, +11 per data row, +9 for the closing
// box rule), so other content can be anchored below a short table.


function drawTable(doc, layout, table, loLabel, diagramSgNo = '') {
  const { constRow, coordinateRows, sideRows } = table
  const R = layout.table
  // Fixed column x-offsets from R.x. The beacon "Const." names live in the
  // rightmost DIAGRAM S.G. No. column (matches the SG diagram samples), so there
  // is no separate Const. column.
  const cSide = 0, cY = 198, cX = 260
  // METRES is widened by MW (and DIRECTIONS moved right by it) out of the vertex-letter column, which holds only
  // a letter or two: at 38 pt a distance of 1 000 m or more ("5 059,87", Hertfordshire 525) wrapped onto a
  // second line and ran over the next row.
  const MW = 16
  const cSg = layout.sgNoBox.x + 2 // absolute x of the rightmost (SG No.) column
  const rows = Math.max(coordinateRows.length, sideRows.length)
  // Y / X sub-column widths, used to centre the coordinate figures in their cells.
  const yColW = cX - cY
  const xColW = (layout.sgNoBox.x - 4) - (R.x + cX)
  // Y / X figures and the Constants row are centred within their sub-columns.
  const ctrY = { width: yColW, align: 'center' }
  const ctrX = { width: xColW, align: 'center' }
  // Whole CO-ORDINATES group width (spans the Y and X sub-columns).
  const coordGroupW = (layout.sgNoBox.x - 4) - (R.x + cY)
  const ctrCoord = { width: coordGroupW, align: 'center' }
  // DIRECTIONS column spans the dividers at R.x+70+MW .. R.x+150+MW. Each data row shows the
  // side (AB/BC…, centred, no header) at the left, then the direction value right-
  // justified; the "° ' \"" units are right-justified too.
  const cDirX = R.x + 70 + MW
  const ctrDir = { width: 80, align: 'center' }
  // A divider (dirSplitX) separates the side labels (left) from the direction values.
  const dirSplitX = cDirX + 24
  const dirSide = { width: 22, align: 'center' }    // side label at the left of DIRECTIONS (no header)
  // Degree/minute/second sub-columns: each unit symbol (° ' ") sits directly over its
  // value column. Boxes span R.x+97+MW .. R.x+147+MW (3pt clear of both DIRECTIONS dividers).
  const oDeg = { width: 22, align: 'center' }, xDeg = R.x + 97 + MW
  const oMin = { width: 14, align: 'center' }, xMin = R.x + 119 + MW
  const oSec = { width: 14, align: 'center' }, xSec = R.x + 133 + MW
  // Vertex-letter column spans the dividers at R.x+150+MW .. R.x+193; centre its letters.
  const cLetX = R.x + 150 + MW
  const ctrLet = { width: 43 - MW, align: 'center' }
  // SIDES side-label sub-column: centre AB/BC/CD/DA in a fixed narrow band (kept
  // independent of cMetres so the divider can sit clear of the "SIDES" label).
  const ctrSide = { width: 30, align: 'center' }
  // METRES (distances) sub-column spans the dividers at R.x+32 .. R.x+70+MW; it is a
  // top-row header (peer of SIDES/DIRECTIONS), centred, with centred values.
  const cMetresX = R.x + 32
  const ctrMetres = { width: 38 + MW, align: 'center' }

  doc.save().font('Helvetica-Bold').fontSize(DIAGRAM_FONTS.tableHead).fillColor('#000')
  doc.text('SIDES', R.x + cSide, R.y, ctrSide)
  doc.text('METRES', cMetresX, R.y, ctrMetres)
  doc.text('DIRECTIONS', cDirX, R.y, ctrDir)
  doc.text('CO-ORDINATES', R.x + cY, R.y, ctrCoord) // centred over Lo NN
  doc.text('DIAGRAM S.G. No.', cSg, R.y)
  // The number the Surveyor-General's office gives after preliminary examination, entered
  // by the surveyor once known; blank until then (the office writes it in by hand).
  if (diagramSgNo) {
    doc.font('Helvetica').fontSize(DIAGRAM_FONTS.table + 1)
    doc.text(diagramSgNo, cSg, R.y + TABLE_GEOM.lo + 1, { width: layout.sgNoBox.width - 6, lineBreak: false })
  }
  doc.font('Helvetica').fontSize(DIAGRAM_FONTS.table)
  // 'Lo NN' heads the CO-ORDINATES group, between CO-ORDINATES and the Y/X row.
  // With the degree sign, as the Co-ordinate List and the Outside Figure Data print it ("Lo 29°").
  doc.text(`${loLabel}°`, R.x + cY, R.y + TABLE_GEOM.lo, ctrCoord)
  // ASCII degree/minute/second marks — the prime (′ U+2032) and double-prime
  // (″ U+2033) glyphs are absent from PDFKit's built-in Helvetica and render as
  // garbage; °, ' and " are all in the font.
  doc.text('°', xDeg, R.y + TABLE_GEOM.sub, oDeg)
  doc.text('\'', xMin, R.y + TABLE_GEOM.sub, oMin)
  doc.text('"', xSec, R.y + TABLE_GEOM.sub, oSec)
  // Coordinate sub-headers: Y  Metres  X.
  doc.text('Y', R.x + cY, R.y + TABLE_GEOM.sub, ctrY)
  doc.text('Metres', R.x + cY, R.y + TABLE_GEOM.sub, ctrCoord)
  doc.text('X', R.x + cX, R.y + TABLE_GEOM.sub, ctrX)

  // Constants row + coordinate/side rows. The "Const." label and beacon names
  // are in the rightmost (SG No.) column.
  let ry = R.y + TABLE_GEOM.first
  doc.text(constRow.y, R.x + cY, ry, ctrY)
  doc.text(constRow.x, R.x + cX, ry, ctrX)
  doc.text('Constants', cSg, ry)
  for (let i = 0; i < rows; i++) {
    ry += TABLE_GEOM.pitch
    if (sideRows[i]) {
      doc.text(sideRows[i].side, R.x + cSide, ry, ctrSide)
      doc.text(sideRows[i].metres, cMetresX, ry, ctrMetres)
      doc.text(sideRows[i].side, cDirX, ry, dirSide)               // side before the direction (no header)
      const [dd, mm, ss] = String(sideRows[i].direction).split(' ')
      doc.text(dd ?? '', xDeg, ry, oDeg)
      doc.text(mm ?? '', xMin, ry, oMin)
      doc.text(ss ?? '', xSec, ry, oSec)
    }
    if (coordinateRows[i]) {
      doc.text(coordinateRows[i].letter, cLetX, ry, ctrLet)
      doc.text(coordinateRows[i].y, R.x + cY, ry, ctrY)
      doc.text(coordinateRows[i].x, R.x + cX, ry, ctrX)
      doc.text(coordinateRows[i].beaconName ?? '', cSg, ry)
    }
  }

  // Grid: no outer box — the column dividers run up to the top neat-line border
  // and the header/data rule spans the full width to the left/right neat-lines.
  const B = layout.border
  const boxB = tableBottomY(R.y, rows)
  const hSep = R.y + TABLE_GEOM.sep // header/data separator (below the three header rows)
  // Group dividers, full height (the SIDES|METRES split is data-rows-only, below).
  const verticals = [R.x + 70 + MW, R.x + 150 + MW, R.x + 193, layout.sgNoBox.x - 4]
  doc.lineWidth(0.5).strokeColor('#000')
  for (const vx of verticals) doc.moveTo(vx, B.y).lineTo(vx, boxB).stroke()
  // Y|X divider — only through the value rows: the "Metres" coords sub-header
  // spans both Y and X, so the divider must not cross the header.
  doc.moveTo(R.x + cX, hSep).lineTo(R.x + cX, boxB).stroke()
  // SIDES|METRES divider — data rows only (below hSep), not through the heading.
  doc.moveTo(R.x + 32, hSep).lineTo(R.x + 32, boxB).stroke()
  // Side-label | direction-value divider inside DIRECTIONS — through the data rows only
  // (below hSep) so it does not cut the centred "DIRECTIONS" header.
  doc.moveTo(dirSplitX, hSep).lineTo(dirSplitX, boxB).stroke()
  doc.moveTo(B.x, hSep).lineTo(B.x + B.width, hSep).stroke()
  doc.restore()
  // The actual bottom of the ruled table (< the fixed table band for short tables),
  // so callers can anchor the blocks below it snugly.
  return boxB
}

function drawBeaconDescription(doc, layout, groups) {
  const R = layout.beaconDesc
  // The caption and the elements are one face: regular weight, black ink (the surveyor's instruction, Dec 2026;
  // they were bold). Every label on a diagram is black (diagram/blackInk.js), so the regular weight no longer prints grey.
  doc.save().fillColor('#000000').font('Helvetica').fontSize(DIAGRAM_FONTS.beacon).text('Description of Beacons', R.x, R.y)
  doc.font('Helvetica').fontSize(DIAGRAM_FONTS.beacon)
  if (groups.length === 0) {
    doc.text('All          :', R.x, R.y + 11)
  } else if (groups.length === 1) {
    // All subject beacons share one description.
    doc.text(`All          : ${groups[0].description}`, R.x, R.y + 11)
  } else {
    // Each group steps down by the height it took: a long one wraps ("A, B, ... G : 12mm iron peg in / concrete")
    // and a fixed 11 pt step set the next group over its second line (Scenic 1, stand 973).
    let y = R.y + 11
    for (const g of groups) {
      const text = beaconGroupText(g)
      doc.text(text, R.x, y, { width: R.width })
      y += beaconGroupStep(doc, text, R.width)
    }
  }
  doc.restore()
}

const beaconGroupText = (g) => `${g.names}  :  ${g.description}`
/** How far one description group moves the next down: the 11 pt row, plus each further line it wraps onto. */
function beaconGroupStep(doc, text, width) {
  doc.save().font('Helvetica').fontSize(DIAGRAM_FONTS.beacon)
  const extra = doc.heightOfString(text, { width }) - doc.heightOfString('X', { width })
  doc.restore()
  return 11 + Math.max(0, extra)
}
/** The Description of Beacons block's height below its top: the caption row and every group as drawn. */
export function beaconDescriptionHeight(groups, width) {
  if (groups.length <= 1) return 22
  measuringDoc ??= new PDFDocument()
  return 11 + groups.reduce((t, g) => t + beaconGroupStep(measuringDoc, beaconGroupText(g), width), 0)
}

const COMPASS = { N: [0, -1], NE: [1, -1], E: [1, 0], SE: [1, 1], S: [0, 1], SW: [-1, 1], W: [-1, 0], NW: [-1, -1] }

/**
 * Where the names of land meeting the figure at a corner only are set: each entry of `cornerNeighbours`
 * ({ y, x, label, toward }, Lo y westing / x southing, toward a compass point) at the figure corner it names, its
 * box set in that direction from the corner, clear of the beacon. Page y runs down, so north is -y.
 *
 * @returns {Array<{ text: string, box: { x: number, y: number, w: number, h: number } }>}
 */
export function cornerNeighbourPlacements(vertices, subjPt, cornerNeighbours, { beaconR, labelH, widthOf, gap = 2 }) {
  const out = []
  for (const cn of Array.isArray(cornerNeighbours) ? cornerNeighbours : []) {
    const d = COMPASS[String(cn?.toward ?? '').trim().toUpperCase()]
    const text = String(cn?.label ?? '').trim()
    const y = Number(cn?.y), x = Number(cn?.x)
    if (!d || !text || !Number.isFinite(y) || !Number.isFinite(x)) continue
    const i = vertices.findIndex((v) => Math.hypot(v.y - y, v.x - x) <= 0.02)
    if (i < 0 || !subjPt[i]) continue
    // Wholly in that quadrant (or half-plane): its near edge clear of the beacon on each axis it points along,
    // so a wide name north-east of a corner does not cross the line running north from it.
    const w = widthOf(text), h = labelH, g = beaconR + gap, { px, py } = subjPt[i]
    const bx = d[0] > 0 ? px + g : d[0] < 0 ? px - g - w : px - w / 2
    const by = d[1] < 0 ? py - g - h : d[1] > 0 ? py + g : py - h / 2
    // The corner's letter goes across the offshoot from the name, above or below it (the user, SR 236 stand 1694:
    // "move label C below the left offshoot" with 1311 north-west of C): the name's north/south part turned over,
    // or its east/west part where it has none.
    const lx = d[1] !== 0 ? d[0] : -d[0], ly = d[1] !== 0 ? -d[1] : d[1]
    out.push({ text, vertex: i, letterBearing: Math.atan2(ly, lx), box: { x: bx, y: by, w, h } })
  }
  return out
}

const ptXY = (p) => (Array.isArray(p) ? p : [p.px, p.py])

/**
 * Corner-only neighbours from the cadastral base: a parcel sharing no side with the figure whose boundary passes
 * within 0.20 m (the base's precision) of a corner, and not at a corner the surveyor typed names at. For each, the
 * page directions of its own boundaries leaving that corner (`rays`, its offshoots) and the bisector of its own angle
 * there (`bisector`, into the parcel), where its name is set. Masunungure Lot 4: Subdivision G at A, and at B both
 * Subdivision E (north-east) and Subdivision D (south-east), split by their common boundary running east.
 *
 * @returns {Array<{ label: string, vertex: number, rays: number[], bisector: number }>}
 */
export function baseCornerNeighbours(vertices, subjPt, parcels, typed, tf) {
  const out = []
  const subjYX = vertices.map((v) => [v.y, v.x])
  const segT = (p, a, b) => {
    const ex = b[0] - a[0], ey = b[1] - a[1], l2 = ex * ex + ey * ey
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / l2)) : 0
    return { t, d: Math.hypot(p[0] - (a[0] + t * ex), p[1] - (a[1] + t * ey)) }
  }
  const norm = (a) => ((a % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI) - Math.PI
  for (const par of parcels) {
    // Without the closing copy of the first point: found as the corner, its "next" point was the corner itself, and a
    // direction to itself reads 0, due east (Masunungure Lot 4: Subdivision D's ring starts and ends at A4, and a
    // false offshoot ran east from B).
    const raw = par.ringYX ?? []
    const closed = raw.length > 1 && raw[0][0] === raw[raw.length - 1][0] && raw[0][1] === raw[raw.length - 1][1]
    const ring = closed ? raw.slice(0, -1) : raw
    if (ring.length < 3 || sharesSide(par.raw, subjYX)) continue
    for (let i = 0; i < vertices.length; i++) {
      const v = vertices[i], P = [v.y, v.x]
      if (!subjPt[i]) continue
      if ((typed ?? []).some((c) => Math.hypot(Number(c?.y) - v.y, Number(c?.x) - v.x) <= 0.02)) continue
      // Its corner at the beacon, or the side of it the beacon stands on.
      const m = ring.length
      let k = -1, side = -1, best = 0.2
      for (let j = 0; j < m; j++) {
        const dv = Math.hypot(ring[j][0] - P[0], ring[j][1] - P[1])
        if (dv <= best) { best = dv; k = j; side = -1 }
      }
      if (k < 0) {
        for (let j = 0; j < m; j++) { const r = segT(P, ring[j], ring[(j + 1) % m]); if (r.d <= 0.2) { side = j; break } }
        if (side < 0) continue
      }
      const p = subjPt[i]
      const dirTo = (q) => { const t = tf(q); return Math.atan2(t.py - p.py, t.px - p.px) }
      const rays = k >= 0 ? [dirTo(ring[(k - 1 + m) % m]), dirTo(ring[(k + 1) % m])]
        : [dirTo(ring[side]), dirTo(ring[(side + 1) % m])]
      // The bisector of the parcel's own angle: of the two between its rays, the one holding its middle.
      const pts = ring.map((q) => tf(q))
      const mid = Math.atan2(pts.reduce((s, q) => s + q.py, 0) / m - p.py, pts.reduce((s, q) => s + q.px, 0) / m - p.px)
      const span = norm(rays[1] - rays[0])
      let bis = rays[0] + span / 2
      const inSpan = (a) => { const t = norm(a - rays[0]); return span > 0 ? t >= 0 && t <= span : t <= 0 && t >= span }
      if (!inSpan(mid)) bis += Math.PI
      out.push({ label: par.label, vertex: i, rays, bisector: norm(bis) })
      break
    }
  }
  return out
}

const normalisedName = (s) => String(s ?? '').trim().replace(/\s+/g, ' ').toUpperCase()

/**
 * Whether a ground point ([y, x], on the figure's boundary) lies on a side the surveyor tagged as a road. Within
 * 5 cm of the side, as `sharedStretch` matches a shared boundary.
 */
export function onRoadSide(ptYX, vertices, annotations) {
  return onTaggedSide(ptYX, vertices, annotations, (a) => a?.role === 'road')
}

/** Whether a point (Y, X) lies on a side of the subject that carries a tag (sideAnnotations) passing `which`. */
export function onTaggedSide(ptYX, vertices, annotations, which = (a) => !!a?.role) {
  const list = Array.isArray(annotations) ? annotations : []
  const roads = new Set(list.filter((a) => which(a) && a.side).map((a) => a.side))
  if (!roads.size || !Array.isArray(vertices)) return false
  const n = vertices.length
  for (let k = 0; k < n; k++) {
    const v = vertices[k], w = vertices[(k + 1) % n]
    if (!roads.has(`${v.letter}${w.letter}`)) continue
    const ex = w.y - v.y, ey = w.x - v.x, l2 = ex * ex + ey * ey
    if (!(l2 > 0)) continue
    const t = Math.max(0, Math.min(1, ((ptYX[0] - v.y) * ex + (ptYX[1] - v.x) * ey) / l2))
    if (Math.hypot(ptYX[0] - (v.y + t * ex), ptYX[1] - (v.x + t * ey)) <= 0.05) return true
  }
  return false
}

/** The names lettered on contiguous sides of the subject (sideAnnotations), normalised for comparison. */
export function contiguousLabels(annotations) {
  const names = new Set()
  const lists = Array.isArray(annotations) ? [annotations] : Object.values(annotations ?? {})
  for (const list of lists) {
    for (const a of Array.isArray(list) ? list : []) {
      if (a?.role === 'contiguous' && normalisedName(a.label)) {
        names.add(normalisedName(a.label))
        // "973 Shurugwi Township" names stand 973 too: its outline, lettered "973", is not named a second time.
        const m = normalisedName(a.label).match(/^(\d+[A-Z]?)\s+\S/)
        if (m) names.add(m[1])
      }
    }
  }
  return names
}

/** Centre of the remaining extent on the page, or null when the sheet has none.
 *  Only a direction reference -- it says which side of a connecting line the
 *  remainder lies on. */
function remainderCentroidPt(neighbours, tf) {
  const rem = (neighbours ?? []).find(isRemainderFeature)
  const ring = rem?.geometry?.coordinates?.[0] ?? []
  if (ring.length < 3) return null
  return centroidPt(ring.map((p) => tf(p)))
}

/**
 * How long a connection's ray is drawn, in points.
 *
 * The ray is symbolic (the distance is lettered, not measured off it), so it is as long as its lettering
 * needs: from clear of the beacon, along the whole distance, then a gap, then the arrowhead. A fixed 10 mm
 * ray was shorter than "69,65m", so the text ran on past the arrowhead and into the letter beyond it. Never
 * longer than the connection itself, so the ray does not overshoot the beacon it points at.
 */
function connectionRayLength(doc, m, from, to, denom) {
  const head = CONNECTION_ARROW_MM * PT_PER_MM
  doc.save().font('Helvetica').fontSize(DIAGRAM_FONTS.label)
  const tw = doc.widthOfString(`${formatSI(m.distanceM, 2)}m`)
  doc.restore()
  const pad = beaconRadiusPt(denom) + CONNECTION_LABEL_PAD_MM * PT_PER_MM
  const need = pad + tw + CONNECTION_TEXT_TO_HEAD_MM * PT_PER_MM + head
  const reach = Math.hypot(to.px - from.px, to.py - from.py)
  // Never past 90% of the connection, unless the distance does not fit even then: a short tie (Masunungure Lot 1's
  // 12,00 m at 1:1000) then runs to its far beacon.
  const len = Math.max(CONNECTION_STUB_MM * PT_PER_MM, need)
  return len <= reach * 0.9 ? len : Math.min(len, reach)
}

let measuringDoc = null
/**
 * The figure's ground extent grown to take in each connection as drawn at 1:denom: the ray (connectionRayLength),
 * the gap to the far beacon's letter and the letter itself, turned back into ground metres along the connection.
 * Exported for testing.
 */
export function connectionReachExtent(extent, marks, denom) {
  if (!marks?.length) return extent
  measuringDoc ??= new PDFDocument()
  const ptPerM = (PT_PER_MM * 1000) / denom
  let { minY, maxY, minX, maxX } = extent
  for (const m of marks) {
    const dy = m.toYX[0] - m.fromYX[0], dx = m.toYX[1] - m.fromYX[1]
    const L = Math.hypot(dy, dx)
    if (!(L > 0)) continue
    const ray = connectionRayLength(measuringDoc, m, { px: 0, py: 0 }, { px: L * ptPerM, py: 0 }, denom)
    const reachM = Math.min(L, (ray + CONNECTION_TIP_LETTER_GAP_MM * PT_PER_MM + DIAGRAM_FONTS.label * 1.5) / ptPerM)
    const y = m.fromYX[0] + (dy / L) * reachM, x = m.fromYX[1] + (dx / L) * reachM
    minY = Math.min(minY, y); maxY = Math.max(maxY, y); minX = Math.min(minX, x); maxX = Math.max(maxX, x)
  }
  return { ...extent, minY, maxY, minX, maxX, widthM: maxY - minY, heightM: maxX - minX }
}

/**
 * Draw the connecting data: for each connection, a ray from the beacon toward
 * its parent beacon, an arrowhead at the tip, the distance lettered along the
 * shaft and the far end lettered beyond it.
 *
 * Drawn SOLID, unlike the dashed abutment stub, because it is not the same kind
 * of statement: a stub says a neighbour abuts this side, a connection says this
 * beacon lies so far from that parent beacon, that way.
 */
function drawConnections(doc, ctx) {
  doc.layer('ADJOINING')
  const { marks, tf, labelObstacles, boxToSegs, remainderPt, denom, avoid = [], corners = [], roadSegs = [] } = ctx
  if (!marks?.length) return
  const ptPerMm = PT_PER_MM
  const head = CONNECTION_ARROW_MM * ptPerMm
  const half = CONNECTION_ARROW_HALF_MM * ptPerMm

  for (const m of marks) {
    const from = tf(m.fromYX)
    const to = tf(m.toYX)
    const baseLen = connectionRayLength(doc, m, from, to, denom)
    let g = connectionMark([from.px, from.py], [to.px, to.py], baseLen, head, half)
    if (!g) continue

    // Where the distance goes, decided before the shaft is drawn, because a distance moved along the ray takes
    // the ray (and its arrowhead) with it. Upright, the same convention the side labels use.
    let angleDeg = Math.atan2(g.dir[1], g.dir[0]) * 180 / Math.PI
    if (angleDeg > 90 || angleDeg < -90) angleDeg += 180
    const th = (angleDeg * Math.PI) / 180
    // `perp` is the direction the text's own "up" points once the frame is rotated, so offsetting along it is
    // offsetting to one side of the line.
    const perp = [Math.sin(th), -Math.cos(th)]
    const fs = DIAGRAM_FONTS.label
    const text = `${formatSI(m.distanceM, 2)}m`
    doc.save().font('Helvetica').fontSize(fs)
    const tw = doc.widthOfString(text)
    doc.restore()
    // Placed by its NEAR EDGE, padded clear of the corner: a connection leaves a beacon where two boundaries meet
    // under a beacon circle, and text centred on the shaft ran back across all three. The box is symmetric about
    // the ray, so this holds whichever way the text had to be flipped to stay upright.
    const pad = beaconRadiusPt(denom) + CONNECTION_LABEL_PAD_MM * PT_PER_MM
    // The distance belongs to the remaining extent's side of the line: that is the land the connection is
    // measured across. Absent a remainder, the side it always used.
    const mid0 = g.along(pad + tw / 2)
    let sgn = remainderPt
      && ((remainderPt.px - mid0[0]) * perp[0]
        + (remainderPt.py - mid0[1]) * perp[1]) < 0 ? -1 : 1
    // Not on the side of a road the ray's beacon fronts: the road's colour and name are there (Masunungure Lot 4:
    // D's 148,78m stood beside "Road 12,00m").
    for (const [p, q] of roadSegs) {
      const far = Math.hypot(p.px - from.px, p.py - from.py) < 1 ? q
        : Math.hypot(q.px - from.px, q.py - from.py) < 1 ? p : null
      if (far && ((far.px - from.px) * perp[0] + (far.py - from.py) * perp[1]) * sgn > 0) { sgn = -sgn; break }
    }
    const placeAt = (side, slide) => {
      const md = g.along(pad + slide + tw / 2)
      const o = side * (fs / 2 + CONNECTION_LABEL_STANDOFF_MM * PT_PER_MM)
      return [md[0] + perp[0] * o, md[1] + perp[1] * o]
    }
    // That place first; if the text there touches the figure, another corner and the room its letter takes, or
    // a label already set (Lot B: E's 2 303,81m lay over D and the road band past it), the other side of the
    // ray, then further out along it, the ray growing to match (up to three letter heights, never past 90% of
    // the connection).
    const reach = Math.hypot(to.px - from.px, to.py - from.py)
    const maxSlide = Math.max(0, Math.min(3 * fs, reach * 0.9 - baseLen))
    const r = beaconRadiusPt(denom) + VERTEX_CLEARANCE_PT + fs
    const cornerSegs = corners
      .filter((p) => Math.hypot(p.px - from.px, p.py - from.py) > pad + 1)
      .flatMap((p) => {
        const q = [{ px: p.px - r, py: p.py - r }, { px: p.px + r, py: p.py - r },
          { px: p.px + r, py: p.py + r }, { px: p.px - r, py: p.py + r }]
        return q.map((a, k) => [a, q[(k + 1) % 4]])
      })
    // The sides through the ray's own beacon are left out: the near-edge padding already keeps the text off
    // that corner, and the side the text stands toward always passes within a letter of it.
    const throughOwn = ([p, q]) => {
      const vx = q.px - p.px, vy = q.py - p.py, l2 = vx * vx + vy * vy || 1
      const t = Math.max(0, Math.min(1, ((from.px - p.px) * vx + (from.py - p.py) * vy) / l2))
      return Math.hypot(from.px - (p.px + t * vx), from.py - (p.py + t * vy)) <= pad + 1
    }
    const hazards = avoid.filter((sg) => !throughOwn(sg)).concat(cornerSegs, labelObstacles)
    let [cx, cy] = placeAt(sgn, 0)
    let slid = 0, side = sgn
    if (hazards.length) {
      search: for (let slide = 0; slide <= maxSlide + 1e-9; slide += fs / 2) {
        for (const s0 of [sgn, -sgn]) {
          const [x, y] = placeAt(s0, slide)
          if (!glyphHits({ x, y, angleDeg, w: tw }, fs, hazards, 0.5)) { cx = x; cy = y; slid = slide; side = s0; break search }
        }
      }
    }
    if (slid > 0) g = connectionMark([from.px, from.py], [to.px, to.py], baseLen + slid, head, half)

    // The shaft stops at the head's base, so it cannot show through the fill,
    // and is dashed: a connection replaces the abutment stub at a beacon that
    // would carry both, so it takes on the look of the mark it replaces.
    const baseMid = [(g.arrow[1][0] + g.arrow[2][0]) / 2, (g.arrow[1][1] + g.arrow[2][1]) / 2]
    doc.save().lineWidth(0.6).strokeColor('#000000').fillColor('#000000')
    for (const [p0, p1] of dashSegments(g.tail, baseMid,
      ADJOINING_DASH_ON_MM * ptPerMm, ADJOINING_DASH_OFF_MM * ptPerMm)) {
      doc.moveTo(p0[0], p0[1]).lineTo(p1[0], p1[1])
    }
    doc.stroke()
    doc.moveTo(g.arrow[0][0], g.arrow[0][1])
      .lineTo(g.arrow[1][0], g.arrow[1][1])
      .lineTo(g.arrow[2][0], g.arrow[2][1])
      .closePath().fill()
    doc.restore()

    doc.save().font('Helvetica').fontSize(fs).fillColor('#000000')
    doc.rotate(angleDeg, { origin: [cx, cy] })
    doc.text(text, cx - tw / 2, cy - fs / 2, { lineBreak: false })
    doc.restore()

    // The distance is a label too: the vertex letters keep off it as they keep off the ray, three strokes
    // along its length (its middle and both edges) standing for the rotated box.
    const along = [Math.cos(th), Math.sin(th)]
    for (const k of [-fs / 2 - 1.5, 0, fs / 2 + 1.5]) {
      const ox = cx + perp[0] * k, oy = cy + perp[1] * k
      labelObstacles.push([
        { px: ox - along[0] * tw / 2, py: oy - along[1] * tw / 2 },
        { px: ox + along[0] * tw / 2, py: oy + along[1] * tw / 2 },
      ])
    }

    // The far end's letter, just beyond the tip.
    doc.save().font('Helvetica').fontSize(DIAGRAM_FONTS.label).fillColor('#000000')
    const lw = doc.widthOfString(m.letter)
    // Clear of the arrowhead: a gap, then the letter's own half-extent along the ray.
    const tipOut = CONNECTION_TIP_LETTER_GAP_MM * PT_PER_MM + (Math.abs(g.dir[0]) * lw + Math.abs(g.dir[1]) * DIAGRAM_FONTS.label) / 2
    let tx = g.tip[0] + g.dir[0] * tipOut, ty = g.tip[1] + g.dir[1] * tipOut
    // A distance longer than its shaft runs on past the arrowhead (a short tie: Masunungure Lot 1's 12,00m had its
    // "1" against E). The letter then stands beside the tip, on the other side of the ray from the distance.
    const shaftEnd = Math.hypot(g.arrow[1][0] + g.arrow[2][0] - 2 * from.px, g.arrow[1][1] + g.arrow[2][1] - 2 * from.py) / 2
    if (pad + slid + tw > shaftEnd - 0.5) {
      const across = CONNECTION_LABEL_STANDOFF_MM * PT_PER_MM + (Math.abs(perp[0]) * lw + Math.abs(perp[1]) * DIAGRAM_FONTS.label) / 2
      tx = g.tip[0] - perp[0] * side * across
      ty = g.tip[1] - perp[1] * side * across
    }
    doc.text(m.letter, tx - lw / 2, ty - DIAGRAM_FONTS.label / 2, { lineBreak: false })
    doc.restore()

    // Vertex letters keep off the ray and off the letter at its end.
    labelObstacles.push([{ px: g.tail[0], py: g.tail[1] }, { px: g.tip[0], py: g.tip[1] }])
    labelObstacles.push(...boxToSegs({ x: tx - lw / 2, y: ty - DIAGRAM_FONTS.label / 2, w: lw, h: DIAGRAM_FONTS.label }))
  }
}

/** A contiguous stub and a connection ray leaving the same beacon within this angle are one mark to a reader. */
const STUB_RAY_CLASH_DEG = 30
/** Whether the stub corner -> tip runs along the ray from the corner toward `to` (page points). */
export function stubAlongRay(corner, tip, to) {
  const sx = tip[0] - corner[0], sy = tip[1] - corner[1]
  const rx = to.px - corner[0], ry = to.py - corner[1]
  const sl = Math.hypot(sx, sy), rl = Math.hypot(rx, ry)
  if (!(sl > 0) || !(rl > 0)) return true
  return (sx * rx + sy * ry) / (sl * rl) >= Math.cos((STUB_RAY_CLASH_DEG * Math.PI) / 180)
}

/**
 * The road's boundary carried on past the figure: a dashed offshoot along the side's own line beyond each
 * terminal `ann.offshoots` names ('from' = the side's first letter, 'to' = its second, 'both'), as long as a
 * contiguous stub. None at a terminal where the road turns onto another road side (the next side carries it),
 * nor where a neighbour's boundary already draws that line. Absent = none: road sides saved before the setting
 * existed keep their look. (Scenic 1, stand 973: the examiner asked for the road followed past C and D.)
 */
export function roadOffshootSegments(a, b, offshoots, { fromIsRoadTurn = false, toIsRoadTurn = false } = {}) {
  const want = offshoots === 'both' ? ['from', 'to'] : offshoots === 'from' || offshoots === 'to' ? [offshoots] : []
  const len = Math.hypot(b[0] - a[0], b[1] - a[1])
  if (!(len > 0)) return []
  const ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len
  const out = []
  if (want.includes('from') && !fromIsRoadTurn) out.push([a, [a[0] - ux * CONTIG_STUB_PT, a[1] - uy * CONTIG_STUB_PT]])
  if (want.includes('to') && !toIsRoadTurn) out.push([b, [b[0] + ux * CONTIG_STUB_PT, b[1] + uy * CONTIG_STUB_PT]])
  return out
}

function drawRoadOffshoots(doc, ann, i, { geometry, subjPt, joined, neighbourSegs, labelObstacles, connMarks = [], tf = null }) {
  if (!ann.offshoots) return []
  const n = geometry.vertices.length
  const a = [subjPt[i].px, subjPt[i].py], b = [subjPt[(i + 1) % n].px, subjPt[(i + 1) % n].py]
  const drawn = neighbourSegs.map(([p, q]) => ({ tail: [p.px, p.py], tip: [q.px, q.py] }))
  const all = roadOffshootSegments(a, b, ann.offshoots, {
    fromIsRoadTurn: joined(i - 1), toIsRoadTurn: joined(i),
  })
  // Where a neighbour's boundary already runs along the offshoot (SR 237: 1345's side past D), the line is not
  // drawn twice, but the offshoot is still the road's, and its name is still lettered along it.
  // Nor where a connection's ray leaves that beacon along it: the ray is drawn there, and the two dash patterns
  // over each other printed as one heavy line (Masunungure Lot 2: the 12,00 m tie D -> E along the road past D).
  const letterAt = (pt) => (Math.hypot(pt[0] - a[0], pt[1] - a[1]) <= Math.hypot(pt[0] - b[0], pt[1] - b[1])
    ? geometry.vertices[i].letter : geometry.vertices[(i + 1) % n].letter)
  const alongRay = (s, t) => !!tf && connMarks.some((m) => m.fromLetter === letterAt(s) && stubAlongRay(s, t, tf(m.toYX)))
  const segs = all.filter(([s, t]) => !alreadyDrawnAlong(s, t, drawn, COINCIDENT_TOL_MM * PT_PER_MM) && !alongRay(s, t))
  if (!segs.length) return all
  const on = ADJOINING_DASH_ON_MM * PT_PER_MM, off = ADJOINING_DASH_OFF_MM * PT_PER_MM
  doc.save().lineWidth(0.6).strokeColor('#000000')
  for (const [s, t] of segs) {
    for (const [q0, q1] of dashSegments(s, t, on, off)) doc.moveTo(q0[0], q0[1]).lineTo(q1[0], q1[1])
    labelObstacles.push([{ px: s[0], py: s[1] }, { px: t[0], py: t[1] }])
  }
  doc.stroke().restore()
  return all
}

/**
 * A name set along a side: one line when it fits the side's length, else two, broken at the space that makes the
 * longer line shortest. A single word, or a name that fits, stays whole.
 */
export function wrapToSide(text, sideLen, widthOf) {
  const t = String(text).trim()
  if (widthOf(t) <= sideLen) return [t]
  const words = t.split(/\s+/)
  if (words.length < 2) return [t]
  let best = null
  for (let k = 1; k < words.length; k++) {
    const pair = [words.slice(0, k).join(' '), words.slice(k).join(' ')]
    const w = Math.max(widthOf(pair[0]), widthOf(pair[1]))
    if (!best || w < best.w) best = { pair, w }
  }
  return best.pair
}

/**
 * Draw adjoining features from metadata.sideAnnotations: burnt-sienna road strips,
 * blue servitude strips (of a defined ground width), and dashed contiguous stubs,
 * each labelled outside the edge. Strips sit OUTSIDE the subject edge (via edgeStrip).
 */
function drawAdjoiningFeatures(doc, ctx, logger) {
  const {
    annotations, geometry, subjPt, subjCentroid, subjSegs, neighbourSegs,
    denom, labelObstacles, boxToSegs, connMarks = [], connRays = [], tf, bounds, cornerLeaves = null,
  } = ctx
  if (!Array.isArray(annotations) || annotations.length === 0) return []
  const n = geometry.vertices.length
  const ptPerGroundM = PT_PER_MM * 1000 / denom
  const cen = [subjCentroid.px, subjCentroid.py]
  const deferred = [] // the neighbours' names, set after the corner letters
  // Road/servitude names sit beyond the vertex-letter band so they clear the letters
  // (which stay snug to their beacons). ~beaconR + gap + letter height ≈ the band.
  const vertexBandPt = beaconRadiusPt(denom) + 11
  // Side lookups for road-end handling: a road extends past a corner unless the flanking
  // side is ANOTHER road (an L-junction, where the bands just meet); it bends to a
  // contiguous offshoot if one is drawn there, else extends straight along the road axis.
  const contiguousSides = new Set(
    annotations.filter((x) => x && x.role === 'contiguous' && x.side).map((x) => x.side))
  const roadSides = new Set(
    annotations.filter((x) => x && x.role === 'road' && x.side).map((x) => x.side))
  // The same road sides as subject edge indices, for walking a run of consecutive road sides.
  const roadIdx = new Set()
  for (let k = 0; k < n; k++) {
    if (roadSides.has(geometry.vertices[k].letter + geometry.vertices[(k + 1) % n].letter)) roadIdx.add(k)
  }
  // The name a road side is lettered with, by edge index: consecutive sides with the same name are one road.
  const roadNameAt = new Map()
  for (const x of annotations) {
    if (!x || x.role !== 'road' || !x.side || !x.label) continue
    for (let k = 0; k < n; k++) {
      if (geometry.vertices[k].letter + geometry.vertices[(k + 1) % n].letter === x.side) {
        roadNameAt.set(k, `${String(x.label).trim().toLowerCase()}|${x.widthM > 0 ? Number(x.widthM) : ''}`)
      }
    }
  }
  /** The edge indices of the road named the same as side i, in order round the figure. */
  const roadRunOf = (i) => {
    const name = roadNameAt.get(i)
    if (name == null || roadNameAt.size >= n) return [i]
    let start = i
    while (roadNameAt.get((start - 1 + n) % n) === name && (start - 1 + n) % n !== i) start = (start - 1 + n) % n
    const run = [start]
    while (roadNameAt.get((run[run.length - 1] + 1) % n) === name && run.length < n) run.push((run[run.length - 1] + 1) % n)
    return run
  }
  // The offshoot setting of each road side, by edge index ('from' = its first corner, 'to' = its second, 'both').
  const roadOffshootsAt = new Map()
  for (const x of annotations) {
    if (!x || x.role !== 'road' || !x.side) continue
    for (let k = 0; k < n; k++) {
      if (geometry.vertices[k].letter + geometry.vertices[(k + 1) % n].letter === x.side) roadOffshootsAt.set(k, x.offshoots)
    }
  }
  const wantsEnd = (k, end) => { const o = roadOffshootsAt.get(k); return o === 'both' || o === end }
  /**
   * Whether road sides k and k+1 are one band round their shared corner. They are, unless they are DIFFERENT roads
   * and one of them is carried on past that corner (Masunungure Lot 1: the 31,49 m road along CD runs on past D,
   * where the 12 m road along DA starts; mitred into one band, CD's colour stopped at D and its offshoot was lost).
   */
  const joined = (k) => {
    const k1 = ((k % n) + n) % n, k2 = (k1 + 1) % n
    if (!roadIdx.has(k1) || !roadIdx.has(k2)) return false
    if (roadNameAt.get(k1) === roadNameAt.get(k2)) return true
    return !(wantsEnd(k1, 'to') || wantsEnd(k2, 'from'))
  }

  for (let ann of annotations) {
    if (!ann || !ann.side || !ann.role) continue
    // Resolve the side letters (e.g. 'AB') to a subject edge index.
    let i = -1
    for (let k = 0; k < n; k++) {
      const s = geometry.vertices[k].letter + geometry.vertices[(k + 1) % n].letter
      if (s === ann.side) { i = k; break }
    }
    if (i < 0) { logger?.warn?.(`[Diagram] adjoining: side ${ann.side} not found`); continue }
    doc.layer(ann.role === 'road' ? 'DIAGRAM_ROAD' : ann.role === 'servitude' ? 'ADJOINING_SERVITUDE' : 'ADJOINING')

    const p1 = subjPt[i]
    const p2 = subjPt[(i + 1) % n]
    const a = [p1.px, p1.py]
    const b = [p2.px, p2.py]
    const mid = { px: (p1.px + p2.px) / 2, py: (p1.py + p2.py) / 2 }

    if (ann.role === 'road' || ann.role === 'servitude') {
      let q = null
      if (ann.role === 'servitude') {
        if (!(ann.widthM > 0)) {
          logger?.warn?.(`[Diagram] servitude ${ann.side} has no widthM; drawing label only`)
        } else {
          q = edgeStrip(a, b, ann.widthM * ptPerGroundM, cen)
        }
      } else {
        // Road: a thin ribbon along the frontage. At each corner that is an OPEN road end
        // (flanking side is not another road) the band extends past the corner — bending to
        // run flush along a contiguous offshoot if one is drawn there (align, no divergence),
        // otherwise extending straight along the road axis so the road reads as continuing
        // beyond the parcel. At a road↔road corner (L-junction) it just meets its neighbour.
        // Consecutive road sides are ONE ribbon with mitred joins. Drawn side by side each ended
        // square at the shared beacon, which left a wedge of white on the outside of every bend.
        // Only the first side of a run draws it; the rest are covered by it.
        const prevIdx = (i - 1 + n) % n
        const continuesRun = joined(prevIdx) && roadIdx.size < n
        const chain = [i]
        while (joined(chain[chain.length - 1]) && chain.length < n) chain.push((chain[chain.length - 1] + 1) % n)
        const last = chain[chain.length - 1]
        const flankA = geometry.vertices[prevIdx].letter + geometry.vertices[i].letter
        const flankB = geometry.vertices[(last + 1) % n].letter + geometry.vertices[(last + 2) % n].letter
        const bEnd = [subjPt[(last + 1) % n].px, subjPt[(last + 1) % n].py]
        const aLast = [subjPt[last].px, subjPt[last].py]
        const axLen = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
        const ax = [(b[0] - a[0]) / axLen, (b[1] - a[1]) / axLen] // unit A→B of the run's first side
        const axEndLen = Math.hypot(bEnd[0] - aLast[0], bEnd[1] - aLast[1]) || 1
        const axEnd = [(bEnd[0] - aLast[0]) / axEndLen, (bEnd[1] - aLast[1]) / axEndLen] // unit of its last side
        // The band runs out to the end of the neighbour's boundary edge that leaves the corner
        // (drawn dashed to the 10 m buffer), not just to the nominal stub length: the colour must
        // cover exactly the extent of the offshoot it abuts. Falls back to the stub tip when the
        // neighbour's edge is not drawn there.
        const offshootTip = (corner, stubTip) => {
          const tol = COINCIDENT_TOL_MM * PT_PER_MM
          const want = [stubTip[0] - corner[0], stubTip[1] - corner[1]]
          let best = null, bestDot = 0
          for (const [p, q] of neighbourSegs) {
            for (const [from, to] of [[p, q], [q, p]]) {
              if (Math.hypot(from.px - corner[0], from.py - corner[1]) > tol) continue
              const d = [to.px - corner[0], to.py - corner[1]]
              const dot = (d[0] * want[0] + d[1] * want[1]) / ((Math.hypot(d[0], d[1]) * Math.hypot(want[0], want[1])) || 1)
              if (dot > 0.9 && dot > bestDot) { best = [to.px, to.py]; bestDot = dot }
            }
          }
          return best ?? stubTip
        }
        const alongRoad = (corner, tip, axis) => {
          const v = [tip[0] - corner[0], tip[1] - corner[1]]
          return (v[0] * axis[0] + v[1] * axis[1]) / (Math.hypot(v[0], v[1]) || 1) > 0.98 // within ~11°
        }
        const inner = []
        // An open end of a road that is not carried on past it (no offshoot there) stops AT its beacon, cut along
        // the line that leaves the corner there, the figure's own side carried on (the offshoot or connection):
        // run on along the road, the colour claimed road beyond the corner (Masunungure Lot 4: past C and D).
        const unit = (p, q) => { const l = Math.hypot(q[0] - p[0], q[1] - p[1]); return l > 0 ? [(q[0] - p[0]) / l, (q[1] - p[1]) / l] : null }
        const prevPt = [subjPt[prevIdx].px, subjPt[prevIdx].py]
        const nextPt = [subjPt[(last + 2) % n].px, subjPt[(last + 2) % n].py]
        // ...unless a line drawn there already carries the road's line on past the corner (a neighbour's boundary
        // along it, Masunungure Lot 2 at A and D): the colour then runs on along that offshoot to its end.
        const carriedOn = (corner, dir) => {
          const tol = COINCIDENT_TOL_MM * PT_PER_MM
          return neighbourSegs.some(([p, q]) => [[p, q], [q, p]].some(([from, to]) => {
            if (Math.hypot(from.px - corner[0], from.py - corner[1]) > tol) return false
            const d = [to.px - corner[0], to.py - corner[1]], l = Math.hypot(d[0], d[1])
            return l > tol && (d[0] * dir[0] + d[1] * dir[1]) / l > 0.98
          }))
        }
        const stopA = !roadSides.has(flankA) && !wantsEnd(i, 'from') && !carriedOn(a, [-ax[0], -ax[1]])
        const stopB = !roadSides.has(flankB) && !wantsEnd(last, 'to') && !carriedOn(bEnd, axEnd)
        // Past a corner where another road starts only when this road is carried on there (see `joined`).
        if (!stopA && (!roadSides.has(flankA) || (wantsEnd(i, 'from') && !joined(prevIdx)))) {
          if (contiguousSides.has(flankA)) {
            const prev = subjPt[(i - 1 + n) % n]
            // continuedStubTip: the stub keeps the road's own direction, so the colour runs on past the corner
            const stubTip = continuedStubTip(a, b, edgeStrip([prev.px, prev.py], a, CONTIG_STUB_PT, cen)[2])
            // Past the corner only where the offshoot carries on along the road's own line; a
            // neighbour that meets it at an angle ends the road AT the beacon, not in a sideways kink.
            if (alongRoad(a, stubTip, [-ax[0], -ax[1]])) inner.push(offshootTip(a, stubTip))
          } else {
            // Untagged flank: the neighbour's boundary is still drawn there if it abuts, so the
            // band still runs to its end; else straight past A by the nominal stub.
            inner.push(offshootTip(a, [a[0] - ax[0] * CONTIG_STUB_PT, a[1] - ax[1] * CONTIG_STUB_PT]))
          }
        }
        for (const k of chain) inner.push([subjPt[k].px, subjPt[k].py])
        inner.push(bEnd)
        if (!stopB && (!roadSides.has(flankB) || (wantsEnd(last, 'to') && !joined(last)))) {
          if (contiguousSides.has(flankB)) {
            const next = subjPt[(last + 2) % n]
            const stubTip = continuedStubTip(bEnd, aLast, edgeStrip(bEnd, [next.px, next.py], CONTIG_STUB_PT, cen)[3])
            if (alongRoad(bEnd, stubTip, axEnd)) inner.push(offshootTip(bEnd, stubTip))
          } else {
            inner.push(offshootTip(bEnd, [bEnd[0] + axEnd[0] * CONTIG_STUB_PT, bEnd[1] + axEnd[1] * CONTIG_STUB_PT]))
          }
        }
        q = continuesRun ? null : roadBandRibbon(inner, ROAD_STRIP_PT, cen, {
          startDir: stopA ? unit(prevPt, a) : null, endDir: stopB ? unit(nextPt, bEnd) : null,
        })
      }
      if (q && q.length >= 3) {
        doc.save()
          .fillColor(ann.role === 'road' ? ROAD_COLOR : SERVITUDE_BLUE)
          .fillOpacity(ann.role === 'road' ? ROAD_FILL_OPACITY : STRIP_FILL_OPACITY)
        doc.moveTo(q[0][0], q[0][1])
        for (let k = 1; k < q.length; k++) doc.lineTo(q[k][0], q[k][1])
        doc.closePath().fill()
        doc.restore()
        // Register the colour band as a label obstacle so vertex/neighbour letters get
        // placed CLEAR of it — the road/servitude fill must never sit behind lettering.
        for (let k = 0; k < q.length; k++) {
          const s = q[k], t = q[(k + 1) % q.length]
          labelObstacles.push([{ px: s[0], py: s[1] }, { px: t[0], py: t[1] }])
        }
      }
      if (ann.role === 'road') drawRoadOffshoots(doc, ann, i, { geometry, subjPt, joined, neighbourSegs, labelObstacles, connMarks, tf })
    } else if (ann.role === 'contiguous') {
      // Dashed outward stub at each abutting terminal (both when the neighbour spans the
      // side; one when it abuts near a single terminal). Which ends + the label anchor
      // come from the shared contiguousMarks helper.
      // A stub that would run along a connecting-data ray from the same beacon is
      // dropped: two marks one way make two claims a reader cannot tell apart.
      const st = edgeStrip(a, b, CONTIG_STUB_PT, cen) // st[3]=a+out, st[2]=b+out
      // Each stub keeps the direction of the figure's own adjacent side (see continuedStubTip), not the
      // perpendicular to the side it abuts.
      const pa = subjPt[(i - 1 + n) % n], pb = subjPt[(i + 2) % n]
      const tipA = continuedStubTip(a, [pa.px, pa.py], st[3])
      const tipB = continuedStubTip(b, [pb.px, pb.py], st[2])
      // Only a stub that runs along the ray (within STUB_RAY_CLASH_DEG) is one a reader cannot tell apart
      // from it; a stub leaving the beacon another way is kept (Scenic 1, stand 1345: B's connection runs
      // on south to DB, the 973/road boundary leaves B to the east).
      const clashes = (letter, corner, tip) => connMarks.some((m) => m.fromLetter === letter
        && stubAlongRay(corner, tip, tf(m.toYX)))
      const marks = contiguousMarks(a, b, ann.end, {
        from: clashes(geometry.vertices[i].letter, a, tipA),
        to: clashes(geometry.vertices[(i + 1) % n].letter, b, tipB),
      })
      // A stub whose line the neighbour's own boundary already draws is not
      // drawn again. The boundary says the neighbour is there AND where it
      // runs; the stub only said the first of those.
      const drawn = neighbourSegs.map(([p, q]) => ({ tail: [p.px, p.py], tip: [q.px, q.py] }))
      const dup = (from, to) => alreadyDrawnAlong(from, to, drawn, COINCIDENT_TOL_MM * PT_PER_MM)
      // Dashed through the shared helper rather than PDFKit's own dash: the
      // DXF writer has no linetype to match it with, so the two documents drew
      // this mark differently. Now both cut the same pattern.
      const on = ADJOINING_DASH_ON_MM * PT_PER_MM, off = ADJOINING_DASH_OFF_MM * PT_PER_MM
      doc.save().lineWidth(0.6).strokeColor('#000000')
      const stubs = []
      // Nor where a neighbour's own boundary leaves that corner outward (cornerLeaves): it shows where the
      // neighbour runs, so a stub in another direction would be a second, false line. The working plan draws
      // the one stub along that boundary too (spec.baseOffshoots), so the two sheets agree.
      const leaves = (k) => (cornerLeaves?.get(((k % n) + n) % n) ?? 0) > 0
      if (marks.stubFrom && !dup(a, tipA) && !leaves(i)) stubs.push([a, tipA])
      if (marks.stubTo && !dup(b, tipB) && !leaves(i + 1)) stubs.push([b, tipB])
      for (const [s0, s1] of stubs) {
        for (const [q0, q1] of dashSegments(s0, s1, on, off)) {
          doc.moveTo(q0[0], q0[1]).lineTo(q1[0], q1[1])
        }
      }
      if (stubs.length) doc.stroke()
      doc.restore()
      // Keep letters off the offshoot stubs too -- off the ones actually
      // drawn, so a suppressed stub does not go on holding ground.
      for (const [s0, s1] of stubs) {
        labelObstacles.push([{ px: s0[0], py: s0[1] }, { px: s1[0], py: s1[1] }])
      }
    }

    // Label the feature. Roads read ALONG the edge (rotated), just outside the strip;
    // servitude/contiguous keep the horizontal outward label (avoiding drawn lines).
    // A road side tagged with a width but no name is still a road, and named so (Masunungure Lot 3's 12 m road
    // along CD carried no name, and nothing was lettered there).
    if (ann.role === 'road' && !String(ann.label ?? '').trim()) ann = { ...ann, label: 'Road' }
    if (ann.label) {
      doc.save().font('Helvetica').fontSize(DIAGRAM_FONTS.label).fillColor('#000000')
      const labelText = ann.role === 'road' && ann.widthM > 0
        ? `${ann.label} ${formatSI(ann.widthM, 2)}m`
        : ann.label
      const labelW = doc.widthOfString(labelText)
      if (ann.role === 'road' || ann.role === 'servitude') {
        const ex = p2.px - p1.px, ey = p2.py - p1.py
        const len = Math.hypot(ex, ey) || 1
        let perpX = -ey / len, perpY = ex / len
        // Point the perpendicular OUTWARD (away from the figure centroid).
        if (perpX * (subjCentroid.px - mid.px) + perpY * (subjCentroid.py - mid.py) > 0) { perpX = -perpX; perpY = -perpY }
        let angleDeg = Math.atan2(ey, ex) * 180 / Math.PI
        if (angleDeg > 90 || angleDeg < -90) angleDeg += 180 // keep the text upright
        // Push the name out past the strip AND the vertex-letter band, so it clears
        // the figure vertex labels (which stay close to their beacons).
        const stripPt = ann.role === 'servitude' && ann.widthM > 0 ? ann.widthM * ptPerGroundM : ROAD_STRIP_PT
        // The name is set a little smaller than the lettering (ROAD_NAME_SCALE) and stands BEYOND the letters:
        // a vertex letter on a road side lands just outside the colour band, so the name's near edge is held
        // one letter-height plus two clearances past it. The letters then stay close to their beacons.
        const nameFs = DIAGRAM_FONTS.label * ROAD_NAME_SCALE
        doc.fontSize(nameFs)
        const nameW = doc.widthOfString(labelText)
        const off = stripPt + VERTEX_CLEARANCE_PT + DIAGRAM_FONTS.label + VERTEX_CLEARANCE_PT + nameFs / 2
        // The rotated box as obstacle segments (edges and both diagonals), so the vertex letters set later
        // keep clear of the road's name as they do of every other label.
        const boxObstacle = (cx, cy, w, h, deg) => {
          const th = deg * Math.PI / 180, c = Math.cos(th), sn = Math.sin(th)
          const corner = (dx, dy) => ({ px: cx + dx * c - dy * sn, py: cy + dx * sn + dy * c })
          const q = [corner(-w / 2, -h / 2), corner(w / 2, -h / 2), corner(w / 2, h / 2), corner(-w / 2, h / 2)]
          for (let k = 0; k < 4; k++) labelObstacles.push([q[k], q[(k + 1) % 4]])
          labelObstacles.push([q[0], q[2]], [q[1], q[3]])
        }
        // A run of road sides carrying the same name (and width) is ONE road: it is named once, the lettering
        // following the road round its bends. Named side by side, a road of short sides stacked its copies over
        // each other (Hertfordshire 525 Lot B: four "Road 31,49m" between B and E).
        const run = ann.role === 'road' ? roadRunOf(i) : [i]
        if (run.length > 1) {
          if (i === run[0]) {
            const pts = run.map((k) => [subjPt[k].px, subjPt[k].py])
            const lastK = run[run.length - 1]
            pts.push([subjPt[(lastK + 1) % n].px, subjPt[(lastK + 1) % n].py])
            // The outward side of the run, as seen walking it: left of travel on the page is (dy, -dx).
            const side = (ey * perpX - ex * perpY) > 0 ? 1 : -1
            const glyphs = [...labelText]
            // Slid along the road, from its middle outward, until no glyph touches a line or a name already set,
            // nor a connection ray with its distance lettered beside it (Lot B: E's ray to FSB and its 2 303,81m
            // ran through the name when it was centred).
            const P = (p) => ({ px: p[0], py: p[1] })
            const blockers = [
              { segs: subjSegs.concat(neighbourSegs, labelObstacles), pad: VERTEX_CLEARANCE_PT },
              { segs: connRays.map((r) => [P(r.tail), P(r.tip)]), pad: DIAGRAM_FONTS.label * 1.6 },
            ]
            const lay = clearLayoutAlongPath(offsetPolyline(pts, off, side), glyphs.map((ch) => doc.widthOfString(ch)),
              nameFs, blockers, nameFs / 2)
            lay.glyphs.forEach((g, k) => {
              doc.rotate(g.angleDeg, { origin: [g.x, g.y] })
              doc.text(glyphs[k], g.x - g.w / 2, g.y - nameFs / 2, { lineBreak: false })
              doc.rotate(-g.angleDeg, { origin: [g.x, g.y] })
              boxObstacle(g.x, g.y, g.w, nameFs, g.angleDeg)
            })
          }
        } else {
          // Kept between the lines leaving the side's two ends (offshoots, connection rays): a name longer than its
          // side ran across both (Masunungure Lot 4: "Road 12,00m" over D's ray and C's offshoot on an 18 m side).
          // Then it is set on two lines, the first nearer the road, and only if that still does not fit, smaller,
          // never under the 6 pt floor.
          const room = Math.max(0, len - 2 * VERTEX_CLEARANCE_PT)
          let fsN = nameFs
          doc.fontSize(fsN)
          let lines = ann.role === 'road' ? wrapToSide(labelText, room, (t) => doc.widthOfString(t)) : [labelText]
          const widest = () => Math.max(...lines.map((t) => doc.widthOfString(t)))
          if (ann.role === 'road' && widest() > room) {
            while (widest() > room && fsN > LABEL_FLOOR_PT) { fsN = Math.max(LABEL_FLOOR_PT, fsN - 0.5); doc.fontSize(fsN) }
          }
          const lineH = fsN * 1.15
          // Read top to bottom whichever way the side runs: where the letters' "up" points away from the road, the
          // first line is the one further out (Lot 3's CD read "12,00m" over "Road").
          const th = (angleDeg * Math.PI) / 180
          const upOut = Math.sin(th) * perpX - Math.cos(th) * perpY > 0
          const n = lines.length
          lines.forEach((t, k0) => {
            const k = upOut ? n - 1 - k0 : k0
            const o = off - nameFs / 2 + fsN / 2 + k * lineH
            const lx = mid.px + perpX * o, ly = mid.py + perpY * o
            const w = doc.widthOfString(t)
            doc.rotate(angleDeg, { origin: [lx, ly] })
            doc.text(t, lx - w / 2, ly - fsN / 2, { lineBreak: false })
            doc.rotate(-angleDeg, { origin: [lx, ly] })
            boxObstacle(lx, ly, w, fsN, angleDeg)
          })
        }
      } else deferred.push(() => {
        // Set AFTER the corner letters (the caller runs `deferred` once they are placed): a letter belongs next to
        // its beacon and has nowhere else to go, while a neighbour's name can stand anywhere along its side. Set
        // first, a name on a short side took the very spot its corners' letters needed (SR 237 stand 973: 1344,
        // on the 1,9 mm side REMA-1345A, pushed E and F 9 mm out, or into the stand).
        doc.layer('ADJOINING')
        doc.save().font('Helvetica').fontSize(DIAGRAM_FONTS.label).fillColor('#000000')
        // Centre the neighbour label on the abutting extent (whole side, or the tagged
        // half) rather than always the side midpoint.
        const m = contiguousMarks(a, b, ann.end)
        const anchor = { px: m.labelAnchor[0], py: m.labelAnchor[1] }
        const labelH = DIAGRAM_FONTS.label
        // Stand the label a CONSISTENT perpendicular margin off the boundary, whatever the
        // digit count. placeVertexLabel centres the box at (beaconR + gap + half) along the
        // outward normal; the box reaches back toward the line by `extent` (its half-size
        // projected onto that normal), so its near edge sits at gap + half - extent. Solve
        // that for a fixed CONTIG_LABEL_MARGIN — otherwise a narrow label like "88" nestles
        // onto a diagonal edge while a wider "404" gets pushed clear.
        // Straight out from the MIDDLE of the side, square to it. It used to run along the line from the figure's
        // centre through the midpoint, which is square to the side only on a symmetric figure: on any other the
        // name slid along the side toward one beacon and the two ends of the side were unequal.
        const sideX = b[0] - a[0], sideY = b[1] - a[1]
        const sideLen = Math.hypot(sideX, sideY) || 1
        let ox = -sideY / sideLen, oy = sideX / sideLen
        if (ox * (anchor.px - subjCentroid.px) + oy * (anchor.py - subjCentroid.py) < 0) { ox = -ox; oy = -oy }
        const extent = (labelW / 2) * Math.abs(ox) + (labelH / 2) * Math.abs(oy)
        const half = Math.max(labelW, labelH) / 2
        const gap = Math.max(2, CONTIG_LABEL_MARGIN + extent - half)
        const pos = placeVertexLabel(anchor, { px: anchor.px - ox, py: anchor.py - oy }, {
          beaconR: 0, gap, labelW, labelH,
          segments: subjSegs.concat(neighbourSegs, labelObstacles),
        })
        // A long name on a short or end-on side can run past the figure area into the margin or
        // over the neat line. Then it is set ALONG the boundary instead, upright, on the outward
        // side, like a road name: a rotated label's length lies out along the side, not across the sheet.
        const fits = !bounds || (pos.x >= bounds.x && pos.x + labelW <= bounds.x + bounds.width
          && pos.y >= bounds.y && pos.y + labelH <= bounds.y + bounds.height)
        // A name of more than one word ("973 Shurugwi Township", a neighbour of another township) is always set
        // along its side: set across the sheet it stands far out from a short side and reads as a note.
        const alongSide = /\s/.test(String(labelText).trim())
        if (fits && !alongSide) {
          doc.text(labelText, pos.x, pos.y)
          labelObstacles.push(...boxToSegs({ x: pos.x, y: pos.y, w: labelW, h: labelH }))
        } else {
          const ex = b[0] - a[0], ey = b[1] - a[1]
          const len = Math.hypot(ex, ey) || 1
          let perpX = -ey / len, perpY = ex / len
          if (perpX * (subjCentroid.px - anchor.px) + perpY * (subjCentroid.py - anchor.py) > 0) { perpX = -perpX; perpY = -perpY }
          let angleDeg = Math.atan2(ey, ex) * 180 / Math.PI
          if (angleDeg > 90 || angleDeg < -90) angleDeg += 180
          // A name longer than its side runs past the side's ends, over the offshoot stubs there (Lot B: Railway
          // Strip of Hertfordshire across H's and G's stubs). It is then set on two lines, broken at the space that
          // makes the longer line shortest, the first line nearer the side.
          const lines = wrapToSide(labelText, len, (t) => doc.widthOfString(t))
          const lineH = labelH * 1.15
          const th = angleDeg * Math.PI / 180, c = Math.cos(th), s = Math.sin(th)
          // Lines read top to bottom in the text's own frame: when outward is up that frame, the first line is the
          // farther one, so the pair still reads in order.
          const outwardIsDown = (-s * perpX + c * perpY) >= 0
          lines.forEach((line, k) => {
            const w = doc.widthOfString(line)
            const off = vertexBandPt + labelH / 2 + (outwardIsDown ? k : lines.length - 1 - k) * lineH
            const lx = anchor.px + perpX * off, ly = anchor.py + perpY * off
            doc.rotate(angleDeg, { origin: [lx, ly] })
            doc.text(line, lx - w / 2, ly - labelH / 2, { lineBreak: false })
            doc.rotate(-angleDeg, { origin: [lx, ly] })
            const corner = (dx, dy) => ({ px: lx + dx * c - dy * s, py: ly + dx * s + dy * c })
            const q = [corner(-w / 2, -labelH / 2), corner(w / 2, -labelH / 2), corner(w / 2, labelH / 2), corner(-w / 2, labelH / 2)]
            for (let j = 0; j < 4; j++) labelObstacles.push([q[j], q[(j + 1) % 4]])
          })
        }
        doc.restore()
      })
      doc.restore()
    }
  }
  return deferred
}

/**
 * Detail insets for the figure's sharp corners (interior angle under 30 degrees) where two or more
 * neighbours meet at the beacon: at the sheet's scale their names, the vertex letter and the stubs all
 * land on top of each other. The corner is redrawn magnified in a circle in free space, ringed on the
 * figure and joined to it by a dashed leader, with the neighbours named inside it.
 *
 * Planned BEFORE the main figure's letters are placed (the layout is in diagram/detailInset.js): the
 * ring, leader and circle go into `labelObstacles`, so the vertex letters and neighbour names set after
 * them keep clear of the inset instead of being drawn over it. Returns the plans, to paint later, and
 * the neighbours the insets name, whose labels the caller leaves off the main figure.
 */
function planDetailInsets(doc, ctx) {
  const { subjPt, neighbours, tf, denom, geometry, subjSegs, neighbourSegs, labelObstacles, bounds } = ctx
  const plans = [], taken = new Set()
  const insetDenom = insetDenominator(denom)
  const ring = subjPt.map((p) => [p.px, p.py])
  if (!insetDenom || !sharpVertices(ring).length) return { plans, taken }

  const fs = DIAGRAM_FONTS.label
  doc.font('Helvetica').fontSize(fs)
  const subjYX = geometry.vertices.map((v) => [v.y, v.x])
  // Only the parcels sharing a side with the figure: a parcel that meets it at a corner, or stands off it near
  // the corner (Scenic 1 stand 1694: 1344 at REMA, 1345 7,41 m off), is not magnified or named.
  const nbs = (neighbours ?? [])
    .filter((nb) => !isOutsideFigureFeature(nb) && sharesSide(nb?.geometry?.coordinates?.[0] ?? [], subjYX))
    .map((nb) => ({
      key: nb,
      stand: isRemainderFeature(nb) ? '' : String(nb?.properties?.stand ?? nb?.properties?.designation ?? ''),
      ring: (nb?.geometry?.coordinates?.[0] ?? []).map((q) => { const t = tf(q); return [t.px, t.py] }),
      contact: contactPoints(nb?.geometry?.coordinates?.[0] ?? [], subjYX).map((q) => { const t = tf(q); return [t.px, t.py] }),
    }))
    .filter((x) => x.ring.length >= 3)
  const asSeg = ([a, b]) => [[a.px, a.py], [b.px, b.py]]
  const letters = geometry.vertices.map((v) => v.letter)

  for (const i of sharpVertices(ring)) {
    const plan = planDetailInset({
      ring, i, nbs, denom, insetDenom, bounds, fs, letters, number: plans.length + 1,
      obstacles: [...subjSegs, ...neighbourSegs, ...labelObstacles].map(asSeg),
      widthOf: (t) => doc.widthOfString(t),
    })
    if (!plan) continue
    labelObstacles.push(...plan.blocks.map(([a, b]) => [{ px: a[0], py: a[1] }, { px: b[0], py: b[1] }]))
    plans.push(plan)
    for (const nb of plan.taken) taken.add(nb)
  }
  return { plans, taken }
}

/** Paints the planned insets: the circle with what is in it, the ring on the figure, the leader, the title. */
function paintDetailInsets(doc, plans) {
  const fs = DIAGRAM_FONTS.label
  for (const pl of plans) {
    doc.layer('DETAIL_INSET')
    doc.save().fillColor('#FFFFFF').circle(pl.c[0], pl.c[1], pl.R).fill().restore()
    const strokeAll = (segs) => { for (const [a, b] of segs) doc.moveTo(a[0], a[1]).lineTo(b[0], b[1]) }
    doc.save().dash(3, { space: 2 }).lineWidth(0.8).strokeColor('#000000')
    strokeAll(pl.nbSegs)
    doc.stroke().undash().restore()
    doc.save().lineWidth(1.2).strokeColor('#000000')
    strokeAll(pl.subjSegs)
    doc.stroke().restore()
    doc.save().lineWidth(0.8).strokeColor('#000000').fillColor('#FFFFFF')
    for (const q of pl.beacons) doc.circle(q[0], q[1], pl.beaconR).fillAndStroke()
    doc.restore()
    doc.font('Helvetica').fontSize(fs)
    for (const l of pl.labels) {
      doc.fillColor('#000000').text(l.text, l.x, l.y, { lineBreak: false })
    }
    doc.save().lineWidth(1).strokeColor('#000000').circle(pl.c[0], pl.c[1], pl.R).stroke().restore()
    doc.save().dash(2, { space: 1.5 }).lineWidth(0.6).strokeColor('#000000')
      .circle(pl.f[0], pl.f[1], pl.ringR).stroke()
      .moveTo(pl.leader[0][0], pl.leader[0][1]).lineTo(pl.leader[1][0], pl.leader[1][1]).stroke()
      .undash().restore()
    doc.fillColor('#000000')
    doc.text(pl.title, pl.titleBox.x, pl.titleBox.y, { lineBreak: false })
    doc.text(pl.caption, pl.captionBox.x, pl.captionBox.y, { lineBreak: false })
  }
}

function drawNorthArrow(doc, layout) {
  // The template's north arrow: true-north line, leaning grid-north line with its
  // barb, and the "T" and "N" either side of the line (see NORTH_ARROW_TEMPLATE).
  const G = northArrowGeometryPt(layout.northArrow)
  doc.save().lineWidth(0.8).strokeColor('#000')
  for (const [a, b] of G.segments) doc.moveTo(a[0], a[1]).lineTo(b[0], b[1]).stroke()
  doc.font('Helvetica').fontSize(G.labelHeightPt).fillColor('#000')
  for (const l of G.labels) doc.text(l.text, l.at[0], l.at[1] - G.labelHeightPt, { lineBreak: false })
  doc.restore()
}

function drawApprovedBox(doc, layout) {
  const R = layout.approved
  // No box outline; contents centred within the approval region.
  const ctr = { width: R.width, align: 'center' }
  doc.save().font('Helvetica').fontSize(DIAGRAM_FONTS.approved).fillColor('#000')
  // Wider gaps leave room to sign above "for Surveyor-General" and to enter the date.
  doc.text('Approved', R.x, R.y + APPROVED_ROWS.approved, ctr)
  doc.text('for Surveyor-General', R.x, R.y + APPROVED_ROWS.surveyorGeneral, ctr)
  doc.text('Date ....................', R.x, R.y + APPROVED_ROWS.date, ctr)
  doc.restore()
}

function drawScaleBar(doc, layout, denom) {
  const R = layout.scaleBar
  // Same SI 727 bar as the general plan, from the same source: ten 2 m
  // graduations left of 0 over 20 m, 20 m and 40 m right, two horizontal rules,
  // the majors labelled above. The diagram used to draw its own bar — five
  // subdivisions left of 0, 4pt tall, 0.75pt rules — which read nothing like the
  // plan's.
  // Its figures, unit and caption are set at the statement's size, like the rest of the diagram's writing.
  const textMm = DIAGRAM_FONTS.statement * 25.4 / 72
  const L = scaleBarLayout(denom, { labelHeightMm: textMm, captionHeightMm: textMm })
  for (const w of L.warnings) console.warn(`[scale bar] ${w}`)
  const { X, Y, textTop, pt } = scaleBarFrame(L, R)

  doc.save().strokeColor('#000').fillColor('#000').font('Helvetica')
  for (const h of L.horizontals) {
    doc.lineWidth(pt(h.weightMm)).moveTo(X(h.x0Mm), Y(h.yMm)).lineTo(X(h.x1Mm), Y(h.yMm)).stroke()
  }
  for (const v of L.verticals) {
    doc.lineWidth(pt(v.weightMm)).moveTo(X(v.xMm), Y(v.y0Mm)).lineTo(X(v.xMm), Y(v.y1Mm)).stroke()
  }
  for (const t of L.labels) {
    doc.fontSize(pt(t.heightMm)).text(t.text, X(t.xMm) - doc.widthOfString(t.text) / 2,
      textTop(t.yMm, t.heightMm), { lineBreak: false })
  }
  doc.fontSize(pt(L.unitLabel.heightMm))
    .text(L.unitLabel.text, X(L.unitLabel.xMm), textTop(L.unitLabel.yMm, L.unitLabel.heightMm),
      { lineBreak: false })
  doc.fontSize(pt(L.caption.heightMm))
    .text(L.caption.text, X(L.caption.xMm) - doc.widthOfString(L.caption.text) / 2,
      textTop(L.caption.yMm - L.caption.heightMm, L.caption.heightMm), { lineBreak: false })
  doc.restore()
}

function drawStatement(doc, layout, geometry, metadata) {
  const R = layout.statement
  const seq = buildFigureRepresents(geometry)
  const area = formatDiagramArea(geometry.area)
  // Name the SELECTED parcel (subject). A bare stand number is expanded to
  // "STAND <n> <locality>" using the project designation's locality suffix.
  const designation = resolveStatementDesignation(geometry.designation, geometry.stand, metadata.designation, metadata.parentProperty)
  // The parent clause is appended by statementDesignation, which drops any
  // duplicate "… of <parent>" already present in the designation.
  const desigText = placeCase(statementDesignation(designation, metadata.parentProperty))
  // Survey date arrives as metadata.date from the frontend; accept either key.
  const surveyDate = metadata.surveyDate ?? metadata.date
  doc.save().font('Helvetica').fontSize(DIAGRAM_FONTS.statement).fillColor('#000')
  doc.text('The figure', R.x, R.y)
  doc.text('represents', R.x, R.y + 11)
  // Sequence and area figure are centred over the full statement width, which shares
  // the content axis with the scale bar above — so both sit directly under it (area
  // under "A.B.C…A"); "of land called" is right-aligned on the area line.
  doc.text(`${seq}`, R.x, R.y, { width: R.width, align: 'center' })
  doc.text(area, R.x, R.y + 12, { width: R.width, align: 'center' })
  doc.text('of land called', R.x, R.y + 12, { width: R.width, align: 'right' })
  // Designation dominates at 11pt, but must stay on ONE row: shrink to fit R.width
  // (down to a 7.5pt floor) so a long name never wraps into the "situate" line below.
  doc.font('Helvetica')
  let desigSize = 11
  doc.fontSize(desigSize)
  while (desigSize > 7.5 && doc.widthOfString(desigText) > R.width) {
    desigSize -= 0.5
    doc.fontSize(desigSize)
  }
  doc.text(desigText, R.x, R.y + 30, { width: R.width, align: 'center', lineBreak: false })
  // The designation is underlined, as the surveyor writes it.
  const desigW = doc.widthOfString(desigText)
  const uy = R.y + 30 + desigSize * 0.92
  doc.lineWidth(0.5).strokeColor('#000')
    .moveTo(R.x + (R.width - desigW) / 2, uy).lineTo(R.x + (R.width + desigW) / 2, uy).stroke()
  // Same 9pt as the "The figure … of land called" block above.
  doc.font('Helvetica').fontSize(DIAGRAM_FONTS.statement).text(
    `situate in the district of ${placeCase(metadata.district)}.`, R.x, R.y + 44)
  // Extra row above "Surveyed … by me" (below "situate in the district of …") for
  // visual separation.
  doc.text(`Surveyed in ${metadata.surveyedIn || (surveyDate ? new Date(surveyDate).toLocaleString('en', { month: 'long', year: 'numeric' }) : '')} by me`, R.x, R.y + 61)
  // "Land Surveyor" drops to its own line (right-aligned as before), leaving the
  // row between it and "Surveyed … by me" for the surveyor's signature.
  doc.text('Land Surveyor', R.x, R.y + 81, { width: R.width, align: 'right' })
  doc.restore()
}

// Spread a single line's words across `width` (full justification). PDFKit's
// align:'justify' never stretches a paragraph's last line, so a one-liner needs
// manual word spacing.
function drawJustifiedLine(doc, text, x, y, width) {
  const words = String(text).split(/\s+/).filter(Boolean)
  if (words.length === 0) return
  if (words.length === 1) { doc.text(words[0], x, y, { lineBreak: false }); return }
  const wordsW = words.reduce((s, w) => s + doc.widthOfString(w), 0)
  const gap = Math.max(0, (width - wordsW) / (words.length - 1))
  let cx = x
  for (const w of words) {
    doc.text(w, cx, y, { lineBreak: false })
    cx += doc.widthOfString(w) + gap
  }
}

// Even 4-row baseline grid for a reference cell of height [top..bottom]. Shared by
// all three columns so their text lines up row-for-row.
function refRowY(top, bottom) {
  const row = (bottom - top) / 4                     // even line band over the cell height
  return (i) => top + row * i + (row - DIAGRAM_FONTS.grid) / 2        // centre a REF_FONT line in its band
}

// Render a top-band reference cell (parent diagram / original title diagram) on the
// shared 4-row grid:
//   1. <line1>                        full-justified across the cell
//   2. "No. <no>" .......... "annexed to"  ("annexed to" right-justified, padded)
//   3. <annexedTo> (deed type)        left-justified, only when available
//   4. "No. <deedNo>"                 starting at the cell's horizontal centre
function drawDiagramRefCell(doc, { xLeft, xRight, top, bottom, pad, line1, no, annexedTo, deedNo }) {
  const cx = xLeft + pad
  const cw = (xRight - xLeft) - 2 * pad
  const y = refRowY(top, bottom)
  const rightPad = 4
  drawJustifiedLine(doc, line1, cx, y(0), cw)
  doc.text(`No. ${no}`, cx, y(1), { lineBreak: false })
  doc.text('annexed to', cx, y(1), { width: cw - rightPad, align: 'right' })
  // Deed type on row 3 only when present ("if available"); the deed-No. row anchors at
  // the cell centre and shows the number when present ("No. " alone otherwise).
  if (annexedTo) doc.text(annexedTo, cx, y(2), { lineBreak: false })
  doc.text(`No. ${deedNo}`, xLeft + (xRight - xLeft) / 2, y(3), { lineBreak: false })
}

function drawReferenceGrid(doc, layout, grid) {
  const R = layout.refGrid
  const W = R.width, H = R.height
  const B = layout.border
  const bottom = B.y + B.height
  // Left column takes ~33%; the remaining ~67% runs to the right neat-line (xR) and
  // holds a parent | original-title band on top, then the full-width File|G.P.|S.R.
  // and Compilation rows.
  const x0 = R.x, x1 = R.x + W / 3, xR = B.x + B.width
  const x2 = x1 + (xR - x1) / 2                              // parent | original-title (top band)
  const t1 = x1 + (xR - x1) / 3, t2 = x1 + 2 * (xR - x1) / 3 // File | G.P. | S.R. thirds
  // Compilation is a short row anchored on the bottom neat-line. The File|G.P.|S.R.
  // row keeps its height; the parent/original-title band above grows to absorb the
  // space freed by the shorter compilation row.
  const COMP_H = 14
  const r3 = bottom - COMP_H                  // compilation row top
  const r2 = r3 - H * 0.25                     // File|G.P.|S.R. row top / top band bottom
  const compCenterY = r3 + (COMP_H - DIAGRAM_FONTS.grid) / 2    // vertical centre of a grid-font line in the row

  doc.save().lineWidth(0.5).strokeColor('#000')
  // Top border (full width) + the left-column divider (full height).
  doc.moveTo(B.x, R.y).lineTo(B.x + B.width, R.y).stroke()
  doc.moveTo(x1, R.y).lineTo(x1, bottom).stroke()
  // Parent | original-title split — top band only (down to r2).
  doc.moveTo(x2, R.y).lineTo(x2, r2).stroke()
  // Full-width rules above File|G.P.|S.R. (r2) and above Compilation (r3), and the
  // two dividers splitting the File|G.P.|S.R. row into three equal cells.
  doc.moveTo(x1, r2).lineTo(xR, r2).stroke()
  doc.moveTo(x1, r3).lineTo(xR, r3).stroke()
  doc.moveTo(t1, r2).lineTo(t1, r3).stroke()
  doc.moveTo(t2, r2).lineTo(t2, r3).stroke()

  doc.font('Helvetica').fontSize(DIAGRAM_FONTS.grid).fillColor('#000')
  const pad = 3
  const wL = (x1 - x0) - 2 * pad
  // Left column — the current diagram's annexation, on the same row grid as the
  // parent/original-title cells (row 0 aligns across all three columns). "No." and
  // "dated" share row 1, with "dated" starting at the column's horizontal centre; both
  // values are filled by the SG office after lodgment, so they stay blank (labels only).
  const lY = refRowY(R.y, r2)
  const colMid = x0 + (x1 - x0) / 2
  doc.text('This diagram is annexed to', x0 + pad, lY(0), { width: wL })
  doc.text('No.', x0 + pad, lY(1), { lineBreak: false })
  doc.text('dated', colMid, lY(1), { lineBreak: false })
  // Right-aligned within the left column, vertically level with the centred
  // "Compilation :" in the short bottom row.
  doc.text('Surveyor-General', x0 + pad, compCenterY, { width: wL, align: 'right' })
  // Top band: parent-diagram cell (left) and original-title cell (right), both on the
  // same 4-row layout. Each cell has its own deed type + No. (deed type shown only when
  // available) — they're often different documents, so they're captured independently.
  drawDiagramRefCell(doc, {
    xLeft: x1, xRight: x2, top: R.y, bottom: r2, pad,
    line1: 'The immediate parent diagram is', no: grid.parentDiagramNo,
    annexedTo: grid.parentDiagramAnnexedTo, deedNo: grid.deedOfTransferNo,
  })
  drawDiagramRefCell(doc, {
    xLeft: x2, xRight: xR, top: R.y, bottom: r2, pad,
    line1: 'The original title diagram is', no: grid.originalTitleDiagramNo,
    annexedTo: grid.originalTitleAnnexedTo, deedNo: grid.originalTitleDeedNo,
  })
  // File | G.P. | S.R. row: each entry left-justified in its own column cell,
  // vertically centred in the row.
  const fileCenterY = r2 + ((r3 - r2) - DIAGRAM_FONTS.grid) / 2
  doc.text(`File : ${grid.fileNo}`, x1 + pad, fileCenterY, { lineBreak: false })
  doc.text(`G.P. : ${grid.gpNo}`, t1 + pad, fileCenterY, { lineBreak: false })
  doc.text(`S.R. : ${grid.srNo}`, t2 + pad, fileCenterY, { lineBreak: false })
  // Compilation left-justified, vertically centred in its short bottom row.
  doc.text(`Compilation : ${grid.compilation}`, x1 + pad, compCenterY, { lineBreak: false })
  doc.restore()
}

export async function generateDiagramPDF(options, logger) {
  const { parcels, metadata = {}, scale: requestedScale } = options
  const sheetSize = options.sheetSize === 'A3' ? 'A3' : 'A4'
  const features = parcels?.features ?? []
  const subjectId = String(metadata.subjectParcelId ?? '')
  const subject = features.find((f) => String(f.properties?.id) === subjectId)
  if (!subject) {
    throw new Error(`Diagram: subject parcel not found (subjectParcelId=${subjectId})`)
  }
  // The surveyor's cadastral base adds the outlines of parcels the project does not hold (another
  // survey's stands: SR 236's 1345, 1344 and 1694 beside SR 237's 973). Who abuts is still decided by
  // touching the figure, below; the base only supplies outlines (docs/ABUTTING_BASE_LAYER_DESIGN.md §9 step 3).
  // A base parcel holding the subject (the land it was cut from) or lying within it is not a neighbour.
  const ringYX = (f) => (f?.geometry?.coordinates?.[0] ?? []).map((c) => normalizeCapeLoYX(c[0], c[1]))
  const subjectYX = ringYX(subject)
  const baseNeighbours = (options.baseParcels ?? []).filter((f) => String(f?.properties?.id) !== subjectId
    && !parentOrPart(subjectYX, ringYX(f)))
  const neighbours = features.filter((f) => f !== subject).concat(baseNeighbours)

  const dims = pageDimsPt(sheetSize)
  const margins = marginsPt()
  const layout = computeDiagramLayout({ pageWidthPt: dims.width, pageHeightPt: dims.height, margins })

  // Every beacon of the request, for the straight-line rule (a side on a line of beacons prints the line's direction).
  const linePoints = (options.beacons?.features ?? []).map((f) => {
    const c = f?.geometry?.coordinates
    if (!Array.isArray(c)) return null
    const [y, x] = normalizeCapeLoYX(c[0], c[1])
    return { y: Number(y), x: Number(x) }
  }).filter(Boolean)
  const geometry = deriveSubjectGeometry(subject, { linePoints })
  // 10 m offset buffer of the subject; the figure is sized to it so only a thin
  // ring of surrounding context is shown (falls back to the subject extent).
  let buffer = []
  try {
    buffer = bufferRing(subject?.geometry?.coordinates?.[0] ?? [])
  } catch (e) {
    logger?.warn?.(`[Diagram] buffer failed: ${e?.message}`)
  }
  const extent = buffer.length ? ringExtent(buffer) : parcelExtent(subject)

  // --- Reflow the mid-page blocks around the *actual* table height. ---
  // The fixed table band is sized for the largest parcels; a typical short table
  // leaves it mostly empty. Anchor the Description-of-Beacons and Approval blocks
  // just below the real table bottom, then let the figure grow upward into the
  // reclaimed space, with the figure + scale bar centred as a group between the
  // blocks and the "The figure ..." statement.
  const sidesTable = buildSidesTable(geometry, options.beacons)
  // Resolved before ANY of this is drawn. A connection decides things beyond its own mark: which beacons keep an
  // abutment stub, which neighbour edges it covers, and which beacons the Description of Beacons must name.
  const { marks: connMarks } = resolveConnections({
    geometry, beacons: options.beacons, connections: metadata.connections,
  })
  // The corners AND the beacons the connections tie to, each under its letter.
  const beaconGroups = buildBeaconDescription(geometry, options.beacons, 0.5,
    connMarks.map((m) => ({ letter: m.letter, toBeacon: m.toBeacon })))
  const tableRows = Math.max(sidesTable.coordinateRows.length, sidesTable.sideRows.length)
  const tableBottom = tableBottomY(layout.table.y, tableRows)
  const BEACON_DESC_GAP = 8
  layout.beaconDesc = { ...layout.beaconDesc, y: tableBottom + BEACON_DESC_GAP }
  layout.approved = { ...layout.approved, y: tableBottom + BEACON_DESC_GAP }
  // Visual bottom of the two blocks: the Approval text runs to APPROVED_CONTENT_H (three rows with the
  // signature gap), the beacon list to a heading + one row per description group; take the lower.
  const approvalContentH = APPROVED_CONTENT_H
  const beaconContentH = beaconDescriptionHeight(beaconGroups, layout.beaconDesc.width)
  const blocksBottom = tableBottom + BEACON_DESC_GAP + Math.max(approvalContentH, beaconContentH)
  // Region for the figure + scale bar group: below the blocks, above the statement.
  // Centre the group with equal top/bottom margins; reserve the scale bar's band and
  // a small gap beneath the figure.
  const REGION_MARGIN = 10
  const FIG_SCALE_GAP = 6
  const scaleBarH = layout.scaleBar.height
  const regionH = layout.statement.y - blocksBottom
  // The figure gets whatever the region leaves, floored at 140pt so a cramped
  // sheet still shows something. The floor is CLAMPED to the region, not allowed
  // to exceed it: `Math.max(140, available)` alone could hand back a figure
  // taller than the space between the blocks and the statement, which pushed the
  // scale bar past the statement and down the page. Prefer the cramped-but-legal
  // figure over a comfortable one that displaces the bar.
  const availableH = regionH - 2 * REGION_MARGIN - FIG_SCALE_GAP - scaleBarH
  const figureH = Math.max(Math.min(140, Math.max(0, availableH)), availableH)
  layout.figure = { ...layout.figure, y: blocksBottom + REGION_MARGIN, height: figureH }
  layout.scaleBar = { ...layout.scaleBar, y: layout.figure.y + figureH + FIG_SCALE_GAP }
  // The figure box was just re-fitted vertically to the block stack, so the
  // arrow's mid-height centring has to be recomputed against the new height —
  // it cannot stay where computeDiagramLayout put it. Its x stays in the
  // gutter the layout reserved.
  layout.northArrow = {
    ...layout.northArrow,
    y: layout.figure.y + (layout.figure.height - layout.northArrow.height) / 2,
  }

  // A connection reaches past the figure by a fixed length on PAPER (its ray, distance, arrowhead and the far
  // beacon's letter), which the ground extent does not know. From a corner on the edge of the figure box it ran onto
  // the scale bar (Scenic 1: SLE -> DB, 455,67 m, straight down from the bottom corner). The figure is fitted with
  // each connection's far end as it is drawn at the scale being tried; a changed scale changes that reach, so the
  // fit is repeated until the scale settles.
  const connectionExtent = (d) => connectionReachExtent(extent, connMarks, d)
  let fitted = extent
  let { denom, label, escalatedFrom } = pickDiagramScale(extent, layout.figure, requestedScale)
  for (let i = 0; i < 4 && connMarks.length; i++) {
    fitted = connectionExtent(denom)
    const next = pickDiagramScale(fitted, layout.figure, requestedScale)
    if (next.denom === denom) break
    ;({ denom, label } = next)
    escalatedFrom = next.escalatedFrom ?? escalatedFrom
    fitted = connectionExtent(denom)
  }
  const tf = makeTransform(fitted, layout.figure, denom)
  logger?.info?.(
    `[Diagram] scale 1:${denom}` +
    (escalatedFrom ? ` (escalated from a requested 1:${escalatedFrom} that would not fit)` : '') +
    ` — figure box ${layout.figure.width.toFixed(0)}x${layout.figure.height.toFixed(0)}pt,` +
    ` drawing ${tf.drawW.toFixed(0)}x${tf.drawH.toFixed(0)}pt`
  )
  // The figure box does not clip, so a drawing taller than its box is drawn over
  // whatever sits below — which is the scale bar, 6pt under the box's bottom.
  // Assert the real geometry rather than trusting the scale picker, and say
  // exactly how far it overruns so this is diagnosable from a log.
  const barTop = layout.scaleBar.y
  if (tf.bottomPt > barTop) {
    logger?.warn?.(
      `[Diagram] ⚠️ figure overruns the scale bar by ${(tf.bottomPt - barTop).toFixed(0)}pt ` +
      `at 1:${denom} (box ${layout.figure.height.toFixed(0)}pt, drawing ${tf.drawH.toFixed(0)}pt)`
    )
  }

  const pdfDoc = new PDFDocument({ size: [dims.width, dims.height], margin: 0 })
  const bufferPromise = docToBuffer(pdfDoc)
  // Tests (and only tests) ask for the drawing as page-space operations, to hold the DXF to it.
  const recorder = options.recordOps ? recordPdfOps(pdfDoc) : null
  // Every label and line in black; outside the recorder so the DXF written from its ops is black too.
  const doc = blackInk(recorder ? recorder.doc : pdfDoc)
  // Names the part of the diagram being drawn (the DXF puts each part on its own layer). A no-op
  // on a plain PDF document, which has no layers.
  if (!recorder) pdfDoc.layer = function () { return this }

  // Neat-line border (35mm left, 15mm other margins); content sits inside it.
  doc.layer('BORDER')
  doc.save().lineWidth(1).strokeColor('#000')
  doc.rect(layout.border.x, layout.border.y, layout.border.width, layout.border.height).stroke()
  doc.restore()

  // Page furniture from the surveyor's template: the deductions notice above the
  // neat line and the binding-margin note, reading upward, at its left.
  {
    const B = layout.border
    doc.save().font('Helvetica').fontSize(FURNITURE_FONT_PT).fillColor('#000000')
    doc.text(DEDUCTIONS_NOTE, B.x, B.y - DEDUCTIONS_GAP_PT - FURNITURE_FONT_PT, { lineBreak: false })
    const bw = doc.widthOfString(BINDING_MARGIN_NOTE)
    const cx = B.x - BINDING_NOTE_OFFSET_PT, cy = B.y + B.height / 2
    doc.rotate(-90, { origin: [cx, cy] })
    doc.text(BINDING_MARGIN_NOTE, cx - bw / 2, cy - FURNITURE_FONT_PT, { lineBreak: false })
    doc.restore()
  }

  // Abutting neighbours: clip to the 10 m buffer, faint outline + label at the
  // clipped strip. The whole-site OUTSIDE FIGURE parcel is excluded; parcels that
  // don't reach the buffer clip to nothing and are omitted, and so is one that
  // reaches the buffer without touching the figure: it does not abut (Scenic 1,
  // stand 1345: 1694 stood 7,41 m off beyond 1344 and was named as if it did).
  doc.layer('NEIGHBOURS')
  doc.font('Helvetica').fontSize(DIAGRAM_FONTS.label).fillColor('#000000')
  const neighbourSegs = [] // drawn neighbour line segments (pt) — labels avoid these
  const neighbourLabels = [] // { anchor, text } drawn after the subject, placed outward
  const connRays = connMarks.map((m) => {
    const from = tf(m.fromYX), to = tf(m.toYX)
    const g = connectionMark([from.px, from.py], [to.px, to.py],
      connectionRayLength(doc, m, from, to, denom), CONNECTION_ARROW_MM * PT_PER_MM,
      CONNECTION_ARROW_HALF_MM * PT_PER_MM)
    return g && { tail: g.tail, tip: g.tip }
  }).filter(Boolean)
  const rayTol = COINCIDENT_TOL_MM * PT_PER_MM
  // A neighbour's boundary that leaves one of the figure's corners is drawn as that corner's stub: dashed as a
  // contiguous stub, at least a stub long (as far as the boundary runs), wherever the 10 m strip cut it shorter.
  // The working plan draws the same line at the same length (spec.baseOffshoots); at 1:4000 the strip alone gave
  // SR 237's 97Z a 2,5 mm sliver against the working plan's 8,4 mm stub. cornerLeaves counts, per corner, the
  // boundaries leaving it outward, so the square-off stub is not drawn there as well.
  const cornerPts = geometry.vertices.map((v) => tf([v.y, v.x]))
  const cornerLeaves = new Map()
  const cornerStubs = []
  const cornerTol = COINCIDENT_TOL_MM * PT_PER_MM
  const cornerAt = (p) => cornerPts.findIndex((c) => Math.hypot(c.px - p.px, c.py - p.py) <= cornerTol)
  // A point part-way along one of the figure's sides (not a corner): the side's index, or -1. A neighbour's boundary
  // can leave the figure there: SR 237 stand 973's side SLE-97Z runs straight through REMA and 1345A, where 1694,
  // 1344 and 1345 divide, and those beacons are not corners of 973.
  const sideAt = (p) => {
    const nC = cornerPts.length
    for (let i = 0; i < nC; i++) {
      const a = cornerPts[i], b = cornerPts[(i + 1) % nC]
      const L2 = (b.px - a.px) ** 2 + (b.py - a.py) ** 2
      if (!(L2 > 0)) continue
      const t = ((p.px - a.px) * (b.px - a.px) + (p.py - a.py) * (b.py - a.py)) / L2
      if (t <= 0 || t >= 1) continue
      if (Math.hypot(p.px - (a.px + t * (b.px - a.px)), p.py - (a.py + t * (b.py - a.py))) <= cornerTol) return i
    }
    return -1
  }
  /** The stub a neighbour's edge piece [p, q] makes where it leaves the figure (at a corner, or part-way along a
   *  side), or null when it leaves it nowhere. `k` is the corner's index, -1 for a point on a side. */
  const cornerStubOf = (p, q, nbRingPt) => {
    let k = cornerAt(p), from = p, to = q
    if (k < 0) { k = cornerAt(q); from = q; to = p }
    let side = -1
    if (k < 0) {
      from = p; to = q; side = sideAt(p)
      if (side < 0) { from = q; to = p; side = sideAt(q) }
      if (side < 0) return null
    }
    const len = Math.hypot(to.px - from.px, to.py - from.py)
    if (!(len > 0)) return null
    const ux = (to.px - from.px) / len, uy = (to.py - from.py) / len
    // Along one of the figure's own sides it is that side, not a stub.
    const nC = cornerPts.length
    const along = k >= 0
      ? [cornerPts[(k + 1) % nC], cornerPts[(k - 1 + nC) % nC]]
      : [cornerPts[side], cornerPts[(side + 1) % nC]]
    for (const nb of along) {
      const l = Math.hypot(nb.px - from.px, nb.py - from.py) || 1
      if (((nb.px - from.px) * ux + (nb.py - from.py) * uy) / l > Math.cos((2 * Math.PI) / 180)) return null
    }
    // As far as the boundary itself runs from the corner (the next vertex of the neighbour's ring that way).
    let reach = Infinity
    for (const v of nbRingPt) {
      const dx = v.px - from.px, dy = v.py - from.py
      const along = dx * ux + dy * uy
      if (along > cornerTol && Math.abs(dx * uy - dy * ux) <= cornerTol) reach = Math.min(reach, along)
    }
    const L = Math.min(reach, Math.max(len, CONTIG_STUB_PT))
    return { k, from, tip: { px: from.px + ux * L, py: from.py + uy * L } }
  }

  if (buffer.length) {
    for (const nb of neighbours) {
      if (isOutsideFigureFeature(nb)) continue
      const nbRing = nb?.geometry?.coordinates?.[0] ?? []
      // Only a parcel sharing a side with the figure is drawn (its offshoots) and named; one meeting it at a
      // corner only, or standing off it, is no neighbour of the figure.
      const stretch = sharedStretch(nbRing, geometry.vertices.map((v) => [v.y, v.x]))
      if (!stretch) continue
      const strips = clipRingToPolygon(nbRing, buffer)
      if (!strips.length) continue
      // Draw only the real neighbour boundary edges within the buffer — not the
      // artificial clip line along the buffer boundary.
      doc.save().dash(4, { space: 2.5 }).lineWidth(1).strokeColor('#000000')
      const nbRingPt = nbRing.map((p) => tf(p))
      for (const strip of strips) {
        for (const [a, b] of neighbourBoundaryEdges(strip, nbRing)) {
          const pa = tf(a), pb = tf(b)
          // Where a connecting ray already runs along this edge, the ray wins.
          if (alreadyDrawnAlong([pa.px, pa.py], [pb.px, pb.py], connRays, rayTol)) continue
          // A boundary two neighbours share is drawn once: drawn by both, walked opposite ways, the two
          // dash patterns filled each other's gaps and it printed solid (Scenic 1, stand 1343: 1344A-REMA,
          // the 1344/1694 boundary running on from B).
          if (alreadyDrawnAlong([pa.px, pa.py], [pb.px, pb.py],
            neighbourSegs.map(([p, q]) => ({ tail: [p.px, p.py], tip: [q.px, q.py] })), rayTol)) continue
          const cs = cornerStubOf(pa, pb, nbRingPt)
          if (cs) {
            if (alreadyDrawnAlong([cs.from.px, cs.from.py], [cs.tip.px, cs.tip.py],
              neighbourSegs.map(([p, q]) => ({ tail: [p.px, p.py], tip: [q.px, q.py] })), rayTol)) continue
            cornerStubs.push(cs)
            if (cs.k >= 0) cornerLeaves.set(cs.k, (cornerLeaves.get(cs.k) ?? 0) + 1)
            neighbourSegs.push([cs.from, cs.tip])
            continue
          }
          // A piece that leaves the figure nowhere and is shorter than a stub is a sliver the 10 m strip cut off a
          // boundary beyond the figure (Scenic 1 stand 1345: 1344's REMA-102B, starting 1,9 m past A, printed
          // as a 1 mm tick at the end of A's offshoot).
          if (Math.hypot(pb.px - pa.px, pb.py - pa.py) < CONTIG_STUB_PT) continue
          doc.moveTo(pa.px, pa.py).lineTo(pb.px, pb.py)
          neighbourSegs.push([pa, pb])
        }
      }
      doc.stroke().undash().restore()
      // The remaining extent's boundary is context worth drawing, but its NAME
      // is not the renderer's to add: the surveyor letters it themselves as a
      // tagged contiguous side, and both appearing puts REM on the sheet twice.
      // At the middle of the side it shares with the figure, set outward from there (as a contiguous side's name
      // is): the strip's centre slid toward a corner where the strip is widest (1344 of Scenic 1, pressed
      // against REMA on stand 1694's diagram).
      const midYX = [(stretch.from[0] + stretch.to[0]) / 2, (stretch.from[1] + stretch.to[1]) / 2]
      // ...unless that side carries no tag at all: the remainder is then named "Rem." (Masunungure Lots 2 and 3,
      // whose sides along the remainder were left untagged, showed nothing there). A tagged side keeps its tag
      // alone, so the remainder is never named twice.
      const stand = isRemainderFeature(nb)
        ? (onTaggedSide(midYX, geometry.vertices, metadata.sideAnnotations) ? '' : 'Rem.')
        : (nb.properties?.stand ?? nb.properties?.designation ?? '')
      if (stand) {
        // Defer drawing: placed outward, line-avoiding, once all segments are known.
        // A parcel along a side tagged as a road IS that road (Masunungure Lot 1: the road digitised as a parcel
        // "ROAD" along DA). The road band and its name already say so; naming the parcel too put a third road
        // name beside the side.
        if (!onRoadSide(midYX, geometry.vertices, metadata.sideAnnotations)) {
          neighbourLabels.push({ anchor: tf(midYX), text: String(stand), nb, ring: nbRingPt })
        }
      }
    }
  }

  // The neighbours' boundaries at the figure's corners, dashed as the contiguous stubs are (same helper, so the
  // DXF cuts the same pattern).
  if (cornerStubs.length) {
    const on = ADJOINING_DASH_ON_MM * PT_PER_MM, off = ADJOINING_DASH_OFF_MM * PT_PER_MM
    doc.save().lineWidth(0.6).strokeColor('#000000')
    for (const { from, tip } of cornerStubs) {
      for (const [q0, q1] of dashSegments([from.px, from.py], [tip.px, tip.py], on, off)) doc.moveTo(q0[0], q0[1]).lineTo(q1[0], q1[1])
    }
    doc.stroke().restore()
  }

  // Subject: bold outline, beacon circles at each vertex, lettered vertices.
  const subjPt = geometry.vertices.map((v) => tf([v.y, v.x]))
  // Green inner figure-border band: fill the ring between the boundary and an
  // inward offset (even-odd rule) so only a ~1.3 mm band inside the edge is tinted.
  const inner = offsetPolygonPt(subjPt.map((p) => [p.px, p.py]), -INNER_BAND_PT)
  doc.layer('FIGURE_BAND')
  if (inner.length) {
    doc.save().fillColor(FIGURE_GREEN)
    doc.moveTo(subjPt[0].px, subjPt[0].py)
    for (let i = 1; i < subjPt.length; i++) doc.lineTo(subjPt[i].px, subjPt[i].py)
    doc.closePath()
    for (const ring of inner) {
      doc.moveTo(ring[0][0], ring[0][1])
      for (let i = 1; i < ring.length; i++) doc.lineTo(ring[i][0], ring[i][1])
      doc.closePath()
    }
    doc.fill('even-odd')
    doc.restore()
  }
  // The black boundary is drawn AFTER the road / servitude colour (see below, once drawAdjoiningFeatures has run):
  // painted first, the translucent road ribbon covered the outer half of the stroke along a road, so that side
  // read thinner than the others (the examiners: boundary lines of different thickness).
  // Vertex letters placed OUTSIDE the figure, clear of the beacon circle, and not
  // overriding the subject or adjoining-property lines. (No edge-distance labels.)
  doc.fillColor('#000000').fontSize(DIAGRAM_FONTS.label)
  const subjCentroid = centroidPt(subjPt)
  const subjSegs = subjPt.map((p, i) => [p, subjPt[(i + 1) % subjPt.length]])
  // Already-placed label boxes become obstacles too, so labels don't collide with
  // each other. A box is represented by its 4 edges + 2 diagonals (the diagonals
  // catch a smaller candidate that would sit fully inside a larger placed box).
  const labelObstacles = []
  const boxToSegs = (b) => {
    const c1 = { px: b.x, py: b.y }, c2 = { px: b.x + b.w, py: b.y }
    const c3 = { px: b.x + b.w, py: b.y + b.h }, c4 = { px: b.x, py: b.y + b.h }
    return [[c1, c2], [c2, c3], [c3, c4], [c4, c1], [c1, c3], [c2, c4]]
  }

  // Adjoining features (roads/servitudes/contiguous) from metadata.sideAnnotations —
  // drawn outside the figure, before labels so their designations become
  // obstacles. The connections were resolved further up, because the neighbour
  // outlines needed them too.
  const neighbourNames = drawAdjoiningFeatures(doc, {
    annotations: metadata.sideAnnotations,
    geometry, subjPt, subjCentroid, subjSegs, neighbourSegs, denom, labelObstacles, boxToSegs,
    connMarks, connRays, tf, bounds: layout.figure, cornerLeaves,
  }, logger)

  // Continuous, well-defined black boundary on top of the band and of the road / servitude colour, so every side
  // carries the same full-width line.
  doc.layer('FIGURE')
  drawRing(doc, subjPt, { color: '#000000', width: 1.2 })

  drawConnections(doc, {
    marks: connMarks, tf, labelObstacles, boxToSegs, denom,
    remainderPt: remainderCentroidPt(neighbours, tf),
    // The figure's sides, and round each corner the room its letter takes.
    avoid: subjSegs, corners: subjPt,
    roadSegs: (metadata.sideAnnotations ?? []).filter((x) => x?.role === 'road' && x.side).flatMap((x) => {
      const nv = geometry.vertices.length
      const k = geometry.vertices.findIndex((v, j) => v.letter + geometry.vertices[(j + 1) % nv].letter === x.side)
      return k < 0 ? [] : [[subjPt[k], subjPt[(k + 1) % nv]]]
    }),
  })

  // Beacon circles drawn ON TOP of the boundary AND the adjoining features: the white
  // fill knocks out the lines inside, so edges (incl. road/servitude strips) appear
  // clipped at the circle edge (the developed-plan technique). Page-relative → visible.
  const beaconR = beaconRadiusPt(denom)
  doc.layer('BEACONS')
  for (const p of subjPt) {
    doc.save()
      .circle(p.px, p.py, beaconR)
      .lineWidth(0.8)
      .fillColor('#FFFFFF')
      .strokeColor('#000000')
      .fillAndStroke()
    doc.restore()
  }

  // A sharp corner where neighbours meet is magnified in a detail inset, which names those neighbours
  // itself. Planned now so that the letters and names set below keep clear of its ring and leader.
  const detailInsets = planDetailInsets(doc, {
    subjPt, neighbours, tf, denom, geometry, subjSegs, neighbourSegs, labelObstacles, bounds: layout.figure,
  })

  // Land meeting the figure at a corner only (State Land north-east of 1694's A, 1303 north-west of its C), as
  // the surveyor names it at the beacon with a compass point (metadata.cornerNeighbours, from the "properties at
  // a beacon" notes). Its name stands in that direction from the corner, in the angle between the offshoots, and
  // is reserved before the corner letters are set, so a letter goes to the other side of its offshoot.
  doc.font('Helvetica').fontSize(DIAGRAM_FONTS.label)
  // Not a name the diagram letters already (a side's neighbour or road), nor the stand itself: the notes are
  // the working plan's, where SLE's "NW 1345" names stand 1345, the subject of its own diagram.
  const alreadyNamed = new Set([
    ...Object.values(metadata.sideAnnotations ?? {}).flatMap((l) => (Array.isArray(l) ? l : [l])),
    ...(Array.isArray(metadata.sideAnnotations) ? metadata.sideAnnotations : []),
  ].map((a) => normalisedName(a?.label)).filter(Boolean))
  for (const n of contiguousLabels(metadata.sideAnnotations)) alreadyNamed.add(n)
  for (const own of [subject?.properties?.stand, subject?.properties?.designation]) if (own) alreadyNamed.add(normalisedName(own))
  // And land the cadastral base says meets the figure at a corner only (no side shared): Masunungure Lot 4's
  // Subdivision G at A and Subdivisions E and D at B went unnamed, because only a parcel sharing a side is named.
  // Each is named in its own angle at the corner, between its boundaries leaving it. A name typed there wins.
  const typedCorners = (metadata.cornerNeighbours ?? []).filter((c) => !alreadyNamed.has(normalisedName(c?.label)))
  const baseCorners = baseCornerNeighbours(geometry.vertices, subjPt, baseNeighbours.map((f) => ({
    label: String(f?.properties?.stand ?? '').trim(), ringYX: ringYX(f), raw: f?.geometry?.coordinates?.[0] ?? [],
  })).filter((n) => n.label && !alreadyNamed.has(normalisedName(n.label))), typedCorners, tf)
  const placeOpts = { beaconR, labelH: DIAGRAM_FONTS.label, widthOf: (t) => doc.widthOfString(t) }
  const baseCornerStubs = []
  const cornerNames = cornerNeighbourPlacements(geometry.vertices, subjPt, typedCorners, placeOpts)
  // A typed name, wholly in its angle: walked out from the corner while a line leaving it (a side, an offshoot)
  // runs through it.
  {
    // The offshoot stubs, connection rays and names set so far are lines to keep off too: Lot 3's A had
    // Subdivision E lettered across the stub leaving A north-eastward.
    const segs = subjSegs.concat(neighbourSegs, labelObstacles).map(([a, b]) => [ptXY(a), ptXY(b)])
    const walk = (c) => {
      const p = subjPt[c.vertex]
      const cx = c.box.x + c.box.w / 2 - p.px, cy = c.box.y + c.box.h / 2 - p.py
      const l = Math.hypot(cx, cy) || 1, ux = cx / l, uy = cy / l
      for (let k = 0; k < 120 && segs.some(([a, b]) => segmentHitsBox(a, b, c.box, 0.5)); k++) {
        c.box = { ...c.box, x: c.box.x + ux * 0.5, y: c.box.y + uy * 0.5 }
      }
      return c
    }
    const fig = layout.figure
    // Inside the figure's band of the sheet, out to the border at the sides (the paper right of the figure box is
    // clear: Lot 4's B stands 55 pt from the box's edge and 105 pt from the border).
    const within = (b) => !fig || (b.x >= margins.left + 3 && b.y >= fig.y && b.x + b.w <= dims.width - margins.right - 3
      && b.y + b.h <= fig.y + fig.height
      && !(layout.northArrow && boxesOverlap(b, { x: layout.northArrow.x, y: layout.northArrow.y, w: layout.northArrow.width, h: layout.northArrow.height }, 3)))
    cornerNames.forEach(walk)
    // A base corner name walks out from the beacon along the bisector of its parcel's own angle, on one line or
    // broken at its last space, until it is clear of every line (the figure, the offshoots, the parcel's own
    // boundaries leaving the corner), of the names set and inside the drawing area; the nearest such place wins.
    const lh = DIAGRAM_FONTS.label
    for (const bc of baseCorners) {
      const p = subjPt[bc.vertex]
      for (const a of bc.rays) {
        const s0 = [p.px + Math.cos(a) * beaconR, p.py + Math.sin(a) * beaconR]
        const s1 = [p.px + Math.cos(a) * (beaconR + CONTIG_STUB_PT), p.py + Math.sin(a) * (beaconR + CONTIG_STUB_PT)]
        segs.push([s0, s1])
        // Drawn unless a stub already leaves the corner within 10 degrees of it.
        const along = neighbourSegs.some(([u, w]) => {
          const U = ptXY(u), W = ptXY(w)
          const near = Math.hypot(U[0] - p.px, U[1] - p.py) < beaconR + 2 ? [U, W] : Math.hypot(W[0] - p.px, W[1] - p.py) < beaconR + 2 ? [W, U] : null
          return near && Math.cos(Math.atan2(near[1][1] - near[0][1], near[1][0] - near[0][0]) - a) > Math.cos((10 * Math.PI) / 180)
        })
        // Nor twice: two corner neighbours share the boundary between them, and each named it as one of its own
        // rays (Lot 4's B: Subdivisions E and D both drew B -> A5, one dashed line over the other read as solid).
        const twice = baseCornerStubs.some(([u, w]) => Math.hypot(u[0] - s0[0], u[1] - s0[1]) < 1
          && Math.cos(Math.atan2(w[1] - u[1], w[0] - u[0]) - a) > Math.cos((10 * Math.PI) / 180))
        if (!along && !twice) baseCornerStubs.push([s0, s1])
      }
    }
    const nrm = (a) => ((a % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI) - Math.PI
    for (const bc of baseCorners) {
      const p = subjPt[bc.vertex]
      // Directions inside the parcel's own angle, the bisector first: Lot 4's B stands 60 pt from the border and
      // E's 45-degree wedge points at it, so E fits only turned toward its northern offshoot.
      const half = Math.abs(nrm(bc.rays[0] - bc.bisector))
      const dirs = [0, 0.3, -0.3, 0.6, -0.6, 0.8, -0.8].map((f) => bc.bisector + f * half)
      const words = bc.label.split(' ')
      const shapes = [[bc.label]]
      if (words.length > 1) shapes.push([words.slice(0, -1).join(' '), words.at(-1)])
      let chosen = null
      // Full size first, then smaller, never under the 6 pt floor: Lot 3's A stands 44 pt from the border, and
      // Subdivision E (east of it) fits only at 7 pt on two lines.
      for (const size of [lh, 8, 7, 6]) {
      if (chosen) break
      doc.fontSize(size)
      for (let k = 0; k <= 160 && !chosen; k++) {
        const dist = beaconR + 2 + k * 0.5
        for (const dir of dirs) {
        if (chosen) break
        const ux = Math.cos(dir), uy = Math.sin(dir)
        for (const lines of shapes) {
          const w = Math.max(...lines.map((t) => doc.widthOfString(t))), h = size * lines.length
          const box = { x: p.px + ux * dist - w / 2, y: p.py + uy * dist - h / 2, w, h }
          // Its near edge at least clear of the sign: the centre walks, so a wide box starts further out.
          if (Math.hypot(box.x + w / 2 - p.px, box.y + h / 2 - p.py) < beaconR + 2 + Math.min(w, h) / 2) continue
          if (!within(box) || segs.some(([u, v]) => segmentHitsBox(u, v, box, 0.5))) continue
          if (cornerNames.some((c) => boxesOverlap(c.box, box, 1))) continue
          chosen = { text: lines.join(' '), lines, size, vertex: bc.vertex, letterBearing: null, box }
          break
        }
        }
      }
      }
      doc.fontSize(lh)
      if (chosen) cornerNames.push(chosen)
    }
  }
  for (const c of cornerNames) labelObstacles.push(...boxToSegs(c.box))
  // The base's offshoots at a corner are lines the letters keep off, as every other stub is.
  for (const [a, b] of baseCornerStubs) labelObstacles.push([{ px: a[0], py: a[1] }, { px: b[0], py: b[1] }])

  doc.layer('FIGURE_LABELS')
  geometry.vertices.forEach((v, i) => {
    const p = subjPt[i]
    const labelW = doc.widthOfString(v.letter)
    const bearing = cornerNames.find((c) => c.vertex === i)?.letterBearing ?? null
    const pos = placeVertexLabel(p, subjCentroid, { bearing,
      beaconR, labelW, labelH: DIAGRAM_FONTS.label, gap: 1.4, segments: subjSegs.concat(neighbourSegs, labelObstacles),
      figure: subjPt, others: subjPt.filter((_, j) => j !== i),
    })
    doc.text(v.letter, pos.x, pos.y)
    labelObstacles.push(...boxToSegs({ x: pos.x, y: pos.y, w: labelW, h: DIAGRAM_FONTS.label }))
  })
  // The neighbours' names on their sides, clear of the letters just set.
  for (const setName of neighbourNames) setName()
  doc.layer('NEIGHBOURS')
  doc.font('Helvetica').fontSize(DIAGRAM_FONTS.label).fillColor('#000000')
  for (const c of cornerNames) {
    if (c.lines) {
      doc.fontSize(c.size ?? DIAGRAM_FONTS.label)
      c.lines.forEach((t, k) => doc.text(t, c.box.x + (c.box.w - doc.widthOfString(t)) / 2, c.box.y + k * (c.size ?? DIAGRAM_FONTS.label), { lineBreak: false }))
      doc.fontSize(DIAGRAM_FONTS.label)
    } else doc.text(c.text, c.box.x, c.box.y, { lineBreak: false })
  }
  // Drawn as every other offshoot is (0,6 pt, the shared dash): at 1 pt with a longer dash it read darker than
  // the stubs beside it (Masunungure Lot 4's B -> A5).
  if (baseCornerStubs.length) {
    const on = ADJOINING_DASH_ON_MM * PT_PER_MM, off = ADJOINING_DASH_OFF_MM * PT_PER_MM
    doc.save().lineWidth(0.6).strokeColor('#000000')
    for (const [a, b] of baseCornerStubs) {
      for (const [q0, q1] of dashSegments(a, b, on, off)) doc.moveTo(q0[0], q0[1]).lineTo(q1[0], q1[1])
    }
    doc.stroke().restore()
  }
  doc.layer('FIGURE_LABELS')
  doc.layer('FIGURE_LABELS')

  paintDetailInsets(doc, detailInsets.plans)

  // Neighbour stand labels: same outward (away from the subject centroid),
  // line-avoiding placement, clear of the drawn lines AND the vertex labels.
  doc.layer('NEIGHBOURS')
  // Examiners (Scenic 1): "use one colour, black" -- the neighbours' names were grey beside black letters.
  doc.font('Helvetica').fontSize(DIAGRAM_FONTS.label).fillColor('#000000')
  // A neighbour the surveyor already letters on a contiguous side ("973" along the side it shares) is not
  // named a second time from its outline: the examiners read two "973"s as two properties.
  const letteredNeighbours = contiguousLabels(metadata.sideAnnotations)
  for (const nl of neighbourLabels) {
    if (detailInsets.taken.has(nl.nb)) continue
    if (letteredNeighbours.has(normalisedName(nl.text))) continue
    const labelW = doc.widthOfString(nl.text)
    // Never inside the figure (a short shared stretch, 1344's 7,41 m on stand 973, had its name set in the stand),
    // and inside the neighbour it names (1694 beside stand 1344 is a thin wedge, and its name had crossed into 973).
    const pos = placeVertexLabel(nl.anchor, subjCentroid, {
      beaconR: 0, gap: 1, labelW, labelH: DIAGRAM_FONTS.label, segments: subjSegs.concat(neighbourSegs, labelObstacles),
      figure: subjPt, within: nl.ring,
      // Out to 48 pt, not 24: a name held inside a narrow parcel may have to go along it to find clear room
      // (Masunungure Lot 4: ROAD, in the 12 m road strip, was set over the 148,78m of D's connection). Nearest
      // first, so a name that has room near its anchor stays there.
      maxSteps: 16,
    })
    doc.text(nl.text, pos.x, pos.y)
    labelObstacles.push(...boxToSegs({ x: pos.x, y: pos.y, w: labelW, h: DIAGRAM_FONTS.label }))
  }

  // resolveLoSystem already returns the full "Lo NN" label.
  const loLabel = resolveLoSystem(null, metadata, options.projection)
  // Table + blocks + figure positions were reflowed above (see "Reflow the mid-page
  // blocks"); here we just render into them.
  doc.layer('TABLE')
  drawTable(doc, layout, sidesTable, loLabel, String(metadata.diagramSgNo ?? '').trim())
  doc.layer('BEACON_DESC')
  drawBeaconDescription(doc, layout, beaconGroups)
  doc.layer('NORTH_ARROW')
  drawNorthArrow(doc, layout)
  doc.layer('APPROVED')
  drawApprovedBox(doc, layout)
  doc.layer('SCALE_BAR')
  drawScaleBar(doc, layout, denom)
  doc.layer('STATEMENT')
  drawStatement(doc, layout, geometry, metadata)
  doc.layer('GRID')
  drawReferenceGrid(doc, layout, buildReferenceGrid(metadata))

  doc.end()
  const pdfBuffer = await bufferPromise
  // Page points -> Cape Lo ground metres for the DXF, which is drawn in ground coordinates: the page is
  // centred on the figure box, scaled by the plan scale, and y turns over (page y is down, ground y up).
  const ground = {
    perPt: denom * 0.000352778,
    figCenterPx: layout.figure.x + layout.figure.width / 2,
    figCenterPy: layout.figure.y + layout.figure.height / 2,
    center: { x: -(fitted.minY + fitted.maxY) / 2, y: -(fitted.minX + fitted.maxX) / 2 },
    page: { width: dims.width, height: dims.height },
  }
  return { pdfBuffer, scale: label, sheetSize, ground, ...(recorder ? { ops: recorder.ops } : {}) }
}
