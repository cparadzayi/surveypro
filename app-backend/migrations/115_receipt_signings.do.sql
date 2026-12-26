-- Migration 115: signing a receipt that was issued before the surveyor's signature was on file
--
-- Migration 114 signs a receipt only if it was issued at or after the
-- signature was put on file, so a reprint never gains a signature it did not
-- carry. A surveyor may still sign an earlier receipt deliberately: that act
-- is recorded here, with when and by whom, and the receipt then prints
-- signed with a note of the date it was signed ("Signed electronically on
-- ..."), so it is plain that it was issued on one date and signed on another.
--
-- The receipt itself is untouched (receipts_guard forbids any change but
-- voiding). A signing is never edited or removed (receipt_signings_guard),
-- and a void receipt is never signed (the route refuses; the PDF draws no
-- signature on a void receipt in any case). One signing per receipt.
--
-- Following the 113 pattern: one helper holds the definitions, the backfill
-- adds them to every existing surveyor schema, and create_surveyor_schema()
-- gains a PERFORM after the receipts one. Idempotent and non-destructive.

CREATE OR REPLACE FUNCTION public.receipt_signings_guard()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'A receipt''s signing is never changed or removed' USING ERRCODE = 'P0001';
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION public.receipt_signings_guard() IS
  'Receipt signings are append-only (migration 115). Do not drop.';

CREATE OR REPLACE FUNCTION public.add_receipt_signings_to_schema(p_schema_name VARCHAR)
RETURNS VOID AS $$
BEGIN
  EXECUTE format('
    CREATE TABLE IF NOT EXISTS %I.receipt_signings (
      receipt_id      INTEGER PRIMARY KEY REFERENCES %I.receipts(id) ON DELETE RESTRICT,
      signed_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
      signed_by       INTEGER NOT NULL,
      signed_by_name  TEXT
    )', p_schema_name, p_schema_name);
  EXECUTE format('DROP TRIGGER IF EXISTS receipt_signings_guard ON %I.receipt_signings', p_schema_name);
  EXECUTE format('CREATE TRIGGER receipt_signings_guard BEFORE UPDATE OR DELETE ON %I.receipt_signings FOR EACH ROW EXECUTE FUNCTION public.receipt_signings_guard()', p_schema_name);
  EXECUTE format('COMMENT ON TABLE %I.receipt_signings IS ''An earlier receipt signed later by its issuer; append-only (migration 115)''', p_schema_name);
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION public.add_receipt_signings_to_schema(VARCHAR) IS
  'Creates a schema''s receipt_signings. Called by create_surveyor_schema() and by the 115 backfill. Do not drop.';

DO $$
DECLARE
  v_schema_name VARCHAR;
  v_count INTEGER := 0;
BEGIN
  FOR v_schema_name IN
    SELECT t.table_schema FROM information_schema.tables t
     WHERE t.table_name = 'receipts' AND t.table_schema LIKE 'surveyor%'
  LOOP
    PERFORM public.add_receipt_signings_to_schema(v_schema_name);
    v_count := v_count + 1;
  END LOOP;
  RAISE NOTICE 'Migration 115: receipt signings in % schema(s)', v_count;
END $$;

DO $$
DECLARE
  v_def TEXT;
  v_new TEXT;
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO v_def
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname = 'create_surveyor_schema';
  IF v_def IS NULL THEN
    RAISE EXCEPTION 'Migration 115: public.create_surveyor_schema() not found';
  END IF;
  IF position('add_receipt_signings_to_schema' IN v_def) > 0 THEN
    RAISE NOTICE 'Migration 115: create_surveyor_schema() already calls the helper';
    RETURN;
  END IF;
  v_new := regexp_replace(
    v_def,
    '(PERFORM public\.add_job_receipts_to_schema\(v_schema_name\);)',
    E'\\1\n\n  -- Receipts signed after issue (migration 115).\n  PERFORM public.add_receipt_signings_to_schema(v_schema_name);'
  );
  IF v_new = v_def THEN
    RAISE EXCEPTION 'Migration 115: could not find the receipts PERFORM in create_surveyor_schema(); add the PERFORM by hand';
  END IF;
  EXECUTE v_new;
END $$;
