/**
 * Cadastral Standard Module Types
 *
 * Defines TypeScript interfaces for the SurveyPro Cadastral Standard workflow
 * which handles production of digital cadastral records from reduced field notes.
 */

import type { SiteCalibration } from '../utils/siteCalibration';

/**
 * Status codes for survey points
 * F = Fixed (control/reference points)
 * P = Peg (boundary markers)
 * null/undefined = Other points (like OCP - Old Control Point)
 */
export type PointStatus = 'F' | 'P' | null;

/**
 * Raw CSV coordinate data structure
 * Based on actual reduced fieldbook.csv structure
 * 
 * Input format: Point,Y,X,Status,Description,Date of survey
 * Note: Coordinates are final adjusted values (not raw observations)
 */
export interface CadastralPointCSV {
  /** Point identifier (e.g., P2, ZA, 2283A) */
  Point: string;
  
  /** Northing coordinate (final adjusted, typically 3 decimal places) */
  Y: number;
  
  /** Easting coordinate (final adjusted, typically 3 decimal places) */
  X: number;
  
  /** Point status: F=Fixed, P=Peg, blank=Other */
  Status?: PointStatus;
  
  /** Point description/monument type (e.g., "50mm Iron Pipe in Concrete") */
  Description: string;
  
  /** Survey date (format: D/M/YYYY - e.g., "1/10/2025") */
  'Date of survey': string;
}

/**
 * Processed cadastral point with precision-managed coordinates
 */
export interface CadastralPoint {
  /** Point identifier */
  id: string;
  
  /** Original coordinates (as imported, in Cape Lo) */
  original: {
    y: number;  // Westing (Cape Lo)
    x: number;  // Southing (Cape Lo)
  };
  
  /** WGS84 coordinates (for MapLibre/satellite overlay) */
  wgs84?: {
    lng: number;  // Longitude
    lat: number;  // Latitude
  };
  
  /** Field book coordinates (3 decimal places) */
  fieldBook: {
    y: string; // Formatted to 3 decimals
    x: string; // Formatted to 3 decimals
  };
  
  /** Coordinate list values (2 decimal places, banker's rounding) */
  coordinateList: {
    y: string; // Formatted to 2 decimals
    x: string; // Formatted to 2 decimals
  };
  
  /** Point metadata */
  status: PointStatus;
  description: string;
  /** The recorded survey date, or null when the CSV carried none. Never today. */
  surveyDate: Date | null;
  
  /** Document generation flags */
  includeInFieldBook: boolean;
  includeInCoordinateList: boolean;
}

/**
 * CSV import validation result
 */
export interface CSVValidationResult {
  isValid: boolean;
  errors: CSVValidationError[];
  warnings: CSVValidationWarning[];
  preview: CadastralPoint[];
  summary: {
    totalPoints: number;
    fixedPoints: number;
    pegPoints: number;
    otherPoints: number;
    calculatedPoints: number;
    fieldBookPoints: number;
  };
  detectedCentralMeridian?: number;  // Cape Lo zone detected from System column (25/27/29/31/33)
}

/**
 * CSV validation error
 */
export interface CSVValidationError {
  row: number;
  field: string;
  message: string;
  severity: 'error' | 'warning';
}

/**
 * CSV validation warning
 */
export interface CSVValidationWarning {
  row: number;
  field: string;
  message: string;
  suggestion?: string;
}

/**
 * Document generation configuration
 */
export interface DocumentGenerationConfig {
  /** Project information */
  project: {
    name: string;
    surveyorName: string;
    surveyorLicense: string;
    clientName: string;
    dateRange: {
      start: Date;
      end: Date;
    };
  };
  
  /** Coordinate system settings */
  coordinateSystem: {
    name: string;
    datum: string;
    projection: string;
    zone?: string;
  };
  
  /** Document formatting options */
  formatting: {
    includeLetterhead: boolean;
    pageNumbering: boolean;
    crossReferences: boolean;
    precisionDisplay: {
      fieldBook: number; // Default: 3
      coordinateList: number; // Default: 2
    };
  };
}

/**
 * Electronic Field Book structure
 */
export interface ElectronicFieldBook {
  metadata: {
    title: string;
    surveyorName: string;
    dateGenerated: Date;
    pageCount: number;
  };
  
