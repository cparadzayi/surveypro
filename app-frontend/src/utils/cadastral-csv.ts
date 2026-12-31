import type {
  CadastralPointCSV,
  CadastralPoint,
  CSVValidationResult,
  CSVValidationError,
  CSVValidationWarning,
  PointStatus
} from '../types/cadastral';

import {
  validatePointId,
  validateCoordinate,
  coordinatePrecision,
  qualityControl
} from './cadastral-precision';

import { parseSurveyDate, SURVEY_DATE_COLUMNS } from './surveyDate';
import { isCalculatedPoint } from './calculatedPoint';
import { bankersRound } from './dms';
import { pointStatusOrDefault } from './beaconStatus';

import { capeLoToWGS84, type CapeLoPoint } from './coordinateTransform';
import { normalizeBeaconName, findCaseFoldDuplicates } from '../../../app-shared/beaconName';
/**
 * CSV Import and Validation Utilities for Cadastral Standard Module
 * Handles parsing, validation, and processing of cadastral coordinate CSV files
 * Expected format: Point,Y,X,Status,Description,Date of survey
 */
/**
 * Headings accepted for the point-name, status and description columns (lower-cased, trimmed). Only "point"
 * used to be read for the name, so a file headed "NAMES" (goodyear2026) imported 453 points with no names:
 * nothing could be stored as a beacon, and the field book printed none. The first heading found is used.
 */
export const POINT_NAME_COLUMNS = ['point', 'points', 'name', 'names', 'point name', 'point id', 'point no', 'pt', 'station', 'stn', 'beacon', 'beacon name', 'id']
export const STATUS_COLUMNS = ['status', 'f/p', 'state']
export const DESCRIPTION_COLUMNS = ['description', 'descriptions', 'desc', 'beacon description', 'remarks']

const EXPECTED_HEADERS = [
  'point',
  'y', 
  'x',
  'status',
  'description',
  'date of survey',
  'system'  // Cape Lo zone (Lo 25/27/29/31/33) - optional
];


/**
 * Parse a single CSV row, handling quoted values and commas
 * 
 * Exported because the adopted-beacons parser reads the same kind of file:
 * one quote-aware row parser, not two that drift when a comma inside a
 * description is written one way in one file and another way in the other.
 *
 * @param row - CSV row string
 * @returns Array of cell values
 */
