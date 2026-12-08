# Abutting properties from a cadastral base layer

Status: steps 1-5 of the SurveyPro track built (8 Dec 2026); the rest is design. Written 8 Dec 2026 after the Scenic 1 examination (SR 236/2026 and SR 237/2026); revised the same day to take approved parcels from the Surveyor-General's platform (§2a).

## 1. The problem

A diagram, the General Plan and the working plan each have to name the land that abuts the figure. Today that
name comes from three unrelated sources, and the examiner's notes on Scenic 1 came from them disagreeing.

| Source | Where | What it knows |
|---|---|---|
| Typed side labels | `step_data['survey-plan'].sideAnnotations[parcelId]` (`SideAnnotation`: `role`, `label`, `end`, `offshoots`) | Whatever the surveyor typed, per side, per stand |
| Typed beacon notes | `step_data['survey-plan'].beaconAbutters` (`parseBeaconAbutters`, `spec.beaconAbutters`) | Properties at an off-ring beacon, typed as `DB: S Sebanga Park Township` |
| Geometry of the same project | `diagramPdf.js` neighbour loop (10 m buffer, `BUFFER_M`, now limited to parcels that touch, `touchesSubject`); `working-plan.js` `drawnAbuttersOf` (the rings a beacon is on, else the digits of its name and the roads it stands on) | Only the parcels in **this** project |

What this cost on Scenic 1:

- 973 belonged to SR 237, so SR 236's diagrams could not see it; "973" had to be typed on three stands.
- 1694 was named on 1345's diagram because it lay within 10 m, though 1344 lies between.
- The 1344/1694 line was drawn twice (once per neighbour) and printed solid.
- After 973 moved to its own project, SR 236 still held SLA, SLB, SLC; they had to be deleted by hand.
- The working plan named land at DB only because the surveyor typed it.

Each of these was fixed in place. None was fixed at the cause: there is no record of the **existing** cadastre
for the app to read abutters from.

## 2. Goals and non-goals

Goals

1. One record of existing parcels per surveyor (the **base layer**), read by every document.
2. Abutters **derived** from shared boundaries in that record, per side and per beacon.
3. The surveyor **confirms** what is derived; nothing unconfirmed prints.
4. Every base parcel says **where it came from** (S.R. number, SG diagram, data search) and **what state it is in**.
5. One module turns "subject + base" into abutters, used by the diagram (PDF and DXF), the General Plan and the
   working plan.

Non-goals (for now)

- A shared layer kept by SurveyPro itself (in `public`). Approved parcels shared across surveyors come from the
  Surveyor-General's platform instead (§2a): the office that approves a parcel is the one that publishes it.
- Editing the base geometry to fit a survey. Disagreements are reported, never snapped (§7).
- Replacing the typed labels. They stay, as the surveyor's override (§6).

## 2a. Source of truth: the Surveyor-General's platform

*Added 8 Dec 2026, at the surveyor's direction.* The shared layer belongs with the office that approves the
parcels, not in SurveyPro. The Surveyor-General's platform already exists (`C:\dsg\sg-platform\sg-control-api`):
an API over the datasets the Surveyor-General keeps, with one module per dataset, read access by key per
dataset, and every change written to `platform.audit_log`. Its first module is the national control network
(7,451 monuments); `platform.dataset` lists `cadastral-points` (beacons) and `cadastral-parcels`, both in schema
`sg_cadastre` and live since 8 Dec 2026 (SG-2; no records loaded yet). Its `clients/` folder
carries the Fastify proxy and client SurveyPro is meant to use; SurveyPro does not call it yet.

That answers the two objections to a shared layer:

- **Ownership.** The Surveyor-General is the custodian of approved surveys. A parcel is published by the office
  that approved it, not by whichever surveyor typed it in.
- **Accuracy.** What is published is the approved record (diagram or General Plan coordinates), with its
  diagram number. A surveyor's own digitising of a data search can be *offered* to the office (§4, path 4) but
  is published only after the office checks it.

### The two layers, and which wins

| Layer | Held by | Holds | Status values |
|---|---|---|---|
| **SG cadastre** | Surveyor-General platform, module `cadastral-parcels` (beside `cadastral-points`) | Approved parcels: designation, S.G. diagram / General Plan number, ring of beacon references, geometry in native Lo, superseded-by | `approved`, `superseded` |
| **Local base** (`cadastral_base_parcels`, §3) | The surveyor's own schema | The surveyor's work the office has not approved yet (lodged, in examination), and data-search parcels not yet in the SG cadastre | `lodged`, `approved`*, `superseded` |

\* a local row is `approved` only until the same parcel appears in the SG cadastre; from then the SG record is
used and the local row is kept for history.

