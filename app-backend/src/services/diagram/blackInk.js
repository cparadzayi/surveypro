/**
 * Every label and every line on a diagram or a General Plan is drawn in black (the surveyor's rule, Dec 2026):
 * beacon letters, neighbours' and road names, grid figures, schedules and title blocks, and the boundaries,
 * offshoots, connection rays, inset frames and edges alike. Filled areas keep their colours (the diagram's green
 * inner-border band, the road and servitude bands): only text and strokes are forced.
 *
 * Wrapping the document, rather than editing each colour at its call site, means a new label or line cannot come
 * out coloured by accident. The wrap sits OUTSIDE the drawing recorder (diagram/pdfOps.js), so the recorded ops,
 * and hence both DXFs, which are written from them, are black too.
 *
 * White text and white strokes are left white: they are masks (a knock-out behind or over other work), not ink.
 * Around text the fill colour in force is restored afterwards, opacity included, so shapes filled next keep theirs.
 */

const BLACK = '#000000'

function isWhite(c) {
  if (Array.isArray(c)) return c.length === 3 && c.every((v) => v >= 255) // PDFKit RGB arrays are 0-255
  const s = String(c ?? '').trim().toLowerCase()
  return s === 'white' || s === '#fff' || s === '#ffffff'
}
const ink = (c) => (c == null || isWhite(c) ? c : BLACK)

/**
 * @param {any} doc  a PDFKit document, or the recorder's proxy of one
 * @returns {any}    the same document, drawing its text and lines in black
 */
export function blackInk(doc) {
  // One wrapper per method, made once: the letter fitter calls widthOfString and friends many thousands of times.
  const wrapped = new Map()
  let proxy
  const chain = (r, target) => (r === target ? proxy : r)

  const special = {
    text: (target) => (...args) => {
      const prev = target._fillColor // [colour, opacity] as PDFKit keeps it; undefined before any is set
      const keep = prev && isWhite(prev[0])
      if (!keep) target.fillColor(BLACK, prev?.[1])
      const r = target.text(...args)
      if (!keep && prev) target.fillColor(prev[0], prev[1])
      return chain(r, target)
    },
    strokeColor: (target) => (color, ...rest) => chain(target.strokeColor(ink(color), ...rest), target),
    stroke: (target) => (color, ...rest) => chain(target.stroke(ink(color), ...rest), target),
    fillAndStroke: (target) => (fillC, strokeC, ...rest) => chain(target.fillAndStroke(fillC, ink(strokeC), ...rest), target),
  }

  proxy = new Proxy(doc, {
    get(target, prop) {
      if (prop in special) {
        if (!wrapped.has(prop)) wrapped.set(prop, special[prop](target))
        return wrapped.get(prop)
      }
      const v = target[prop]
      if (typeof v !== 'function') return v
      // Hand the wrap back down a chain (doc.fillColor(...).text(...)), or the chain would reach the bare document.
      const known = wrapped.get(prop)
      if (known && known.of === v) return known
      const fn = (...args) => chain(v.apply(target, args), target)
      fn.of = v
      wrapped.set(prop, fn)
      return fn
    },
    set(target, prop, value) { target[prop] = value; return true },
  })
  return proxy
}
