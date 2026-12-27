# From a data search to the cadastral base

A data search (copies of S.G. diagrams, General Plans and working plans with their co-ordinate lists) becomes
parcels in the cadastral base in one pass, on **Settings > Cadastral base > Add a data search**. The old figures are
transformed onto the survey that found the search's beacons, so the base holds them in that survey's Lo system.

## The steps

1. **The survey.** Choose the project whose field data found the search's beacons (its co-ordinate list and adopted
   beacons are read live), or a field-book CSV (`name, Y, X, status, ...`). The Lo zone is taken from the project.
2. **The search.** The file as received (PDF or scan), a reference, and the plan's S.G. diagram, General Plan or
   S.R. number. With a diagram or General Plan number the parcels are **approved** (named as abutting properties);
   without one they are **lodged**. The class (A, B, C) sets the para 7(5) limit.
3. **Its co-ordinate list, as transcribed.** A CSV or pasted text, `name, Y, X`, in the search's own unit (Cape feet,
   Cape roods, English feet, metres) and frame (Lo-signed, or as drawn). The co-ordinates are typed from the copy,
   not read off the scan by machine: a misread digit would go unnoticed into a register that names neighbours on
   legal plans. The copy stays beside the transcription as the evidence.
4. **The search on the survey** (automatic). The beacons the two share are found by name; only beacons the survey
   **found** are used (a beacon placed in this survey is no evidence of where the old one stood). Their distances
   are compared by SI 727 Second Schedule para 7(5), as the Beacon Comparison does, and a beacon that does not agree
   is set aside. The search is then fitted onto the survey through the beacons kept (swing, scale, shift), and the
   misfit at each is shown. Lines over para 7(5) that the lines alone cannot attribute to one end are listed for
   the surveyor's judgement.
5. **Its parcels.** One per line: the designation as the search prints it, a colon, its corners in order
   (`Subdivision E of Lot 4 of The Umsungwe Block: A7 A21 A22 A5 A4`; a line starting `Road` is a road reserve,
   `Remainder` a remainder). Each is previewed with its sides in the search's unit beside the transformed ones and
   its area against the search's, to be checked against the plan.
6. **Add to the base.** The search and its co-ordinate list are filed in the project's `input/searches` folder (the
   Lodgement checklist's "Searches" row reads it there; a file already there is kept), and each parcel is added
   with the search's original figures (`original_ring`), the fit (`source_ref`) and a precision of its largest
   misfit. What was added leaves the list; what failed stays to be corrected.

## Which co-ordinates a shared beacon takes

A beacon the search shares with the survey is a corner on the ground, so the parcel takes the survey's co-ordinates
there, not the fitted figure. A neighbour whose corner sat a fit's misfit off it would not be seen to share the
survey's sides (S.R. 3411's figures are 0.25 m off at A3 and A4). The exception is a beacon the project's own
Beacon Comparison sets aside (A9): that mark does not stand where the earlier surveys put it, so the search's
figure stands. A beacon only the search's own fit sets aside, but which the survey accepted, takes the survey's
figures (A4 for S.R. 3411). Without a saved comparison, the beacons the fit used and those placed again take the
survey's figures.

Base parcels holding 90% or more of a stand's area are its parent (S.R. 3411's Subdivision C, round the 2026
lots), and are never named as its neighbours, on the derivation, the working plan or the diagram.

## Where it lives

- Rules: `app-frontend/src/utils/dataSearch.ts` (`transformSearch`, `parseParcelLines`, `searchParcel`,
  `searchParcelBody`), on `capeToLo.ts` and `app-shared/coordinateComparison67.js`.
- Screen: `app-frontend/src/views/modules/settings/DataSearchImport.vue`, on the Cadastral base page.
- Tests: `utils/__tests__/dataSearch.test.ts` and `views/modules/settings/__tests__/DataSearchImport.test.ts`, on
  the Harben Park search (`fixtures/harbenParkSearch.ts`): A3 is placed in the survey and not used, A9 is set aside
  by para 7(5), the fit through A1, A4, A5, A10 and A11 has a largest misfit of 0.06 m, and Subdivisions F-H come
  to 2.0230 ha (5 acres).
- The single-parcel entry (`CadastralBaseEntry.vue`) remains for one diagram or a road by hand.