Precedence when both hold a parcel: the SG record. The derivation module (§5) is given one merged list and is
told each parcel's source, so a printed abutter can always say where it came from.

### Proposed SG module: `cadastral-parcels`

Built in the SG platform, in its own repository and change, not in SurveyPro
(`github.com/cparadzayi/sg-control-api`). The platform serves each dataset under its own code, so the paths are
`/api/v1/cadastral-parcels/...` and `/api/v1/cadastral-points/...` (not `/cadastre/...` as first proposed), and a
key needs `cadastral-parcels:read` / `cadastral-points:read`. The read endpoints were built on 8 Dec 2026 (SG-2):

| Method and path | Purpose |
| --- | --- |
| `GET /cadastral-parcels/parcels?near_lo&near_y&near_x&radius` or `?bbox` | Approved parcels around a job (`status=superseded` or `all` for others), JSON or GeoJSON, each with its ring of beacons, coordinates as recorded on the parcel's own belt (`out_lo` adds another belt, as `/control` does). Also `q`, `township`, `stand`, `kind`, `document` |
| `GET /cadastral-parcels/parcels/{id}` | One parcel in full: designation, document numbers, ring of beacon references, precision, polygon |
| `GET /cadastral-parcels/parcels/{id}/history` | Changes through the API (supersession, corrections) |
| `GET /cadastral-parcels/parcels/lookup?diagram=552/2026` | Every parcel an S.G. diagram (or `general_plan=`) defines |
| `GET /cadastral-parcels/summary` | Counts by kind and status, and the dataset version |
| `GET /cadastral-points/beacons`, `/beacons/{id}`, `/beacons/{id}/history`, `/summary` | Beacons by name, document or location; a beacon with the parcels whose rings it is on |
| `POST /cadastral-parcels/submissions` (`cadastral-parcels:submit`) | *Not built (SG-4).* A surveyor offers a digitised data-search parcel for the office to check; nothing is published by this call. `submit` is a new access level beside `read` / `write` |

The client (`clients/sg-platform-client.js`) has `cadastralParcels.near / get / byDiagram / search` and
`cadastralPoints.near / get / search`.

Design points for that module:

- **Parcels reference beacons, beacons are `cadastral-points`.** Two parcels that share a boundary share beacon
  ids, so abutment between SG parcels is exact (shared beacon ids), with the tolerance test of §5.2 only for
  parcels without beacon references (older records digitised from a diagram).
- **Versioned reads.** Every response carries a dataset version (or per-parcel `updated_at`). SurveyPro keeps it
  (below), so a plan can say which state of the record it was drawn from.
- **Keys per firm, not per application, for cadastral data.** The control dataset uses one key per application;
  cadastral reads by a named practice are worth auditing (and may later carry the data-search fee), so the key
  should identify the firm and SurveyPro should pass the requesting surveyor in a header the platform logs.

### SurveyPro's side

- **Backend only.** The proxy from `clients/fastify-sg-proxy.mjs` is mounted in `app-backend` with
  `SG_API_URL` / `SG_API_KEY` from `.env` (never the browser), behind `app.authenticate` like every route.
- **A frozen copy per project.** When a plan is generated, the SG parcels it used are stored with the project
  (`project_base_snapshot`: parcel id, version, geometry, designation, retrieved_at). The plan is then
  reproducible, works when the platform is unreachable, and a later change at the office shows as "the record
  changed since this plan" (§6 staleness) instead of silently changing a lodged document.
- **Unreachable platform.** Derivation falls back to the snapshot and the local base, and the step says so. It
  never prints an abutter from a source it could not read.

## 3. Data model

A new per-surveyor table, so search_path isolation covers it like `land_parcels` (migration `112_cadastral_base.do.sql`;
the highest today is 111).