export function parseCSVRow(row: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  
  for (let i = 0; i < row.length; i++) {
    const char = row[i];
    if (char === '"') {
      if (inQuotes && row[i + 1] === '"') {
        // Escaped quote
        current += '"';
        i++; // Skip next quote
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      cells.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  cells.push(current);
  return cells;
}

/**
 * Generate sample CSV template
 * 
 * @returns CSV template string
 */
export function generateCSVTemplate(): string {
  const headers = ['Point', 'Y', 'X', 'Status', 'Description', 'Date of survey'];
  const sampleRows = [
    ['P2', '97538.004', '2247107.872', 'F', '50mm Iron Pipe in Concrete', '1/10/2025'],
    ['ZA', '96271.080', '2247869.919', 'F', '50mm Iron Pipe in Concrete', '1/10/2025'],
    ['2283A', '97057.022', '2247854.388', 'P', '12mm iron peg', '1/10/2025'],
    ['2283L', '96831.600', '2248046.047', 'P', '12mm iron peg', '1/10/2025']
  ];
  
  const csvLines = [
    headers.join(','),
    ...sampleRows.map(row => row.map(cell => 
      cell.includes(',') ? `"${cell}"` : cell
    ).join(','))
  ];
  
  return csvLines.join('\n');
}

/**
 * Extract Cape Lo zone from System column value
 * Handles formats: "Lo 31", "Lo31", "31", etc.
 * 
 * @param systemValue - Value from System column
 * @returns Central meridian number (25/27/29/31/33) or null if invalid
 */
function extractCapeLoZone(systemValue: string): number | null {
  if (!systemValue) return null;
  
  const normalized = systemValue.toLowerCase().trim();
  const match = normalized.match(/\d+/);
  
  if (!match) return null;
  
  const zone = parseInt(match[0], 10);
  const validZones = [25, 27, 29, 31, 33];
  
  return validZones.includes(zone) ? zone : null;
}

// Restore original CSV validation and parsing logic
export function validateAndParseCSV(csv: string, loZone?: number): CSVValidationResult {
  const result: CSVValidationResult = {
    isValid: true,
    errors: [],
    warnings: [],
    preview: [],
    summary: { 
      totalPoints: 0, 
      fixedPoints: 0, 
      pegPoints: 0, 
      otherPoints: 0,
      calculatedPoints: 0,
      fieldBookPoints: 0
    },
    detectedCentralMeridian: undefined  // Will be set if System column found
  };
  
  // Log transformation info if Lo zone is provided
  if (loZone) {
    console.log(`[CSV Parser] 🌍 Will transform coordinates from Cape Lo ${loZone} to WGS84`);
  }

  // Track detected central meridian from System column (declare outside try block)
  let detectedMeridian: number | null = null;
  let meridianConsistency = true;

  try {
    const rows = csv.split(/\r?\n/).filter(row => row.trim() !== '');
    if (rows.length < 2) {
      result.isValid = false;
      result.errors.push({
        row: 0,
        field: 'file',
        message: 'CSV must have a header and at least one data row',
        severity: 'error'
      });
      return result;
    }
    const header = parseCSVRow(rows[0]).map(h => h.toLowerCase().trim());
    console.log(' [CSV Parser] Header columns:', header);

    // Which column holds each point's name. Without one no point can be stored as a beacon, so the file is
    // refused here rather than imported nameless.
    const nameColumn = POINT_NAME_COLUMNS.find(c => header.includes(c)) ?? null;
    if (!nameColumn) {
      result.isValid = false;
      result.errors.push({
        row: 0,
        field: 'point',
        message: `No point-name column found. The header reads "${parseCSVRow(rows[0]).map(h => h.trim()).join(', ')}"; `
          + 'head the name column Point (Name, Names, Point Name, Station or Beacon are also accepted).',
        severity: 'error'
      });
      return result;
    }
    const statusColumn = STATUS_COLUMNS.find(c => header.includes(c)) ?? 'status';
    const descriptionColumn = DESCRIPTION_COLUMNS.find(c => header.includes(c)) ?? 'description';
    const namelessRows: number[] = [];
    
    // Check if System column exists
    const hasSystemColumn = header.some(h => h === 'system' || h === 'lo' || h === 'zone');
    console.log(`[CSV Parser] System column detected: ${hasSystemColumn}`);
    
    // Helper function to find column value by multiple possible names
    const getColumnValue = (record: any, possibleNames: string[]): string => {
      for (const name of possibleNames) {
        if (record[name] !== undefined && record[name] !== '') {
          return record[name];
        }
      }
      return '';
    };
    
    let emptyRows = 0;
    for (let i = 1; i < rows.length; i++) {
      const row = parseCSVRow(rows[i]);
      if (row.length === 0 || (row.length === 1 && row[0].trim() === '')) continue;
      // A row of nothing but separators (",,,,,", which a spreadsheet leaves below the data) is not a point.
      // It used to become a nameless point at Y=0, X=0, which sat on the map 19 degrees from the survey and
      // dragged its centre there.
      if (row.every(cell => cell.trim() === '')) { emptyRows++; continue; }
      const record: any = {};
      header.forEach((h, idx) => {
        record[h] = idx < row.length ? row[idx].trim() : '';
      });
      
      // Debug first point
      if (i === 1) {
        console.log(' [CSV Parser] First row data:', record);
      }
      
      // Parse System column if present
      if (hasSystemColumn) {
        const systemValue = getColumnValue(record, ['system', 'lo', 'zone']);
        if (systemValue) {
          const pointMeridian = extractCapeLoZone(systemValue);
          
          if (pointMeridian) {
            if (detectedMeridian === null) {
              detectedMeridian = pointMeridian;
              console.log(`[CSV Parser] 🎯 Detected Cape Lo zone from System column: Lo ${pointMeridian}`);
            } else if (detectedMeridian !== pointMeridian) {
              meridianConsistency = false;
              result.warnings.push({
                row: i,
                field: 'system',
                message: `Inconsistent Cape Lo zone: Expected Lo ${detectedMeridian}, found Lo ${pointMeridian}`,
                suggestion: `All points should use the same Cape Lo zone (Lo ${detectedMeridian})`
              });
            }
          } else if (i === 1) {
            result.warnings.push({
              row: i,
              field: 'system',
              message: `Invalid System value: "${systemValue}". Expected Lo 25/27/29/31/33`,
              suggestion: 'Use valid Cape Lo zone: Lo 25, Lo 27, Lo 29, Lo 31, or Lo 33'
            });
          }
        }
      }
      
      const pointName = record[nameColumn] || '';
      // A blank status on a trig's or an official control point's designation is TRIG / OCP, not a placed beacon.
      const pointStatus = pointStatusOrDefault(pointName, record[statusColumn]);
      const pointDescription = record[descriptionColumn] || '';
      if (!pointName) namelessRows.push(i + 1);

      // Map to CadastralPoint structure - handle multiple column name formats
      const yValue = getColumnValue(record, ['y', 'y (westing)', 'y (northing)', 'westing']);
      const xValue = getColumnValue(record, ['x', 'x (northing)', 'x (southing)', 'x (easting)', 'northing', 'southing', 'easting']);
      
      if (i === 1) {
        console.log('  - yValue found:', yValue);
        console.log('  - xValue found:', xValue);
      }
      
      const rawY = yValue ? parseFloat(yValue) : NaN;
      const rawX = xValue ? parseFloat(xValue) : NaN;
      
      if (i === 1) {
        console.log(' [CSV Parser] === STAGE 1: PARSING ===' );
        console.log('  - rawY:', rawY, 'isNaN:', isNaN(rawY));
        console.log('  - rawX:', rawX, 'isNaN:', isNaN(rawX));
      }
      // The column is headed "Date" in almost every file we receive; looking only
      // for "date of survey" found nothing and silently dated the survey today.
      const parsedDate = parseSurveyDate(getColumnValue(record, SURVEY_DATE_COLUMNS));
      const originalY = isNaN(rawY) ? 0 : rawY;
      const originalX = isNaN(rawX) ? 0 : rawX;
      
      if (i === 1) {
        console.log(' [CSV Parser] === STAGE 2: CREATING POINT OBJECT ===' );
        console.log('  - originalY (will be assigned):', originalY);
        console.log('  - originalX (will be assigned):', originalX);
      }
      
      // Transform to WGS84 if Lo zone is provided
      let wgs84Coords: { lng: number; lat: number } | undefined;
      if (loZone && !isNaN(rawY) && !isNaN(rawX)) {
        try {
          const capeLoPoint: CapeLoPoint = {
            id: pointName,
            y: originalY,
            x: originalX
          };
          const wgs84Point = capeLoToWGS84(capeLoPoint, loZone);
          wgs84Coords = {
            lng: wgs84Point.lng,
            lat: wgs84Point.lat
          };
          
          if (i === 1) {
            console.log(`[CSV Parser] 🌍 Transformed to WGS84: ${wgs84Point.lng.toFixed(6)}°E, ${wgs84Point.lat.toFixed(6)}°S`);
          }
        } catch (error) {
          console.error(`[CSV Parser] Failed to transform point ${pointName}:`, error);
        }
      }
      
      // Detect calculated points.
      // The Point Type column says so outright ("Calculated" / "C"), or the
      // shared predicate matches the status/description spellings real data
      // uses ("C", "CALC", "calculated", "Not Beaconed") — the same one every
      // document filters with, so includeInFieldBook cannot disagree with
      // what the field book actually prints.
      const pointType = getColumnValue(record, ['type', 'point type', 'pointtype']).toLowerCase();
      
      const isCalculated = 
        pointType === 'calculated' || 
        pointType === 'c' ||
        isCalculatedPoint({ status: pointStatus, description: pointDescription });
      
      if (i === 1 && isCalculated) {
        console.log('[CSV Parser] 🧮 Detected CALCULATED point:', pointName);
        console.log('  - Point Type:', pointType);
        console.log('  - Status:', pointStatus);
        console.log('  - Description:', pointDescription);
      }
      
      const point: CadastralPoint = {
        id: pointName,
        original: {
          y: originalY,
          x: originalX
        },
        wgs84: wgs84Coords,
        fieldBook: {
          y: (!isNaN(rawY) ? rawY.toFixed(3) : ''),
          x: (!isNaN(rawX) ? rawX.toFixed(3) : '')
        },
        coordinateList: {
          y: (!isNaN(rawY) ? bankersRound(rawY, 2).toFixed(2) : ''),
          x: (!isNaN(rawX) ? bankersRound(rawX, 2).toFixed(2) : '')
        },
        status: pointStatus as any,
        description: pointDescription,
        surveyDate: parsedDate,
        includeInFieldBook: !isCalculated,  // Keep them off the observation pages -- the field book prints them in its own CALCULATED POINTS block
        includeInCoordinateList: true       // Include all points in coordinate list
      };
      // Throwaway key consumed by the case-fold duplicate check below — never
      // reaches the store or the API.
      (point as any)._rawId = pointName;
      
      if (i === 1) {
        console.log(' [CSV Parser] === STAGE 3: FINAL POINT OBJECT ===' );
        console.log('  - point.id:', point.id);
        console.log('  - point.original:', point.original);
        console.log('  - point.original.y:', point.original.y);
        console.log('  - point.original.x:', point.original.x);
        console.log('  - point.fieldBook.y:', point.fieldBook.y);
        console.log('  - point.fieldBook.x:', point.fieldBook.x);
        console.log('  - point.coordinateList.y:', point.coordinateList.y);
        console.log('  - point.coordinateList.x:', point.coordinateList.x);
        console.log('  - Full point object:', JSON.stringify(point, null, 2));
      }
      
result.preview.push(point);
      point.id = normalizeBeaconName(point.id);
      result.summary.totalPoints++;

      // Count by status
      if (point.status === 'F') result.summary.fixedPoints++;
      else if (point.status === 'P') result.summary.pegPoints++;
      else result.summary.otherPoints++;

      // Count calculated vs field book points
      if (isCalculated) {
        result.summary.calculatedPoints++;
      }
      if (point.includeInFieldBook) {
        result.summary.fieldBookPoints++;
      }
    }

    // A row with co-ordinates but no name cannot become a beacon; refuse the file and say which rows.
    if (namelessRows.length > 0) {
      result.isValid = false;
      const shown = namelessRows.slice(0, 10).join(', ');
      result.errors.push({
        row: namelessRows[0],
        field: 'point',
        message: `${namelessRows.length} row${namelessRows.length === 1 ? ' has' : 's have'} no point name (row${namelessRows.length === 1 ? '' : 's'} ${shown}${namelessRows.length > 10 ? ', ...' : ''})`,
        severity: 'error'
      });
    }

    if (emptyRows > 0) {
      result.warnings.push({
        row: 0,
        field: 'file',
        message: `${emptyRows} empty row${emptyRows === 1 ? '' : 's'} ignored`,
        suggestion: 'Rows with no values were left below the data; they are not points.'
      });
    }

    // Case-fold pair rejection (decision 15): two distinct raw ids that normalise
    // to the same stored name are a hard error — do not import either one.
    const rawIds = result.preview.map((p: any) => p._rawId ?? p.id)
    const pairs = findCaseFoldDuplicates(rawIds)
    for (const pair of pairs) {
      result.isValid = false;
      result.errors.push({
        row: 0,
        field: 'point',
        message: `Case-fold collision in CSV: "${pair[0]}" and "${pair[1]}" normalise to the same name`,
        severity: 'error'
      });
    }
  } catch (err) {
    result.isValid = false;
    result.errors.push({
      row: 0,
      field: 'file',
      message: 'Failed to parse CSV: ' + (err instanceof Error ? err.message : String(err)),
      severity: 'error'
    });
  }
  
  // Store detected central meridian
  if (detectedMeridian !== null) {
    result.detectedCentralMeridian = detectedMeridian;
  }
  
  // Log summary
  console.log('[CSV Parser] 📊 Import Summary:');
  console.log(`  - Total Points: ${result.summary.totalPoints}`);
  console.log(`  - Field Book Points: ${result.summary.fieldBookPoints}`);
  console.log(`  - Calculated Points: ${result.summary.calculatedPoints} (CALCULATED POINTS block, not observations)`);
  console.log(`  - Fixed Points (F): ${result.summary.fixedPoints}`);
  console.log(`  - Peg Points (P): ${result.summary.pegPoints}`);
  console.log(`  - Other Points: ${result.summary.otherPoints}`);
  
  if (result.detectedCentralMeridian) {
    console.log(`  - 🎯 Detected Cape Lo Zone: Lo ${result.detectedCentralMeridian}`);
    console.log(`  - SRID will be: ${22287 + (result.detectedCentralMeridian - 25) / 2}`);
  } else {
    console.log(`  - ⚠️ No System column detected - will use project's default central meridian`);
  }
  
  return result;
}