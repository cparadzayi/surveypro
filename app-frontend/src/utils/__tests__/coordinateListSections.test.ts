// @vitest-environment happy-dom
//
// Which section of the Co-ordinate List a point falls under.
//
// The Surveyor-General's form groups the list under headings -- Working
// Stations, Found Beacons -- and the grouping here was reading free text
// rather than the Status column the surveyor actually fills in:
//
//   isWorkingStation() tested `desc.includes('ws')`, which is true of any
//   description with those two letters next to each other, and it never looked
//   for the status code WS at all.
//
// So a station coded WS was sorted by whatever its description happened to say.
// "10mm iron peg (Station)" matched `desc.includes('iron peg')` and was filed
// under PLACED BEACONS; "GNSS base" matched no rule at all and was dropped from
// the list entirely, because a point matching no category is excluded.
//
// The status is what the surveyor states deliberately. It decides the section.
//
// One heading is reserved: ADOPTED BEACONS. It used to be the heading for
// provenance F, on the reading that a found beacon's coordinates are thereby
// "found & adopted" -- which made the heading say something the status column
// did not, and left "adopted" meaning both "found" and something it should
// not. F is now simply FOUND BEACONS, and "adopted" is reserved for a beacon
// whose coordinates were carried from a previous approved survey and cited by
// that survey's record number. That section is keyed on `srNumber`, supplied
// by the adopted-beacons input routine (see adoptedBeaconsCsv.ts) -- never on
// the Status column, whose verbatim value ("F" in the usual case) would file
// the row under FOUND BEACONS and lose the S.R. citation. See the note on
// SECTION_HEADINGS in coordinate-list.ts.

import { describe, it, expect } from 'vitest';
import { setActivePinia, createPinia } from 'pinia';
import { CoordinateListGenerator, fpAndFieldBookCells } from '../coordinate-list';

/** Enough SurveyorInfo for a generateCoordinateListPDF call in these tests. */
const testSurveyorInfo = {
  name: 'Test Surveyor',
  licenseNumber: 'LS001',
  firm: 'Test Firm',
  address: '123 Test Street',
  surveyDate: 'October 2025',
  projectTitle: 'Test Survey Project',
  district: 'Test District',
} as any;

/** The section each point was filed under, by point id. */
function sectionsOf(points: Array<Record<string, unknown>>): Record<string, string> {
  const grouped = (new CoordinateListGenerator() as any).groupPointsByType(points);
  const out: Record<string, string> = {};
  for (const [section, list] of Object.entries(grouped as Record<string, any[]>)) {
    for (const p of list) out[p.pointId] = section;
  }
  return out;
}

const point = (pointId: string, status: string, description: string) => ({
  pointId, status, description, y: -85700, x: 2144000,
  fieldBookPage: '', calculationsPage: 0,
});

describe('the Co-ordinate List sections', () => {
  it('files a working station by its status, whatever the description says', () => {
    const at = sectionsOf([
      point('ST1', 'WS', '10mm iron peg (Station)'),
      point('BASE', 'WS', 'GNSS base'),
      point('ST7', 'WSU', 'unmarked station'),
    ]);

    expect(at.ST1).toBe('working');
    expect(at.BASE).toBe('working');
    expect(at.ST7).toBe('working');
  });

  it('files a compound status by its kind half', () => {
    const at = sectionsOf([
      point('ST1', 'WS/P', '10mm iron peg (Station)'),
      point('ST7', 'WS/F', '12mm iron peg in concrete'),
    ]);

    expect(at.ST1).toBe('working');
    expect(at.ST7).toBe('working');
  });

  it('never loses a point to having no category', () => {
    // Anything the rules cannot place still has to appear somewhere: a beacon
    // missing from a lodged co-ordinate list is the worst outcome available.
    const at = sectionsOf([
      point('BASE', 'WS', 'GNSS base'),
      point('ODD', 'QQ', 'nothing anybody wrote a rule for'),
    ]);

    expect(at.BASE).toBeDefined();
    expect(at.ODD).toBeDefined();
  });

  it('does not mistake two letters in a description for a station', () => {
    const at = sectionsOf([point('B12', 'P', 'brass screws in concrete')]);

    expect(at.B12).toBe('placed');
  });

  it('separates found from found-not-adopted', () => {
    const at = sectionsOf([
      point('86B', 'F', '12mm iron peg in concrete'),
      point('87C', 'FN', '12mm iron peg in concrete'),
    ]);

    expect(at['86B']).toBe('found');
    expect(at['87C']).toBe('foundNotAdopted');
  });

  it('keeps trig, calculated and placed where they were', () => {
    const at = sectionsOf([
      point('THORNHILL', 'TRIG', 'THORNHILL'),
      point('87DNew', 'C', 'Not Beaconed'),
      point('SD1', 'P', '12mm iron peg in concrete'),
    ]);

    expect(at.THORNHILL).toBe('trig');
    expect(at['87DNew']).toBe('calculated');
    expect(at.SD1).toBe('placed');
  });

  it('files a "-"-provenance point as calculated, not placed', () => {
    // "-" means the point was defined by a figure split, not surveyed --
    // neither found nor placed. Decision 6 of the multi-sheet spec requires
    // the Co-ordinate List to show that; filing it under PLACED BEACONS (the
    // catch-all's previous behaviour) is precisely the outcome it forbids.
    const at = sectionsOf([point('X1', '-', '')]);

    expect(at.X1).toBe('calculated');
  });

  it('still lets a kind take precedence over a "-" provenance, same as any other', () => {
    const at = sectionsOf([point('X2', 'WS/-', '')]);

    expect(at.X2).toBe('working');
  });
});

