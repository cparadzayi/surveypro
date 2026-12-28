-- Migration 116: put parent_property + whole_portion back on every survey_projects table, for good
--
-- Migration 093 added parent_property and whole_portion to every schema and taught
-- create_surveyor_schema() to create them. Migration 095 then re-created
-- create_surveyor_schema() from a definition older than 093, so every surveyor schema
-- made since lacks both columns. The update route skips a column the table does not
-- have, so a new surveyor's parent property ("Lot 7 of Testvale") was silently not
-- saved and Project Setup reopened without it (found by the first-use walkthrough,
-- 28 Dec 2026: surveyor_surveyor_test_surveyor). surveyor_surveyor_kuda also lacks
-- township.
--
-- Following the 113/115 pattern: the helper (from 093, now also ensuring township) is
-- run over every existing surveyor schema and public, and create_surveyor_schema()
-- gains a PERFORM of it after the receipt-signings one, so the helper runs for every
-- new schema whatever the function's CREATE TABLE lists. Idempotent and
-- non-destructive.

CREATE OR REPLACE FUNCTION public.add_project_designation_columns_to_schema(p_schema_name VARCHAR)
RETURNS VOID AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = p_schema_name AND table_name = 'survey_projects'
  ) THEN
    EXECUTE format(
      'ALTER TABLE %I.survey_projects ADD COLUMN IF NOT EXISTS township VARCHAR(255)',
      p_schema_name
    );
    EXECUTE format(
      'ALTER TABLE %I.survey_projects ADD COLUMN IF NOT EXISTS parent_property VARCHAR(500)',
      p_schema_name
    );
    EXECUTE format(
      'ALTER TABLE %I.survey_projects ADD COLUMN IF NOT EXISTS whole_portion TEXT DEFAULT ''the whole'' CHECK (whole_portion IN (''the whole'', ''the remainder'', ''a portion''))',
      p_schema_name
    );
  END IF;
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION public.add_project_designation_columns_to_schema(VARCHAR) IS
  'Ensures a schema''s survey_projects has township, parent_property + whole_portion. Called by create_surveyor_schema() (migration 116) and by the 093/116 backfills. Do not drop.';

DO $$
DECLARE
  v_schema_name VARCHAR;
  v_count INTEGER := 0;
BEGIN
  FOR v_schema_name IN
    SELECT t.table_schema FROM information_schema.tables t
     WHERE t.table_name = 'survey_projects' AND t.table_schema LIKE 'surveyor%'
  LOOP
    PERFORM public.add_project_designation_columns_to_schema(v_schema_name);
    v_count := v_count + 1;
  END LOOP;
  PERFORM public.add_project_designation_columns_to_schema('public');
  RAISE NOTICE 'Migration 116: designation columns ensured on % schema(s) + public', v_count;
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
    RAISE EXCEPTION 'Migration 116: public.create_surveyor_schema() not found';
  END IF;
  IF position('add_project_designation_columns_to_schema' IN v_def) > 0 THEN
    RAISE NOTICE 'Migration 116: create_surveyor_schema() already calls the helper';
    RETURN;
  END IF;
  v_new := regexp_replace(
    v_def,
    '(PERFORM public\.add_receipt_signings_to_schema\(v_schema_name\);)',
    E'\\1\n\n  -- Township, parent property and whole/portion on survey_projects (migration 116; 095 had lost them).\n  PERFORM public.add_project_designation_columns_to_schema(v_schema_name);'
  );
  IF v_new = v_def THEN
    RAISE EXCEPTION 'Migration 116: could not find the receipt-signings PERFORM in create_surveyor_schema(); add the PERFORM by hand';
  END IF;
  EXECUTE v_new;
END $$;
