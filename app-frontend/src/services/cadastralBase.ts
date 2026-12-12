import api from '@/services/api'
import type { Derivation } from '@/views/modules/cadastral-standard/baseAbutterReview'

/** The surveyor's local cadastral base (docs/ABUTTING_BASE_LAYER_DESIGN.md §3-§4). */
export type BaseKind = 'stand' | 'remainder' | 'road' | 'state_land' | 'servitude' | 'other'
export type BaseStatus = 'lodged' | 'approved' | 'superseded'

export interface BaseParcel {
  id: number
  kind: BaseKind
  stand: string | null
  township: string | null
  designation: string
  road_name: string | null
  road_width_m: number | null
  status: BaseStatus
  sg_diagram_no: string | null
  general_plan_no: string | null
  sr_no: string | null
  superseded_by: number[] | null
  source_kind: 'project' | 'data_search' | 'manual'
  source_project: number | null
  source_parcel: number | null
  source_ref: string | null
  ring_names: (string | null)[] | null
  coord_precision_m: number | null
  /** [y, x] Lo, no closing point. */
  ring: [number, number][] | null
  created_at: string
  updated_at: string
}

export interface AddFromProjectResult {
  added: BaseParcel[]
  skipped: { parcel_id: number; label?: string; reason: string; base_id?: number }[]
  review: { parcel_id: number; label: string; note: string }[]
}

export async function listBase(filter: { status?: BaseStatus; kind?: BaseKind; projectId?: number } = {}): Promise<BaseParcel[]> {
  const params: Record<string, string | number> = {}
  if (filter.status) params.status = filter.status
  if (filter.kind) params.kind = filter.kind
  if (filter.projectId != null) params.project_id = filter.projectId
  const { data } = await api.get('/cadastral-base', { params })
  return data.data
}

export async function addFromProject(projectId: number, parcelIds?: number[]): Promise<AddFromProjectResult> {
  const { data } = await api.post('/cadastral-base/from-project', { project_id: projectId, ...(parcelIds ? { parcel_ids: parcelIds } : {}) })
  return { added: data.added, skipped: data.skipped, review: data.review ?? [] }
}

export async function updateBaseParcel(id: number, changes: Partial<BaseParcel>): Promise<BaseParcel> {
  const { data } = await api.patch(`/cadastral-base/${id}`, changes)
  return data.data
}

export async function refreshBaseParcel(id: number): Promise<BaseParcel> {
  const { data } = await api.post(`/cadastral-base/${id}/refresh`)
  return data.data
}

export async function deleteBaseParcel(id: number): Promise<void> {
  await api.delete(`/cadastral-base/${id}`)
}

/** The server's own words for a refused request, else a plain fallback. */
export function baseError(e: any, fallback: string): string {
  return e?.response?.data?.error || fallback
}

/**
 * The base's proposal for one stand's sides (GET /cadastral-base/derive): the
 * project's other stands and the cadastral base, read against the stand's outline.
 * Null when the server cannot place the stand (not found, or no usable polygon).
 */
export async function deriveAbutters(projectId: number | string, parcelId: number | string): Promise<Derivation | null> {
  try {
    const { data } = await api.get('/cadastral-base/derive', { params: { project_id: projectId, parcel_id: parcelId } })
    return data as Derivation
  } catch (e: any) {
    if (e?.response?.status === 404 || e?.response?.status === 409) return null
    throw e
  }
}

/**
 * What the cadastral base says each beacon of a working plan stands on (POST /cadastral-base/beacon-abutters),
 * by beacon name. Empty when the base has nothing there. A failure is the caller's to treat as "no names".
 */
export async function beaconAbuttersFromBase(request: {
  beacons: { name: string; y: number; x: number }[]
  drawn: [number, number][][]
  /** Drawn rings to propose side tags for, keyed by parcel id, corners in the ring's side order. */
  subjects?: { key: string; ring: { name: string; y: number; x: number }[] }[]
  township?: string
}): Promise<{
  abutters: Record<string, { label: string; bearing: number; distanceM: number; kind: string; baseId: string }[]>
  /** Side tags the base proposes for each subject (by key), the diagram's way of naming a neighbour. */
  sides: Record<string, { side: string; role: string; label: string; end?: 'from' | 'to' | 'both' | 'mid'; widthM?: number }[]>
  /** Where the base's boundaries leave each corner of a drawn ring: a point on the line, y westing, x southing. */
  offshoots: Record<string, { y: number; x: number; bearing: number }[]>
  /** A side several base parcels share: each one's stretch, its ends y westing, x southing. */
  pieces: { key: string; side: string; from: string; to: string; pieces: { label: string; kind: string; a: { y: number; x: number }; b: { y: number; x: number } }[] }[]
  /** Where base parcels divide part-way along a drawn side at no beacon of the sheet. */
  divisions: { y: number; x: number; dirs: { y: number; x: number; bearing: number }[] }[]
}> {
  const { data } = await api.post('/cadastral-base/beacon-abutters', request)
  return { abutters: data.data ?? {}, sides: data.sides ?? {}, offshoots: data.offshoots ?? {}, pieces: data.pieces ?? [], divisions: data.divisions ?? [] }
}

/** A parcel from a data search, or a road / State Land by hand, as POST /cadastral-base takes it. */
export interface NewBaseParcel {
  source_kind: 'data_search' | 'manual'
  kind: BaseKind
  stand?: string
  township?: string
  designation?: string
  road_name?: string
  road_width_m?: number
  status?: 'lodged' | 'approved'
  sg_diagram_no?: string
  general_plan_no?: string
  sr_no?: string
  source_ref?: string
  source_datum?: string
  original_ring?: unknown[]
  coord_precision_m?: number
  /** Lo zone of the co-ordinates (25 ... 33); may be left out when project_id names the beacons' project. */
  lo_zone?: number
  /** A project whose coordinate list holds corners given by name. */
  project_id?: number
  /** Corners in order: { name, y, x } (Lo), or { name } for a beacon the base or the project holds. */
  ring: { name: string | null; y?: number; x?: number }[]
}

export async function createBaseParcel(parcel: NewBaseParcel): Promise<BaseParcel> {
  const { data } = await api.post('/cadastral-base', parcel)
  return data.data
}
