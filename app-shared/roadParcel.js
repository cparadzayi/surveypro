/**
 * A road the surveyor digitised as a parcel ("ROAD", "Road 12 m"). It is road reserve of the land being
 * subdivided, not a stand: it is drawn (its outline is the road's boundary, and a diagram ties to its beacons) but
 * it is not named in a designation and has no row in the Schedule of Areas (Masunungure, Subdivision C of Lot 4).
 * The browser's `isRoadParcel` (app-frontend/src/utils/designationParcels.ts) uses the same name rule.
 */
const ROAD_NAME = /^road\b/i

/** True when a parcel name (stand or designation) names a road. */
export function isRoadName(name) {
  return ROAD_NAME.test(String(name ?? '').trim())
}

/** True when a GeoJSON parcel feature is a road digitised as a parcel. */
export function isRoadFeature(feature) {
  const p = feature?.properties ?? {}
  return isRoadName(p.stand) || isRoadName(p.designation)
}