describe('sectionsFor -- every populated group actually renders', () => {
  // A page count built from the grouping and a section list built by hand can
  // drift apart: CALCULATED POINTS once existed in one and not the other, so
  // the page total ran ahead of what actually printed. This asserts the
  // invariant structurally, for whatever the grouping produces, rather than
  // naming one example group -- so a future group is caught here too, not
  // just for "-".
  it('gives every non-empty group from groupPointsByType a rendered section', () => {
    const generator: any = new CoordinateListGenerator();
    const points = [
      point('THORNHILL', 'TRIG', 'THORNHILL'),
      point('BASE', 'WS', 'GNSS base'),
      point('86B', 'F', '12mm iron peg in concrete'),
      point('87C', 'FN', '12mm iron peg in concrete'),
      point('87DNew', 'C', 'Not Beaconed'),
      point('SD1', 'P', '12mm iron peg in concrete'),
      point('X1', '-', ''),
    ];

    const grouped = generator.groupPointsByType(points);
    const sections = generator.sectionsFor(grouped);

    for (const [key, list] of Object.entries(grouped as Record<string, unknown[]>)) {
      if (list.length === 0) continue;
      const rendered = sections.find((s: { points: unknown[] }) => s.points === list);
      expect(rendered, `group "${key}" has points but no rendered section`).toBeDefined();
    }

    // And the reverse: nothing rendered is a section sectionsFor invented --
    // every section's point list is one of the grouping's own arrays.
    const groupedLists = Object.values(grouped as Record<string, unknown[]>);
    for (const section of sections) {
      expect(groupedLists).toContain(section.points);
    }
  });
});

