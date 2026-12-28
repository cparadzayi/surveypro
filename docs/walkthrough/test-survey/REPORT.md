# First-use walkthrough: test surveyor report

28 December 2026. One run of the cadastral workflow by a fresh surveyor account, start to Complete Survey Record. Timed log: `log.md` beside this file.

## Setup

- **Account:** test.surveyor@example.com ("Test Surveyor", licence T-001, firm "Testvale Land Surveyors").
  - Made the way an office would make it: an administrator used Settings > Surveyors > Add Surveyor, then the new surveyor used the set-password link.
  - Schema `surveyor_surveyor_test_surveyor`, project 1.
  - Signed in on `http://127.0.0.1:5173`, so the admin's own sign-in on `localhost` was not touched.
- **Screen:** a 1366 x 768 laptop screen.
- **Survey:** fictional "Lot 7 of Testvale", Gwelo, Lo 29.
  - The parent, P1-P4 (200 m x 120 m), is split into Lot 1, Lot 2 and the Remainder.
  - Tied to two registry trigs (689/S DESVAGES, 695/S MISSIONFIELD) from working station WS1.
  - A data search, 2-3 cm off, was used for the beacon comparison.
  - No personal details. Input files are in this folder.
- **How it was driven:** in the app's browser, the way a surveyor would, with no code changes during the run.
  - The one stand-in: the parcel name is asked for in a native browser `prompt()`, which this test browser cannot answer, so the typed reply was supplied.

## Verdict

**The workflow can be finished by a surveyor alone. The record it makes still needs correcting before lodging. A new user will get lost twice without help.**

- About 40 minutes from sign-in to a 16-page Complete Survey Record.
- Twice the surveyor would have needed help:
  - the automated run after Import CSV;
  - finding the survey on the digitising map.
- The figures are sound:
  - co-ordinates, sides, directions, areas;
  - the para 7(5) comparison;
  - connecting data;
  - beacons on line;
  - Lo 29 on every page.
- The wording and statuses are not. Faults an examiner would query reached the printed record, and `verify:print` passed it anyway.

## What would stop or mislead a surveyor (fix first)

1. **The land is named twice.**
   - Project Setup forces a Township, so "Testvale" was entered, and the parent is composed as "Testvale of Lot 7 of Testvale".
   - It then prints everywhere: cover letter, field book, Co-ordinate List, report, DSG Certificate and working plan ("LOTS 1-2 OF TESTVALE OF LOT 7 OF TESTVALE"), Lot 2's diagram ("Remainder of Testvale of Lot 7 of Testvale") and the record's file name.
   - Only Lot 1's diagram is right ("Lot 1 of Lot 7 of Testvale").
   - A farm subdivision has no township, so the field should be optional.
2. **A survey tied to two trigs cannot save its control.**
   - Control Point Selection refuses fewer than 3 points. SI 727 has no such rule.
   - Only "Skip" works, so the field book then prints "No site calibration and no control points were recorded".
   - The same record's report says the survey is based on DESVAGES and MISSIONFIELD.
3. **Import CSV runs an automated workflow by itself.**
   - It makes the Calculations and a Co-ordinate List, starts downloads, and jumps to Parcel Digitization, passing four steps.
   - That auto Co-ordinate List is headed **Lo 31°** on a Lo 29 project: the auto path falls back to `?? 31`.
   - The Coordinate List step later made a correct Lo 29 copy, so both are now in `output/coordinate-list`.
4. **Trig beacons are printed as placed ("P").**
   - Status P appears in the field book and the Co-ordinate List, because the CSV left their status blank.
   - WS1's F/P cell shows "W", cut off.
5. **The working plan letters neighbours on the wrong sides.**
   - "Lot 2" is outside the Remainder's west (parent) side, and "Lot 1" outside Lot 1's east side.
   - The doubled remainder name runs across the dashed boundary and off the paper.
6. **The cover letter lists documents that are not there.**
   - It lists the Checklist, Permit/layout, Beacon receipt and Searches as enclosed, after the app itself warned they were missing.
   - It says "1 diagram, 3 copies" when two diagrams are enclosed.

## What slows a surveyor down

- **The step strip does not record progress.**
  - Import CSV, Control, Found Beacons, Parcel Digitization, Boundaries, Survey Plan, Report and DSG all still read "not started" after their work was done and saved.
  - "Save & continue" buttons jump past steps (Found Beacons to Parcel Digitization; Boundaries to Report on Survey).
- **The digitising map is hard to use at laptop size.**
  - The map runs below the screen.
  - The mouse wheel scrolls the page, not the map.
  - A pan can lose the survey.
  - The command ribbon opens and closes over the map, so clicks miss.
  - "Fit View" is in a tab that closes before it can be clicked.
  - Map labels show a broken symbol ("�� Draft").
- **The parcel name is asked for in a bare browser prompt**, with no list and no check.
- **Things typed once must be typed again.**
  - The Report on Survey's District and trig names were blank, though Project Setup and the Control step had them.
  - Control selection pre-ticked 12 trigs within 20 km, which had to be cleared.
- **Suggested defaults point the wrong way:**
  - General Plans was pre-ticked for a 3-lot farm subdivision;
  - parcels were stored as "urban";
  - Project Setup placeholders carry a real assistant's name and real instrument serials.
- **Some output is not saved to the job folder.**
  - The Field Book and the Area PDF went only to the browser's downloads (one under a random name).
  - Nothing on screen says where they went.
