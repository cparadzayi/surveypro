import { generateWorkingPlan } from '../services/workingPlan/working-plan.js'
import { workingPlanPdf } from '../services/workingPlan/working-plan-pdf.js'
import { workingPlanDxf2000 } from '../services/workingPlan/working-plan-r2000.js'

// SI 727 Fifth Schedule conventional signs the renderer can draw. This MUST
// track workingPlanSpec.ts's WorkingPlanSymbol: the adapter emits these names
// and the route is the trust boundary that rejects anything else. When it
// listed only peg/rm/trig it would have 400'd every plan the adapter built.
const VALID_SYMBOLS = new Set([
  'placed', 'peg', 'found', 'foundNotAdopted',
  'rm', 'ws', 'wsu', 'trig', 'ocp',
])

/**
 * The route is the trust boundary: the design deliberately lets the caller
 * post a whole spec, so it is this validation -- not the frontend adapter --
 * that must establish what the generator assumes. Left unchecked: an empty
 * beacons/parcels array still renders a 200 full of NaN tokens, a ring under
 * 3 names crashes with an unreadable "Cannot read properties of undefined",
 * a missing title crashes the same way, and an unrecognised symbol draws a
 * block reference to `undefined` rather than failing.
 *
 * Returns a message string describing the problem, or null if the spec is
 * fit to hand to the generator.
 */
function validateWorkingPlanSpec(spec) {
  if (!spec || typeof spec !== 'object') return 'spec must be an object'

  if (!Array.isArray(spec.beacons) || spec.beacons.length === 0) {
    return 'spec.beacons must be a non-empty array'
  }
  if (!Array.isArray(spec.parcels) || spec.parcels.length === 0) {
    return 'spec.parcels must be a non-empty array'
  }
  if (!Array.isArray(spec.title)) {
    return 'spec.title must be an array'
  }

  for (const p of spec.parcels) {
    const ring = p?.ring
    const ringOk = Array.isArray(ring) && ring.length >= 3 &&
      ring.every((n) => typeof n === 'string' && n.trim() !== '')
    if (!ringOk) {
      const label = p?.label ? `"${p.label}"` : '(unlabelled)'
      return `parcel ${label}: ring must be an array of at least 3 named beacons`
    }
  }

  for (const b of spec.beacons) {
    if (b && b.symbol !== undefined && !VALID_SYMBOLS.has(b.symbol)) {
      const name = b?.name ? `"${b.name}"` : '(unnamed)'
      return `beacon ${name}: symbol "${b.symbol}" is invalid -- must be one of ${[...VALID_SYMBOLS].join(', ')}`
    }
  }

  // A working plan is drawn on A4 or A3. Left out, the renderer chooses: A4, and A3 only when that is what
  // lets the plan be plotted at the prescribed 1:2500. Any other paper is answered, not ignored: a silently
  // dropped sheetSize would have the caller believe it was honoured.
  if (spec.sheetSize != null && spec.sheetSize !== 'A4' && spec.sheetSize !== 'A3') {
    return `sheetSize "${spec.sheetSize}" is not available -- a working plan is drawn on A4 or A3 (leave it out and the sheet is chosen so the plan can be plotted at 1:2500)`
  }
  // Landscape is the default; portrait is the other way up of the same A4 sheet.
  if (spec.orientation != null && spec.orientation !== 'landscape' && spec.orientation !== 'portrait') {
    return `orientation "${spec.orientation}" is not available -- a working plan is drawn on A4, landscape or portrait`
  }
  return null
}

/**
 * Working Plan DXF.
 *
 * Stateless by design: the spec arrives in the request body, already assembled
 * by the frontend from the final coordinate list and each parcel's named ring.
 * This route runs no query, so it needs no schema-isolation handling -- the
 * same arrangement as POST /api/geopdf/dxf next door.
 */
