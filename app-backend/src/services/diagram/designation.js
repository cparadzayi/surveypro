/**
 * The figure statement names the SELECTED parcel. If the subject parcel already
 * carries a full designation (letters present, e.g. "STAND 405 BRACKENHURST
 * TOWNSHIP") use it as-is. Otherwise the parcel is a bare stand number ("405"):
 * build "STAND <n> <locality>" by reusing the locality suffix from the project
 * designation ("STANDS 403-405 BRACKENHURST TOWNSHIP" → "BRACKENHURST TOWNSHIP"), or the township of a
 * "<Township> of <Parent>" project ("Brackenhurst Township of Stand 87 …" → "Brackenhurst Township").
 */
export function resolveStatementDesignation(subjectName, subjectStand, projectDesignation, parentProperty) {
  const name = subjectName == null ? '' : String(subjectName).trim()
  const proj = projectDesignation == null ? '' : String(projectDesignation).trim()
  // A name with letters is a designation of its own, but it names the township only if it says so: "LOT B" or
  // "REMAINDER" of a "Hertfordshire of Fife Scott Block" project is "LOT B of Hertfordshire" (the parent clause
  // is added by statementDesignation). It used to be taken whole, so the diagram read "Lot B of Fife Scott Block".
  if (name && /[A-Za-z]/.test(name)) {
    const locality = projectLocality(proj)
    if (!locality || name.toLowerCase().includes(locality.toLowerCase())) return name
    // A lot or a remainder is "of" the township ("Remainder of Hertfordshire of Fife Scott Block"), unless the
    // parent property already names that township: Brackenhurst's is "Remainder of Stand 87 Brackenhurst
    // Township", the parent clause statementDesignation adds, not "Remainder of Brackenhurst Township of Stand 87 ...".
    const parent = parentProperty == null ? '' : squash(parentProperty).toLowerCase()
    if (!/^STANDS?\b/i.test(name) && parent.includes(squash(locality).toLowerCase())) return name
    // A stand keeps the stand form ("STAND 405 BRACKENHURST TOWNSHIP"); a lot, a remainder or a portion is "of" it.
    return /^STANDS?\b/i.test(name) ? `${name} ${locality}` : `${name} of ${locality}`
  }

  const stand = (name || (subjectStand == null ? '' : String(subjectStand))).trim()
  if (!stand) return proj

  // Reuse the project designation's locality suffix (everything after the leading
  // "STAND(S) <numbers>"), swapping in this parcel's single stand.
  const m = proj.match(/^STANDS?\b[\s\d,.–—-]+(.*)$/i)
  if (m && m[1].trim()) return `STAND ${stand} ${m[1].trim()}`
  // A project written as "<Township> of <Parent>" (or a bare township) names the township the stand is in:
  // "Brackenhurst Township of Stand 87 Brackenhurst Township" -> "STAND 403 Brackenhurst Township". The parent
  // clause is attached by statementDesignation, so only the township is taken here.
  const township = proj.replace(/\s+of\s+.+$/i, '').trim()
  if (township && !/^STANDS?\b/i.test(township) && (township !== proj || /\btownship\b/i.test(township))) {
    return `STAND ${stand} ${township}`
  }
  return `STAND ${stand}`
}

/**
 * The land a parcel of the project lies in, from the project designation: the part after the leading
 * "STAND(S) <numbers>" ("BRACKENHURST TOWNSHIP"), or the township of a "<Township> of <Parent>" project
 * ("Hertfordshire"); '' when the designation names none.
 */
function projectLocality(proj) {
  const m = proj.match(/^STANDS?\b[\s\d,.–—-]+(.*)$/i)
  if (m) return m[1].trim()
  const township = proj.replace(/\s+of\s+.+$/i, '').trim()
  if (township && !/^STANDS?\b/i.test(township) && (township !== proj || /\btownship\b/i.test(township))) return township
  return ''
}

const squash = (s) => String(s).trim().replace(/\s+/g, ' ')
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * The figure statement names the parcel as "{designation} OF {parent}" — but
 * the designation often already carries the same parent clause ("STAND 271
 * MAGLAS TOWNSHIP OF SHABANI MINE SURFACE RIGHTS A"). That clause must be
 * dropped before the parent is appended, or the figure would name the parent
 * twice ("…SURFACE RIGHTS A OF SHABANI MINE SURFACE RIGHTS A"). Without a
 * parentProperty the designation is returned untouched.
 */
export function statementDesignation(resolvedDesignation, parentProperty) {
  const parent = parentProperty == null ? '' : String(parentProperty).trim()
  if (!parent) return resolvedDesignation
  const full = squash(resolvedDesignation ?? '')
  // Drop the parent's own clause where the designation ends with it. Otherwise a stand drops whatever follows
  // its first " of " (an older parent clause); a lot keeps its " of <township>" ("LOT B of Hertfordshire").
  const ownClause = new RegExp(`\\s+of\\s+${escapeRe(squash(parent))}$`, 'i')
  const base = ownClause.test(full) ? full.replace(ownClause, '').trim()
    : /^STANDS?\b/i.test(full) ? full.replace(/\s+of\s+.+$/i, '').trim()
    : full
  return base ? `${base} OF ${parent.toUpperCase()}` : resolvedDesignation
}