  points: Array<{
    id: string;
    coordinates: {
      y: string; // 3 decimal places
      x: string; // 3 decimal places
    };
    status: PointStatus;
    description: string;
    surveyDate: Date | null;
    calculationsRef?: string;
    pageNumber: number;
  }>;
  
  /** Cross-references to calculations */
  calculationRefs: Record<string, string>;
}

/**
 * Coordinate List document structure
 */
export interface CoordinateListDocument {
  metadata: {
    title: string;
    surveyorName: string;
    dateGenerated: Date;
    coordinateSystem: string;
    /** Pages in the generated PDF (set when the list is generated from the workflow). */
    pageCount?: number;
    /** Where the PDF was saved, when it was saved to the project folder. */
    savedFilePath?: string;
  };
  
  points: Array<{
    id: string;
    coordinates: {
      y: string; // 2 decimal places, banker's rounding
      x: string; // 2 decimal places, banker's rounding
    };
    status: PointStatus;
    description: string;
  }>;
  
  summary: {
    totalPoints: number;
    fixedPoints: number;
    pegPoints: number;
    /** Page range of the list inside the survey record. */
    startingPage?: number;
    endingPage?: number;
  };
}

/**
 * Found beacon status and details (for Report on Survey Section 3)
 * Also used for SI 727 Section 67(5) Beacon Comparison
 */
export interface FoundBeacon {
  /** Beacon identifier (from CSV) */
  beaconId: string;
  
  /** Found status */
  status: 'found' | 'not-found' | 'replaced';
  
  /** Beacon condition (if found) */
  condition?: 'excellent' | 'good' | 'fair' | 'poor';
  
  /** Particular circumstances */
  circumstances?: string; // e.g., "scattered stones", "no centre-mark", "concreted by owner"
  
  /** Original data from previous survey (for SI 727 Section 67(5) comparison) */
  originalData?: {
    coordinates: {
      y: number;
      x: number;
    };
    srNumber: string; // e.g., "SR 21/2016"
    surveyDate?: Date;
    source: 'previous-survey' | 'deeds-office' | 'sg-office' | 'trig-list' | 'other';
  };
  
  /** Current coordinates (from CSV) */
  currentCoordinates: {
    y: number;
    x: number;
  };
  
  /** Auto-calculated discrepancy (SI 727 Section 67(5)) */
  discrepancy?: {
    dy: number;  // ΔY (Y_new - Y_original)
    dx: number;  // ΔX (X_new - X_original)
    distance: number;  // √(dy² + dx²)
    bearing?: number;  // Bearing of displacement (degrees)
    withinTolerance?: boolean;  // Based on survey type tolerance
  };
  
  /** Alignment test performed */
  alignmentTest?: {
    line: string; // e.g., "P1-P2"
    testResult: string; // e.g., "Measured bearing: 45°23'15""
    discrepancyMeters: number;
    acceptable: boolean;
  };
  
  /** Adopted status */
  adopted: boolean;
  
  /** Reason if not adopted */
  rejectionReason?: string;
  
  /** Replacement details (if replaced) */
  replacement?: {
    reason: string;
    method: string; // How new position was determined
    distanceFromOriginal?: number;
  };
}

/**
 * Beacon comparison configuration (SI 727 Section 67(5))
 */
export interface BeaconComparisonConfig {
  /** Comparison method selection */
  method: 'tabulation' | 'sketch' | 'both';
  
  /** Which comparison check the engine ran ('coords' §67(5) co-ordinates, 'edges' Second
   *  Schedule line checks, 'wtest' Helmert + iterative Baarda W-test). Distinct from
   *  `method` (report layout), which is about how the comparison is presented. */
  checkMethod?: 'coords' | 'edges' | 'wtest';
  
  /** SI 727 survey class the comparison was judged in (Second Schedule para 7(5) K: A 0,01, B 0,04, C 0,06). */
  surveyClass?: 'A' | 'B' | 'C';
  
  /** Current survey S.R. Number */
  currentSRNumber: string;
  
  /** Original survey S.R. Number */
  originalSRNumber?: string;