```sql
CREATE TABLE cadastral_base_parcels (
  id              SERIAL PRIMARY KEY,
  -- what it is called
  kind            TEXT NOT NULL CHECK (kind IN ('stand', 'remainder', 'road', 'state_land', 'servitude', 'other')),
  stand           TEXT,                 -- '1345', or NULL for a road / State Land
  township        TEXT,                 -- 'Sebanga Park Township'
  designation     TEXT NOT NULL,        -- full printed name: 'Stand 1345 Sebanga Park Township'
  road_name       TEXT,                 -- kind = 'road'
  road_width_m    NUMERIC,
  -- where it stands in the record
  status          TEXT NOT NULL CHECK (status IN ('approved', 'lodged', 'superseded')),
  sg_diagram_no   TEXT,                 -- '552/2026'
  general_plan_no TEXT,
  sr_no           TEXT,                 -- '236/2026'
  superseded_by   INTEGER[],            -- children, when subdivided or consolidated
  -- where it came from
  source_kind     TEXT NOT NULL CHECK (source_kind IN ('project', 'data_search', 'manual')),
  source_project  INTEGER REFERENCES survey_projects(id) ON DELETE SET NULL,
  source_parcel   INTEGER,              -- land_parcels.id it was taken from
  source_ref      TEXT,                 -- data search reference, diagram number read, file
  source_datum    TEXT,                 -- 'Lo29' or 'Cape' (converted on import, see §4)
  original_ring   JSONB,                -- the ring as received, before any conversion
  ring_names      TEXT[],               -- beacon names, in ring order, when known
  geom            geometry(Polygon),    -- native Lo, land_parcels axis order (southing first)
  coord_precision_m NUMERIC,            -- 0.005 for a 2 dp coordinate list; larger for a scaled record
  -- bookkeeping
  created_at      TIMESTAMP DEFAULT now(),
  updated_at      TIMESTAMP DEFAULT now(),
  created_by      INTEGER
);
CREATE INDEX cadastral_base_parcels_geom ON cadastral_base_parcels USING gist (geom);
```

Notes

- No SRID constraint on `geom`, for the reason `land_parcels` has none (several Lo zones). As built, `geom` keeps
  `land_parcels`' axis order (the first ordinate is the southing, X; `coordinate_points` is the other way round),
  and readers take the ordinate in the millions as the southing (`ringFromGeoJSON`, as `featureYX` does).
- `designation` is stored as printed. The short form a diagram letters ("1345" beside a stand of the same
  township, the full name otherwise) is derived (§5.4), not stored.
- `coord_precision_m` is the honest precision of the source. It drives the matching tolerance (§5.2).

## 4. Getting parcels into the base

Three paths, in the order they are worth building.

1. **From a project** ("Add to base"). A stand of a survey project is copied in with `source_kind = 'project'`,
   its S.R. number and diagram number from `survey_projects` / the parcel, status `lodged`, and `approved` once
   the surveyor records the approval. SR 236 and SR 237 then cover each other with no typing. The copy is a
   snapshot: re-importing the project does not move it (see staleness, §6).
2. **From a data search.** The surveyor enters an existing parcel's corners by beacon name and coordinate (CSV,
   as `AdoptedBeaconsImport` already takes adopted beacons), or picks a diagram's coordinate list. The ring is
   built from the names in order, the way Areas v2 builds a figure. Cape-datum figures go through Cape to Lo
   (`lite/cape-to-lo`), with the common trig points and the conversion recorded in `source_ref`, and the
   original kept in `original_ring`.
3. **Manual.** Road reserves and State Land that have no diagram: a ring drawn from existing beacons, a kind and
   a name.
4. **From the SG cadastre** (§2a). Not copied into the local base: read live through the platform, and frozen
   per project when a plan is made. A data-search parcel the surveyor digitised locally can be offered to the
   office (`POST /cadastral-parcels/submissions`); once the office publishes it, the SG record replaces the local row.

Lifecycle

- `lodged` -> `approved` when the office approves it (the surveyor enters the S.G. number).
- `approved` -> `superseded` when a later survey subdivides or consolidates it; `superseded_by` names the children.
- Nothing is deleted. A superseded parcel is never derived as an abutter (§5.3) but stays for history.

## 5. Deriving abutters

### 5.1 Inputs and outputs

One module, `app-shared/abutters.js` (pure, no database), so backend renderers and the frontend preview use the
same rule:

```js
deriveAbutters({
  subject: { ring: [{ name, y, x } | [y, x], ...], precisionM },   // the figure, lettered in ring order
  base:    [{ id, kind, status, designation, stand, township, roadName, widthM, ring, precisionM }],
  options: { includeLodged, townshipOfSubject, excludeIds },
}) => {
  sides: [                                      // one entry per subject side, lettered A, B, ... by ring index
    { side: 'AB', from: 'SLE', to: 'SLF', lengthM, pieces: [          // in order along the side
      { fromM: 0, toM: 53.4, baseId: 1709, label: '973', kind: 'stand', status: 'approved', end: 'both' },
    ], uncovered: [ { fromM, toM } ] },         // stretches no base parcel covers
  ],
  corners: [                                    // per subject beacon
    { corner: 'A', name: 'SLE', touching: [{ baseId, label, kind, bearing }] },  // ground bearing to its centroid
  ],
  findings: [ { code, ... } ],                  // see below
}
toSideAnnotations(derived) => { annotations: [SideAnnotation], several: [{ side, pieces }] }
```

