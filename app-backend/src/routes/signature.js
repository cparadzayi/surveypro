import SurveyorSignature from '../models/SurveyorSignature.js'
import { authenticateWithSchema } from '../utils/schemaAuth.js'
import { parseSignatureDataUrl } from '../utils/signature.js'
import { logoToDataUrl } from '../utils/letterhead.js'

/**
 * The signed-in surveyor's own electronic signature, which signs their PAYMENT RECEIPTS and nothing else
 * (no diagram, working plan, General Plan or Surveyor-General certificate; migration 114).
 *
 * Every route acts on the caller's own profile and takes no id, so no one can read, replace or remove
 * another surveyor's signature. Putting one on file needs the surveyor's explicit consent in the body.
 */
export default async function signatureRoutes(fastify) {
  const guard = { preHandler: [fastify.authenticate, authenticateWithSchema] }

  const requireProfile = (request, reply) => {
    if (request.surveyorProfile?.id) return request.surveyorProfile.id
    reply.code(403).send({ ok: false, error: 'No surveyor profile', message: 'This needs a completed surveyor profile' })
    return null
  }

  const shape = (row) => (row
    ? { dataUrl: logoToDataUrl(row.image, row.mime), width: row.width, height: row.height, consentedAt: row.consented_at, signingSince: row.signing_since }
    : null)

  fastify.get('/surveyors/me/signature', guard, async (request, reply) => {
    const profileId = requireProfile(request, reply)
    if (!profileId) return
    reply.header('Cache-Control', 'no-store')
    return { ok: true, signature: shape(await SurveyorSignature.findByProfileId(profileId)) }
  })

  fastify.put('/surveyors/me/signature', guard, async (request, reply) => {
    const profileId = requireProfile(request, reply)
    if (!profileId) return
    if (request.body?.consent !== true) {
      return reply.code(400).send({ ok: false, error: 'Confirm that this is your signature and that it may sign your receipts' })
    }
    const { signature, error } = parseSignatureDataUrl(request.body?.dataUrl)
    if (error) return reply.code(400).send({ ok: false, error })
    reply.header('Cache-Control', 'no-store')
    return { ok: true, signature: shape(await SurveyorSignature.save(profileId, signature)) }
  })

  fastify.delete('/surveyors/me/signature', guard, async (request, reply) => {
    const profileId = requireProfile(request, reply)
    if (!profileId) return
    await SurveyorSignature.remove(profileId)
    return { ok: true, signature: null }
  })
}