  /** The old lists the original co-ordinates were converted from (utils/metricConversion.ts). */
  metricConversion?: import('@/utils/metricConversion').MetricConversion;
  
  /** Tolerance threshold (meters) */
  toleranceThreshold: number; // e.g., 0.020 for urban, 0.200 for rural

  /** How accept/reject was decided (e.g. Helmert LSQ + W-test summary). Printed in place of the tolerance line when present. */
  adjustmentSummary?: string;
  
  /** SI 727 s.67(5) inter-beacon (edge) check for every pair of beacons: the distance difference against
   *  Second Schedule para 7(5) (distOk) and, since Nov 2026, the sideways movement across the line after the
   *  common swing of the beacons kept against the same tolerance (side, sideOk); `pass` is both. Each line's
   *  direction and swing are kept too (dirDiffSec raw Survey − Hist, swingResidSec after the common swing). Source of truth for
   *  the comparison sketch; from si727.js's edgeCompliance(). Comparisons saved before Nov 2026 may also
   *  carry dirAllowSec/dirOk and summary dirPass/bothPass from a direction limit SI 727 does not state;
   *  they are no longer read. */
  /** The original data were on ground distances: the survey's grid distances were reduced to ground by
   *  gridToGround (app-shared gridToGroundFactor) before para 7(5). Absent when compared as they are. */
  reduction?: {
    basis: 'ground'; heightM: number; meanY: number;
    pointScale: number; heightFactor: number; gridToGround: number; radius: number;
  };

  edgeCompliance?: {
    surveyClass: 'B' | 'C';
    rows: Array<{
      from: string; to: string;
      dH: number; dS: number; dDiff: number; dAllow: number; distOk: boolean;
      brgH: number; brgS: number; dirDiffSec: number; swingResidSec: number;
      /** Sideways movement (m) and para 7(5)'s tolerance across the line; absent on older saves. */
      side?: number; sideOk?: boolean;
      pass: boolean;
      dirAllowSec?: number; dirOk?: boolean;
    }>;
    summary: {
      totalLines: number; distPass: number;
      /** Lines within the tolerance across the line, and within both; absent on older saves. */
      sidePass?: number; bothPass?: number;
      meanScale: number | null;
      networkSwingDeg: number | null; networkSwingSec: number | null;
    };
  };
  
  /** Conclusion statement */
  conclusion?: string; // e.g., "From the above comparison, I adopt the positions of all found beacons and adopt coordinates from this survey."
}

/**
 * Report on Survey data (SI 727 of 1979 format)
 */
export interface ReportOnSurveyData {
  /** Survey Register Number */
  srNumber: string;
  
  /** Section 1: Purpose */
  purpose: {
    type: 'state-land' | 'municipal-land' | 'private-land' | 'amended-title' | 'servitude' | 'replacement' | 'other';
    reference: string; // Permit/approval reference
    otherDescription?: string; // If type is 'other'
  };
  
  /** Section 2: Survey based on */
  surveyBasis: {
    trigStations: boolean;
    trigStationNames?: string[]; // Auto-populated from control points
    townSurveyMarks: boolean;
    townSurveyMarkNames?: string[];
    officialControlPoints: boolean;
    controlPointNames?: string[];
    previousSurvey: boolean;
    previousSurveySRNumber?: string;
    localSystem: boolean;
    localSystemDetails?: {
      baseMeasurementComparison: string;
      trueNorthMethod: string;
    };
  };
  
  /** Section 3 & 4: Found and Replaced Beacons */
  beacons: FoundBeacon[];
  
  /** Beacon Comparison Configuration (SI 727 Section 67(5)) */
  beaconComparison?: BeaconComparisonConfig;
  
  /** Section 5: Curvilinear boundaries */
  curvilinearBoundaries: {
    applicable: boolean;
    method?: 'previous-survey' | 'taped-traverse' | 'tacheometric-traverse' | 'aerial-photography' | 'various';
    previousSurveySRNumber?: string;
    previousSurveyReference?: string;
    details?: string; // Curve details (radius, arc length, etc.)
  };
  
  /** The surveyor's own "Placed beacons" statement; blank or absent prints the composed one. */
  placedBeaconsStatement?: string;

  /** Section 6: Unusual occurrences and comments */
  unusualOccurrences: string;
}

