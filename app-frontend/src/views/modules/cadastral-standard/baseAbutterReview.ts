/**
 * The cadastral base's proposal for a subject's sides, read beside the tags the
 * surveyor already has (docs/ABUTTING_BASE_LAYER_DESIGN.md §6). Pure: the
 * Boundaries screen shows these rows and writes only what the surveyor accepts.
 */
import type { SideAnnotation } from './sideAnnotations'

export interface DerivedPiece { baseId: string; label: string; end: 'from' | 'to' | 'both' | 'mid' }
export interface Derivation {
  derivedAt: string
  annotations: SideAnnotation[]
  several: { side: string; pieces: DerivedPiece[] }[]
  findings: { code: string; label?: string; depthM?: number; side?: string }[]
  base: { baseId: string; from: 'project' | 'base'; label: string; status: string; updatedAt: string | null }[]
}

export type ReviewState =
  | 'agrees'    // the tag says what the base says
  | 'new'       // the base names a neighbour; the side has no tag
  | 'differs'   // the side is tagged by hand with something else
  | 'stale'     // accepted from the base, which now says something else
  | 'gone'      // accepted from the base, which no longer names anything here
  | 'several'   // more than one base parcel along the side: tag it by hand
  | 'servitude' // a servitude record holds the side (a party wall over a shared side)

export interface SideReview {
  side: string
  state: ReviewState
  current?: SideAnnotation
  derived?: SideAnnotation
  several?: DerivedPiece[]
}

const norm = (s?: string) => (s ?? '').trim().toLowerCase()

/** Whether a tag says what a derived annotation says (role, name, and for a neighbour its stubs). */
export function sameTag(a: SideAnnotation, b: SideAnnotation): boolean {
  if (a.role !== b.role || norm(a.label) !== norm(b.label)) return false
  return a.role !== 'contiguous' || (a.end ?? 'both') === (b.end ?? 'both')
}

/**
 * One row per side the base has something to say about, or that was accepted from the
 * base, in the subject's side order. Sides neither tagged from the base nor named by it
 * are left out: the base has nothing to add there.
 */
export function reviewSides(sideKeys: string[], current: SideAnnotation[], d: Derivation): SideReview[] {
  const rows: SideReview[] = []
  for (const side of sideKeys) {
    const cur = current.find((a) => a.side === side)
    const der = d.annotations.find((a) => a.side === side)
    const sev = d.several.find((s) => s.side === side)
    if (cur?.role === 'servitude') {
      if (der || sev) rows.push({ side, state: 'servitude', current: cur, derived: der })
      continue
    }
    if (sev) { rows.push({ side, state: 'several', current: cur, several: sev.pieces }); continue }
    if (der) {
      if (!cur) rows.push({ side, state: 'new', derived: der })
      else if (sameTag(cur, der)) rows.push({ side, state: 'agrees', current: cur, derived: der })
      else rows.push({ side, state: cur.source ? 'stale' : 'differs', current: cur, derived: der })
      continue
    }
    if (cur?.source) rows.push({ side, state: 'gone', current: cur })
  }
  return rows
}

/** The annotation written when the surveyor accepts the base's proposal for a side. */
export function acceptedAnnotation(row: SideReview): SideAnnotation | null {
  if (!row.derived || (row.state !== 'new' && row.state !== 'differs' && row.state !== 'stale')) return null
  const { side, role, label, end, widthM, source } = row.derived
  return {
    side, role, label,
    ...(role === 'contiguous' ? { end: end ?? 'both' } : {}),
    ...(role === 'road' && widthM != null ? { widthM } : {}),
    ...(source ? { source } : {}),
  }
}

/** Short text for a tag, as the list shows it. */
export function describeTag(a?: SideAnnotation): string {
  if (!a) return 'nothing tagged'
  const name = a.label?.trim() || (a.role === 'road' ? 'road' : a.role === 'servitude' ? 'servitude' : 'neighbour')
  if (a.role !== 'contiguous') return a.role === 'road' ? `Road: ${name}` : `Servitude: ${name}`
  const ends: Record<string, string> = { both: 'stubs at both ends', from: 'stub at the first end', to: 'stub at the second end', mid: 'no stubs' }
  return `${name} (${ends[a.end ?? 'both']})`
}

export const BASE_STATE_TEXT: Record<ReviewState, string> = {
  agrees: 'agrees with the base',
  new: 'untagged; the base names a neighbour',
  differs: 'tagged by hand differently',
  stale: 'accepted earlier; the base has changed since',
  gone: 'accepted earlier; the base no longer names anything here',
  several: 'several base parcels along it',
  servitude: 'held by a servitude record',
}

/** What the surveyor should know about the base round this stand, one line each. */
export function findingTexts(findings: Derivation['findings']): string[] {
  const m = (v?: number) => (v == null ? '' : ` by ${v.toFixed(2)} m`)
  const out: string[] = []
  for (const f of findings) {
    const who = f.label ?? 'a base parcel'
    if (f.code === 'subject-inside-base') out.push(`This stand reaches into ${who}${m(f.depthM)}.`)
    else if (f.code === 'base-inside-subject') out.push(`${who} reaches into this stand${m(f.depthM)}.`)
    else if (f.code === 'overlapping-base') out.push(`Side ${f.side}: two base parcels overlap along it.`)
    else if (f.code === 'subject-too-small') out.push('This stand has too few corners to compare.')
  }
  return out
}