Built (step 1, 8 Dec 2026): `app-shared/abutters.js` + `abutters.d.ts`, tests in
`app-backend/src/services/__tests__/abutters-shared.test.js` (fixture `fixtures/scenicAbutters.json`, the five
Scenic 1 stands of SR 236 and SR 237 from `land_parcels`). Finding codes: `encloses-subject` (the base parcel is the
subject's parent, e.g. its outside figure: set aside, not a neighbour), `within-subject` (its child: set aside),
`base-inside-subject` / `subject-inside-base` (the two overlap by more than the tolerance, with `depthM`),
`overlapping-base` (two base parcels claim one stretch of a side), `lodged-not-included`, `superseded-ignored`.
A side abutted by several parcels is returned under `several` by `toSideAnnotations`, never guessed.

### 5.2 Shared sides, not distance

A base parcel abuts a side where a stretch of its boundary runs **along** that side: collinear within a
tolerance and overlapping in extent. That gives, from one test:

- **who abuts**: 1694, 7,41 m away beyond 1344, never qualifies; neither does a parcel across a road;
- **which stretch**: `from`/`to` along the side, which sets today's `end` (`from`, `to`, `both`, `mid`) without
  the surveyor choosing it;
- **corner-only contact**: a parcel meeting the figure at one beacon is a `corners` entry, for the working
  plan's wedges, not a side abutter;
- **roads**: a road reserve in the base gives the road sides, their names and widths, the same way.

Tolerance: the larger of the subject's and the base parcel's `coord_precision_m`, plus the rounding slop the
split-line rule already uses (`ON_BOUNDARY_M` in `app-shared/figureSplit.js`). It is a matching tolerance for
deciding which record is meant, not a limit printed on any document, so it does not fall under the rule that
printed limits come from SI 727's text. Anything that is reported as a discrepancy (§7) is judged by SI 727.
As built: max(subject, parcel, 0,005 m) plus the 2 dp slop (0,007 m), so about 1,2 cm for lodged lists.

What the first run on real data changed (step 1):

- **The offset is measured over the shared stretch only.** 1694's south-western edge runs 180 m on past 1344's
  side AB; measured at its far end it drifted 3 cm off the line by angle alone and the side was missed.
- **A parent and its children are not neighbours.** Maglas's `OUTSIDE FIGURE 1686` holds every stand of the
  survey: without the rule, every stand reported it overlapping. A base parcel holding the whole subject, or lying
  wholly within it, is set aside (and reported as `encloses-subject` / `within-subject`).
- **`end` is decided per corner, not per side** (`toSideAnnotations`). A stub marks where a neighbour's boundary
  leaves the figure. Where two neighbours meet at a corner their common boundary leaves once, so the corner has
  one stub, on the earlier side's `to` end; where one neighbour carries on round a corner the boundary does not
  leave, so there is none; a road side carries no stub, so a stand beside it keeps its own. This is how the
  surveyor typed Scenic 1 (973: DE, EF, FG all `to`; 1345: AB `to`).

### 5.3 Which parcels may be named

- `approved`: named.
- `lodged`: named only when `includeLodged` is on for the subject's project (it was right for 973 beside SR 236,
  lodged together; it is not right in general).
- `superseded`: never named.
- A stretch no permitted parcel covers is returned in `uncovered`. The module never guesses a name for it.

### 5.4 The printed name

- A stand of the subject's township: the number alone ("1345").
- A stand of another township: the full designation.
- A remainder: "Rem. of ..." per its designation.
- A road: its name, with the width when known (as `role: 'road'` does now).
- State Land: "State Land".

These are the conventions the surveyor typed on Scenic 1; they become rules with tests instead of habits.

## 6. Confirmation and overrides

What is derived is a proposal. The Survey Plan step shows, per side, the derived abutter beside the current
one. The surveyor:

- **accepts** it: it is written into `sideAnnotations` as today (`role`, `label`, `end`), with
  `source: { baseId, derivedAt }`;
- **changes** it: the typed value is kept, with `source: 'manual'` and an optional reason;
- **fills** an `uncovered` stretch by hand.

The renderers keep reading `sideAnnotations` and `beaconAbutters`, so nothing prints that the surveyor has not
seen. Typed entries remain the override and win over anything derived.

**Staleness.** When a base parcel a confirmed side came from changes (edited, superseded, its project
re-imported), the side is flagged out of date on the next visit to the step, the way `diagramFreshness.ts` flags
diagrams after a re-import. It is never rewritten silently.

## 7. The base as a check

Comparing the survey with the base gives findings an examiner looks for:

- **overlap**: a new parcel and a base parcel share area beyond the tolerance (either record is wrong);
- **gap / sliver**: a new side runs beside a base boundary but off it beyond the tolerance;
- **beacon mismatch**: a beacon used by both, whose coordinates differ. This is reported against SI 727's own
  limits (Second Schedule para 7(5), `para75Limit`, as the Beacon Comparison does), never a limit the app makes up.

