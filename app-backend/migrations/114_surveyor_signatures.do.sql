-- Migration 114: a land surveyor's electronic signature, for PAYMENT RECEIPTS ONLY
--
-- A surveyor may upload an image of their signature so that the receipts they
-- issue (routes/receipts.js, services/receiptPdf.js) are signed. It is
-- deliberately NOT used on diagrams, working plans, General Plans or any of
-- the certificates the Surveyor-General requires: those are signed by hand.
-- utils/__tests__/signatureScope.test.js fails if anything else reads it.
--
-- Its own table, not a column of surveyor_letterheads: the letterhead is read
-- by the cover letter and other documents, and the signature must not travel
-- with it. One row per surveyor profile; the image is the surveyor's own and
-- is only ever served back to them (routes/signature.js).
--
-- signing_since is when a signature was first put on file (kept when the image
-- is replaced, cleared with it). A receipt is signed only if it was issued at
-- or after that time, so reprinting a receipt issued before the surveyor had a
-- signature does not add one it never carried.

CREATE TABLE IF NOT EXISTS public.surveyor_signatures (
  surveyor_profile_id INTEGER PRIMARY KEY REFERENCES public.surveyor_profiles(id) ON DELETE CASCADE,
  image          BYTEA NOT NULL,
  mime           TEXT NOT NULL DEFAULT 'image/png',
  width          INTEGER NOT NULL,
  height         INTEGER NOT NULL,
  consented_at   TIMESTAMPTZ NOT NULL,
  signing_since  TIMESTAMPTZ NOT NULL,
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT surveyor_signatures_mime_check CHECK (mime = 'image/png'),
  CONSTRAINT surveyor_signatures_size_check CHECK (octet_length(image) <= 524288)
);

COMMENT ON TABLE public.surveyor_signatures IS
  'A surveyor''s signature image, used on payment receipts only, never on plans or certificates (migration 114)';
