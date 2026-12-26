import db from '../config/db.js'

/**
 * A surveyor's signature image, used on payment receipts ONLY (migration 114). Read only by
 * routes/signature.js (the surveyor's own) and routes/receipts.js; signatureScope.test.js holds that.
 */
class SurveyorSignature {
  static async findByProfileId(profileId) {
    const r = await db.query('SELECT * FROM surveyor_signatures WHERE surveyor_profile_id = $1', [profileId])
    return r.rows[0] ?? null
  }

  /** The signature of the user who issued a receipt (receipts.issued_by is a user id). */
  static async findByUserId(userId) {
    const r = await db.query(
      `SELECT s.* FROM surveyor_signatures s JOIN surveyor_profiles p ON p.id = s.surveyor_profile_id
        WHERE p.user_id = $1`, [userId])
    return r.rows[0] ?? null
  }

  /** Puts a signature on file, or replaces the image; signing_since is kept across a replacement. */
  static async save(profileId, { bytes, mime, width, height }) {
    const r = await db.query(
      `INSERT INTO surveyor_signatures (surveyor_profile_id, image, mime, width, height, consented_at, signing_since)
       VALUES ($1, $2, $3, $4, $5, now(), now())
       ON CONFLICT (surveyor_profile_id) DO UPDATE
         SET image = $2, mime = $3, width = $4, height = $5, consented_at = now(), updated_at = now()
       RETURNING *`,
      [profileId, bytes, mime, width, height])
    return r.rows[0]
  }

  static async remove(profileId) {
    await db.query('DELETE FROM surveyor_signatures WHERE surveyor_profile_id = $1', [profileId])
  }
}

export default SurveyorSignature
