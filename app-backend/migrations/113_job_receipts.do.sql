-- Migration 113: every surveyor schema gets job fees and payment receipts
--
-- A job is a survey_projects row in the surveyor's own schema. For each job
-- the surveyor records the agreed fee (the quote: amount before VAT, VAT rate,
-- currency) and every payment received against it as a numbered receipt.
-- Deposits and part payments are allowed; the balance rule (a payment may not
-- exceed what is outstanding unless it is explicitly an overpayment, held as a
-- credit) is enforced in routes/receipts.js inside one transaction that locks
-- the job's fee row (utils/receipts.js holds the rules).
--
-- Money is integer cents (BIGINT), never a float.
--
-- Receipt numbers are sequential per surveyor and never reused: they come
-- from a one-row counter, incremented in the same transaction as the insert,
-- so a failed insert takes no number and there are no gaps (a SEQUENCE would
-- leave gaps on rollback). A receipt is never deleted and never edited: a
-- wrong one is voided with a reason and keeps its number. The trigger
-- public.receipts_guard() refuses DELETE and any UPDATE other than voiding.
--
-- Each receipt keeps the figures it printed (fee total, paid to date
-- including itself, balance) as at issue, so a reprint is the same receipt.
-- The statement of account works from the live rows.
--
-- receipts.project_id is ON DELETE RESTRICT: a job money was taken for cannot
-- be deleted with its receipts (SurveyProject.delete then fails and rolls back).
--
-- Following the 095/112 pattern: one helper holds the definitions, the
-- backfill adds them to every existing surveyor schema, and
-- create_surveyor_schema() gains a PERFORM (patched in its LIVE definition,
-- after the cadastral-base one). Idempotent and non-destructive.

-- The guard is schema-independent (TG_TABLE_NAME only), so one copy serves all.
CREATE OR REPLACE FUNCTION public.receipts_guard()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'A receipt is never deleted; void it with a reason instead'
      USING ERRCODE = 'P0001';
  END IF;
  -- UPDATE: only voiding, once, and nothing else may change.
  IF OLD.voided_at IS NOT NULL THEN
    RAISE EXCEPTION 'Receipt % is already void', OLD.receipt_no USING ERRCODE = 'P0001';
  END IF;
  IF NEW.voided_at IS NULL OR NEW.void_reason IS NULL OR btrim(NEW.void_reason) = '' THEN
    RAISE EXCEPTION 'A receipt can only be changed by voiding it with a reason' USING ERRCODE = 'P0001';
  END IF;
  IF (to_jsonb(NEW) - ARRAY['voided_at', 'void_reason', 'voided_by', 'voided_by_name'])
     IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['voided_at', 'void_reason', 'voided_by', 'voided_by_name']) THEN
    RAISE EXCEPTION 'A receipt''s details cannot be changed; void it and issue a new one' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION public.receipts_guard() IS
  'Receipts are never deleted or edited, only voided once with a reason (migration 113). Do not drop.';

