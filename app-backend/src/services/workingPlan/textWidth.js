/**
 * How wide the working plan's lettering really prints, for the label placer.
 *
 * A text entity's height is its CAP height (as in CAD), and the PDF draws it in Helvetica at
 * height / 0.718 (working-plan-pdf.js, CAP_HEIGHT), so a string's width is its Helvetica advance widths
 * (from the font's own AFM, ASCII 32-126, in 1/1000 em) divided by 0.718, times the height. CAD draws the
 * DXF's Arial at the same cap height, and Arial was made to Helvetica's widths.
 *
 * The placer used to allow 0.63 x the height a character, which is 30-40% short of this ("REMA" prints
 * 2.9 heights wide, not 2.5; "1344" 3.1, not 2.5), so two names it measured 4 mm apart printed touching.
 */

const HELVETICA = [278, 278, 355, 556, 556, 889, 667, 222, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556,
  556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500,
  667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 222, 556,
  556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500,
  500, 500, 334, 260, 334, 584];
const HELVETICA_BOLD = [278, 333, 474, 556, 556, 889, 722, 278, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556,
  556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278,
  556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 278,
  556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778,
  556, 556, 500, 389, 280, 389, 584];
const CAP_HEIGHT = 0.718;
/** A character outside ASCII (a superscript two, an en dash written as a hyphen) is taken at a digit's width. */
const OTHER = 556;

/**
 * A string's printed width as a multiple of its text (cap) height.
 * @param {string} str
 * @param {{ bold?: boolean }} [opts]
 */
export function textWidthInHeights(str, { bold = false } = {}) {
  const table = bold ? HELVETICA_BOLD : HELVETICA;
  let units = 0;
  for (const ch of String(str)) {
    const c = ch.codePointAt(0);
    units += c >= 32 && c <= 126 ? table[c - 32] : OTHER;
  }
  return units / 1000 / CAP_HEIGHT;
}
