/**
 * What the record checklist can have put right on the spot: details the documents print and the project lacks.
 *
 * Pure. A detail the survey itself answers (its permit, the same road's other sides) is filled in, saying from where; one
 * that only another survey of the same land has is offered; anything else is left for the surveyor to type. Nothing that
 * is already entered is ever changed. Saved by services/recordCorrections.ts.
 */
import { compareBeaconNames } from './coordinate-list'
import type { PermitProjectFields } from './permitCheck'

export type NumberField = 'parentDiagramNo' | 'deedOfTransferNo' | 'originalTitleDiagramNo' | 'originalTitleDeedNo'
const NUMBERS: { field: NumberField; column: string; label: string }[] = [
  { field: 'parentDiagramNo', column: 'parent_diagram_no', label: 'Immediate parent diagram number' },
  { field: 'deedOfTransferNo', column: 'deed_of_transfer_no', label: 'Immediate parent title deed number' },
  { field: 'originalTitleDiagramNo', column: 'original_title_diagram_no', label: 'Original title diagram number' },
  { field: 'originalTitleDeedNo', column: 'original_title_deed_no', label: 'Original title deed number' },
]

export interface Known { value: string; from: string }
export interface NumberGap { field: NumberField; label: string; known?: Known; offered?: Known }
export interface RoadSide { subject: string; side: string }
export interface RoadGap {
  key: string
  /** The road's name as entered, or ''. */
  name: string
  where: string
  sides: RoadSide[]
  needsName: boolean
  needsWidth: boolean
  knownName?: Known
  knownWidth?: Known
}
/** The deed entered for the parent diagram is the permit's, i.e. the owners' own: the searches may say otherwise. */
export function deedIsPermits(deed: unknown, permitDeed: unknown): boolean {
  const s = (v: unknown) => String(v ?? '').replace(/\s+/g, '')
  return !!s(deed) && s(deed) === s(permitDeed)
}

export interface RecordGaps { numbers: NumberGap[]; roads: RoadGap[] }

const said = (v: unknown) => String(v ?? '').trim()
const plain = (v: unknown) => said(v).replace(/\s+/g, ' ').toUpperCase()
const only = (values: string[]): string | null => { const s = new Set(values.filter(Boolean)); return s.size === 1 ? [...s][0] : null }

/** "31,49", "31.49 m" -> 31.49; null for anything that is not a width. */
export function parseWidth(text: unknown): number | null {
  const m = /^(\d+(?:[.,]\d+)?)\s*(?:m|metres)?\.?$/i.exec(said(text))
  const n = m ? Number(m[1].replace(',', '.')) : NaN
  return n > 0 ? n : null
}

/**
 * Another survey of the same land that has a number this one lacks. A survey that disagrees with this one on a number both
 * have is not taken as the same property, and where the others differ among themselves nothing is offered.
 */
function fromOtherSurveys(project: any, projects: any[], column: string): Known | undefined {
  const land = (p: any) => [p?.township, p?.parent_property].map(plain).join('|')
  if (!plain(project?.parent_property)) return undefined
  const same = projects.filter((p) => p.id !== project.id && land(p) === land(project) && said(p[column])
    && NUMBERS.every(({ column: c }) => !said(p[c]) || !said(project[c]) || plain(p[c]) === plain(project[c])))
  const value = only(same.map((p) => said(p[column])))
  return value ? { value, from: same.map((p) => said(p.name)).join(', ') } : undefined
}

/** A road called no more than "Road" may be any road: its sides are asked about one by one. */
const isGeneric = (name: string) => /^(the\s+)?(road|street|lane|avenue)$/i.test(name)

function roadGaps(steps: any, parcels: any[]): RoadGap[] {
  const tags = steps?.['survey-plan']?.sideAnnotations ?? {}
  const roads = parcels.flatMap((p) => (Array.isArray(tags[p.id]) ? tags[p.id] : []).filter((a: any) => a?.role === 'road' && a.side)
    .map((a: any) => ({ subject: String(p.id), stand: said(p.stand ?? p.designation), side: String(a.side), name: said(a.label), width: parseWidth(a.widthM) })))
  const groups = new Map<string, typeof roads>()
  for (const r of roads) {
    if (r.name && r.width) continue
    const key = r.name && !isGeneric(r.name) ? plain(r.name) : `${r.subject}:${r.side}`
    groups.set(key, [...(groups.get(key) ?? []), r])
  }
  return [...groups].map(([key, sides]) => {
    const { name, width } = sides[0]
    const byStand = new Map<string, string[]>()
    for (const s of sides) byStand.set(s.stand, [...(byStand.get(s.stand) ?? []), s.side])
    // Named roads take the width of their other sides; a side with a width takes the name every road of that width has.
    const otherWidth = name && !isGeneric(name) ? only(roads.filter((r) => plain(r.name) === key && r.width).map((r) => String(r.width))) : null
    const otherName = !name && width ? only(roads.filter((r) => r.name && r.width === width).map((r) => r.name)) : null
    return {
      key, name, sides: sides.map(({ subject, side }) => ({ subject, side })),
      where: [...byStand].sort((a, b) => compareBeaconNames(a[0], b[0])).map(([stand, on]) => `${stand} side${on.length > 1 ? 's' : ''} ${on.join(', ')}`).join('; '),
      needsName: !name, needsWidth: !width,
      ...(otherWidth && { knownWidth: { value: otherWidth, from: `the other sides on ${name}` } }),
      ...(otherName && { knownName: { value: otherName, from: `the other sides on a ${width} m road` } }),
    }
  }).sort((a, b) => a.where.localeCompare(b.where, 'en', { numeric: true }))
}

export function findRecordGaps(input: { project: any; steps: any; parcels: any[]; projects?: any[]; permit?: PermitProjectFields }): RecordGaps {
  return {
    numbers: NUMBERS.filter(({ column }) => !said(input.project?.[column])).map(({ field, column, label }) => {
      const deed = field === 'deedOfTransferNo' ? said(input.permit?.deedOfTransferNo) : ''
      const offered = deed ? undefined : fromOtherSurveys(input.project, input.projects ?? [], column)
      return { field, label, ...(deed && { known: { value: deed, from: 'the permit' } }), ...(offered && { offered }) }
    }),
    roads: roadGaps(input.steps, input.parcels),
  }
}

export interface RoadEntry { sides: RoadSide[]; name?: string; widthM?: number | null }

/** The saved side settings with the road details added where there were none. The rest is returned as it was. */
export function withRoadDetails(saved: Record<string, any>, entries: RoadEntry[]): { sideAnnotations: Record<string, any>; changed: number } {
  let changed = 0
  const out: Record<string, any> = { ...saved }
  for (const { sides, name, widthM } of entries) for (const { subject, side } of sides) {
    if (!Array.isArray(out[subject])) continue
    out[subject] = out[subject].map((a: any) => {
      if (a?.role !== 'road' || a.side !== side) return a
      const add = { ...(said(name) && !said(a.label) && { label: said(name) }), ...(widthM && !parseWidth(a.widthM) && { widthM }) }
      if (!Object.keys(add).length) return a
      changed++
      return { ...a, ...add }
    })
  }
  return { sideAnnotations: out, changed }
}