CREATE OR REPLACE FUNCTION public.add_job_receipts_to_schema(p_schema_name VARCHAR)
RETURNS VOID AS $$
BEGIN
  -- The agreed fee for a job: one row per project.
  EXECUTE format('
    CREATE TABLE IF NOT EXISTS %I.job_fees (
      project_id        INTEGER PRIMARY KEY REFERENCES %I.survey_projects(id) ON DELETE RESTRICT,
      currency          CHAR(3) NOT NULL CHECK (currency ~ ''^[A-Z]{3}$''),
      fee_cents         BIGINT NOT NULL CHECK (fee_cents > 0),
      vat_rate          NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (vat_rate >= 0 AND vat_rate <= 100),
      vat_cents         BIGINT NOT NULL DEFAULT 0 CHECK (vat_cents >= 0),
      total_cents       BIGINT NOT NULL CHECK (total_cents = fee_cents + vat_cents),
      vat_number        TEXT,
      description       TEXT,
      created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_by        INTEGER
    )', p_schema_name, p_schema_name);

  -- The receipt-number counter: exactly one row.
  EXECUTE format('
    CREATE TABLE IF NOT EXISTS %I.receipt_counter (
      id           BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
      last_number  INTEGER NOT NULL DEFAULT 0 CHECK (last_number >= 0)
    )', p_schema_name);
  EXECUTE format('INSERT INTO %I.receipt_counter (id, last_number) VALUES (TRUE, 0) ON CONFLICT (id) DO NOTHING', p_schema_name);

  EXECUTE format('
    CREATE TABLE IF NOT EXISTS %I.receipts (
      id                    SERIAL PRIMARY KEY,
      receipt_no            INTEGER NOT NULL UNIQUE CHECK (receipt_no > 0),
      project_id            INTEGER NOT NULL REFERENCES %I.survey_projects(id) ON DELETE RESTRICT,
      received_on           DATE NOT NULL,
      currency              CHAR(3) NOT NULL CHECK (currency ~ ''^[A-Z]{3}$''),
      amount_cents          BIGINT NOT NULL CHECK (amount_cents > 0),
      method                TEXT NOT NULL CHECK (method IN (''cash'', ''bank_transfer'', ''mobile_money'', ''cheque'', ''card'', ''other'')),
      reference             TEXT,
      payer_name            TEXT NOT NULL CHECK (btrim(payer_name) <> ''''),
      kind                  TEXT NOT NULL CHECK (kind IN (''deposit'', ''part_payment'', ''final'')),
      is_overpayment        BOOLEAN NOT NULL DEFAULT FALSE,
      notes                 TEXT,
      fee_total_cents       BIGINT NOT NULL,
      paid_to_date_cents    BIGINT NOT NULL,
      balance_cents         BIGINT NOT NULL,
      issued_by             INTEGER,
      issued_by_name        TEXT,
      created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
      voided_at             TIMESTAMPTZ,
      void_reason           TEXT,
      voided_by             INTEGER,
      voided_by_name        TEXT,
      CHECK ((voided_at IS NULL) = (void_reason IS NULL)),
      CHECK (balance_cents = fee_total_cents - paid_to_date_cents)
    )', p_schema_name, p_schema_name);

  EXECUTE format('CREATE INDEX IF NOT EXISTS idx_receipts_project ON %I.receipts (project_id, receipt_no)', p_schema_name);

  EXECUTE format('DROP TRIGGER IF EXISTS receipts_guard ON %I.receipts', p_schema_name);
  EXECUTE format('CREATE TRIGGER receipts_guard BEFORE UPDATE OR DELETE ON %I.receipts FOR EACH ROW EXECUTE FUNCTION public.receipts_guard()', p_schema_name);

  EXECUTE format('COMMENT ON TABLE %I.job_fees IS ''Agreed fee (quote) for a job, integer cents (migration 113)''', p_schema_name);
  EXECUTE format('COMMENT ON TABLE %I.receipts IS ''Payments received against a job; never deleted, only voided (migration 113)''', p_schema_name);
  EXECUTE format('COMMENT ON COLUMN %I.receipts.paid_to_date_cents IS ''Paid on the job up to and including this receipt, as at issue''', p_schema_name);
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION public.add_job_receipts_to_schema(VARCHAR) IS
  'Creates a schema''s job_fees, receipt_counter and receipts. Called by create_surveyor_schema() and by the 113 backfill. Do not drop.';

DO $$
DECLARE
  v_schema_name VARCHAR;
  v_count INTEGER := 0;
BEGIN
  FOR v_schema_name IN
    SELECT t.table_schema
    FROM information_schema.tables t
    WHERE t.table_name = 'survey_projects'
      AND t.table_schema LIKE 'surveyor%'
  LOOP
    PERFORM public.add_job_receipts_to_schema(v_schema_name);
    v_count := v_count + 1;
  END LOOP;
  RAISE NOTICE 'Migration 113: job fees and receipts in % schema(s)', v_count;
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
    RAISE EXCEPTION 'Migration 113: public.create_surveyor_schema() not found';
  END IF;

  IF position('add_job_receipts_to_schema' IN v_def) > 0 THEN
    RAISE NOTICE 'Migration 113: create_surveyor_schema() already calls the helper';
    RETURN;
  END IF;

  v_new := regexp_replace(
    v_def,
    '(PERFORM public\.add_cadastral_base_to_schema\(v_schema_name\);)',
    E'\\1\n\n  -- Job fees and payment receipts (migration 113).\n  PERFORM public.add_job_receipts_to_schema(v_schema_name);'
  );

  IF v_new = v_def THEN
    RAISE EXCEPTION 'Migration 113: could not find the cadastral-base PERFORM in create_surveyor_schema(); add the PERFORM by hand';
  END IF;

  EXECUTE v_new;
END $$;
