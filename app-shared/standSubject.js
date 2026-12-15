/**
 * "Stand" before the names of surveyed parcels, where it belongs: "Stand 973", "Stands 403-405, 410". A parcel
 * whose name already says what it is (a lot, a remainder, a farm) is named by itself: "LOT B", never
 * "STAND LOT B" (Hertfordshire 525).
 */
const NAMED_LAND = /^(?:lots?|rem(?:ainder|aining(?: extent)?)?\.?|stands?|farms?|plots?|portions?|subdivisions?|erf|erven|holdings?|state land|road|railway strip|outside figure)(?![a-z0-9])/i

/** Whether a parcel's name already carries its own kind of land, so "Stand" must not be put before it. */
export function isNamedLand(name) {
  return NAMED_LAND.test(String(name ?? '').trim())
}

/**
 * A comma-separated list of parcel names or ranges ("403 - 405, 410, LOT B") with "Stand(s)" before the stands
 * alone: "Stands 403 - 405, 410, LOT B". `word` fixes the word; otherwise one stand is singular, a range or a
 * list plural.
 */
export function withStandWord(list, word) {
  const parts = String(list ?? '').split(',').map((p) => p.trim()).filter(Boolean)
  const stands = parts.filter((p) => !isNamedLand(p))
  const named = parts.filter(isNamedLand)
  if (!stands.length) return named.join(', ')
  const w = word ?? (stands.length > 1 || / - /.test(stands[0]) ? 'Stands' : 'Stand')
  return [`${w} ${stands.join(', ')}`, ...named].join(', ')
}

/**
 * The parcels and the land they lie in: "Stands 403 - 405 Brackenhurst Township", but "LOT B of Hertfordshire of
 * Fife Scott Block", a lot or a remainder being OF its land, as the diagram's figure statement names it.
 */
export function parcelsOfLand(list, land, word) {
  const subject = withStandWord(list, word)
  const l = String(land ?? '').trim()
  if (!subject || !l) return subject || l
  return `${subject}${String(list).split(',').some(isNamedLand) ? ' of' : ''} ${l}`
}