describe('the headings the sections actually print', () => {
  const headingsFor = (points: Array<Record<string, unknown>>): string[] => {
    const generator: any = new CoordinateListGenerator();
    return generator.sectionsFor(generator.groupPointsByType(points)).map(
      (s: { name: string }) => s.name,
    );
  };

  it('prints a found beacon under FOUND BEACONS, not ADOPTED BEACONS', () => {
    // The regression this guards. Provenance F was printed under the heading
    // ADOPTED BEACONS, so the document called a beacon "adopted" while its own
    // status column said only "F". A beacon found in the ground and adopted
    // from an earlier survey are different facts, and the list has to be able
    // to say which it means.
    expect(headingsFor([point('86B', 'F', '12mm iron peg in concrete')]))
      .toEqual(['FOUND BEACONS']);
  });

  it('holds ADOPTED BEACONS back from the Status column alone', () => {
    // ADOPTED BEACONS is reserved for a beacon whose coordinates come from a
    // previous approved survey, cited by that survey's record number. The
    // section is keyed on `srNumber`, not on status: an ADOPTED BEACONS row
    // with no S.R. number cites nothing at all, which is worse than not
    // printing it -- and the usual adopted status is a plain "F", which would
    // otherwise drag any found beacon into the section.
    const headings = headingsFor([
      point('86B', 'F', '12mm iron peg in concrete'),
      point('87C', 'FN', '12mm iron peg in concrete'),
      point('SD1', 'P', '12mm iron peg in concrete'),
      point('X1', '-', ''),
    ]);

    expect(headings).not.toContain('ADOPTED BEACONS');
  });

  it('files an S.R.-cited beacon under adopted, whatever its status says', () => {
    // The adopted-beacons import keeps the file's status verbatim ("F" for
    // the usual case). Reading it as a section would file the row under FOUND
    // BEACONS and lose the S.R. citation; srNumber is what says adopted.
    const at = sectionsOf([
      { ...point('P2', 'F', '50mm Iron Pipe in Concrete'), srNumber: '112/2021' },
      { ...point('ZA', 'F', '50mm Iron Pipe in Concrete'), srNumber: '112/2021' },
      point('86B', 'F', '12mm iron peg in concrete'),
    ]);

    expect(at.P2).toBe('adopted');
    expect(at.ZA).toBe('adopted');
    expect(at['86B']).toBe('found');
  });

  it('prints ADOPTED BEACONS right after TRIG', () => {
    // Adopted beacons come from earlier work, so the section sits where that
    // work's control would: immediately after the trig beacons.
    const headings = headingsFor([
      point('THORNHILL', 'TRIG', 'THORNHILL'),
      { ...point('P2', 'F', '50mm Iron Pipe in Concrete'), srNumber: '112/2021' },
      point('SD1', 'P', '12mm iron peg in concrete'),
    ]);

    expect(headings).toEqual([
      'TRIG BEACONS',
      'ADOPTED BEACONS',
      'PLACED BEACONS',
    ]);
  });

  it('heads the section ADOPTED BEACONS/STATIONS when a working station is adopted too (SR 237: SCENIC)', () => {
    const adopted = (name: string, status: string, desc: string) => ({ ...point(name, status, desc), srNumber: '236/2026' });
    expect(headingsFor([
      adopted('97Z', 'F', '12mm iron peg in concrete'),
      adopted('SCENIC', 'P/WS', '12mm iron peg'),
      point('SLA', 'P', '12mm iron peg in concrete'),
    ])).toEqual(['ADOPTED BEACONS/STATIONS', 'PLACED BEACONS']);
    // a station named so in its description only
    expect(headingsFor([adopted('ST9', 'P', 'Working station, iron peg')])).toEqual(['ADOPTED BEACONS/STATIONS']);
    // the survey's OWN working station does not change the adopted heading
    expect(headingsFor([
      adopted('97Z', 'F', '12mm iron peg in concrete'),
      point('WS1', 'P/WS', '12mm iron peg'),
    ])).toEqual(['ADOPTED BEACONS', 'WORKING STATIONS']);
  });

  it('prints FOUND BEACONS before FOUND, NOT ADOPTED', () => {
    // Both are found; the order has to be the heading order, not the order the
    // rules happen to be tested in.
    expect(headingsFor([
      point('87C', 'FN', '12mm iron peg in concrete'),
      point('86B', 'F', '12mm iron peg in concrete'),
    ])).toEqual(['FOUND BEACONS', 'FOUND, NOT ADOPTED']);
  });
});

describe('the adopted beacons handed to the generator', () => {
  // The 6th parameter of generateCoordinateListPDF is the only way adopted
  // beacons reach the document: they are not in adjustedCoordinates (they are
  // not in this survey's calculations at all) and no status code can produce
  // the section, so a caller that forgets to fetch and pass them leaves the
  // whole ADOPTED BEACONS section out of the printed list. This drives the
  // real entry point -- not just groupPointsByType -- with the rows exactly as
  // the API returns them (snake_case keys, coordinates as strings).
  const sectionsRenderedFor = async (adoptedBeacons: Array<Record<string, unknown>>) => {
    setActivePinia(createPinia());
    const generator: any = new CoordinateListGenerator();
    const rendered: string[] = [];
    const sectionsFor = generator.sectionsFor.bind(generator);
    generator.sectionsFor = (grouped: any) => {
      const sections = sectionsFor(grouped);
      rendered.push(...sections.map((s: { name: string }) => s.name));
      return sections;
    };

    await generator.generateCoordinateListPDF(
      [
        { ...point('THORNHILL', 'TRIG', 'THORNHILL') },
        { ...point('86B', 'F', '12mm iron peg in concrete') },
        { ...point('SD1', 'P', '12mm iron peg in concrete') },
      ],
      testSurveyorInfo,
      undefined,
      undefined,
      undefined,
      adoptedBeacons,
    );
    return rendered;
  };

  const apiRow = {
    id: 1, project_id: 6, sr_number: '112/2021', point_name: 'P2',
    y: '97538.004', x: '2247107.872', status: 'F',
    description: '50mm Iron Pipe in Concrete', survey_date: 'February-21',
    point_order: 0,
  };

  it('renders the ADOPTED BEACONS section for rows from the API', async () => {
    expect(await sectionsRenderedFor([apiRow])).toContain('ADOPTED BEACONS');
  });

  it('prints adopted beacons above the found beacons', async () => {
    // The order the surveyor sees: trig, then the beacons carried from the
    // earlier survey, then this survey's own found and placed marks.
    const rendered = await sectionsRenderedFor([apiRow]);
    expect(rendered.indexOf('ADOPTED BEACONS'))
      .toBeGreaterThan(-1);
    expect(rendered.indexOf('ADOPTED BEACONS'))
      .toBeLessThan(rendered.indexOf('FOUND BEACONS'));
  });

  it('prints no adopted section when the project has none', async () => {
    expect(await sectionsRenderedFor([])).not.toContain('ADOPTED BEACONS');
  });
});