The base geometry is never moved to fit. SLE, REMA and 1345A were put on the line 97Z-DB on Scenic 1 by the
surveyor's decision, with the offsets measured first; the same applies here.

## 8. One module for every document

Today the abutter and offshoot rules are written four times: `diagramPdf.js` (the diagram, and through
`recordOps` its DXF), `adjoiningFeatures.js` (General Plan PDF), `adjoiningFeaturesDxf.js` and
`workingPlan/working-plan.js`. A fix such as "a boundary two neighbours share is drawn once" had to be made per
renderer. Steps:

1. `app-shared/abutters.js` derives (§5).
2. `contiguousMarks.js`, `continuedStubTip`, `roadOffshootSegments` and the shared-line de-duplication move beside it
   as the one geometry for stubs and offshoots.
3. Each renderer draws from the confirmed `sideAnnotations` plus the base outlines the module returns. The
   10 m buffer clip stays only as a drawing extent, not as the test of who abuts.
4. The working plan's `drawnAbuttersOf` reads `corners` from the module; the typed `beaconAbutters` become the
   override, as side labels are.

## 9. Build order

Each step is usable on its own. Two tracks run side by side: the SG platform (its own repository) and SurveyPro.

**SG platform track** (`C:\dsg\sg-platform\sg-control-api`)

- SG-1. Move the shared reference tables to `sg_core` (the platform README already calls for this before the
  cadastral dataset is added).
- SG-2. `cadastral-points` module (beacons), then `cadastral-parcels` (§2a), read endpoints first, with the
  platform's existing key, audit and test conventions.
- SG-3. Load approved records for a pilot area (Shurugwi / Sebanga Park) to test against Scenic 1.
- SG-4. Submissions (`cadastral-parcels:submit`) and the office's check-and-publish screen.

**SurveyPro track**

1. **`deriveAbutters` with tests**, source-agnostic (it takes a merged parcel list), on fixtures from Scenic 1
   (1345 must get 973 on AB, 1344 on EA, roads on BC/CD/DE, and no 1694), Brackenhurst and Maglas. No UI yet; a
   script prints derived vs. stored. Needs neither layer to exist. **Done 8 Dec 2026** (22 tests). Script:
   `cd app-backend && node scripts/compareAbutters.mjs --email <you> [projectId ...]` (read-only; the base is
   every `land_parcels` row in the surveyor's schema). On the surveyor's database, over every stored side of
   eight projects: 638 agree, 419 are a party-wall servitude typed over a side the base shares with a stand,
   1,154 are neighbours the base names that were not typed (mostly Maglas stands, which the diagram names from
   geometry today), 13 typed neighbours the base does not hold (1315, 1310, 86, 88, State Land, roads typed as
   contiguous: other surveys, which is what the SG layer is for), 3 differ only in `end` (stubs the surveyor
   left off: 1344's 7 m side, 973's D beside its road offshoot), and 5 conflict:
   - Brackenhurst 403/404/405: the remainder's stored designation is `REM`; the surveyor letters `Rem./`. The
     base record's designation needs to say what is printed (§5.4).
   - fcmag3 `OUTSIDE FIGURE MAG3` sides FG and HA: typed "Road", but the base finds the outside figure of
     `magsh2` along them. Either the two General Plans share a boundary there or a road reserve is missing from
     the base; to be checked with the surveyor.

   And one overlap: 1343's corner A lies 2,2 cm inside 1694 (beyond the 2 dp slop), so 1343's side AB does not
   read 1694 as abutting. Worth checking against the lodged coordinates.
2. **Local base table and "Add to base" from a project.** Migration, model, routes (`/cadastral-base`,
   authenticated, `authenticateWithSchema` + `requireSchema`), a list in Settings. Scenic SR 236 and SR 237 added
   to each other's base (both are lodged, so they belong in the local layer whatever the SG platform holds).
   Tests: isolation per schema, lifecycle transitions.
   **Done 8 Dec 2026.** Migration `112_cadastral_base.do.sql` (helper `add_cadastral_base_to_schema`, backfill of
   the three surveyor schemas that have tables, the live `create_surveyor_schema()` patched after the
   adopted-beacons PERFORM, as 106 does; `surveyor_finalize_test` is an empty schema and was skipped). Rules in
   `utils/cadastralBase.js`, routes in `routes/cadastralBase.js`:
   - `GET /cadastral-base` (`status`, `kind`, `project_id`), `GET /cadastral-base/:id`: rings as `[y, x]`.
   - `POST /cadastral-base/from-project` `{ project_id, parcel_ids? }` ("Add to base"): each stand a `lodged`
     snapshot with the project's S.R. number, its full printed designation ("Stand 1345 Sebanga Park Township",
     `placeCase` of the township) and its beacon names (from `metadata.residuals.edges`, matched by position).
     An outside figure is skipped (the area being subdivided, not a registered parcel); a `REM` becomes "Remainder
     of <the parent the project designation names>"; anything else is kept as `other` and listed for review. A
     parcel already in the base is skipped (unique on `source_parcel`), so adding twice changes nothing.
   - `POST /cadastral-base/:id/refresh`: re-reads a lodged snapshot after a re-import moved it.
   - `PATCH /cadastral-base/:id`: lodged -> approved needs the S.G. diagram or General Plan number; approved ->
     superseded, with `superseded_by` naming base parcels; nothing goes backwards; a superseded row is history
     (only `superseded_by` may change).
   - `DELETE /cadastral-base/:id`: a lodged parcel only (added by mistake); approved and superseded are records.

   Settings > Cadastral base (`CadastralBaseView.vue`, `services/cadastralBase.ts`) lists the base and adds a
   project's parcels. 26 tests (`cadastralBase`): every route behind all three guards and on `request.db`, the
   lifecycle, the delete rule, "Add to base". Checked on the real database through the real plugin and guards:
   SR 236's four stands and SR 237's 973 added (geometry `ST_Equals` its `land_parcels` row, beacon names in
   ring order), a second add skipped all four, and the demo surveyor's base stays empty.
   `scripts/compareAbutters.mjs --source base` derives from the table: on Scenic 1 the same neighbours as from
   `land_parcels`, no conflicts; six sides differ only in the printed name, because SR 236 and SR 237 are in
   different townships (see question 5).
