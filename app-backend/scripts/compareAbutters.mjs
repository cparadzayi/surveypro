#!/usr/bin/env node
/**
 * Abutters derived from the surveyor's own parcels vs. the side annotations the
 * surveyor typed (docs/ABUTTING_BASE_LAYER_DESIGN.md, build step 1). Read-only.
 *
 *   cd app-backend
 *   node scripts/compareAbutters.mjs --email you@example.com [projectId ...]
 *   node scripts/compareAbutters.mjs --schema surveyor_xxx 3 15
 *
 * The base is every land_parcels row in the surveyor's schema (all projects), so
 * stands of one survey are neighbours to stands of another. With no project ids,
 * every project that has stored side annotations is compared.
 *
 *   --source base   read the base from cadastral_base_parcels (migration 112)
 *                   instead of land_parcels; lodged parcels are included, as
 *                   the surveyor's own lodged surveys are what the table holds.
 */
import { createRequire } from 'module'
import path from 'path'
import { fileURLToPath } from 'url'
import { deriveAbutters, toSideAnnotations } from '../../app-shared/abutters.js'
import { ringFromGeoJSON, toAbuttersBase } from '../src/utils/cadastralBase.js'

const require = createRequire(import.meta.url)
const here = path.dirname(fileURLToPath(import.meta.url))
require('dotenv').config({ path: path.join(here, '..', '.env') })
const pg = require('pg')

const args = process.argv.slice(2)
const flag = (n) => { const i = args.indexOf(n); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v }
const email = flag('--email')
let schema = flag('--schema')
const source = flag('--source') || 'parcels'
if (!['parcels', 'base'].includes(source)) throw new Error('--source is parcels or base')
const projectIds = args.map(Number).filter(Number.isFinite)

const c = new pg.Client({ connectionString: process.env.DATABASE_URL })
await c.connect()
try {
  if (!schema) {
    if (!email) throw new Error('give --email or --schema')
    const r = await c.query(
      'SELECT p.schema_name FROM public.surveyor_profiles p JOIN public.users u ON u.id = p.user_id WHERE u.email = $1', [email])
    schema = r.rows[0]?.schema_name
    if (!schema) throw new Error(`no surveyor schema for ${email}`)
  }
  if (!/^[a-z_][a-z0-9_]*$/i.test(schema)) throw new Error('bad schema name')
  await c.query(`SET search_path = ${schema}, public`)

  const projects = (await c.query('SELECT id, name, township, workflow_state FROM survey_projects ORDER BY id')).rows
  const township = new Map(projects.map((p) => [p.id, p.township]))
  const parcels = (await c.query(
    'SELECT id, project_id, stand, designation, ST_AsGeoJSON(geom) AS g FROM land_parcels WHERE geom IS NOT NULL')).rows
    .map((r) => {
      const gj = JSON.parse(r.g)
      const outer = gj.type === 'MultiPolygon' ? gj.coordinates[0][0] : gj.coordinates[0]
      // land_parcels geometry is (X southing, Y westing); the module takes [y, x].
      return { id: r.id, project: r.project_id, kind: 'stand', status: 'approved', stand: r.stand,
        designation: r.designation, township: township.get(r.project_id), ring: outer.map(([X, Y]) => [Y, X]) }
    })
  const byId = new Map(parcels.map((b) => [String(b.id), b]))
  const base = source === 'base'
    ? (await c.query(`SELECT id, kind, status, designation, stand, township, road_name, road_width_m,
                coord_precision_m, ring_names, ST_AsGeoJSON(geom) AS g FROM cadastral_base_parcels`)).rows
        .map((r) => toAbuttersBase({ ...r, ring: ringFromGeoJSON(JSON.parse(r.g)) }))
    : parcels
  console.log(`base: ${source === 'base' ? 'cadastral_base_parcels' : 'land_parcels'}, ${base.length} parcels`)

  const fmt = (a) => (a ? `${a.role}${a.label ? ` "${a.label}"` : ''}${a.role === 'contiguous' ? ` ${a.end ?? 'both'}` : ''}` : '-')
  // agree:    the same neighbour (and end), or both say nothing / a road (a gap in a stand base)
  // servitude: a servitude typed over a side the derivation shares with a stand (a party wall)
  // new:      the base finds a neighbour the surveyor did not type
  // missing:  the surveyor typed a neighbour the base does not hold (other surveys, the SG layer)
  // name:     same neighbour, printed differently (e.g. "973" typed, "Stand 973 Shurugwi Township" derived)
  // end:      same neighbour, different end
  // conflict: different neighbours
  const MARK = { agree: '  ', servitude: ' s', new: ' +', missing: ' ?', name: ' n', end: ' ~', conflict: '!!' }
  const tally = {}
  function judge(st, dv, sv) {
    if (sv) return st ? 'conflict' : 'new'
    if (!st) return dv ? 'new' : 'agree'
    if (st.role === 'road') return dv ? 'conflict' : 'agree'
    if (st.role === 'servitude') return dv ? 'servitude' : 'agree'
    if (!dv) return 'missing'
    if (!String(st.label ?? '').trim()) return 'new' // typed unnamed; the base supplies the name
    const typed = String(st.label ?? '').trim()
    if (typed !== dv.label) {
      // The typed name as a whole word of the derived one ("973" in "Stand 973 Shurugwi Township").
      return dv.label.toLowerCase().split(/\s+/).includes(typed.toLowerCase()) ? 'name' : 'conflict'
    }
    return (st.end ?? 'both') === dv.end ? 'agree' : 'end'
  }
  for (const p of projects) {
    if (projectIds.length && !projectIds.includes(p.id)) continue
    const stored = p.workflow_state?.step_data?.['survey-plan']?.sideAnnotations || {}
    const ids = Object.keys(stored).filter((k) => Array.isArray(stored[k]) && stored[k].length)
    if (!ids.length) continue
    console.log(`\n=== project ${p.id} ${p.name} (${p.township ?? 'no township'})`)
    for (const id of ids) {
      const subj = byId.get(id)
      if (!subj) { console.log(`  parcel ${id}: not in land_parcels`); continue }
      const d = deriveAbutters({ subject: { ring: subj.ring }, base, options: { townshipOfSubject: p.township, excludeIds: source === 'base' ? [] : [subj.id], includeLodged: source === 'base' } })
      const { annotations, several } = toSideAnnotations(d)
      console.log(`  stand ${subj.stand} (parcel ${id})`)
      for (const s of d.sides) {
        const st = stored[id].find((a) => a.side === s.side)
        const dv = annotations.find((a) => a.side === s.side)
        const sv = several.find((a) => a.side === s.side)
        const derivedText = sv ? `several: ${sv.pieces.map((x) => `${x.label} ${x.end}`).join(', ')}` : fmt(dv)
        const verdict = judge(st, dv, sv)
        tally[verdict] = (tally[verdict] || 0) + 1
        console.log(`    ${MARK[verdict]} ${s.side.padEnd(3)} stored: ${fmt(st).padEnd(34)} derived: ${derivedText}`)
      }
      for (const f of d.findings) {
        if (f.code === 'encloses-subject' || f.code === 'within-subject') continue
        console.log(`    finding ${f.code} ${f.label ?? ''} ${f.depthM != null ? `${(f.depthM * 100).toFixed(1)} cm` : ''}`)
      }
    }
  }
  console.log('\n' + Object.keys(MARK).map((k) => `${k} ${tally[k] || 0}`).join(', '))
} finally {
  await c.end()
}