describe('a point the cut created', () => {
  it('is filed under calculated points, not placed', () => {
    const at = sectionsOf([
      { pointId: 'C1', status: '-', description: '', y: -85700, x: 2144000,
        fieldBookPage: '', calculationsPage: 101 },
    ]);
    expect(at.C1).toBe('calculated');
  });

  it('carries "-" into both the F/P and F. B cells', () => {
    // fpAndFieldBookCells decides this from the parsed provenance. A created
    // point was never visited, so neither cell has anything real to say.
    expect(fpAndFieldBookCells({
      pointId: 'C1', status: '-', description: '',
      fieldBookPage: 'E2', calculationsPage: 101,
    } as never)).toEqual({ fp: '-', fb: '-' });
  });
});

describe('an adopted beacon cites its survey record as "S.R. 236/2026"', () => {
  it('adds the S.R. prefix, and does not double one already written', async () => {
    const { adoptedSrCitation } = await import('../coordinate-list');
    expect(adoptedSrCitation('236/2026')).toBe('S.R. 236/2026');
    expect(adoptedSrCitation('SR 236/2026')).toBe('S.R. 236/2026');
    expect(adoptedSrCitation('S.R. No. 236/2026')).toBe('S.R. 236/2026');
    expect(adoptedSrCitation('')).toBe('');
  });

  it('prints it in the Calcs column of the ADOPTED BEACONS section, clear of the beacon names', async () => {
    setActivePinia(createPinia());
    const { pdf } = await new CoordinateListGenerator().generateCoordinateListPDF(
      [point('86B', 'F', '12mm iron peg in concrete')], testSurveyorInfo, undefined, undefined, undefined,
      [{ id: 1, project_id: 15, sr_number: '236/2026', point_name: '97Z', y: '-103490.745', x: '2176499.202',
        status: 'F', description: '12mm iron peg in concrete', survey_date: 'September-26', point_order: 0 }],
    );
    const raw = pdf.output();
    // Each text run: "BT /Fn size Tf ... x y Td (text) Tj ET" (points).
    const run = (t: string) => {
      const at = raw.indexOf(`(${t}) Tj`);
      if (at < 0) return null;
      const head = raw.slice(raw.lastIndexOf('BT', at), at);
      const size = /\/F\d+ ([\d.]+) Tf/.exec(head), td = /([\d.]+) ([\d.]+) Td\s*$/.exec(head);
      return size && td ? { size: Number(size[1]), x: Number(td[1]) } : null;
    };
    const cite = run('S.R. 236/2026');
    expect(cite).not.toBeNull();
    expect(raw).not.toContain('(236/2026) Tj');
    const name = run('97Z')!;
    pdf.setFontSize(cite!.size);
    const widthPt = pdf.getTextWidth('S.R. 236/2026') * 72 / 25.4;
    expect(cite!.x + widthPt).toBeLessThan(name.x);
  });
});

describe('each section lists its beacons in ascending order', () => {
  it('compares names with their numbers read as numbers', async () => {
    const { compareBeaconNames } = await import('../coordinate-list');
    expect(['102B', 'SD10', '96C', 'DB', 'sd2', '97Z', 'OF2', '102C'].sort(compareBeaconNames))
      .toEqual(['96C', '97Z', '102B', '102C', 'DB', 'OF2', 'sd2', 'SD10']);
  });

  it('sorts every section, whatever order the points came in', () => {
    const generator: any = new CoordinateListGenerator();
    const sections = generator.sectionsFor(generator.groupPointsByType([
      point('SD10', 'P', 'peg'), point('102B', 'F', 'peg'), point('SD2', 'P', 'peg'), point('96C', 'F', 'peg'),
      point('334/S', 'TRIG', 'Mont Dor'), point('332/S', 'TRIG', 'Aberfoyle'),
    ]));
    const order = Object.fromEntries(sections.map((s: any) => [s.name, s.points.map((p: any) => p.pointId)]));
    expect(order['TRIG BEACONS']).toEqual(['332/S', '334/S']);
    expect(order['FOUND BEACONS']).toEqual(['96C', '102B']);
    expect(order['PLACED BEACONS']).toEqual(['SD2', 'SD10']);
  });
});