2a. **SG client in the backend** (the platform's proxy and client, `SG_API_URL` / `SG_API_KEY`), the merged
   source with SG precedence, and the per-project snapshot. Control points (`/control`) can move to it at the
   same time; 6091/V was added to SurveyPro's local copy of the registry by hand on 8 Dec 2026 and would have come
   from the platform.
3. **Survey Plan step: derived beside current, accept / change.** Diagram unchanged except that the neighbour loop
   uses the module's outlines.
   **Done 8 Dec 2026.** The proposal is read on the Boundaries & Abutters screen (`ServitudesView.vue`, the one
   place sides are tagged), not the Survey Plan step, which only reads the tags.
   - `GET /cadastral-base/derive?project_id=&parcel_id=` (`services/cadastralBaseQueries.js` `deriveForParcel`):
     the project's other parcels, read live (an outside figure skipped), plus the base rows not taken from this
     project (a base snapshot of the project's own parcel is never used twice; the live parcel wins), lodged
     included. Each proposed side carries `source: { baseId, derivedAt }` (`parcel:<id>` or `base:<id>`). Nothing
     is saved by the route.
   - Panel "From the cadastral base" under the side buttons (`baseAbutterReview.ts`, pure, 8 tests): one row per
     side the base names or that was accepted from it. `agrees`; `new` (untagged: Accept, or Accept all new);
     `differs` (typed by hand: kept unless the surveyor presses Use base); `stale` (accepted earlier, the base now
     says something else: flagged, never rewritten); `gone`; `several` (more than one base parcel along it: tag
     by hand); `servitude` (a servitude record holds the side; Use base is not offered). Overlap findings are
     listed under it. An accepted side is written through the same path as a hand tag (a servitude it replaces
     is confirmed first); editing it by hand drops `source`, so it becomes typed.
   - Diagrams (PDF and, through `recordOps`, DXF): `/geopdf/vector` passes `baseParcels`
     (`baseNeighbourFeatures`: base rows not taken from a parcel in the request) and `generateDiagramPDF` adds
     them to its neighbour loop. Who abuts is still decided by touching the figure; the base supplies outlines.
     On 973 (SR 237) the outlines of 1344, 1345 and 1694 are now drawn as dashed boundaries; where one is drawn
     the offshoot stub it replaces is left off and the road band stops at it, as for a project neighbour.
   Tests: `cadastralBaseQueries` (5, Scenic fixture), `cadastralBase.routes` (+2), the 116 diagram and
   `geopdf-vector` route tests unchanged.
4. **Working plan corners from the base** (replaces most typed `beaconAbutters`).
   **Done 8 Dec 2026.** `abuttersAtBeacons` (`app-shared/abutters.js`): for each beacon of a sheet, the base
   parcels whose boundary passes within the matching tolerance of it, with the bearing toward each. What the
   sheet draws is set aside: the same parcel from another source, a parcel whose middle is inside a drawn ring
   (a General Plan's stands under its outside figure) and one that holds a drawn ring's middle (its parent).
   The working-plan routes stay stateless: before generating, `SurveyPlanMapView` posts the spec's beacons and
   drawn rings to `POST /cadastral-base/beacon-abutters` (all three guards; `baseAbutterRequest` in
   `workingPlanSpec.ts`) and puts the answer in `spec.baseAbutters`; a base that cannot be read leaves the sheet
   as before. The renderer (`baseAbuttersOf` in `working-plan.js`) uses it only at a beacon with no typed
   `beaconAbutters` entry (the typed names are the override), lettered where typed names are: beside a beacon
   off every drawn ring, and outside a station's wedges in an inset, each toward its parcel. Where it names a
   beacon, the stand number guessed from the beacon's name (1343C -> 1343) is not added. On the real data:
   SR 237's sheet names SR 236's stands at SLE, 1345A, REMA, 97Z, 96C and the 1343-1345 corners; SR 236's
   names 973 at SLE, 1345A, REMA and 97Z. Across the township line the names are full designations
   ("Stand 1345 Sebanga Park Township"), which is question 5. Tests: `abuttersAtBeacons` (4),
   `workingPlan.abutting` (+5), `cadastralBase.routes` (+2), `baseAbutterRequest` (1).
   **Revised 8 Dec 2026, at the surveyor's request (keep the working plan uncluttered).** The working plan names a
   base parcel by its identifier alone (`parcelIdentifier`: 1694 for Stand 1694 Sebanga Park Township, `Rem.`,
   `State Land`, a road's name), whatever its township; the route asks for it with `labels: 'identifier'`. No
   name is lettered twice: one the sheet already letters (a neighbour note from a side tag, a road, a stand) is
   not repeated from the base, and one the base gives at several beacons is lettered once, at the nearest
   (`distanceM`, beacon to the parcel's centroid) of the beacons that letter names at all (off every drawn ring);
   each beacon's list is also deduped. A beacon the surveyor typed names at keeps exactly those.
   **Neighbours the diagram's way (8 Dec 2026, at the surveyor's request).** The base's neighbours are not drawn as
   whole outlines (that was tried first, after the report that SR 236's stands had no dotted lines on SR 237's
   sheet, and taken out). They are shown as a diagram shows an abutting property: the name off the middle of the
   side it shares, and an offshoot stub where its boundary leaves the corner, the stub following the neighbour's
   ACTUAL boundary line rather than carrying the stand's own side on. `beacon-abutters` now also takes
   `subjects` (each drawn ring with its parcel id and named corners, in its side order; `sideSubjects` from
   `buildWorkingPlanSpec`) and returns `sides` (`baseSidesOfSheet`: `deriveAbutters` + `toSideAnnotations`
   per subject against the base parcels the sheet does not draw) and `offshoots` (`baseOffshootsAtBeacons`: at
   each corner of a drawn ring, a point up to 5 m along every base boundary leaving it that does not run along a
   drawn ring). `SurveyPlanMapView` rebuilds the spec with the base's tags on the sides the surveyor left
   untagged (`withBaseSides`; a tagged side is the surveyor's), so the names and stubs come out of the same
   `sideFeatures` path as typed tags, and passes the offshoots as `spec.baseOffshoots`. The renderer turns each
   stub to the base line nearest its default direction that heads out of the stand (same length; the default when
   the base has none). Three label rules came with it, measured on SR 237's sheet: a neighbour's name stands
   square off the middle of its side (it followed the line from the figure's centre, as the diagram's used to);
   the stubs are lines the beacon names keep off; a neighbour's name keeps a little daylight round it; and a
   beacon's name only takes a spot nearer that beacon than any other beacon of the figure, unless no such spot
   exists (1345A, 2 m from REMA, had been set beside REMA). "1344" and "REMA" still printed touching although the
   placer saw 4 mm between them: `textRect` allowed 0.63 x the text height a character, while the PDF prints
   Helvetica at height / 0.718 (the height is the cap height), 30-40% wider ("REMA" 2.9 heights, "1344" 3.1).
   The working plan now measures every label it places from the font's own widths (`workingPlan/textWidth.js`,
   Helvetica's AFM; CAD's Arial has the same widths), in `textRect`, the road-name box and the road name's start
   along its side; the golden test's audits measure the same way and judge a rotated label by its own slanted
   rectangle, not the axis-aligned box round it. On Brackenhurst the grid settled at 20 m (six crosses, was 25 m)
   and a few names moved, with no lettering overlapping; the reference was regenerated. On SR 237 all the names
   stand clear. The last moved one name on the
   Brackenhurst golden sheet (87A, now beside 87A rather than toward 87CR); the reference was regenerated. On
   SR 237: 1345 on DE (stubs at SLE toward 1345C and at 1345A toward 1344D), 1344 on EF (stub at REMA toward
   1344A), 1694 on FG (stub at 97Z toward 96C), 1343 beside 1343C. Tests: `abutters-shared` (identifier labels,
   `baseSidesOfSheet`, `baseOffshootsAtBeacons`, General Plan case), `workingPlan.abutting` (offshoot along the
   base line, an inward line refused, repeated names), `cadastralBase.routes` (`sides`, `offshoots`, subjects
   refused), `workingPlanSpec` (`withBaseSides`, `sideSubjects`, square-off name).
5. **Data-search import** (CSV by beacon name, Cape to Lo), roads and State Land by hand.
   **Done 8 Dec 2026.** `POST /cadastral-base` (all three guards) takes one parcel: `source_kind` `data_search` or
   `manual`, its kind and names, numbers, reference, and its corners in order. A corner is `{ name, y, x }` in Lo, or
   a name alone, looked up among the beacons the base already holds (`ring_names`) and, when `project_id` is
   given, that project's coordinate list; a name found at two places more than 2 cm apart is refused, naming both,
   never guessed. The ring is checked (three corners or more, none twice, no sides crossing, some area; stored
   westing first, southing in the millions read as such) and refused with 409 if the base already holds the same
   corners. The Lo zone (`lo_zone`, or the project's) sets the SRID (22260 + zone). Status: approved needs the
   S.G. diagram or General Plan number, except a road reserve or State Land, which has no diagram; without a number
   a data-search parcel is lodged. Rules in `utils/cadastralBase.js` (`checkRing`, `resolveRingNames`,
   `designationFor`, `createStatusError`, `sameRing`, `sridForZone`).
   - A Cape-datum search is converted in the browser with `lite/cape-to-lo`'s pipeline (`utils/baseParcelEntry.ts`
     `capeEntry`: the search's points in Cape measure, two or more common points with Lo co-ordinates, the
     corners by name). The points as received go to `original_ring`, the common points, scale and largest residual
     to `source_ref`, `Cape (unit) -> Lo<zone>` to `source_datum`, and the precision is the largest residual to
     the centimetre above (0,005 m for a 2 dp Lo list), so the matching tolerance follows the source (§5.2).
   - Settings > Cadastral base has an "Enter a parcel" panel (`CadastralBaseEntry.vue`).
   - A parcel typed in from a data search or by hand may now be removed whatever its status (it is the surveyor's
     copy of the record, and a typing mistake must be removable), unless another base row names it in
     `superseded_by`. A parcel taken from a project keeps the old rule (lodged only).
   Checked on the real database through the real plugin: a 20 m road entered along 1345's side BC from SLE and
   1345C (by name, from the base) and two typed corners; 1345's derivation then gave BC as that road; the same
   corners again were refused as a duplicate; the row was removed. Tests: `cadastralBase` (+12: the rules, the
   route), `baseParcelEntry` (8).
6. **Findings report** (§7) in the step and in `verify:print`.
7. **Retire the duplicated renderer logic** (§8).

## 10. Testing

- Pure-function tests for `deriveAbutters`: collinear overlap, corner-only contact, a parcel within 10 m that
  does not touch, a road between two stands, a superseded parent with its children, lodged on/off, an uncovered
  stretch, precision-driven tolerance (2 dp list vs. a scaled record).
- Renderer tests stay as they are (they read `sideAnnotations`); add one per renderer that a derived-and-accepted
  side prints the same as a typed one.
- A Scenic 1 regression: from the base alone, the four SR 236 diagrams and 973's derive the abutters the examiner
  accepted.

## 11. Open questions for the surveyor

0. SG platform: will the office publish **lodged** surveys (in examination) to the lodging firm, or only approved
   ones? If only approved, the local base (§3) stays permanently for a firm's own work in progress.
0a. SG platform: who captures the approved records the office already holds on paper (the office, or surveyors
   through submissions that the office checks)? This decides how fast the SG cadastre covers an area.
1. Should a lodged parcel be offered as an abutter by default, or only when the two surveys are lodged together?
2. When an approved survey supersedes a parent, should the app propose marking the parent `superseded`
   automatically, or always ask?
3. Is a firm-wide base (several surveyors in one firm) needed soon? It would sit between per-surveyor and
   national, and would need the `supervisor_id` hierarchy that is a data gap today.
4. For data searches on the Cape datum, is one conversion per search (its common trigs) enough, or does each
   record need its own?
5. Scenic 1's stands are in two townships (Sebanga Park, Shurugwi), and the diagrams letter the neighbour across
   the township line by its number alone ("973" on 1345, "1345" on 973), as the examiner accepted. §5.4 says a
   stand of another township is lettered by its full designation ("Stand 973 Shurugwi Township"). Which is right:
   number alone when the neighbour is in the adjoining township, or always the full designation across a township
   line?