/**
 * Cadastral workflow state
 */
export interface CadastralWorkflowState {
  /** Persistent surveyor information for the workflow */
  surveyorInfo: {
    landSurveyor: string;
    licenseNumber: string;
    firm: string;
    address: string;
    surveyDate: string;
    /** The day the field work was completed, when later than surveyDate (see surveyMonthsText). */
    surveyDateEnd?: string;
    surveyOf: string;
    instruments: string;
    assistedBy: string;
    instrumentDescription: string;
    instrumentBaseSerial: string;
    instrumentRoverSerial: string;
  };
  
  /** Project information (from settings/projects) */
  projectInfo: {
    name: string;
    district: string;
    surveyType?: string; // Survey type (subdivision, mining-lease, etc.) - from Project Setup
    standReference?: string; // Stand/Reference number (e.g., "STANDS 1-50") - from Project Setup
    township?: string; // Township name (e.g., "Maglas Township") - from Project Setup
    parentProperty?: string; // Immediate parent property (e.g., "Shabani Mine Surface Rights A") - from Project Setup
    surveyDescription: string;
    projectId?: number; // Survey project ID for fetching control points
    centralMeridian?: number; // Central meridian (Lo27, Lo29, Lo31, Lo33)
    controlPointIds?: number[]; // Selected control point IDs
    /** Control the site calibration names that the registry does not hold, carried with the report's own coordinates. */
    localControlPoints?: Array<{ name: string; type: 'TRIG' | 'OCP'; X: number; Y: number; lat?: number; lng?: number; source: 'calibration' }>;
    controlPointsSkipped?: boolean; // Flag indicating user skipped control point selection
    workingDirectory?: string; // Working directory path for input/output files
    srNumber?: string; // Survey Register Number (for Report on Survey)
    wholePortion?: string; // SI 727 Seventh Schedule (b): 'the whole' | 'the remainder' | 'a portion'
  };
  /** Current step in the workflow */
  currentStep: 
    | 'project-setup'
    | 'control-point-selection'
    | 'csv-import'
    | 'site-calibration'
    | 'found-beacons'
    | 'field-book' 
    | 'calculations-part1' 
    | 'coordinate-list'
    | 'qgis-export'
    | 'area-computation'
    | 'servitudes'
    | 'survey-plan'
    | 'report-on-survey'
    | 'dsg-certificate';
  
  /** Imported data */
  importedPoints: CadastralPoint[];
  
  /** Adjusted coordinates from Calculations Part 1 */
  adjustedCoordinates?: import('./adjusted-coordinates').AdjustedCoordinate[];
  
  /** Duplicate analyses from Calculations Part 1 */
  duplicateAnalyses?: import('./adjusted-coordinates').DuplicateAnalysis[];
  
  /** Report on Survey data (SI 727 format) */
  reportOnSurvey?: ReportOnSurveyData;
  
  /** Generated documents */
  documents: {
    fieldBook?: ElectronicFieldBook;
    coordinateList?: CoordinateListDocument;
    calculationsPart1?: {
      pdf: Blob;
      pageCount: number;
      startingPage: number;
    };
    calculationsPart2?: any;
    reportOnSurvey?: {
      pdf: Blob;
      pageCount: number;
    };
    dsgCertificate?: any;
    /**
     * Parsed GNSS site calibration, when the surveyor supplied one at the CSV
     * import step. Optional throughout: a plan without a calibration must
     * generate exactly as it did before this existed.
     */
    siteCalibration?: SiteCalibration;
  };
  
  /** Configuration */
  config: DocumentGenerationConfig;
  
  /** Validation state */
  validation: CSVValidationResult | null;
}

/**
 * Precision management utilities interface
 */
export interface PrecisionManager {
  /** Format coordinate to specified decimal places */
  formatCoordinate(value: number, decimals: number): string;
  
  /** Apply banker's rounding to 2 decimal places */
  bankersRound(value: number): number;
  
  /** Convert coordinates from field book (3 dec) to coordinate list (2 dec) */
  convertFieldBookToCoordinateList(fieldBookValue: string): string;
  
  /** Validate coordinate precision and range */
  validateCoordinate(value: number, context: 'fieldbook' | 'coordinatelist'): boolean;
}