- **Project Setup:**
  - an "under development" placeholder box shows under the form;
  - the working directory shows `C:/Users/User/...` while files go to the real Documents folder;
  - "Use Recommended Path" must be clicked though it already shows as chosen.
- **Admin:** the set-password link carries the admin's own address (`localhost:5173`), which is wrong for anyone on another machine.

## What worked well

- **Found Beacons:**
  - survey co-ordinates are taken from the Co-ordinate List;
  - 6 of 6 lines are within para 7(5) and all 4 beacons are accepted;
  - the record's Annexure explains the method plainly.
- **Boundaries & Abutters:**
  - the cadastral base proposed "Lot 2" on the shared sides, and one click accepted it;
  - the road form (label, width, leads to, offshoots) is clear.
- **Diagrams:** made in about 10 s with PDF, DXF and GPKG, and correct in content (Lot 1 rendered and checked by eye).
- **Working plan:** made in about 10 s at 1:2500 A4, with grid crosses and Inset 1 of both trigs at 1:75 000.
- **Complete Survey Record:**
  - it names the four missing papers and asks before going on;
  - 16 pages in about 20 s;
  - it says where the file was saved.
- **The record's figures check:**
  - Lo 29 on every page;
  - areas 9 600 and 8 400 m² agree between the Area & Consistency pages and the diagrams;
  - connecting data Lot 2 B1 -> P2 and B2 -> P3 (s.44);
  - beacons A1, A2, B1 and B2 are 1-4 mm off line against 72-80 mm limits.
- **DSG Certificate:** correct form, and unsigned, as it must be.

## Technical findings

| Finding | Where it shows | Likely cause |
|---|---|---|
| Auto Co-ordinate List headed Lo 31 | `output/coordinate-list/..._CoordinateList_2026-12-28.pdf` | `coordinate-list.ts`: `surveyorInfo.centralMeridian ?? 31` on the automated path; the project stores 29 |
| Parent named twice | every document | Township required in Project Setup, then composed as "<township> of <parent>" |
| Control refused with 2 points | Control Point Selection | a "minimum 3" rule in the step, not from SI 727 |
| Strip shows "not started" | 8 of 14 steps | step completion is not written when those steps save |
| Trigs printed "P" | field book, Co-ordinate List | blank status defaults to P; trigs should be found/official |
| Neighbour names outside the figure | working plan | shared-side names placed "outward" when both parcels are on the sheet |
| Cover letter enclosures | record p1 | the list is fixed, not taken from what the record holds |
| `prompt()` for the parcel name | Parcel Digitization | native dialog; blocked in embedded browsers and bad on touch screens |
| `verify:print` passes this record | developer command | it checks figures, not wording, statuses or enclosures; a surveyor cannot run it |

Stored `land_parcels.area_m2` is null for every parcel. It is null on the developer's own projects too (Masunungure), so that is how the app works now, not a fault of this run.

## How the development history helped aim the test

The checks were chosen from the faults fixed while building the app. Each one was looked for on purpose:

- **Lo zone on every page.** It found the Lo 31 auto list.
- **Doubled or wrong designations.** The lot/stand naming and title work led straight to the "Testvale of Lot 7 of Testvale" composition.
- **Stale copies and survey-type sources.** These showed up as the Report on Survey's blank District and trigs.
- **Template beacon names and statuses.** These led to the trigs printed "P" and the cut-off "W".
- **Connections and s.44, beacons on line, para 7(5) only.** Checked and right.
- **Neighbour lettering on working plans.** Recently fixed on Masunungure, it still misplaces names when every parcel is drawn.
- **Saved-file locations and `verify:print`.** These showed which outputs miss the job folder, and that the print check misses wording faults.

A tester without that history would likely have accepted the record. Its figures are right, and the faults are in the words around them.

## Files and accounts made by this test

- Account `test.surveyor@example.com`, profile and schema `surveyor_surveyor_test_surveyor`, project 1 "Testvale Lot 7 subdivision".
- Output: `C:\Users\Dr Paradzayi\Documents\SurveyPro\Surveyors\Test_Surveyor\Testvale_Lot_7_subdivision_Gwelo\output\`.
- Downloads in `Downloads\`:
  - `Coordinate_List_Pages_100-100_2026-12-28.pdf`
  - `Calculations_Part1_Pages_101-101_2026-12-28.pdf`
  - `08c3d786-...pdf` (the Area PDF)
- This folder: input CSVs, `log.md`, `test-account.local.md` (credentials; keep out of git), `REPORT.md`.

## Fixed (28 Dec 2026)

All six faults above were fixed in the app, and the project was taken through the steps again (re-import, two trigs as control, Boundaries & Abutters, DSG Certificate, working plan, Complete Survey Record). `verify:print` passes on the new record. The re-run turned up three more faults, also fixed:

- The working plan title named the parent twice ("LOTS 1-2 OF LOT 7 / OF LOT 7 OF TESTVALE").
- The cadastral base proposed "Stand Lot 1" as Lot 2's neighbour.
- 689/S and 695/S, which are both selected control and in the field file, were listed twice in the Co-ordinate List.

Two saved copies from before the fixes still held the old doubled name: the DSG Certificate's "Survey of" line and Lot 2's tag for the remainder. Each was saved again from its own step. The Complete Survey Record's stale-copy check compares only a DSG Certificate's stand numbers, so it did not catch the first.
