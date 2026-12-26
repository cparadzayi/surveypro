// ─────────────────────────────────────────────────────────────────────────────
// surveyAdjustmentStore.js
// Pinia store — owns all state and calls the pure math utilities.
// ─────────────────────────────────────────────────────────────────────────────
import { defineStore } from 'pinia'
import { ref } from 'vue'
import { iterativeAdjust, SAMPLE_DATA } from '@/utils/surveyMath'
import { suggestedSigma0, edgeCompliance, coordinateComparison } from '@/utils/si727'
import { gridToGroundFactor } from '../../../app-shared/coordinateComparison67.js'
import { roundComparisonRow, listCoordinate } from '@/utils/comparisonPrecision'

// Every co-ordinate of a compared beacon is held at the Co-ordinate List's precision, 2 dp by banker's rounding,
// whatever it arrived as (a CSV's 3 dp field-book figure, a saved network, a typed value): the comparison, its
// schedule and the record's Co-ordinate List then agree to the figure.
const COORD_FIELDS = new Set(['yH', 'xH', 'yS', 'xS'])
const sampleRows = () => SAMPLE_DATA.map(p => roundComparisonRow({ ...p }))

let nextId = SAMPLE_DATA.length + 1

export const useSurveyAdjustmentStore = defineStore('surveyAdjustment', () => {
  // ── STATE ──────────────────────────────────────────────────────────────────
  const points = ref(sampleRows())
  const sigma0 = ref(suggestedSigma0(SAMPLE_DATA, 'B'))   // a priori σ₀ (m), class-derived; editable
  const critW  = ref(2.576)   // W-test critical value (99 % confidence)
  const surveyClass = ref('B')   // SI 727 survey class (B or C)
  const sigma0Auto  = ref(true)  // true while σ₀ is auto-derived from the class
  // Which comparison the user selected. Three independent checks:
  //   'coords' → SI 727 §67(5) co-ordinate comparison (schedule only)
  //   'edges'  → Second Schedule edge compliance + severity verdict (no adjustment)
  //   'wtest'  → Helmert + iterative Baarda W-test data snooping (no edge verdict)
  const method  = ref('coords')
  // What the ORIGINAL data's distances are: 'grid' (Lo co-ordinates, compared as they are) or 'ground'
  // (a local system computed on horizontal ground distances). For 'ground' the survey's Lo grid distances are
  // turned into ground distances at the site's height before para 7(5) is applied (gridToGroundFactor).
  const originalBasis = ref('grid')
  const siteHeight = ref(null)   // metres above sea level, for 'ground'
  const result = ref(null)    // { method, pts, ... } per-mode shape
  const error  = ref(null)    // string | null
  // A network handed over by another module (Cape to Lo): { from: string } until the comparison screen takes it,
  // so the screen does not replace it with the network saved to the project.
  const handoff = ref(null)

  // ── ACTIONS ────────────────────────────────────────────────────────────────
  function addPoint() {
    const id = nextId++
    points.value.push({
      id,
      name: `BM ${String(id).padStart(3, '0')}`,
      yH: 0, xH: 0,   // historical Westing (Y) / Southing (X)
      yS: 0, xS: 0,   // survey Westing (Y) / Southing (X)
    })
    result.value = null   // any edit invalidates the prior adjustment
  }

  function removePoint(id) {
    points.value = points.value.filter(p => p.id !== id)
    result.value = null
  }

  function updatePoint(id, field, val) {
    const p = points.value.find(p => p.id === id)
    if (p) { p[field] = COORD_FIELDS.has(field) ? listCoordinate(val) : val; result.value = null }   // any edit invalidates the prior adjustment
  }

  function loadSample() {
    points.value = sampleRows()
    nextId = SAMPLE_DATA.length + 1
    result.value = null
    error.value  = null
  }

  /**
   * Replace all beacons with an imported set (e.g. from an uploaded CSV).
   * @param {Array<{name, yH, xH, yS, xS}>} rows  Parsed beacon rows
   *   (Y = Westing, X = Southing — Cape Lo).
   */
  function setPoints(rows, from = null) {
    points.value = rows.map((r, i) => roundComparisonRow({
      id: i + 1,
      name: r.name,
      yH: r.yH, xH: r.xH,
      yS: r.yS, xS: r.xS,
    }))
    nextId = rows.length + 1
    result.value = null
    error.value  = null
    handoff.value = from ? { from, count: rows.length } : null
  }

  /** The handed-over network's note, once; null when the points were not handed over. */
  function takeHandoff() {
    const h = handoff.value
    handoff.value = null
    return h
  }

  function setSurveyClass(c) {
    surveyClass.value = (c === 'C') ? 'C' : 'B'
    if (sigma0Auto.value) sigma0.value = suggestedSigma0(points.value, surveyClass.value)
  }

  function setSigma0(v) {
    const n = parseFloat(v)
    if (Number.isFinite(n) && n > 0) {
      sigma0.value = n
      sigma0Auto.value = false
    }
  }

  function setCheckMethod(m) {
    if (!['coords', 'edges', 'wtest'].includes(m)) return
    method.value = m
    result.value = null
    error.value  = null
  }

  function compute() {
    error.value  = null
    result.value = null
    // A beacon whose four co-ordinates are all still 0 is a row added (or loaded) and never filled in. It is
    // not a beacon of either survey: compared, a few of them coincide, every line among them "passes", and the
    // real beacons are the ones set aside (an upload with blank rows rejected all four of its beacons that way).
    const blank = points.value.filter(p => [p.yH, p.xH, p.yS, p.xS].every(v => Number(v) === 0))
    if (blank.length) {
      error.value = `${blank.map(p => p.name).join(', ')} ${blank.length === 1 ? 'has' : 'have'} no co-ordinates `
        + '(all four are 0). Enter them or remove the row' + (blank.length === 1 ? '' : 's') + ' before comparing.'
      return
    }
    if (sigma0Auto.value) sigma0.value = suggestedSigma0(points.value, surveyClass.value)
    let reduction = null
    if (originalBasis.value === 'ground' && method.value !== 'wtest') {
      const h = Number(siteHeight.value)
      if (siteHeight.value === null || siteHeight.value === '' || !Number.isFinite(h)) {
        error.value = 'Enter the height of the site to reduce the survey\'s grid distances to ground distances.'
        return
      }
      const pts = points.value
      const site = { y: pts.reduce((s, p) => s + p.yS, 0) / pts.length, x: pts.reduce((s, p) => s + p.xS, 0) / pts.length, heightM: h }
      const f = gridToGroundFactor(site)
      if (!f) { error.value = 'Could not work out the grid-to-ground factor from the survey co-ordinates.'; return }
      reduction = { basis: 'ground', heightM: h, meanY: site.y, ...f }
    }
    const scaleOpts = reduction ? { surveyScale: reduction.gridToGround } : {}
    try {
      let res
      if (method.value === 'coords') {
        // 1. Comparison of co-ordinates vide §67(5): the survey-vs-historical schedule, judged by
        //    Second Schedule para 7(5) on the lines between the beacons (no co-ordinate limit:
        //    the regulations set none). No Helmert, no W-test.
        res = coordinateComparison(points.value, surveyClass.value, scaleOpts)
      } else if (method.value === 'edges') {
        // 2. Edge compliance with the SI 727 classes: every line between the beacons against Second
        //    Schedule para 7(5) on its distance, with its directions and swing listed for the surveyor's
        //    judgement (SI 727 sets no limit on directions), decided by the same rule as the comparison of
        //    co-ordinates: a beacon is set aside only when
        //    lines to it fail while the lines among the others pass; failures running through the network
        //    leave every beacon UNRESOLVED. (It used to be a 1.25 x median "severity" cut that also counted
        //    a direction limit, neither in SI 727.) Edges cover every beacon, set-aside ones included:
        //    their failing lines are the evidence and stay on the sketch and table.
        const edges = edgeCompliance(points.value, surveyClass.value, scaleOpts)
        res = { ...coordinateComparison(points.value, surveyClass.value, scaleOpts), edges }
      } else {
        // 3. Iterative Baarda W-test: statistical data snooping on ALL points (no
        //    Second Schedule pre-filter) — the W-test alone decides rejections.
        res = iterativeAdjust(points.value, critW.value, sigma0.value)
        if (res.error) {
          error.value = res.error
          return
        }
      }
      res.method = method.value
      res.surveyClass = surveyClass.value
      if (reduction) res.reduction = reduction
      result.value = res
    } catch (e) {
      error.value = e.message
    }
  }

  // ── EXPOSE ─────────────────────────────────────────────────────────────────
  return {
    // state
    points, sigma0, critW, surveyClass, sigma0Auto, method, result, error, handoff, originalBasis, siteHeight,
    // actions
    addPoint, removePoint, updatePoint, loadSample, setPoints, takeHandoff,
    setSurveyClass, setSigma0, setCheckMethod, compute,
  }
})
