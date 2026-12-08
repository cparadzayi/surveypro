-- Migration 112: every surveyor schema gets its own cadastral_base_parcels
--
-- The local cadastral base (docs/ABUTTING_BASE_LAYER_DESIGN.md §3): parcels
-- that already exist on the ground -- the surveyor's own lodged and approved
-- stands, parcels read from data searches, road reserves and State Land --
-- from which a new survey's abutting properties are derived
-- (app-shared/abutters.js) instead of being typed per side.
--
-- Per surveyor, so search_path isolation covers it like land_parcels: a
-- shared national base is the Surveyor-General's platform's job (§2a), not
-- this table's.
--
-- A row taken from a project is a SNAPSHOT: re-importing the project does not
-- move it. Nothing approved or superseded is ever deleted (the lifecycle and
-- the delete rule are enforced in routes/cadastralBase.js).
--
-- geom keeps land_parcels' axis order (first ordinate the southing, X) and,
-- like land_parcels, has no SRID constraint (several Lo zones).
--
-- Following the 095/106 pattern:
--   1. one helper function holds the table definition,
--   2. the backfill adds it to every existing surveyor schema,
--   3. create_surveyor_schema() gains a PERFORM (patched in its LIVE
--      definition, after the adopted-beacons one) so new surveyors have it.
-- Idempotent and non-destructive.

CREATE OR REPLACE FUNCTION public.add_cadastral_base_to_schema(p_schema_name VARCHAR)
RETURNS VOID AS $$
BEGIN
  EXECUTE format('
    CREATE TABLE IF NOT EXISTS %I.cadastral_base_parcels (
      id                SERIAL PRIMARY KEY,
      kind              TEXT NOT NULL CHECK (kind IN (''stand'', ''remainder'', ''road'', ''state_land'', ''servitude'', ''other'')),
      stand             TEXT,
      township          TEXT,
      designation       TEXT NOT NULL,
      road_name         TEXT,
      road_width_m      NUMERIC(8, 2),
      status            TEXT NOT NULL CHECK (status IN (''approved'', ''lodged'', ''superseded'')),
      sg_diagram_no     TEXT,
      general_plan_no   TEXT,
      sr_no             TEXT,
      superseded_by     INTEGER[],
      source_kind       TEXT NOT NULL CHECK (source_kind IN (''project'', ''data_search'', ''manual'')),
      source_project    INTEGER REFERENCES %I.survey_projects(id) ON DELETE SET NULL,
      source_parcel     INTEGER,
      source_ref        TEXT,
      source_datum      TEXT,
      original_ring     JSONB,
      ring_names        TEXT[],
      geom              geometry(Polygon) NOT NULL,
      coord_precision_m NUMERIC(8, 3) NOT NULL DEFAULT 0.005,
      created_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      created_by        INTEGER
    )', p_schema_name, p_schema_name);

  EXECUTE format('CREATE INDEX IF NOT EXISTS idx_cadastral_base_geom ON %I.cadastral_base_parcels USING GIST (geom)', p_schema_name);
  EXECUTE format('CREATE INDEX IF NOT EXISTS idx_cadastral_base_status ON %I.cadastral_base_parcels (status)', p_schema_name);
  -- A project's parcel is snapshotted once; "Refresh" re-reads it in place.
  EXECUTE format('CREATE UNIQUE INDEX IF NOT EXISTS uq_cadastral_base_source_parcel ON %I.cadastral_base_parcels (source_parcel) WHERE source_kind = ''project'' AND source_parcel IS NOT NULL', p_schema_name);

  EXECUTE format('COMMENT ON TABLE %I.cadastral_base_parcels IS ''Existing parcels from which abutting properties are derived (docs/ABUTTING_BASE_LAYER_DESIGN.md)''', p_schema_name);
  EXECUTE format('COMMENT ON COLUMN %I.cadastral_base_parcels.designation IS ''Full name as printed, e.g. Stand 1345 Sebanga Park Township''', p_schema_name);
  EXECUTE format('COMMENT ON COLUMN %I.cadastral_base_parcels.coord_precision_m IS ''Honest precision of the source: 0.005 for a 2 dp list, larger for a scaled record''', p_schema_name);
  EXECUTE format('COMMENT ON COLUMN %I.cadastral_base_parcels.geom IS ''Native Lo, land_parcels axis order (southing first), no SRID constraint''', p_schema_name);
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION public.add_cadastral_base_to_schema(VARCHAR) IS
  'Creates a schema''s own cadastral_base_parcels table. Called by create_surveyor_schema() and by the 112 backfill. Do not drop.';

-- Backfill, driven off the schemas that exist.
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
    PERFORM public.add_cadastral_base_to_schema(v_schema_name);
    v_count := v_count + 1;
  END LOOP;
  RAISE NOTICE 'Migration 112: cadastral_base_parcels in % schema(s)', v_count;
END $$;

-- The generator: patch the LIVE definition, one PERFORM straight after the
-- adopted-beacons one. Refuses loudly if that anchor has moved.
DO $$
DECLARE
  v_def TEXT;
  v_new TEXT;
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO v_def
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'create_surveyor_schema';

  IF v_def IS NULL THEN
    RAISE EXCEPTION 'Migration 112: public.create_surveyor_schema() not found';
  END IF;

  IF position('add_cadastral_base_to_schema' IN v_def) > 0 THEN
    RAISE NOTICE 'Migration 112: create_surveyor_schema() already calls the helper';
    RETURN;
  END IF;

  v_new := regexp_replace(
    v_def,
    '(PERFORM public\.add_project_adopted_beacons_to_schema\(v_schema_name\);)',
    E'\\1\n\n  -- The local cadastral base (migration 112).\n  PERFORM public.add_cadastral_base_to_schema(v_schema_name);'
  );

  IF v_new = v_def THEN
    RAISE EXCEPTION 'Migration 112: could not find the adopted-beacons PERFORM in create_surveyor_schema(); add the PERFORM by hand';
  END IF;

  EXECUTE v_new;
END $$;
