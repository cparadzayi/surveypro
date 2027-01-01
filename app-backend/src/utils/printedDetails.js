/**
 * The project's details that its documents print. When a save changes one, the project is stamped
 * (`step_data['project-setup'].details_changed_at`), and the app makes the saved documents again
 * (app-frontend .../cadastral-standard/landRename.ts). Here, on the server, so that it holds whichever screen saved it.
 * Left out: the office's numbers (S.R., file, G.P., compilation), entered on the Survey Plan itself, and the client,
 * who is on the beacon receipt only.
 */
export const PRINTED_DETAILS = [
  'survey_type', 'survey_date', 'district', 'central_meridian', 'designation', 'township', 'whole_portion', 'parent_property',
  'deed_of_transfer_no', 'parent_diagram_no', 'parent_diagram_annexed_to',
  'original_title_diagram_no', 'original_title_annexed_to', 'original_title_deed_no',
  'instruments', 'assisted_by', 'instrument_description', 'instrument_base_serial', 'instrument_rover_serial',
]

const text = (v) => (v instanceof Date ? v.toISOString() : String(v ?? '')).trim().replace(/\s+/g, ' ')

/** The printed details that differ between two readings of the project's row; a blank and a null are the same. */
export function changedDetails(before, after) {
  return PRINTED_DETAILS.filter((c) => text(before?.[c]) !== text(after?.[c]))
}