describe('the control points and adopted beacons added after grouping are in order too', () => {
  it('prints SR 236\'s control points 332/S, 333/S, 334/S, 6091/V, whatever order they were selected in', async () => {
    setActivePinia(createPinia());
    const generator: any = new CoordinateListGenerator();
    const printed: Record<string, string[]> = {};
    const sectionsFor = generator.sectionsFor.bind(generator);
    generator.sectionsFor = (grouped: any) => {
      const sections = sectionsFor(grouped);
      for (const s of sections) printed[s.name] = s.points.map((p: any) => p.pointId);
      return sections;
    };
    const cp = (monu_num: string, monu_name: string, type = 'TRIG') => ({ monu_num, monu_name, type, y_gauss: -103842.75, x_gauss: 2173320.04 });
    await generator.generateCoordinateListPDF(
      [point('SLB', 'P', 'peg'), point('SLA', 'P', 'peg')], testSurveyorInfo,
      [cp('333/S', 'Sebanga'), cp('6091/V', 'O.C.P', 'OCP'), cp('332/S', 'Aberfoyle'), cp('334/S', 'Mont Dor')],
      undefined, undefined,
      [{ point_name: 'SLE', sr_number: '236/2026', y: '-1', x: '2', status: 'F' }, { point_name: 'DB', sr_number: '236/2026', y: '-1', x: '2', status: 'F' },
       { point_name: '97Z', sr_number: '236/2026', y: '-1', x: '2', status: 'F' }],
    );
    expect(printed['TRIG BEACONS / O.C.Ps']).toEqual(['332/S', '333/S', '334/S', '6091/V']);
    expect(printed['ADOPTED BEACONS']).toEqual(['97Z', 'DB', 'SLE']);
    expect(printed['PLACED BEACONS']).toEqual(['SLA', 'SLB']);
  });
});

describe('the control section is headed by the kinds of control it lists', () => {
  it('names only the kinds present, in a fixed order', async () => {
    const { controlSectionHeading } = await import('../coordinate-list');
    expect(controlSectionHeading([{ pointId: '332/S', status: 'TRIG' }, { pointId: '6091/V', status: 'OCP' }])).toBe('TRIG BEACONS / O.C.Ps');
    expect(controlSectionHeading([{ pointId: '170/P', status: 'TRIG' }])).toBe('TRIG BEACONS');
    expect(controlSectionHeading([{ pointId: 'TSM5168', status: 'TRIG' }])).toBe('TSMs');
    expect(controlSectionHeading([{ pointId: '6091/V', status: 'F' }])).toBe('O.C.Ps');
    expect(controlSectionHeading([
      { pointId: 'RM1', status: 'RM', description: 'RM of trig 170/P' }, { pointId: '6091/V', status: 'OCP' },
      { pointId: 'TSM894', status: 'TRIG' }, { pointId: '170/P', status: 'TRIG' },
    ])).toBe('TRIG BEACONS / TSMs / O.C.Ps / RMs');
  });
});

describe('an adopted point prints as found', () => {
  it('prints SR 237\'s SCENIC, stored P/WS, with F in the F/P column, still under ADOPTED BEACONS/STATIONS', async () => {
    setActivePinia(createPinia());
    const generator: any = new CoordinateListGenerator();
    const printed: Record<string, any[]> = {};
    const sectionsFor = generator.sectionsFor.bind(generator);
    generator.sectionsFor = (grouped: any) => {
      const sections = sectionsFor(grouped);
      for (const s of sections) printed[s.name] = s.points;
      return sections;
    };
    await generator.generateCoordinateListPDF(
      [point('SLB', 'P', 'peg')], testSurveyorInfo, [], undefined, undefined,
      [{ point_name: 'SCENIC', sr_number: '236/2026', y: '-103479.98', x: '2176575.41', status: 'P/WS', description: '12mm iron peg' }],
    );
    const scenic = printed['ADOPTED BEACONS/STATIONS'].find((p: any) => p.pointId === 'SCENIC');
    expect(scenic.status).toBe('F/WS');
    const { fpAndFieldBookCells } = await import('../coordinate-list');
    expect(fpAndFieldBookCells(scenic).fp).toBe('F');
  });
});