export default async function workingPlanRoutes(fastify) {
  /** Failures a caller can fix are 400s; the rest are 500s. Shared by the DXF and PDF routes. */
  const fail = (reply, error, what) => {
    // error may not be a real Error (a thrown string/object leaves .message undefined), which would
    // silently miss the regex below -- coerce first so that can't happen.
    const message = String(error?.message ?? error)
    // The generator raises exactly one caller-fixable error: a ring naming a beacon that is not in the
    // beacon list. Keep the beacon's name intact so the surveyor knows which point to correct.
    if (/unknown beacon/.test(message)) {
      return reply.code(400).send({ error: 'Unknown beacon', message })
    }
    fastify.log.error(`[WorkingPlan] ${what} generation failed:`, error)
    return reply.code(500).send({ error: 'Working plan generation failed', message })
  }

  /** The same sheet as the DXF, as an A4 PDF drawn from the same shapes. */
  fastify.post('/pdf', { preHandler: [fastify.authenticate] }, async (request, reply) => {
    const spec = request.body
    const problem = validateWorkingPlanSpec(spec)
    if (problem) {
      return reply.code(400).send({ error: 'Invalid working plan spec', message: problem })
    }
    try {
      const out = generateWorkingPlan(spec)
      const pdf = await workingPlanPdf(out.model)
      return reply
        .type('application/pdf')
        .header('Content-Disposition', `attachment; filename="working-plan-${Date.now()}.pdf"`)
        .header('X-Plan-Scale', String(out.scale))
        .header('X-Plan-Sheet', out.sheetSize)
        .header('X-Plan-Escalation', out.escalation ? encodeURIComponent(out.escalation.reason) : '')
        .send(pdf)
    } catch (error) {
      return fail(reply, error, 'PDF')
    }
  })

  fastify.post('/dxf', { preHandler: [fastify.authenticate] }, async (request, reply) => {
    const spec = request.body
    // Opt-in, as GEOPDF_DUMP_DIR: the exact spec, so a sheet can be replayed under plain node. Off by default.
    if (process.env.WORKING_PLAN_DUMP_DIR) {
      try {
        const { mkdirSync, writeFileSync } = await import('node:fs')
        mkdirSync(process.env.WORKING_PLAN_DUMP_DIR, { recursive: true })
        writeFileSync(`${process.env.WORKING_PLAN_DUMP_DIR}/working-plan-${Date.now()}.json`, JSON.stringify(spec))
      } catch (e) { fastify.log.warn(`[WorkingPlan] could not dump the spec: ${e?.message}`) }
    }

    const problem = validateWorkingPlanSpec(spec)
    if (problem) {
      return reply.code(400).send({ error: 'Invalid working plan spec', message: problem })
    }

    try {
      const out = generateWorkingPlan(spec)
      return reply
        .type('application/dxf')
        .header('Content-Disposition', `attachment; filename="working-plan-${Date.now()}.dxf"`)
        .header('X-Plan-Scale', String(out.scale))
        .header('X-Plan-Sheet', out.sheetSize)
        .header('X-Plan-Escalation', out.escalation ? encodeURIComponent(out.escalation.reason) : '')
        .header('X-Plan-Grid', JSON.stringify({ ...out.gridInterval, ticks: out.gridTicks }))
        .header('X-Plan-Areas', JSON.stringify(out.areas))
        // AutoCAD Release 2000, like every other plan's DXF; `dxfVersion: 'r12'` in the body asks for the Release 12
        // file the plan is built as (latin1, matching its $DWGCODEPAGE ANSI_1252).
        .send(spec.dxfVersion === 'r12' ? Buffer.from(out.dxf, 'latin1') : workingPlanDxf2000(out.model))
    } catch (error) {
      // error may not be a real Error (a thrown string/object leaves .message
      // undefined), which would silently miss the regex below and send a 500
      // body with message: undefined -- coerce first so that can't happen.
      const message = String(error?.message ?? error)
      // The generator raises exactly one caller-fixable error: a ring naming a
      // beacon that is not in the beacon list. Keep the beacon's name intact so
      // the surveyor knows which point to correct.
      if (/unknown beacon/.test(message)) {
        return reply.code(400).send({ error: 'Unknown beacon', message })
      }
      fastify.log.error('[WorkingPlan] DXF generation failed:', error)
      return reply.code(500).send({
        error: 'Working plan generation failed',
        message,
      })
    }
  })
}
