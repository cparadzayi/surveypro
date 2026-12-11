/**
 * The status an ADOPTED beacon or station carries in this survey.
 *
 * An adopted point is a mark of an earlier survey that this survey takes on: it already stands in the ground,
 * so in this survey it is found, never placed, whatever the earlier survey recorded (surveyor's instruction,
 * Dec 2026: SR 237 adopted SR 236's working station SCENIC, recorded there as placed, "P/WS", and the
 * Co-ordinate List printed it P). Only the provenance changes; the kind is kept, so it is still a station:
 *
 *   "P/WS" -> "F/WS", "P" -> "F", "WS" -> "F/WS", "" -> "F", "F/WS" and "F" unchanged.
 *
 * Used by the adopted-beacons routes when a point is stored and by the Co-ordinate List when one is printed,
 * so a row stored before this rule still prints F.
 */
export function adoptedStatus(status) {
  const raw = String(status ?? '').trim()
  if (!raw) return 'F'
  const parts = raw.split('/').map((t) => t.trim()).filter((t) => t.length > 0)
  const placed = parts.findIndex((t) => /^P$/i.test(t))
  if (placed >= 0) {
    parts[placed] = 'F'
    return parts.join('/')
  }
  if (parts.some((t) => /^(F|FN)$/i.test(t))) return parts.join('/')
  return ['F', ...parts].join('/')
}
