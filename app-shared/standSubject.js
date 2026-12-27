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
  const named = groupLots(parts.filter(isNamedLand))
  if (!stands.length) return named.join(', ')
  const w = word ?? (stands.length > 1 || / - /.test(stands[0]) ? 'Stands' : 'Stand')
  return [`${w} ${stands.join(', ')}`, ...named].join(', ')
}

const ONE_LOT = /^(lot)\s+(\S+)$/i

/**
 * Two or more lots are named once, numbered in ranges: "LOT 1, LOT 2, LOT 3, LOT 4" is "LOTS 1-4" (surveyor's
 * instruction, Dec 2026, Masunungure), "Lot 1, Lot 2, Lot 5" is "Lots 1-2, 5". Numbered lots are sorted and run
 * together; lettered ones (Lot B) follow in their own order. The word keeps the case it was written in. A single
 * lot, and every other kind of named land, is left as it is.
 */
export function groupLots(parts) {
  const lots = parts.map((p) => ONE_LOT.exec(p)).filter(Boolean)
  if (lots.length < 2) return parts
  const word = lots[0][1] === 'LOT' ? 'LOTS' : lots[0][1] === 'lot' ? 'lots' : 'Lots'
  const nums = [...new Set(lots.map((m) => m[2]).filter((n) => /^\d+$/.test(n)).map(Number))].sort((a, b) => a - b)
  const others = [...new Set(lots.map((m) => m[2]).filter((n) => !/^\d+$/.test(n)))]
  const ranges = []
  for (let i = 0; i < nums.length;) {
    let j = i
    while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++
    ranges.push(j === i ? String(nums[i]) : `${nums[i]}-${nums[j]}`)
    i = j + 1
  }
  const grouped = `${word} ${[...ranges, ...others].join(', ')}`
  const first = parts.findIndex((p) => ONE_LOT.test(p))
  return parts.flatMap((p, i) => (i === first ? [grouped] : ONE_LOT.test(p) ? [] : [p]))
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
