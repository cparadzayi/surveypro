export type RingPoint = { name?: string; y: number; x: number } | [number, number]
export type BaseKind = 'stand' | 'farm' | 'remainder' | 'road' | 'servitude' | 'state_land' | string
export type BaseStatus = 'approved' | 'lodged' | 'superseded'
export type AbutEnd = 'from' | 'to' | 'both' | 'mid'

export interface BaseParcel {
  id: string | number
  kind?: BaseKind
  status?: BaseStatus
  designation?: string
  stand?: string | number
  township?: string
  roadName?: string
  widthM?: number
  precisionM?: number
  ring: RingPoint[]
}

export interface AbutPiece {
  fromM: number
  toM: number
  baseId: string | number
  label: string
  kind: BaseKind
  status: BaseStatus
  widthM?: number
  end: AbutEnd
}

export interface DerivedSide {
  side: string
  from: string
  to: string
  lengthM: number
  pieces: AbutPiece[]
  uncovered: { fromM: number; toM: number }[]
}

export interface DerivedCorner {
  corner: string
  name: string
  touching: { baseId: string | number; label: string; kind: BaseKind; bearing: number }[]
}

export interface AbutFinding {
  code: 'subject-too-small' | 'encloses-subject' | 'within-subject' | 'base-inside-subject' | 'subject-inside-base' | 'overlapping-base'
    | 'lodged-not-included' | 'superseded-ignored'
  [key: string]: unknown
}

export interface DerivedAbutters {
  sides: DerivedSide[]
  corners: DerivedCorner[]
  findings: AbutFinding[]
}

export const ROUNDING_SLOP_M: number
export const DEFAULT_PRECISION_M: number
export function letterAt(i: number): string
export function normaliseRing(ring: RingPoint[]): { name?: string; y: number; x: number }[]
export function groundBearing(a: { y: number; x: number }, b: { y: number; x: number }): number
export function abutterLabel(parcel: BaseParcel, townshipOfSubject?: string): string
export function roleOf(kind: BaseKind): 'contiguous' | 'road' | 'servitude'
export function deriveAbutters(args: {
  subject: { ring: RingPoint[]; precisionM?: number }
  base: BaseParcel[]
  options?: { includeLodged?: boolean; townshipOfSubject?: string; excludeIds?: (string | number)[] }
}): DerivedAbutters
export function toSideAnnotations(derived: DerivedAbutters): {
  annotations: { side: string; role: 'contiguous' | 'road' | 'servitude'; label: string; widthM?: number; end?: AbutEnd }[]
  several: { side: string; pieces: AbutPiece[] }[]
}
export function abuttersAtBeacons(args: {
  beacons: { name: string; y: number; x: number }[]
  drawn?: Array<Array<[number, number] | { y: number; x: number }>>
  base: Array<{ id: any; kind?: string; status?: string; designation?: string; stand?: string; township?: string; roadName?: string; ring: any[]; precisionM?: number }>
  options?: { includeLodged?: boolean; townshipOfSubject?: string; precisionM?: number; labels?: 'printed' | 'identifier' }
}): Record<string, { baseId: any; label: string; kind: string; bearing: number; distanceM: number }[]>
export function parcelIdentifier(parcel: { id?: any; kind?: string; stand?: string | null; designation?: string; roadName?: string; township?: string | null }, townshipOfSubject?: string): string
export function baseSidesOfSheet(args: {
  subjects: Array<{ key: string; ring: Array<{ name: string; y: number; x: number }> }>
  drawn?: Array<Array<[number, number] | { y: number; x: number }>>
  base: Array<{ id: any; kind?: string; status?: string; designation?: string; stand?: string; township?: string; roadName?: string; ring: any[]; precisionM?: number }>
  options?: { includeLodged?: boolean; precisionM?: number; townshipOfSubject?: string; labels?: 'printed' | 'identifier' }
}): Record<string, Array<{ side: string; role: string; label: string; end?: string; widthM?: number }>>

export function baseOffshootsAtBeacons(args: {
  beacons: { name: string; y: number; x: number }[]
  drawn?: Array<Array<[number, number] | { y: number; x: number }>>
  base: Array<{ id: any; kind?: string; status?: string; designation?: string; stand?: string; township?: string; roadName?: string; ring: any[]; precisionM?: number }>
  options?: { includeLodged?: boolean; precisionM?: number }
}): Record<string, Array<{ y: number; x: number; bearing: number }>>

export function basePiecesOfSheet(args: {
  subjects: Array<{ key: string; ring: Array<{ name: string; y: number; x: number }> }>
  drawn?: Array<Array<[number, number] | { y: number; x: number }>>
  base: Array<{ id: any; kind?: string; status?: string; designation?: string; stand?: string; township?: string; roadName?: string; ring: any[]; precisionM?: number }>
  options?: { includeLodged?: boolean; precisionM?: number; townshipOfSubject?: string; labels?: 'printed' | 'identifier' }
}): Array<{ key: string; side: string; from: string; to: string; pieces: Array<{ label: string; kind: string; a: { y: number; x: number }; b: { y: number; x: number } }> }>

export function baseDivisionsOnSheet(args: {
  beacons: { name: string; y: number; x: number }[]
  drawn?: Array<Array<[number, number] | { y: number; x: number }>>
  base: Array<{ id: any; kind?: string; status?: string; designation?: string; stand?: string; township?: string; roadName?: string; ring: any[]; precisionM?: number }>
  options?: { includeLodged?: boolean; precisionM?: number }
}): Array<{ y: number; x: number; dirs: Array<{ y: number; x: number; bearing: number }> }>
export function parentOrPart(subject: Array<[number, number] | { y: number; x: number }>, ring: Array<[number, number] | { y: number; x: number }>): 'parent' | 'part' | null
