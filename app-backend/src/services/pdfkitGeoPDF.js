// FORCE RELOAD: 2026-02-25-21:24 - re-enable retry + relaxed stacker scan - CACHE BUST
import { recordPdfOps } from "./diagram/pdfOps.js";
import { blackInk } from "./diagram/blackInk.js";
import { writeFile, unlink, mkdir } from "fs/promises";
import { GENERATION_CANCELLED, yieldOrCancel } from '../utils/cancellation.js';
import { insetTagCandidates } from './pdfkitGeoPDF/insetTagCandidates.js';
import { createWriteStream } from "fs";
import { PassThrough } from "stream";
import PDFDocument from "pdfkit";
import {
  SI727_PRESCRIBED_SCALES,
  SI727_SHEET_SIZES,
  SI727_MARGINS,
  GENERAL_PLAN_RECORD_STATEMENT,
  GENERAL_PLAN_MARGIN_FOOTER,
  generalPlanMarginFooter,
} from "../utils/si727Constants.js";
import BLOCKS from "../../../app-shared/block-definitions.js";
import { parcelsOfLand, withStandWord } from "../../../app-shared/standSubject.js";
import { isRoadName, isRoadFeature } from "../../../app-shared/roadParcel.js";
import { northArrowForPlanMm } from "./diagram/diagramLayout.js";
import { selectTickGrid, formatTickLabel, spansBothAxes, gridNodesForInterval, tickRungLadder } from "../../../app-shared/tickMarks.js";
import { figurePortionWording, figureVideText, scheduleHeaderScale, scheduleHeaderBandPt, computeScheduleColumnWidths, layoutScheduleColumnsFixedStandArea, SCHEDULE_TARGET_WIDTH_PT, edgeDistanceMetres, classifyBeaconGroups, resolveLoSystem, planScheduleSplit } from "../../../app-shared/block-definitions.js";
import { scaleBarLayout, scaleBarFrame } from "../../../app-shared/scaleBar.js";
import { SHEET_ORDER, MAX_SHEET_UP_ATTEMPTS, nextSheetUp } from '../../../app-shared/sheetEscalation.js';
import { fitSuffixLabel } from "./diagram/suffixLabelFit.js";
import { splitBeaconName, labelParts } from "../../../app-shared/beaconName.js";
import { floorDevelopedDenominator, resolvePlanSheeting, drawingAreaMm, FIGURE_MARGIN_MM, FIGURE_MAX_FRACTION, blockRoomFraction, TOPOLOGY_GATED_FRACTION } from '../../../app-shared/planSheeting.js';
import { sheetContentMm } from '../../../app-shared/si727SheetSizes.js';
import { certifyTopologyGate } from './dxfTopology.js';
import { extractScheduleRow } from './dxfScheduleHelpers.js';
import { analyzeSafeAreas } from "./analyzeSafeAreas.js";
import { getOutsideFigureVertices } from "./outsideFigureBeacons.js";
import { LabelingSystem } from "./pdfkitLabeling.js";
import { bankersRound, roundBearingSouth, degToDMS } from "../utils/zim-geo.js";
import { TrueGeoPDFGenerator, GeospatialFeature } from "./trueGeoPDF.js";
import { LayerManager } from "./layerManager.js";
import { AdaptiveRenderer } from "./adaptiveRenderer.js";
import { boxesIntersect, isRectWithinBounds, normalizeRect } from "../utils/collisionPrimitives.js";
import { placeBlocks, EDGE_PADDING } from "./blockPlacementEngine.js";
import { findPoleOfInaccessibility } from '../utils/labelPlacer.js';
import { warningHints } from '../utils/planWarnings.js';
import { planSheetLayout } from './sheetLayoutPlanner.js';
import { findBlockPosition } from './dxfBlockPlacer.js';
import { drawSubjectAdjoiningFeatures } from './adjoiningFeatures.js';
import { drawAbuttingBaseParcels } from './generalPlanBaseParcels.js';
import { buildPolygonForPlanner, buildPlannerObstacles, chooseFigureAlignX } from './polygonForPlanner.js';
import { marginStackSlots } from './marginStack.js';
import { measureFigureWhitespace, subdivideStripsForCap, levelScheduleTables, seatScheduleAsComposite, balanceScheduleTables } from './scheduleStrategy.js';
import {
  closeLoRing,
  sheetOutsideFigure,
  selectSheetFeatures,
  sheetBeacons,
  sheetOutsideFigureData,
  sheetMetadata,
  sheetSheetInfo,
  gpSheetNoFor,
} from './sheetPayloadGeometry.js';

/**
 * How much of the drawing band one Schedule of Areas table may occupy.
 *
 * The band this multiplies is ALREADY inset by 14pt top and bottom, so 1.0 is
 * "the content height less its margin padding", not "edge to edge" — a table
 * still stops short of the sheet's drawing edges.
 *
 * It was 0.95 for a while, which backfired: the leftover 5% was a ~96pt sliver,
 * exactly big enough for the slotting to seat a 2-row table in, so dense sheets
 * grew a stub table holding one or two parcels. Taking the padded band whole
 * leaves nothing to stub, and lets a dense schedule finish in two full-height
 * columns instead of spilling into the short top/bottom bands.
 */
const SCHEDULE_MAX_HEIGHT_FRACTION = 1.0;
import { placeCase } from '../utils/placeCase.js';
import {
  PT_TO_MM, MM_TO_PT,
  calculateCentroid, isPointInPolygon, pointDistance, pointToLineDistance,
  isPointNearPolygon, hasBlockToBlockCollision, distanceToSegment,
  analyzeParcelGeometry, calculateLocalParcelWidth, lineIntersection,
  isRectOutsidePolygons, tryTightFullBeaconLabelPosition,
  nudgeOutsideFullBeaconLabelTowardCircle, isLabelBoxInsideParcelPDF,
  isPointInPolygonSimple, calculatePolygonArea, findLargestInscribedCircle,
  normalizeCapeLoYX, transformCoords, calculateMapBounds, sizeFigureBox,
  calculatePolygonPDFBounds, calculateDynamicMapOffset,
  isPointInsidePolygonPDF, isRectOverlappingPolygon, isRectClearOfPolygonBoundary,
  isPointInPolygonPDF, rectangleOverlapsPolygon, lineSegmentsIntersect,
  rectanglesOverlap
} from './pdfkitGeoPDF/geometry.js';
import { InsetManager } from './pdfkitGeoPDF/insetManager.js';
import { pinPageToSheet } from './pdfkitGeoPDF/pinPageToSheet.js';
import { standardSideLengths, standardLengthsPhrase } from './standardSideLengths.js';
import { clusterCramped, rotatedBoxClear, fitIndicatorRing } from './pdfkitGeoPDF/beaconClusterInset.js';

/**
 * PDFKit-based GeoPDF Generator with SI 727 Compliance
 * Generates professional cadastral survey plans per Zimbabwe SI 727 of 1979
 */

// SI 727 of 1979 Section 62 - Prescribed page sizes for general plans
// Original SI 727 Section 62(1) sizes: 500x400mm, 800x500mm, 1000x800mm
// Current practice (approved by Surveyor-General): native SI 727 sizes, landscape orientation
//   SI727_500x400: 500mm x 400mm  |  SI727_800x500: 800mm x 500mm  |  SI727_1000x800: 1000mm x 800mm
// Page size selection is handled by selectPageSize() using SI727_SHEET_SIZES from si727Constants.js

/**
 * Calculate optimal position for stand/parcel number label (at centroid)
 * Returns position inside parcel with appropriate font size
 */
function calculateStandLabelPosition(
  parcelCoords,
  standNumber,
  doc,
  extent,
  mapBounds
) {
  // Calculate centroid in Cape Lo coordinates
  const centroid = calculateCentroid(parcelCoords);

  // Check if centroid is inside polygon
  const centroidInside = isPointInPolygon(
    [centroid.y, centroid.x],
    parcelCoords
  );

  let labelPoint;
  if (centroidInside) {
    labelPoint = centroid;
  } else {
    // Fallback: use largest inscribed circle center
    labelPoint = findLargestInscribedCircle(parcelCoords);
  }

  // Transform to PDF coordinates
  const pdfPos = transformCoords(labelPoint.y, labelPoint.x, extent, mapBounds);

  // Convert parcel to PDF coordinates for bounds checking
  const pdfParcelCoords = parcelCoords.map((c) =>
    transformCoords(c[0], c[1], extent, mapBounds)
  );

  // Calculate parcel bounding box in PDF space
  const minX = Math.min(...pdfParcelCoords.map((p) => p.x));
  const maxX = Math.max(...pdfParcelCoords.map((p) => p.x));
  const minY = Math.min(...pdfParcelCoords.map((p) => p.y));
  const maxY = Math.max(...pdfParcelCoords.map((p) => p.y));
  const parcelWidth = maxX - minX;
  const parcelHeight = maxY - minY;

  // Adaptive stand label sizing: start at 14pt, scale down to fit parcel, minimum 8pt
  const area = calculatePolygonArea(parcelCoords);
  let fontSize = 14; // Base: matches reference survey plan

  if (area > 10000) {
    fontSize = 16; // Large parcel — slightly larger
  } else if (area > 2000) {
    fontSize = 14;
  } else if (area > 500) {
    fontSize = 12;
  } else if (area > 100) {
    fontSize = 10;
  } else {
    fontSize = 8; // Very small parcel
  }
  // Cartographic hierarchy: a stand number is a feature label and must not
  // out-rank the 14 pt (~5 mm) designation title. Cap at 10 pt (~3.5 mm); the
  // fit-to-parcel logic below may still shrink it further. Mirrors the DXF cap.
  fontSize = Math.min(fontSize, 10);

  // Reserve space for edge labels (distance + bearing stacked alongside each edge)
  const edgeLabelReserve = 25;
  const maxAllowedWidth = Math.max(15, parcelWidth - edgeLabelReserve * 2);
  const maxAllowedHeight = Math.max(10, parcelHeight - edgeLabelReserve * 2);
  const maxWidthRatio = maxAllowedWidth * 0.5;
  const maxHeightRatio = maxAllowedHeight * 0.5;

  // Iteratively reduce font size until label fits within constrained bounds
  let labelWidth = doc.widthOfString(standNumber, {
    font: "Helvetica-Bold",
    fontSize,
  });
  let labelHeight = fontSize * 1.2;

  while (
    (labelWidth > maxWidthRatio || labelHeight > maxHeightRatio) &&
    fontSize > 8
  ) {
    fontSize -= 1;
    labelWidth = doc.widthOfString(standNumber, {
      font: "Helvetica-Bold",
      fontSize,
    });
    labelHeight = fontSize * 1.2;
  }

  return {
    x: pdfPos.x - labelWidth / 2,
    y: pdfPos.y - labelHeight / 2,
    fontSize,
    width: labelWidth,
    height: labelHeight,
  };
}

/**
 * Calculate polygon area (simple method for sizing)
 */
/**
 * Calculate beacon label position inside parcel (toward centroid)
 */
/**
 * Calculate beacon label position along beacon-to-centroid direction
 * Ensures label is inside parcel, clear of beacon circle, and away from edges
 *
 * STRATEGY:
 * 1. Calculate direction vector from beacon center to parcel centroid
 * 2. Try multiple offset distances along this direction
 * 3. For each offset, validate label bounding box is fully inside parcel
 * 4. Ensure minimum clearance from beacon circle and parcel edges
 * 5. Return first valid position, or null if none found
 */
/**
 * ENHANCED: Multi-strategy beacon label positioning for all parcel geometries
 * Analyzes parcel shape and tries multiple search strategies to find valid positions
 * Particularly effective for narrow rectangular parcels where centroid-directed fails
 */
function calculateBeaconLabelPositionInsideParcel(
  beaconPos,
  parcelCoords,
  beaconName,
  doc,
  extent,
  mapBounds,
  labelText,
  fontSize,
  beaconRadius,
  logger,
  collisionDetector = null
) {
  if (!logger) {
    logger = console;
  }

  logger.info(
    `[LABEL-PLACEMENT] 🎯 Starting for beacon "${beaconName}", label "${labelText}"`
  );
  logger.info(
    `[LABEL-PLACEMENT] Beacon position: (${beaconPos.x.toFixed(
      2
    )}, ${beaconPos.y.toFixed(2)})`
  );

  // Calculate label dimensions
  const labelWidth = doc.widthOfString(labelText, { size: fontSize });
  const labelHeight = fontSize * 1.2;
  logger.info(
    `[LABEL-PLACEMENT] Label dimensions: ${labelWidth.toFixed(
      2
    )}pt × ${labelHeight.toFixed(2)}pt`
  );

  // STRATEGY 1: Analyze parcel geometry to determine optimal search directions
  const geometryAnalysis = analyzeParcelGeometryForLabeling(
    parcelCoords,
    beaconPos,
    logger
  );

  // STRATEGY 2: Generate comprehensive search directions based on geometry
  const searchDirections = generateSearchDirections(
    geometryAnalysis,
    beaconPos,
    parcelCoords,
    logger
  );

  // STRATEGY 3: Try each search direction with multiple offset distances
  const minOffset = beaconRadius + 0.5; // Minimum: 0.5pt clearance from beacon circle
  const maxOffset = beaconRadius * 8; // Maximum: 8× radius for wide search
  const steps = 15; // Try 15 positions along each direction

  logger.info(
    `[LABEL-PLACEMENT] Trying ${
      searchDirections.length
    } directions × ${steps} offsets = ${
      searchDirections.length * steps
    } positions`
  );

  let _firstValidFallback = null; // First parcel-valid position (collision tolerated)

  for (const direction of searchDirections) {
    for (let i = 0; i < steps; i++) {
      const offset = minOffset + (maxOffset - minOffset) * (i / (steps - 1));

      // Calculate label center position
      const centerX = beaconPos.x + direction.dx * offset;
      const centerY = beaconPos.y + direction.dy * offset;

      // Convert to top-left corner for rendering
      const labelX = centerX - labelWidth / 2;
      const labelY = centerY - labelHeight / 2;

      // Validate: Label must be fully inside parcel
      if (
        !isBeaconLabelInsideParcel(
          labelX,
          labelY,
          labelWidth,
          labelHeight,
          parcelCoords
        )
      ) {
        continue;
      }

      // Validate: Label must not overlap beacon circle
      const closestX = Math.max(
        labelX,
        Math.min(beaconPos.x, labelX + labelWidth)
      );
      const closestY = Math.max(
        labelY,
        Math.min(beaconPos.y, labelY + labelHeight)
      );
      const distToBeacon = Math.sqrt(
        Math.pow(closestX - beaconPos.x, 2) +
          Math.pow(closestY - beaconPos.y, 2)
      );

      if (distToBeacon < beaconRadius + 0.5) {
        continue;
      }

      // Validate: Check minimum distance from parcel edges (relaxed for suffix labels)
      let minEdgeDist = Infinity;
      const labelCorners = [
        { x: labelX, y: labelY },
        { x: labelX + labelWidth, y: labelY },
        { x: labelX, y: labelY + labelHeight },
        { x: labelX + labelWidth, y: labelY + labelHeight },
      ];

      for (const corner of labelCorners) {
        for (let j = 0; j < parcelCoords.length - 1; j++) {
          const dist = distanceFromPointToSegmentPDF(
            corner,
            parcelCoords[j],
            parcelCoords[j + 1]
          );
          minEdgeDist = Math.min(minEdgeDist, dist);
        }
      }

      // Accept if at least 0.5pt clearance from edges (relaxed from 1pt)
      if (minEdgeDist >= 0.5) {
        // Pass 1: prefer collision-free positions
        if (!collisionDetector || !collisionDetector.hasCollision(labelX, labelY, labelWidth, labelHeight, 1)) {
          logger.info(
            `[LABEL-PLACEMENT] ✅ VALID POSITION (collision-free): direction="${
              direction.name
            }", offset=${offset.toFixed(1)}pt, clearance=${minEdgeDist.toFixed(
              1
            )}pt`
          );
          return { x: labelX, y: labelY };
        }
        // Store first valid-but-colliding position as fallback
        if (!_firstValidFallback) {
          _firstValidFallback = { x: labelX, y: labelY };
        }
      }
    }
  }

  // Pass 2: return first parcel-valid position even if it collides
  if (_firstValidFallback) {
    logger.info(
      `[LABEL-PLACEMENT] ⚡ Using fallback position (collision tolerated) for "${beaconName}"`
    );
    return _firstValidFallback;
  }

  logger.info(
    `[LABEL-PLACEMENT] ❌ NO VALID POSITION FOUND after trying ${
      searchDirections.length * steps
    } positions`
  );
  return null;
}

/**
 * Analyze parcel geometry to determine shape characteristics
 * Returns: { centroid, isNarrow, longAxisAngle, shortAxisLength, aspectRatio }
 */
function analyzeParcelGeometryForLabeling(parcelCoords, beaconPos, logger) {
  // Calculate centroid
  const centroid = calculateCentroidFromPDFCoords(parcelCoords);

  // Calculate bounding box to determine aspect ratio
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity;
  for (const coord of parcelCoords) {
    minX = Math.min(minX, coord.x);
    maxX = Math.max(maxX, coord.x);
    minY = Math.min(minY, coord.y);
    maxY = Math.max(maxY, coord.y);
  }

  const width = maxX - minX;
  const height = maxY - minY;
  const aspectRatio = Math.max(width, height) / Math.min(width, height);
  const isNarrow = aspectRatio > 2.5; // Narrow if aspect ratio > 2.5:1

  // Determine long axis angle (for narrow parcels)
  const longAxisAngle = width > height ? 0 : Math.PI / 2; // 0° for horizontal, 90° for vertical
  const shortAxisLength = Math.min(width, height);

  logger.info(
    `[GEOMETRY] Parcel analysis: ${width.toFixed(1)}×${height.toFixed(
      1
    )}pt, aspect=${aspectRatio.toFixed(1)}, narrow=${isNarrow}`
  );

  return { centroid, isNarrow, longAxisAngle, shortAxisLength, aspectRatio };
}

/**
 * Generate search directions based on parcel geometry
 * For narrow parcels: prioritize directions along long axis
 * For regular parcels: prioritize direction toward centroid
 */
function generateSearchDirections(geometry, beaconPos, parcelCoords, logger) {
  const directions = [];

  // PRIORITY 1: Direction toward centroid (always try this first)
  const toCentroidDx = geometry.centroid.x - beaconPos.x;
  const toCentroidDy = geometry.centroid.y - beaconPos.y;
  const toCentroidDist = Math.sqrt(
    toCentroidDx * toCentroidDx + toCentroidDy * toCentroidDy
  );

  if (toCentroidDist > 0) {
    directions.push({
      name: "toward-centroid",
      dx: toCentroidDx / toCentroidDist,
      dy: toCentroidDy / toCentroidDist,
      priority: 1,
    });
  }

  // PRIORITY 2: For narrow parcels, try directions along long axis
  if (geometry.isNarrow) {
    // Long axis directions (parallel to long edge)
    const longAxisDx = Math.cos(geometry.longAxisAngle);
    const longAxisDy = Math.sin(geometry.longAxisAngle);

    directions.push(
      {
        name: "along-long-axis-positive",
        dx: longAxisDx,
        dy: longAxisDy,
        priority: 2,
      },
      {
        name: "along-long-axis-negative",
        dx: -longAxisDx,
        dy: -longAxisDy,
        priority: 2,
      }
    );

    logger.info(
      `[GEOMETRY] Narrow parcel detected - adding long-axis search directions`
    );
  }

  // PRIORITY 3: Find nearest parcel edge and try perpendicular inward direction
  const nearestEdge = findNearestParcelEdge(beaconPos, parcelCoords);
  if (nearestEdge) {
    // Calculate perpendicular to edge, pointing inward
    const edgeDx = nearestEdge.end.x - nearestEdge.start.x;
    const edgeDy = nearestEdge.end.y - nearestEdge.start.y;
    const edgeLength = Math.sqrt(edgeDx * edgeDx + edgeDy * edgeDy);

    if (edgeLength > 0) {
      // Perpendicular vectors (rotate 90°)
      const perp1Dx = -edgeDy / edgeLength;
      const perp1Dy = edgeDx / edgeLength;
      const perp2Dx = edgeDy / edgeLength;
      const perp2Dy = -edgeDx / edgeLength;

      // Test which perpendicular points toward centroid (inward)
      const dot1 = perp1Dx * toCentroidDx + perp1Dy * toCentroidDy;
      const dot2 = perp2Dx * toCentroidDx + perp2Dy * toCentroidDy;

      if (dot1 > dot2) {
        directions.push({
          name: "perpendicular-to-edge",
          dx: perp1Dx,
          dy: perp1Dy,
          priority: 3,
        });
      } else {
        directions.push({
          name: "perpendicular-to-edge",
          dx: perp2Dx,
          dy: perp2Dy,
          priority: 3,
        });
      }
    }
  }

  // PRIORITY 4: Try 8 cardinal/diagonal directions as fallback
  const cardinalDirections = [
    { name: "east", dx: 1, dy: 0, priority: 4 },
    { name: "northeast", dx: 0.707, dy: -0.707, priority: 4 },
    { name: "north", dx: 0, dy: -1, priority: 4 },
    { name: "northwest", dx: -0.707, dy: -0.707, priority: 4 },
    { name: "west", dx: -1, dy: 0, priority: 4 },
    { name: "southwest", dx: -0.707, dy: 0.707, priority: 4 },
    { name: "south", dx: 0, dy: 1, priority: 4 },
    { name: "southeast", dx: 0.707, dy: 0.707, priority: 4 },
  ];

  directions.push(...cardinalDirections);

  // Sort by priority (lower number = higher priority)
  directions.sort((a, b) => a.priority - b.priority);

  logger.info(
    `[GEOMETRY] Generated ${
      directions.length
    } search directions, priorities: ${directions
      .map((d) => d.name)
      .join(", ")}`
  );

  return directions;
}

/**
 * Find the nearest parcel edge to the beacon position
 */
function findNearestParcelEdge(beaconPos, parcelCoords) {
  let minDist = Infinity;
  let nearestEdge = null;

  for (let i = 0; i < parcelCoords.length - 1; i++) {
    const start = parcelCoords[i];
    const end = parcelCoords[i + 1];
    const dist = distanceFromPointToSegmentPDF(beaconPos, start, end);

    if (dist < minDist) {
      minDist = dist;
      nearestEdge = { start, end, distance: dist };
    }
  }

  return nearestEdge;
}

function calculateSuffixBeaconLabelOnEdge(
  beaconPos,
  parcelPdfCoords,
  labelText,
  doc,
  scale,
  beaconRadius,
  fontSize,
  collisionDetector = null
) {
  if (!Array.isArray(parcelPdfCoords) || parcelPdfCoords.length < 3) return null;
  if (!labelText) return null;

  const nRaw = parcelPdfCoords.length;
  const last = parcelPdfCoords[nRaw - 1];
  const first = parcelPdfCoords[0];
  const isClosed =
    last &&
    first &&
    Math.abs(last.x - first.x) < 0.001 &&
    Math.abs(last.y - first.y) < 0.001;
  const n = isClosed ? nRaw - 1 : nRaw;
  if (n < 3) return null;

  let bestIdx = -1;
  let bestD2 = Infinity;
  for (let i = 0; i < n; i++) {
    const v = parcelPdfCoords[i];
    const dx = v.x - beaconPos.x;
    const dy = v.y - beaconPos.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) {
      bestD2 = d2;
      bestIdx = i;
    }
  }

  const snapTol = Math.max(3, beaconRadius * 4);
  if (!Number.isFinite(bestD2) || bestD2 > snapTol * snapTol) return null;

  const labelWidth = doc.widthOfString(labelText, {
    font: "Helvetica-Bold",
    size: fontSize,
  });
  const labelHeight = fontSize * 1.2;

  const mmPerPoint = 0.352778;
  // Fixed 3mm clearance from edge line at print scale (same as edge labels)
  const distanceBaseOffset = 3 / mmPerPoint; // 3mm → pt ≈ 8.504pt

  const ring = parcelPdfCoords.slice(0, n);
  const polygon = ring.map((p) => [p.x, p.y]);
  const centroid = calculateCentroidFromPDFCoords(ring);

  const i = bestIdx;
  const forwardStart = ring[i];
  const forwardEnd = ring[(i + 1) % n];
  const backwardStart = ring[(i - 1 + n) % n];
  const backwardEnd = ring[i];

  const computeAngle = (start, end) => {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    let angle = Math.atan2(dy, dx) * (180 / Math.PI);
    if (angle > 90 || angle < -90) angle += 180;
    return angle;
  };

  const forwardAngle = computeAngle(forwardStart, forwardEnd);

  const tryEdge = (start, end, angle) => {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const len = Math.sqrt(dx * dx + dy * dy);
    if (!Number.isFinite(len) || len < 1e-6) return null;
    const tx = dx / len;
    const ty = dy / len;

    let perpX = -ty;
    let perpY = tx;
    const midX = (start.x + end.x) / 2;
    const midY = (start.y + end.y) / 2;
    const toCentroidX = centroid.x - midX;
    const toCentroidY = centroid.y - midY;
    const dot = perpX * toCentroidX + perpY * toCentroidY;
    if (dot < 0) { perpX = -perpX; perpY = -perpY; }

    const along = beaconRadius + labelWidth / 2 + 0.8;
    // Collect polygon-valid candidates, prefer collision-free
    const _candidates = [];
    const _tryCandidate = (cx, cy) => {
      if (!isPointInPolygonSimple([cx, cy], polygon)) return;
      const lx = cx - labelWidth / 2, ly = cy - labelHeight / 2;
      const noCollision = !collisionDetector || !collisionDetector.hasCollision(lx, ly, labelWidth, labelHeight, 2);
      _candidates.push({ placed: true, x: lx, y: ly, angle, noCollision });
    };
    // Primary position (inward perp)
    _tryCandidate(start.x + tx * along + perpX * distanceBaseOffset, start.y + ty * along + perpY * distanceBaseOffset);
    // Reduced offset (half clearance)
    _tryCandidate(start.x + tx * along + perpX * (distanceBaseOffset * 0.5), start.y + ty * along + perpY * (distanceBaseOffset * 0.5));
    // Directly toward centroid from vertex
    const toCx = centroid.x - start.x;
    const toCy = centroid.y - start.y;
    const toCLen = Math.sqrt(toCx * toCx + toCy * toCy) || 1;
    _tryCandidate(start.x + (toCx / toCLen) * distanceBaseOffset, start.y + (toCy / toCLen) * distanceBaseOffset);
    // Return first collision-free, or first polygon-valid
    const best = _candidates.find(c => c.noCollision) || _candidates[0];
    return best || null;
  };

  return (
    tryEdge(forwardStart, forwardEnd, forwardAngle) ||
    tryEdge(backwardStart, backwardEnd, computeAngle(backwardStart, backwardEnd)) ||
    { placed: false, x: null, y: null, angle: forwardAngle }
  );
}

function findParcelsWithBeaconVertex(beaconCoords, parcels, tolerance = 0.01) {
  if (!beaconCoords || !parcels || !Array.isArray(parcels.features)) return [];
  const by = beaconCoords[0];
  const bx = beaconCoords[1];
  if (![by, bx].every(Number.isFinite)) return [];
  const tol2 = tolerance * tolerance;
  return parcels.features.filter((p) => {
    let coords = p?.geometry?.coordinates?.[0];
    if (!Array.isArray(coords) || coords.length < 2) return false;
    if (coords.length === 1 && Array.isArray(coords[0]) && Array.isArray(coords[0][0])) coords = coords[0];
    return coords.some((coord) => {
      const dy = coord[0] - by;
      const dx = coord[1] - bx;
      return dy * dy + dx * dx < tol2;
    });
  });
}

function calculateFullBeaconLabelOutsideOnEdge(
  beaconPos,
  parcelPdfCoordsList,
  labelText,
  doc,
  scale,
  beaconRadius,
  fontSize,
  fontFamily,
  collisionDetector
) {
  if (!Array.isArray(parcelPdfCoordsList) || parcelPdfCoordsList.length === 0)
    return null;
  if (!labelText) return null;

  const labelWidth = doc.widthOfString(labelText, {
    font: fontFamily,
    size: fontSize,
  });
  const labelHeight = fontSize * 1.2;

  const scaleValue = Number(scale?.value) || 500;
  const groundClearanceMeters = 1.5;
  const mmPerPoint = 0.352778;
  const clearanceOnPageMM = groundClearanceMeters * 1000 * (1 / scaleValue);
  const clearanceOnPagePt = clearanceOnPageMM / mmPerPoint;
  const distanceBaseOffset = Math.max(1.5, Math.min(6, clearanceOnPagePt));

  const snapTol = Math.max(3, beaconRadius * 4);
  const offsetMultipliers = [1, 1.25, 1.5, 1.8, 2.1];

  const parsed = [];
  for (const parcelPdfCoords of parcelPdfCoordsList) {
    if (!Array.isArray(parcelPdfCoords) || parcelPdfCoords.length < 3) continue;

    const nRaw = parcelPdfCoords.length;
    const last = parcelPdfCoords[nRaw - 1];
    const first = parcelPdfCoords[0];
    const isClosed =
      last &&
      first &&
      Math.abs(last.x - first.x) < 0.001 &&
      Math.abs(last.y - first.y) < 0.001;
    const n = isClosed ? nRaw - 1 : nRaw;
    if (n < 3) continue;

    const ring = parcelPdfCoords.slice(0, n);
    const polygon = ring.map((p) => [p.x, p.y]);
    const centroid = calculateCentroidFromPDFCoords(ring);
    parsed.push({ ring, polygon, centroid, n });
  }

  if (parsed.length === 0) return null;

  const isInsideAnyIncidentParcel = (x, y) => {
    for (const p of parsed) {
      if (isPointInPolygonSimple([x, y], p.polygon)) return true;
    }
    return false;
  };

  for (const p of parsed) {
    const ring = p.ring;
    const polygon = p.polygon;
    const centroid = p.centroid;
    const n = p.n;

    let bestIdx = -1;
    let bestD2 = Infinity;
    for (let i = 0; i < n; i++) {
      const v = ring[i];
      const dx = v.x - beaconPos.x;
      const dy = v.y - beaconPos.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestIdx = i;
      }
    }
    if (!Number.isFinite(bestD2) || bestD2 > snapTol * snapTol) continue;

    const i = bestIdx;
    const forwardStart = ring[i];
    const forwardEnd = ring[(i + 1) % n];
    const backwardStart = ring[(i - 1 + n) % n];
    const backwardEnd = ring[i];

    const computeOutward = (start, end) => {
      const dx = end.x - start.x;
      const dy = end.y - start.y;
      const len = Math.sqrt(dx * dx + dy * dy);
      if (!Number.isFinite(len) || len < 1e-6) return null;
      const tx = dx / len;
      const ty = dy / len;
      let perpX = -ty;
      let perpY = tx;
      const midX = (start.x + end.x) / 2;
      const midY = (start.y + end.y) / 2;
      const toCentroidX = centroid.x - midX;
      const toCentroidY = centroid.y - midY;
      const dot = perpX * toCentroidX + perpY * toCentroidY;
      if (dot > 0) {
        perpX = -perpX;
        perpY = -perpY;
      }
      return { dx: perpX, dy: perpY };
    };

    const outF = computeOutward(forwardStart, forwardEnd);
    const outB = computeOutward(backwardStart, backwardEnd);
    const directions = [];
    if (outF) directions.push(outF);
    if (outB) directions.push(outB);
    if (outF && outB) {
      const bx = outF.dx + outB.dx;
      const by = outF.dy + outB.dy;
      const bl = Math.sqrt(bx * bx + by * by);
      if (Number.isFinite(bl) && bl > 1e-6) {
        directions.push({ dx: bx / bl, dy: by / bl });
      }
    }

    for (const dir of directions) {
      for (const mult of offsetMultipliers) {
        const push =
          (beaconRadius + distanceBaseOffset + labelHeight * 0.5 + 0.8) * mult;
        const centerX = beaconPos.x + dir.dx * push;
        const centerY = beaconPos.y + dir.dy * push;
        if (isInsideAnyIncidentParcel(centerX, centerY)) continue;

        const x = centerX - labelWidth / 2;
        const y = centerY - labelHeight / 2;
        if (
          collisionDetector &&
          collisionDetector.hasCollision(x, y, labelWidth, labelHeight)
        ) {
          continue;
        }
        return { x, y };
      }
    }
  }

  return null;
}

/**
 * Validate label bounding box is fully inside parcel
 */
function isLabelInsideParcel(
  labelBox,
  parcelCoords,
  extent,
  mapBounds,
  buffer = 5
) {
  // Convert buffer from mm to Cape Lo meters
  const bufferMeters =
    (buffer * 0.001 * (extent.maxY - extent.minY)) / mapBounds.width;

  // Check all 4 corners of label bounding box
  const corners = [
    { x: labelBox.x, y: labelBox.y },
    { x: labelBox.x + labelBox.width, y: labelBox.y },
    { x: labelBox.x, y: labelBox.y + labelBox.height },
    { x: labelBox.x + labelBox.width, y: labelBox.y + labelBox.height },
  ];

  for (const corner of corners) {
    // Transform PDF coords back to Cape Lo
    const capeLoY =
      extent.minY +
      ((corner.x - mapBounds.x) / mapBounds.width) *
        (extent.maxY - extent.minY);
    const capeLoX =
      extent.maxX -
      ((corner.y - mapBounds.y) / mapBounds.height) *
        (extent.maxX - extent.minX);

    // Check if point is inside polygon with buffer
    let inside = false;
    const polygon = parcelCoords;

    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const [yi, xi] = polygon[i];
      const [yj, xj] = polygon[j];

      const intersect =
        xi > capeLoX !== xj > capeLoX &&
        capeLoY < ((yj - yi) * (capeLoX - xi)) / (xj - xi) + yi;

      if (intersect) inside = !inside;
    }

    if (!inside) {
      return false;
    }
  }

  return true;
}

/**
 * Filter parcels to only those within Outside Figure boundary + buffer
 */
function filterParcelsInBoundary(
  parcels,
  outsideFigureBoundary,
  bufferMeters,
  logger
) {
  if (!outsideFigureBoundary || outsideFigureBoundary.length === 0) {
    logger.info(
      "[PDFKit] ⚠️  No Outside Figure boundary - including all parcels"
    );
    return parcels;
  }

  const filtered = parcels.features.filter((parcel) => {
    const coords = parcel?.geometry?.coordinates?.[0];
    if (!Array.isArray(coords) || coords.length < 3) return false;

    const centroid = calculateCentroid(coords);
    if (!Number.isFinite(centroid.y) || !Number.isFinite(centroid.x)) return false;

    return isPointNearPolygon(
      [centroid.y, centroid.x],
      outsideFigureBoundary,
      bufferMeters
    );
  });

  logger.info({
    msg: "[PDFKit] 🔍 Filtered parcels by Outside Figure + buffer",
    total: parcels.features.length,
    filtered: filtered.length,
    excluded: parcels.features.length - filtered.length,
    bufferMeters,
  });

  return {
    type: "FeatureCollection",
    features: filtered,
  };
}

/**
 * Filter beacons to only those within Outside Figure + buffer zone
 */
function filterBeaconsInBoundary(
  beacons,
  outsideFigureBoundary,
  bufferMeters,
  logger
) {
  if (!outsideFigureBoundary || outsideFigureBoundary.length === 0) {
    logger.info(
      "[PDFKit] ⚠️  No Outside Figure boundary - including all beacons"
    );
    return beacons;
  }

  const filtered = beacons.features.filter((beacon) => {
    const rawPoint = beacon?.geometry?.coordinates;
    if (!Array.isArray(rawPoint) || rawPoint.length < 2) return false;
    const point = normalizeCapeLoYX(rawPoint[0], rawPoint[1]); // [Y, X]
    return isPointNearPolygon(point, outsideFigureBoundary, bufferMeters);
  });

  logger.info({
    msg: "[PDFKit] 🔍 Filtered beacons by Outside Figure + buffer",
    total: beacons.features.length,
    filtered: filtered.length,
    excluded: beacons.features.length - filtered.length,
    bufferMeters,
  });

  return {
    type: "FeatureCollection",
    features: filtered,
  };
}

/**
 * Calculate extent from Outside Figure boundary with padding to ensure containment
 * Adds 5% padding to ensure polygon stays within figure bounds after centering
 */
function calculateExtentFromOutsideFigure(outsideFigureBoundary, logger) {
  if (!outsideFigureBoundary || outsideFigureBoundary.length === 0) {
    return null;
  }

  const yValues = outsideFigureBoundary.map((p) => p[0]);
  const xValues = outsideFigureBoundary.map((p) => p[1]);

  const minY = Math.min(...yValues);
  const maxY = Math.max(...yValues);
  const minX = Math.min(...xValues);
  const maxX = Math.max(...xValues);

  const width = Math.max(maxY - minY, maxX - minX);
  const height = Math.max(maxY - minY, maxX - minX);

  // Add 5% padding to ensure polygon stays within bounds after centering
  const paddingFactor = 0.05;
  const paddingY = width * paddingFactor;
  const paddingX = height * paddingFactor;

  const extent = {
    minY: Math.min(minY, minX) - paddingY,
    maxY: Math.max(maxY, maxX) + paddingY,
    minX: Math.min(minY, minX) - paddingX,
    maxX: Math.max(maxY, maxX) + paddingX,
  };

  logger.info({
    msg: "[PDFKit] 📐 Calculated extent from Outside Figure boundary (with 5% padding)",
    originalExtent: {
      minY: minY.toFixed(2),
      maxY: maxY.toFixed(2),
      minX: minX.toFixed(2),
      maxX: maxX.toFixed(2),
      width: width.toFixed(2),
      height: height.toFixed(2),
    },
    paddedExtent: extent,
    padding: {
      y: `${paddingY.toFixed(2)}m`,
      x: `${paddingX.toFixed(2)}m`,
    },
    finalSize: {
      width: `${(extent.maxY - extent.minY).toFixed(2)}m`,
      height: `${(extent.maxX - extent.minX).toFixed(2)}m`,
    },
  });

  return extent;
}

/**
 * Add GeoPDF metadata (ISO 32000 standard)
 */
function addGeoreferencingMetadata(doc, projection, extent) {
  // Add custom metadata for georeferencing
  // This follows Adobe's GeoPDF specification
  doc.info.Keywords = `GeoPDF, ${projection}, Survey Plan`;
  doc.info.Subject = `Georeferenced Survey Plan in ${projection}`;

  // Store extent in custom metadata
  doc.info.GeoPDF_Projection = projection;
  doc.info.GeoPDF_Extent = `${extent.minY},${extent.minX},${extent.maxY},${extent.maxX}`;
  doc.info.GeoPDF_Units = "meters";

  return doc;
}

/**
 * Draw map border
 */
function drawMapBorder(doc, bounds) {
  doc.save();
  doc
    .rect(bounds.x, bounds.y, bounds.width, bounds.height)
    .lineWidth(1.5)
    .strokeColor("#000000")
    .stroke();
  doc.restore();
}

/**
 * Verify polygon containment within map bounds and log status
 */
function verifyPolygonContainment(coordinates, extent, mapBounds, logger) {
  let minX = Infinity,
    maxX = -Infinity;
  let minY = Infinity,
    maxY = -Infinity;
  let violationCount = 0;

  // Calculate polygon bounds in PDF coordinates
  coordinates.forEach((vertex, index) => {
    const point = transformCoords(vertex[0], vertex[1], extent, mapBounds);
    minX = Math.min(minX, point.x);
    maxX = Math.max(maxX, point.x);
    minY = Math.min(minY, point.y);
    maxY = Math.max(maxY, point.y);

    // Check if vertex is outside bounds
    const isOutside =
      point.x < mapBounds.x ||
      point.x > mapBounds.x + mapBounds.width ||
      point.y < mapBounds.y ||
      point.y > mapBounds.y + mapBounds.height;

    if (isOutside) {
      violationCount++;
      if (violationCount <= 3) {
        logger.warn({
          msg: `[PDFKit] ⚠️ Outside Figure vertex ${index} exceeds map boundary`,
          vertex: { y: vertex[0], x: vertex[1] },
          pdfPoint: { x: point.x.toFixed(2), y: point.y.toFixed(2) },
          violations: {
            left: point.x < mapBounds.x,
            right: point.x > mapBounds.x + mapBounds.width,
            top: point.y < mapBounds.y,
            bottom: point.y > mapBounds.y + mapBounds.height,
          },
        });
      }
    }
  });

  const polygonWidth = maxX - minX;
  const polygonHeight = maxY - minY;
  const boundaryWidth = mapBounds.width;
  const boundaryHeight = mapBounds.height;
  const isContained = violationCount === 0;

  logger.info({
    msg: "[PDFKit] 📐 Outside Figure polygon containment verification",
    contained: isContained,
    violations: violationCount,
    polygonBounds: {
      x: `${minX.toFixed(2)} - ${maxX.toFixed(2)} (${polygonWidth.toFixed(
        2
      )}pt)`,
      y: `${minY.toFixed(2)} - ${maxY.toFixed(2)} (${polygonHeight.toFixed(
        2
      )}pt)`,
    },
    mapBounds: {
      x: `${mapBounds.x.toFixed(2)} - ${(mapBounds.x + mapBounds.width).toFixed(
        2
      )} (${boundaryWidth.toFixed(2)}pt)`,
      y: `${mapBounds.y.toFixed(2)} - ${(
        mapBounds.y + mapBounds.height
      ).toFixed(2)} (${boundaryHeight.toFixed(2)}pt)`,
    },
    utilization: {
      width: `${((polygonWidth / boundaryWidth) * 100).toFixed(1)}%`,
      height: `${((polygonHeight / boundaryHeight) * 100).toFixed(1)}%`,
    },
  });

  return isContained;
}

/**
 * Render Outside Figure boundary polygon from normalized GeoJSON
 * Enforces containment within map boundary
 */
function renderOutsideFigureBoundary(
  doc,
  outsideFigure,
  extent,
  mapBounds,
  logger,
  scale = null,
  labelMetrics = null
) {
  if (
    !outsideFigure ||
    !outsideFigure.features ||
    outsideFigure.features.length === 0
  ) {
    logger.info("[PDFKit] ⚠️ No Outside Figure boundary to render");
    return;
  }

  const feature = outsideFigure.features[0];
  if (!feature || feature.geometry.type !== "Polygon") {
    logger.warn("[PDFKit] ⚠️ Outside Figure is not a Polygon");
    return;
  }

  const coordinates = feature.geometry.coordinates[0]; // Outer ring
  logger.info(
    `[PDFKit] 🔷 Rendering Outside Figure boundary (${coordinates.length} vertices)...`
  );

  // Verify polygon containment (extent padding should ensure this)
  const isContained = verifyPolygonContainment(
    coordinates,
    extent,
    mapBounds,
    logger
  );

  if (!isContained) {
    logger.warn(
      "[PDFKit] ⚠️ Outside Figure polygon exceeds map boundary despite extent padding - may need larger padding factor"
    );
  }

  // Debug: Log first vertex transformation
  const firstVertex = coordinates[0];
  // COORDINATE ORDER FIX: GeoJSON coordinates are [Y, X] (Westing, Southing)
  // transformCoords expects (y, x) parameters
  const firstPoint = transformCoords(
    firstVertex[0],
    firstVertex[1],
    extent,
    mapBounds
  );
  logger.info({
    msg: "[PDFKit] 🔍 Outside Figure first vertex",
    normalized: { y: firstVertex[0], x: firstVertex[1] },
    pdf: { x: firstPoint.x, y: firstPoint.y },
    extent,
    mapBounds,
  });

  doc.save();

  // Start from first vertex [y, x] (Cape Lo coordinates)
  doc.moveTo(firstPoint.x, firstPoint.y);

  // Draw all vertices
  coordinates.slice(1).forEach((vertex) => {
    // GeoJSON format: [Y=Westing, X=Southing]
    const point = transformCoords(vertex[0], vertex[1], extent, mapBounds);
    doc.lineTo(point.x, point.y);
  });

  // Close the polygon
  doc.closePath();

  // Style: crisp 0.8pt boundary matching surveyed parcels
  doc
    .lineWidth(0.8)
    .strokeColor("#000000")
    .fillColor("#FFFFFF", 0.9)
    .fillAndStroke();

  doc.restore();

  // Draw beacon circles at each outside figure vertex (skip closing duplicate)
  // Log-scaled beacon sizing: matches renderBeacons for consistent appearance
  const _ofSv = Number(scale?.value) || 1000;
  const _ofPtPerMM = 72 / 25.4;
  const _ofScaleFactor = 1 + 0.15 * Math.log10(Math.max(500, _ofSv) / 500);
  let _ofRadius = 0.75 * _ofScaleFactor * _ofPtPerMM;
  _ofRadius = Math.max(1.8, Math.min(3.0, _ofRadius));
  const _ofLineWidth = 0.8; // Match boundary line width

  const ofCoords = coordinates;
  const ofUnique = ofCoords[0][0] === ofCoords[ofCoords.length - 1][0] &&
    ofCoords[0][1] === ofCoords[ofCoords.length - 1][1]
    ? ofCoords.slice(0, -1)
    : ofCoords;
  ofUnique.forEach((vertex) => {
    const pt = transformCoords(vertex[0], vertex[1], extent, mapBounds);
    doc
      .circle(pt.x, pt.y, _ofRadius)
      .lineWidth(_ofLineWidth)
      .fillColor("#FFFFFF")
      .strokeColor("#000000")
      .fillAndStroke();
  });

  logger.info(
    `[PDFKit] ✅ Outside Figure boundary rendered (extent-padded for containment)`
  );

  // Render vertex labels (beacon names) outside the polygon
  if (feature.properties && feature.properties.vertices) {
    renderOutsideFigureVertexLabels(
      doc,
      coordinates,
      feature.properties.vertices,
      extent,
      mapBounds,
      logger,
      scale,
      labelMetrics
    );
  } else {
    logger.info(
      "[PDFKit] ℹ️ No vertex labels for Outside Figure (properties.vertices not found)"
    );
  }
}

/**
 * Check if a point is inside a polygon (ray casting algorithm)
 * @param {Object} point - {x, y} in PDF coordinates
 * @param {Array} polygon - Array of [y, x] coordinates in Cape Lo
 * @param {Object} extent - Cape Lo extent for coordinate transformation
 * @param {Object} mapBounds - PDF map bounds for coordinate transformation
 */
/**
 * Render beacon circles and name labels at each vertex of the Outside Figure polygon
 * Uses topologically-aware labeling: labels positioned outside polygon (no leader lines)
 * Integrates with the comprehensive labeling system's rendering order (Step 1)
 */
function renderOutsideFigureVertexLabels(
  doc,
  coordinates,
  vertices,
  extent,
  mapBounds,
  logger,
  scale = null,
  labelMetrics = null
) {
  logger.info(
    `[PDFKit] 🏷️ [TOPOLOGICAL LABELING] Rendering ${vertices.length} vertex beacons and labels for Outside Figure...`
  );
  logger.info(
    `[PDFKit] 🔧 DEBUG: minOffset=30pt, maxOffset=80pt, BOUNDARY_BUFFER=10pt`
  );

  // FIELD READABILITY: Beacon label font size for arm's length reading
  const fontSize = 10; // Bold 10pt — readable without oversized leader lines
  // Log-scaled beacon circle sizing (matches renderBeacons)
  const _vlSv = Number(scale?.value) || 1000;
  const _vlPtMM = 72 / 25.4;
  const _vlScaleFactor = 1 + 0.15 * Math.log10(Math.max(500, _vlSv) / 500);
  let beaconRadius = 0.75 * _vlScaleFactor * _vlPtMM;
  beaconRadius = Math.max(1.8, Math.min(3.0, beaconRadius));
  const beaconLineWidth = 0.8; // Match boundary line width
  const minOffset = beaconRadius + 4; // Tight to circle — avoids excessively long leader lines
  const maxOffset = 60; // Maximum offset to try (points)
  const offsetStep = 3; // Step size for increasing offset (points)
  const BOUNDARY_BUFFER = 3; // Minimum clearance from polygon boundary (points)
  // A label must stay inside the map frame, with a little air, so it never
  // touches or crosses the sheet margin line.
  const FRAME_INSET = 4;
  // mapBounds here is the figure box (title band already taken off), not the
  // frame, so the frame comes from the page.
  const _frame = calculateMapBounds(doc.page.width, doc.page.height).main;
  const insideFrame = (r) =>
    r.x >= _frame.x + FRAME_INSET &&
    r.y >= _frame.y + FRAME_INSET &&
    r.x + r.width <= _frame.x + _frame.width - FRAME_INSET &&
    r.y + r.height <= _frame.y + _frame.height - FRAME_INSET;

  logger.info(
    `[PDFKit] 🔧 DEBUG: Actual values - minOffset=${minOffset}, maxOffset=${maxOffset}, BOUNDARY_BUFFER=${BOUNDARY_BUFFER}`
  );

  // The figure's outline in PDF space. A label must lie WHOLLY outside it: the
  // nine-point test below can miss a box that straddles an edge between sample
  // points, so this one also catches an outline crossing the box.
  const _figPdf = coordinates.map((c) => transformCoords(c[0], c[1], extent, mapBounds));
  const straddlesFigure = (r) => rectangleOverlapsPolygon(r, _figPdf, 0.5);

  // Calculate polygon centroid to determine outward direction
  let sumY = 0,
    sumX = 0;
  coordinates.forEach((coord) => {
    sumY += coord[0];
    sumX += coord[1];
  });
  const centroidY = sumY / coordinates.length;
  const centroidX = sumX / coordinates.length;

  doc.save();

  // STEP 1: Draw beacon circles at each vertex
  logger.info(
    `[PDFKit] 🔴 Drawing beacon circles at ${vertices.length} vertices...`
  );
  doc.lineWidth(beaconLineWidth).strokeColor("#000000");

  vertices.forEach((vertex, index) => {
    if (!vertex.name || index >= coordinates.length) return;

    const coord = coordinates[index];
    const point = transformCoords(coord[0], coord[1], extent, mapBounds);

    // Draw beacon circle (hollow circle with black outline)
    doc
      .circle(point.x, point.y, beaconRadius)
      .fillColor("#FFFFFF")
      .fillAndStroke();
  });

  // STEP 2: Draw leader lines and labels positioned outside polygon
  logger.info(
    `[PDFKit] 🏷️ Positioning labels outside polygon with leader lines...`
  );
  doc.fontSize(fontSize).fillColor("#000000").font("Helvetica-Bold");

  vertices.forEach((vertex, index) => {
    if (!vertex.name || index >= coordinates.length) return;

    const coord = coordinates[index];
    const point = transformCoords(coord[0], coord[1], extent, mapBounds);

    // Calculate direction away from centroid (in Cape Lo space for accuracy)
    const dy = coord[0] - centroidY;
    const dx = coord[1] - centroidX;
    const distance = Math.sqrt(dx * dx + dy * dy);

    if (distance === 0) return; // Skip if vertex is at centroid (shouldn't happen)

    // Normalize direction
    const dirY = dy / distance;
    const dirX = dx / distance;

    // Measure text dimensions
    const textWidth = doc.widthOfString(vertex.name);
    const textHeight = fontSize;
    const padding = 2;
    const labelWidth = textWidth + padding * 2;
    const labelHeight = textHeight + padding * 2;

    // Try increasing offsets until label is completely outside polygon AND clear of beacon circle
    let labelX, labelY, labelRect;
    let currentOffset = minOffset;
    let foundValidPosition = false;

    // Distance first, bearing second: the label's NEAR edge starts LABEL_GAP off
    // the beacon circle, measured along the bearing it is actually placed on, and
    // each distance is tried straight out and then fanned either way before any
    // of it is tried further out. The label belongs to one beacon and has to
    // read as such; it used to be centred a fixed 6pt out and then pushed until
    // its whole box was BOUNDARY_BUFFER clear of every boundary -- including the
    // one its own beacon sits on -- which put short names 20pt and more away.
    const LABEL_GAP = 2.5;
    // The bearing starts from the LOCAL outside of the corner -- the bisector of
    // the two edges meeting at this vertex, flipped to whichever side is outside
    // the figure -- not from the centroid, which on an elongated figure points
    // along or into the boundary at a vertex part way down a side.
    let baseAng = Math.atan2(-dirY, dirX); // PDF space: y runs down; centroid fallback
    {
      const nRing = coordinates.length > 1 &&
        coordinates[0][0] === coordinates[coordinates.length - 1][0] &&
        coordinates[0][1] === coordinates[coordinates.length - 1][1]
        ? coordinates.length - 1 : coordinates.length;
      if (nRing >= 3 && index < nRing) {
        const pc = coordinates[(index - 1 + nRing) % nRing];
        const nc = coordinates[(index + 1) % nRing];
        const pp = transformCoords(pc[0], pc[1], extent, mapBounds);
        const np = transformCoords(nc[0], nc[1], extent, mapBounds);
        const u1x = pp.x - point.x, u1y = pp.y - point.y;
        const u2x = np.x - point.x, u2y = np.y - point.y;
        const l1 = Math.hypot(u1x, u1y), l2 = Math.hypot(u2x, u2y);
        if (l1 > 1e-6 && l2 > 1e-6) {
          let bx = u1x / l1 + u2x / l2, by = u1y / l1 + u2y / l2;
          const bl = Math.hypot(bx, by);
          if (bl < 1e-3) { bx = -u1y / l1; by = u1x / l1; } else { bx /= bl; by /= bl; }
          // bx,by points into the corner's wedge. Outside is the other way unless
          // the wedge is the outside (a reflex corner): probe to find out.
          const probe = (sx) => isPointInsidePolygonPDF(
            { x: point.x + sx * bx * 4, y: point.y + sx * by * 4 }, coordinates, extent, mapBounds);
          const sgn = probe(-1) && !probe(1) ? 1 : -1;
          baseAng = Math.atan2(sgn * by, sgn * bx);
        }
      }
    }
    const fan = [0, 22, -22, 45, -45, 70, -70].map((d) => (d * Math.PI) / 180);
    const maxRing = Math.ceil((maxOffset - minOffset) / 2);

    search:
    for (let ring = 0; ring <= maxRing; ring++) {
      for (const da of fan) {
        const ang = baseAng + da;
        const ux = Math.cos(ang), uy = Math.sin(ang);
        const reach = (Math.abs(ux) * labelWidth + Math.abs(uy) * labelHeight) / 2;
        const off = beaconRadius + LABEL_GAP + reach + ring * 2;

        labelX = point.x + ux * off;
        labelY = point.y + uy * off;
        const rect = {
          x: labelX - labelWidth / 2,
          y: labelY - labelHeight / 2,
          width: labelWidth,
          height: labelHeight,
        };

        // Completely outside the polygon, inside the frame, and clear of every
        // boundary by BOUNDARY_BUFFER.
        if (
          !isRectOverlappingPolygon(rect, coordinates, extent, mapBounds) &&
          !straddlesFigure(rect) &&
          insideFrame(rect) &&
          isRectClearOfPolygonBoundary(rect, coordinates, extent, mapBounds, BOUNDARY_BUFFER)
        ) {
          labelRect = rect;
          currentOffset = off;
          foundValidPosition = true;
          logger.info(
            `[PDFKit] ✅ Vertex ${vertex.name}: positioned ${off.toFixed(1)}pt from its beacon (bearing ${Math.round((da * 180) / Math.PI)}° off outward)`
          );
          break search;
        }
      }
    }

    // ENFORCE: If no valid position found, force label further out
    if (!foundValidPosition) {
      logger.warn(
        `[PDFKit] ⚠️ Vertex ${vertex.name}: could not find valid position in range ${minOffset}-${maxOffset}pt`
      );
      logger.warn(
        `[PDFKit] 🔄 Trying alternative strategy: testing all 8 cardinal directions`
      );

      // Try all 8 cardinal directions (N, NE, E, SE, S, SW, W, NW) to find one that works
      const directions = [
        { dirX: 0, dirY: 1, name: "N" }, // North
        { dirX: 1, dirY: 1, name: "NE" }, // Northeast
        { dirX: 1, dirY: 0, name: "E" }, // East
        { dirX: 1, dirY: -1, name: "SE" }, // Southeast
        { dirX: 0, dirY: -1, name: "S" }, // South
        { dirX: -1, dirY: -1, name: "SW" }, // Southwest
        { dirX: -1, dirY: 0, name: "W" }, // West
        { dirX: -1, dirY: 1, name: "NW" }, // Northwest
      ];

      let bestDirection = null;
      let bestOffset = maxOffset + 20; // Start with large offset

      // Prefer a spot with the full boundary clearance; relax only if none exists.
      for (const _buf of [BOUNDARY_BUFFER, 3, 0]) {
      if (bestDirection && (bestDirection.offset <= 30 || _buf === 0)) break;
      for (const dir of directions) {
        // Normalize direction
        const len = Math.sqrt(dir.dirX * dir.dirX + dir.dirY * dir.dirY);
        const normDirX = dir.dirX / len;
        const normDirY = dir.dirY / len;

        // Try this direction at increasing offsets
        for (
          let testOffset = minOffset;
          testOffset <= maxOffset + 20;
          testOffset += offsetStep
        ) {
          const testOffsetY = normDirY * testOffset;
          const testOffsetX = normDirX * testOffset;
          const testLabelX = point.x + testOffsetX;
          const testLabelY = point.y - testOffsetY;

          const testRect = {
            x: testLabelX - labelWidth / 2,
            y: testLabelY - labelHeight / 2,
            width: labelWidth,
            height: labelHeight,
          };

          if (
            !isRectOverlappingPolygon(testRect, coordinates, extent, mapBounds) &&
            !straddlesFigure(testRect) &&
            insideFrame(testRect) &&
            (_buf === 0 ||
              isRectClearOfPolygonBoundary(testRect, coordinates, extent, mapBounds, _buf))
          ) {
            // Found valid position in this direction
            if (testOffset < bestOffset) {
              bestOffset = testOffset;
              bestDirection = {
                ...dir,
                normDirX,
                normDirY,
                offset: testOffset,
              };
            }
            break; // Found valid position in this direction, try next direction
          }
        }
      }
      }

      if (bestDirection) {
        logger.info(
          `[PDFKit] ✅ Vertex ${vertex.name}: found valid position in ${bestDirection.name} direction at ${bestDirection.offset}pt`
        );
        currentOffset = bestDirection.offset;
        const offsetY = bestDirection.normDirY * currentOffset;
        const offsetX = bestDirection.normDirX * currentOffset;
        labelX = point.x + offsetX;
        labelY = point.y - offsetY;
        labelRect = {
          x: labelX - labelWidth / 2,
          y: labelY - labelHeight / 2,
          width: labelWidth,
          height: labelHeight,
        };
      } else {
        // Last resort: force very far out in original direction
        logger.error(
          `[PDFKit] ❌ Vertex ${
            vertex.name
          }: NO valid position found in any direction! Forcing at ${
            maxOffset + 30
          }pt`
        );
        currentOffset = maxOffset + 30;
        const offsetY = dirY * currentOffset;
        const offsetX = dirX * currentOffset;
        labelX = point.x + offsetX;
        labelY = point.y - offsetY;
        labelRect = {
          x: labelX - labelWidth / 2,
          y: labelY - labelHeight / 2,
          width: labelWidth,
          height: labelHeight,
        };
      }
    }

    // Leader lines removed per user request - beacon proximity provides sufficient visual connection
    if (labelMetrics) {
      labelMetrics.vertexLabels.push({
        name: vertex.name,
        distance: Math.hypot(labelRect.x + labelRect.width / 2 - point.x, labelRect.y + labelRect.height / 2 - point.y),
        // The final box against the outline, tested in full (edge crossings included).
        straddlesFigure: straddlesFigure(labelRect) || isRectOverlappingPolygon(labelRect, coordinates, extent, mapBounds),
      });
    }

    // White rect halo for crisp field contrast
    const _beaHaloPad = Math.max(1.2, Math.min(2.5, fontSize * 0.25));
    doc
      .rect(labelRect.x + padding - _beaHaloPad, labelRect.y + padding - _beaHaloPad,
            textWidth + _beaHaloPad * 2, fontSize + _beaHaloPad * 2)
      .fillColor("#FFFFFF")
      .fill();
    // Draw label text
    doc
      .fontSize(fontSize)
      .font("Helvetica-Bold")
      .fillColor("#000000")
      .text(vertex.name, labelRect.x + padding, labelRect.y + padding, {
        width: textWidth,
        align: "center",
        lineBreak: false,
      });
  });

  doc.restore();

  logger.info(
    `[PDFKit] ✅ Outside Figure vertex labels rendered with topological awareness`
  );
}

/**
 * Render Outside Figure edge labels (DISABLED)
 * Outside Figure edge labels are skipped - only individual parcel edges are labeled
 */
function renderOutsideFigureLabels(
  doc,
  outsideFigure,
  outsideFigureData,
  extent,
  mapBounds,
  scale,
  logger
) {
  logger.info(
    "[PDFKit] ⏭️  Skipping Outside Figure edge labels (only parcel edges are labeled)"
  );
  return;
}

/**
 * Calculate tick mark positions and bounds WITHOUT rendering
 * Used to reserve space for tick marks before placing other blocks
 * Returns array of tick mark bounds that other blocks should avoid
 */
// True when a rectangle straddles a polygon's outline (as opposed to sitting
// wholly inside it). A coordinate cross inside the figure is correct; one lying
// across a boundary line obscures it.
function _crossesOutline(r, pts) {
  // NOTE: this module's lineSegmentsIntersect takes {x1,y1,x2,y2} objects,
  // NOT the [{x,y},{x,y}] pairs dxfGeometry.js uses. Passing the wrong shape
  // destructures to undefined and silently reports 'no intersection', which
  // disables the clearance test rather than failing loudly.
  const edges = [
    { x1: r.x, y1: r.y, x2: r.x + r.width, y2: r.y },
    { x1: r.x + r.width, y1: r.y, x2: r.x + r.width, y2: r.y + r.height },
    { x1: r.x + r.width, y1: r.y + r.height, x2: r.x, y2: r.y + r.height },
    { x1: r.x, y1: r.y + r.height, x2: r.x, y2: r.y },
  ];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const seg = { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
    for (const e of edges) if (lineSegmentsIntersect(seg, e)) return true;
  }
  return false;
}
// True when a rectangle straddles any of the supplied segments. A coordinate
// cross may sit inside a parcel — the reference plan's do — but must not lie
// across a boundary line or a stand number. Same test dxfGenerator.js applies
// to its own drawn detail, so the two formats reject the same candidates.
// True when a rectangle overlaps any of the supplied rectangles — used for
// stand-number labels, which a coordinate cross must not cover.
export function _hitsRects(r, rects) {
  if (!rects || !rects.length) return false;
  for (const d of rects) {
    if (!(r.x + r.width < d.x || r.x > d.x + d.width ||
          r.y + r.height < d.y || r.y > d.y + d.height)) return true;
  }
  return false;
}

export function _hitsSegments(r, segments) {
  if (!segments || !segments.length) return false;
  // NOTE: this module's lineSegmentsIntersect takes {x1,y1,x2,y2} objects,
  // NOT the [{x,y},{x,y}] pairs dxfGeometry.js uses. Passing the wrong shape
  // destructures to undefined and silently reports 'no intersection', which
  // disables the clearance test rather than failing loudly.
  const edges = [
    { x1: r.x, y1: r.y, x2: r.x + r.width, y2: r.y },
    { x1: r.x + r.width, y1: r.y, x2: r.x + r.width, y2: r.y + r.height },
    { x1: r.x + r.width, y1: r.y + r.height, x2: r.x, y2: r.y + r.height },
    { x1: r.x, y1: r.y + r.height, x2: r.x, y2: r.y },
  ];
  for (const sg of segments) {
    // Cheap bbox reject before the exact test — there can be thousands.
    if (Math.max(sg.x1, sg.x2) < r.x || Math.min(sg.x1, sg.x2) > r.x + r.width) continue;
    if (Math.max(sg.y1, sg.y2) < r.y || Math.min(sg.y1, sg.y2) > r.y + r.height) continue;
    // A segment fully inside the rect crosses no edge, so catch that too.
    if (sg.x1 >= r.x && sg.x1 <= r.x + r.width && sg.y1 >= r.y && sg.y1 <= r.y + r.height) return true;
    for (const e of edges) if (lineSegmentsIntersect(sg, e)) return true;
  }
  return false;
}
/**
 * The SI 727 blocks a coordinate cross must never be drawn across.
 *
 * Deliberately an explicit list rather than "every entry in blockPositions":
 * blockPositions also carries mapFeatureBounds -- the drawing area itself, which the
 * ticks legitimately sit inside -- along with non-geometry entries (needsScaleUp,
 * placedBlocks). Treating those as obstacles would forbid every candidate position.
 */
const TICK_AVOID_BLOCKS = [
  'titleBlock', 'scheduleOfAreas', 'outsideFigureData', 'beaconDescription',
  'surveyStatement', 'servitudeStatement', 'sgSignature', 'endorsement', 'northArrow', 'scaleBar',
];

/** The rects from blockPositions that ticks must avoid, skipping absent/!finite ones. */
function tickAvoidRects(blockPositions) {
  if (!blockPositions) return [];
  const out = [];
  for (const name of TICK_AVOID_BLOCKS) {
    const b = blockPositions[name];
    if (!b) continue;
    // A schedule seated in BOTH side strips reports a composite bbox that spans
    // the figure between its columns. Treating that as one obstacle blocks the
    // entire drawing band, so every coordinate-grid node looks covered and the
    // sheet loses its Y=/X= labels outright. The columns themselves are narrow
    // and leave the grid plenty of clear nodes — avoid those instead.
    if (Array.isArray(b.placedTables) && b.placedTables.length > 0) {
      for (const t of b.placedTables) {
        if (![t.x, t.y, t.width, t.height].every(Number.isFinite)) continue;
        out.push({ name, x: t.x, y: t.y, width: t.width, height: t.height });
      }
      continue;
    }
    if (![b.x, b.y, b.width, b.height].every(Number.isFinite)) continue;
    out.push({ name, x: b.x, y: b.y, width: b.width, height: b.height });
  }
  return out;
}

/**
 * selectTickGrid guarantees both axes are represented -- but only against a
 * SINGLE rung's own clearance test. It can't see that PDF generation layers
 * MORE obstacles on top of the shared clearance rules (the title block, the
 * Schedule of Areas, every label already placed) that tickMarks.js knows
 * nothing about. Those extra obstacles can wipe out every candidate but one
 * on EVERY rung selectTickGrid tries, so its own documented last resort --
 * "the rung with the most clear nodes" -- legitimately returns a single-axis
 * set: a coordinate grid along one line, which is not a coordinate grid.
 *
 * Measured on the dense Maglas fixture: the row that survives at interval=100
 * sits in a completely different clear band of the sheet (page-y ~1799) than
 * the one that survives at interval=50 (page-y ~1686) or interval=75
 * (page-y ~608) -- a wide Schedule of Areas blocks one gap, a different gap
 * stays open. Each of those rows is independently already-verified clear by
 * the SAME isClear the caller passed in; selectTickGrid just never combines
 * them because it picks one rung and commits to it. So when the primary
 * result doesn't span both axes, walk the same coarsest-first rung ladder
 * selectTickGrid itself uses and borrow nodes -- still governed by the exact
 * same clearance test, nothing here loosens it -- until the missing axis
 * gets a second value, or the ladder is exhausted.
 */
function selectSpanningTickGrid(gridInput, isClear) {
  const primary = selectTickGrid({ ...gridInput, isClear });
  if (spansBothAxes(primary.nodes)) return primary;

  const { yMin, yMax, xMin, xMax } = gridInput;
  // The SAME ladder selectTickGrid walked, from the shared module rather than a
  // second copy of the expression here.
  const rungs = tickRungLadder(gridInput);

  const haveY = new Set(primary.nodes.map((n) => n.y));
  const haveX = new Set(primary.nodes.map((n) => n.x));
  const merged = [...primary.nodes];
  for (const intervalM of rungs) {
    if (spansBothAxes(merged)) break;
    if (intervalM === primary.intervalM) continue;
    const clear = gridNodesForInterval(intervalM, { yMin, yMax, xMin, xMax }).filter(isClear);
    for (const node of clear) {
      if (spansBothAxes(merged)) break;
      const suppliesNewY = haveY.size < 2 && !haveY.has(node.y);
      const suppliesNewX = haveX.size < 2 && !haveX.has(node.x);
      if (!suppliesNewY && !suppliesNewX) continue;
      merged.push(node);
      haveY.add(node.y);
      haveX.add(node.x);
    }
  }
  return spansBothAxes(merged) ? { intervalM: primary.intervalM, nodes: merged } : primary;
}

function calculateTickMarkBounds(
  outsideFigure,
  extent,
  mapBounds,
  logger,
  titleBlockBounds = null,
  scaleDenominator = 500,
  parcelSegments = [],
  detailRects = [],
  // Transform box — the FIGURE box. Must match what renderOutsideFigureTickMarks
  // uses, or the positions reserved here as obstacles sit somewhere the renderer
  // never places a cross, and every candidate is rejected against them.
  figureBox = null
) {
  const _transformBox = figureBox || mapBounds;
  if (
    !outsideFigure ||
    !outsideFigure.features ||
    outsideFigure.features.length === 0
  ) {
    return [];
  }

  const feature = outsideFigure.features[0];
  if (!feature || feature.geometry.type !== "Polygon") {
    return [];
  }

  const coordinates = feature.geometry.coordinates[0];

  // Calculate Cape Lo extent of the Outside Figure polygon
  let minY = Infinity,
    maxY = -Infinity,
    minX = Infinity,
    maxX = -Infinity;
  coordinates.forEach((coord) => {
    const [y, x] = normalizeCapeLoYX(coord[0], coord[1]);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
  });

  // Interval, grid nodes, label text and mark geometry all come from the single
  // source of truth in app-shared/tickMarks.js, so this and dxfGenerator.js
  // cannot drift apart. Crosses sit ON the coordinate grid across the figure —
  // the reference plan places most of its crosses inside the figure — and are
  // skipped only where they would cover drawn detail.
  const _tickGridInput = { yMin: minY, yMax: maxY, xMin: minX, xMax: maxX, scaleDenominator };
  const TICK_LENGTH = 12;   // ~4mm arm at print scale; matches TICK_GEOMETRY_MM
  const LABEL_OFFSET = 4;
  const FONT_SIZE = 7;
  const CHAR_WIDTH = 4.5;   // 7pt Helvetica-Bold average advance
  const areaL = mapBounds.x, areaR = mapBounds.x + mapBounds.width;
  const areaT = mapBounds.y, areaB = mapBounds.y + mapBounds.height;
  const _footprint = (pt, yW, xW) => ({
    x: pt.x - TICK_LENGTH - 5,
    y: pt.y - TICK_LENGTH - LABEL_OFFSET - yW - 5,
    width: TICK_LENGTH * 2 + LABEL_OFFSET + xW + 10,
    height: TICK_LENGTH * 2 + LABEL_OFFSET + yW + 10,
  });
  // Clearance signals available here: the figure outline and whatever the
  // collision detector has already registered. Weaker than the DXF side, which
  // also tests parcel boundaries and stand-number labels — closing that gap
  // needs parcel segments plumbed into this function.
  const _onFigureEdge = (r) => polygonPdfPoints.length >= 3 &&
    rectangleOverlapsPolygon(r, polygonPdfPoints, 0) &&
    !polygonPdfPoints.every(v => v.x > r.x && v.x < r.x + r.width && v.y > r.y && v.y < r.y + r.height) &&
    _crossesOutline(r, polygonPdfPoints);
  const polygonPdfPoints = coordinates.map((c) => {
    const [cy, cx] = normalizeCapeLoYX(c[0], c[1]);
    return transformCoords(cy, cx, extent, _transformBox);
  });
  const _rectFor = (node) => {
    const pt = transformCoords(node.y, node.x, extent, _transformBox);
    if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return null;
    const yW = Math.ceil(formatTickLabel('Y', node.y).length * CHAR_WIDTH);
    const xW = Math.ceil(formatTickLabel('X', node.x).length * CHAR_WIDTH);
    return { pt, r: _footprint(pt, yW, xW) };
  };
  const _isClear = (node) => {
    const f = _rectFor(node); if (!f) return false;
    const r = f.r;
    if (r.x < areaL || r.x + r.width > areaR || r.y < areaT || r.y + r.height > areaB) return false;
    if (_onFigureEdge(r)) return false;
    if (_hitsSegments(r, parcelSegments)) return false;
    if (_hitsRects(r, detailRects)) return false;
    return true;
  };
  const { nodes: _nodes } = selectSpanningTickGrid(_tickGridInput, _isClear);
  const tickMarkBounds = [];
  for (const node of _nodes) {
    const f = _rectFor(node); if (!f) continue;
    const pt = f.pt, r = f.r;
    tickMarkBounds.push({ name: `tick-grid-${node.y}-${node.x}`, ...r, centerX: pt.x, centerY: pt.y, capeLo: { y: node.y, x: node.x } });
  }
  logger.info(
    `[PDFKit] 📐 Reserved ${tickMarkBounds.length} coordinate-cross obstacle bands`
  );
  return tickMarkBounds;
}

/**
 * Render tick marks around the Outside Figure polygon
 * Tick marks are placed at grid coordinates (multiples of 50)
 * Four tick marks: 2 at top (left/right), 2 at bottom (left/right)
 * Each tick mark shows Y (Westing) and X (Southing) coordinate values
 * Top tick marks avoid title block, bottom tick marks stay within map bounds
 * Labels intelligently avoid collisions with all blocks
 */
function renderOutsideFigureTickMarks(
  doc,
  outsideFigure,
  extent,
  mapBounds,
  collisionDetector,
  logger,
  titleBlockBounds = null,
  blockPositions = null,
  polygonPdfPoints = [],
  scaleDenominator = 500,
  parcelSegments = [],
  detailRects = [],
  // The box that maps ground coordinates to paper — the FIGURE box, which since
  // the figure became scale-true is no longer the same rectangle as mapBounds.
  // The two are kept separate because they do different jobs here: this one puts
  // the crosses on the drawing's own grid, while mapBounds remains the clearance
  // area they may occupy. The grid snaps outward past the extent, so a node can
  // sit just beyond the figure box and still belong on the sheet.
  figureBox = null
) {
  const _transformBox = figureBox || mapBounds;
  // - Tight label coupling: 5pt offset (was 20pt)
  // - Professional font: 8pt (was 10pt)
  // - 4 placement options per label (perpendicular to tick arms)
  // - Enhanced collision detection with all map blocks
  logger.info(
    `[PDFKit] 🎯 renderOutsideFigureTickMarks called - blockPositions: ${
      blockPositions ? "PROVIDED" : "NULL"
    }`
  );

  if (
    !outsideFigure ||
    !outsideFigure.features ||
    outsideFigure.features.length === 0
  ) {
    logger.info("[PDFKit] ⏭️  No Outside Figure for tick marks");
    return [];
  }

  const feature = outsideFigure.features[0];
  if (!feature || feature.geometry.type !== "Polygon") {
    logger.warn("[PDFKit] ⚠️ Outside Figure is not a Polygon for tick marks");
    return [];
  }

  const coordinates = feature.geometry.coordinates[0];
  logger.info(
    `[PDFKit] 📐 Generating tick marks around Outside Figure (${coordinates.length} vertices)...`
  );

  // Calculate Cape Lo extent of the Outside Figure polygon
  let minY = Infinity,
    maxY = -Infinity,
    minX = Infinity,
    maxX = -Infinity;
  coordinates.forEach((coord) => {
    // coord = [Y=Westing, X=Southing]
    const [y, x] = normalizeCapeLoYX(coord[0], coord[1]);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
  });

  logger.info(
    `[PDFKit] 📐 Outside Figure Cape Lo extent: Y=[${minY.toFixed(
      0
    )}, ${maxY.toFixed(0)}], X=[${minX.toFixed(0)}, ${maxX.toFixed(0)}]`
  );

  // Interval, grid nodes, label text and mark geometry all come from the single
  // source of truth in app-shared/tickMarks.js, so this and dxfGenerator.js
  // cannot drift apart. Crosses sit ON the coordinate grid across the figure —
  // the reference plan places most of its crosses inside the figure — and are
  // skipped only where they would cover drawn detail.
  const _tickGridInput = { yMin: minY, yMax: maxY, xMin: minX, xMax: maxX, scaleDenominator };
  const TICK_LENGTH = 12;   // ~4mm arm at print scale; matches TICK_GEOMETRY_MM
  const LABEL_OFFSET = 4;
  const FONT_SIZE = 7;
  const CHAR_WIDTH = 4.5;   // 7pt Helvetica-Bold average advance
  const areaL = mapBounds.x, areaR = mapBounds.x + mapBounds.width;
  const areaT = mapBounds.y, areaB = mapBounds.y + mapBounds.height;
  const _footprint = (pt, yW, xW) => ({
    x: pt.x - TICK_LENGTH - 5,
    y: pt.y - TICK_LENGTH - LABEL_OFFSET - yW - 5,
    width: TICK_LENGTH * 2 + LABEL_OFFSET + xW + 10,
    height: TICK_LENGTH * 2 + LABEL_OFFSET + yW + 10,
  });
  // Clearance signals available here: the figure outline and whatever the
  // collision detector has already registered. Weaker than the DXF side, which
  // also tests parcel boundaries and stand-number labels — closing that gap
  // needs parcel segments plumbed into this function.
  const _onFigureEdge = (r) => polygonPdfPoints.length >= 3 &&
    rectangleOverlapsPolygon(r, polygonPdfPoints, 0) &&
    !polygonPdfPoints.every(v => v.x > r.x && v.x < r.x + r.width && v.y > r.y && v.y < r.y + r.height) &&
    _crossesOutline(r, polygonPdfPoints);
  const placedTickMarks = [];
  doc.save();
  doc.lineWidth(1.5).strokeColor("#000000").fillColor("#000000");
  doc.fontSize(FONT_SIZE).font("Helvetica-Bold");
  const _rectFor = (node) => {
    const pt = transformCoords(node.y, node.x, extent, _transformBox);
    if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return null;
    const yW = Math.ceil(formatTickLabel('Y', node.y).length * CHAR_WIDTH);
    const xW = Math.ceil(formatTickLabel('X', node.x).length * CHAR_WIDTH);
    return { pt, r: _footprint(pt, yW, xW) };
  };
  // Blocks are already placed by the time ticks are drawn, so their real rects are
  // known here. collisionDetector only ever holds text labels (beacon/parcel/stand) --
  // never the SI 727 tables -- so without this the crosses were free to land straight
  // across the Schedule of Areas. selectTickGrid steps to a finer interval when
  // candidates are rejected, so this costs ticks only where a block genuinely sits.
  const _blockRects = tickAvoidRects(blockPositions);
  const _isClear = (node) => {
    const f = _rectFor(node); if (!f) return false;
    const r = f.r;
    if (r.x < areaL || r.x + r.width > areaR || r.y < areaT || r.y + r.height > areaB) return false;
    if (_onFigureEdge(r)) return false;
    if (_hitsSegments(r, parcelSegments)) return false;
    if (_hitsRects(r, detailRects)) return false;
    if (_hitsRects(r, _blockRects)) return false;
    if (collisionDetector && collisionDetector.hasCollision(r.x, r.y, r.width, r.height)) return false;
    return true;
  };
  const { nodes: _nodes } = selectSpanningTickGrid(_tickGridInput, _isClear);
  for (const node of _nodes) {
    const f = _rectFor(node); if (!f) continue;
    const pt = f.pt, r = f.r;
    const yLabel = formatTickLabel('Y', node.y);
    const xLabel = formatTickLabel('X', node.x);
    // Intersecting axis lines.
    doc.moveTo(pt.x, pt.y - TICK_LENGTH).lineTo(pt.x, pt.y + TICK_LENGTH).stroke();
    doc.moveTo(pt.x - TICK_LENGTH, pt.y).lineTo(pt.x + TICK_LENGTH, pt.y).stroke();
    const ly = pt.y - TICK_LENGTH - LABEL_OFFSET;
    doc.save();
    doc.rotate(-90, { origin: [pt.x, ly] });
    doc.text(yLabel, pt.x, ly - FONT_SIZE / 2, { lineBreak: false });
    doc.restore();
    doc.text(xLabel, pt.x + TICK_LENGTH + LABEL_OFFSET, pt.y - FONT_SIZE / 2, { lineBreak: false });
    placedTickMarks.push({ name: `grid-${node.y}-${node.x}`, capeLo: { y: node.y, x: node.x }, pdf: { x: pt.x, y: pt.y }, bounds: r });
    if (collisionDetector) collisionDetector.addRegion(r.x, r.y, r.width, r.height);
  }
  doc.restore();
  logger.info(
    `[PDFKit] ✅ Rendered ${placedTickMarks.length} tick marks around Outside Figure`
  );
  return placedTickMarks;
}

/**
 * Render parcels with styling and smart orientation-aware labels
 * Uses shared label configuration for consistency
 * Smart labeling: horizontal by default, aligned with longest side if doesn't fit
 * 
 * ENHANCED: Uses LabelingSystem from pdfkitLabeling.js for unified
 * topology-aware parcel and edge label placement with collision detection
 */
function renderParcels(
  doc,
  parcels,
  extent,
  mapBounds,
  collisionDetector,
  scale,
  logger,
  insetManager = null,
  outsideFigureBoundary = null,
  planType = 'general-undeveloped'
) {
  logger.info(`[PDFKit] 📦 Rendering ${parcels.features.length} parcels...`);

  const labelConfig = BLOCKS.LABEL_CONFIG.parcels;

  // ── LabelingSystem: unified topology-aware edge + stand label placement ────────
  const labelingSystem = new LabelingSystem(
    doc, extent, mapBounds, scale, collisionDetector, logger, planType
  );
  labelingSystem.identifySharedEdges(parcels, outsideFigureBoundary);
  // An undeveloped township's repeated stand sides are stated once, in the title block, and left off the sides.
  if (planType === 'general-undeveloped') {
    labelingSystem.setStandardLengths(standardSideLengths(parcels));
  }

  // Keep edgeOccurrences reference pointing at labelingSystem for backward compat
  const edgeOccurrences = labelingSystem.edgeOccurrences;
  // Keep labeledEdges reference for backward compat with any code below
  const labeledEdges = labelingSystem.labeledEdges;

  // SI 727: Filter edge labels to only show edges inside Outside Figure
  // DISABLED: Filtering is incorrectly removing ALL edge labels - needs investigation
  const hasOutsideFigureFilter = false; // outsideFigureBoundary && Array.isArray(outsideFigureBoundary) && outsideFigureBoundary.length > 0;
  if (hasOutsideFigureFilter) {
    logger.info(
      `[PDFKit] 🔍 Edge label filtering enabled - will only show edges inside Outside Figure`
    );
    const extent = {
      minY: Math.min(...outsideFigureBoundary.map((v) => v[0])),
      maxY: Math.max(...outsideFigureBoundary.map((v) => v[0])),
      minX: Math.min(...outsideFigureBoundary.map((v) => v[1])),
      maxX: Math.max(...outsideFigureBoundary.map((v) => v[1])),
    };
    logger.info(`[PDFKit] 🔍 Outside Figure boundary polygon:`, {
      vertices: outsideFigureBoundary.length,
      firstVertex: outsideFigureBoundary[0],
      lastVertex: outsideFigureBoundary[outsideFigureBoundary.length - 1],
      isClosed:
        outsideFigureBoundary[0][0] ===
          outsideFigureBoundary[outsideFigureBoundary.length - 1][0] &&
        outsideFigureBoundary[0][1] ===
          outsideFigureBoundary[outsideFigureBoundary.length - 1][1],
      extent,
    });

    // Test the isPointInPolygon function with the center point
    const centerY = (extent.minY + extent.maxY) / 2;
    const centerX = (extent.minX + extent.maxX) / 2;
    const centerPoint = [centerY, centerX];
    const centerIsInside = isPointInPolygon(centerPoint, outsideFigureBoundary);
    logger.info(
      `[PDFKit] 🔍 Testing isPointInPolygon with center point [${centerY.toFixed(
        2
      )}, ${centerX.toFixed(2)}]: ${centerIsInside}`
    );

    // If center point is not inside, the polygon might be inverted or malformed
    if (!centerIsInside) {
      logger.error(
        `[PDFKit] ⚠️ WARNING: Center point of Outside Figure boundary is NOT inside polygon - polygon may be inverted or malformed!`
      );
    }
  }

  parcels.features.forEach((parcel, index) => {
    const parcelStand = parcel.properties.stand || "unknown";
    const parcelDesignation = parcel.properties.designation || "";
    const parcelDescription = parcel.properties.description || "";

    // Skip Outside Figure parcel - it should not have edge labels
    // Check if stand, designation, or description contains "outside figure" (case-insensitive)
    // Also check properties.isOutsideFigure flag set by frontend
    const isOutsideFigure =
      (parcelStand &&
        typeof parcelStand === "string" &&
        parcelStand.toLowerCase().includes("outside figure")) ||
      (parcelDesignation &&
        typeof parcelDesignation === "string" &&
        parcelDesignation.toLowerCase().includes("outside figure")) ||
      (parcelDescription &&
        typeof parcelDescription === "string" &&
        parcelDescription.toLowerCase().includes("outside figure")) ||
      parcel.properties.metadata?.isOutsideFigure === true ||
      parcel.properties.isOutsideFigure === true;

    if (isOutsideFigure) {
      logger.info(
        `[PDFKit] ⏭️  Skipping Outside Figure parcel: ${
          parcelStand || parcelDesignation
        } (no edge labels for Outside Figure itself)`
      );
      return; // Skip this parcel entirely (no edge labels for Outside Figure)
    }

    // Guard: unwrap double-nested coordinates [[ring]] → [ring]
    let coords = parcel.geometry.coordinates[0];
    if (Array.isArray(coords) && coords.length === 1 && Array.isArray(coords[0]) && Array.isArray(coords[0][0])) {
      coords = coords[0];
    }

    // ⭐ SINGLE SOURCE OF TRUTH: Edges computed on-the-fly in geopdf-vector.js
    // Uses same computation logic as /compute/area endpoint via shared utility
    // No fallback needed - edges are ALWAYS computed before PDF generation

    if (
      !parcel.properties.edges ||
      !Array.isArray(parcel.properties.edges) ||
      parcel.properties.edges.length === 0
    ) {
      logger.warn(
        `[PDFKit] ⚠️  Parcel ${
          parcel.properties.stand || index
        } has no edges - SKIPPING edge labels`
      );
      parcel.properties.edges = []; // Empty array = no edge labels
    } else {
      // Edges already computed with banker's rounding - ready to use
      logger.info(
        `[PDFKit] ✅ Using ${
          parcel.properties.edges.length
        } pre-computed edges for parcel ${parcel.properties.stand || index}`
      );
    }

    // Helper: extract [rawY, rawX] from either array [y,x] or object {x,y}
    const coordYX = (c) => Array.isArray(c) ? [c[0], c[1]] : [c.y ?? c[1], c.x ?? c[0]];

    // Transform first point
    const [fy0, fx0] = coordYX(coords[0]);
    const firstPoint = transformCoords(fy0, fx0, extent, mapBounds);

    doc.save();
    doc.moveTo(firstPoint.x, firstPoint.y);

    // Draw polygon outline
    coords.slice(1).forEach((coord) => {
      const [cy, cx] = coordYX(coord);
      const point = transformCoords(cy, cx, extent, mapBounds);
      doc.lineTo(point.x, point.y);
    });

    doc.closePath();

    // Apply styling — 0.8pt line for crisp field-readable parcel boundaries
    doc
      .lineWidth(0.8)
      .strokeColor("#000000")
      .fillColor("#FFFFFF", 0.9)
      .fillAndStroke();

    doc.restore();

    // Draw beacon circles at each vertex (skip closing duplicate)
    // Log-scaled beacon sizing: matches renderBeacons for consistent appearance
    const _sv = Number(scale?.value) || 1000;
    const _ptPerMM = 72 / 25.4;
    const _vtxScaleFactor = 1 + 0.15 * Math.log10(Math.max(500, _sv) / 500);
    let _vtxRadius = 0.75 * _vtxScaleFactor * _ptPerMM;
    _vtxRadius = Math.max(1.8, Math.min(3.0, _vtxRadius));
    const _vtxLineWidth = 0.8; // Match boundary line width

    const [c0y, c0x] = coordYX(coords[0]);
    const [cLy, cLx] = coordYX(coords[coords.length - 1]);
    const uniqueCoords = c0y === cLy && c0x === cLx ? coords.slice(0, -1) : coords;
    uniqueCoords.forEach((coord) => {
      const [cy2, cx2] = coordYX(coord);
      const pt = transformCoords(cy2, cx2, extent, mapBounds);
      doc
        .circle(pt.x, pt.y, _vtxRadius)
        .lineWidth(_vtxLineWidth)
        .fillColor("#FFFFFF")
        .strokeColor("#000000")
        .fillAndStroke();
    });

    // Transform all coords to PDF space for measurements (used by both stand and edge labels)
    const pdfCoords = coords.map((coord) => {
      const [cy, cx] = coordYX(coord);
      return transformCoords(cy, cx, extent, mapBounds);
    });

    // PARCEL GEOMETRY ANALYSIS - Determine optimal font sizes and labeling strategy
    const parcelGeom = analyzeParcelGeometry(pdfCoords, doc);
    const {
      width: parcelWidth,
      height: parcelHeight,
      aspectRatio,
      minDimension,
      isNarrow,
      isVeryNarrow,
      isExtremelyNarrow,
      labelStrategy,
      longestEdge: longestEdgeInfo,
    } = parcelGeom;

    // ADAPTIVE STAND FONT SIZE: Based on parcel geometry
    const stand = parcel.properties.stand || parcel.properties.parcel_id || "";
    const labelText = String(stand);
    const standFontSize = parcelGeom.standFontSize; // Adaptive size based on parcel dimensions

    // Log parcel geometry analysis for debugging
    if (isNarrow) {
      logger.info({
        msg: `[PDFKit] 📐 Narrow parcel detected`,
        stand,
        aspectRatio: aspectRatio.toFixed(1),
        minDimension: minDimension.toFixed(1) + "pt",
        strategy: labelStrategy,
        standFont: standFontSize + "pt",
        edgeFont: parcelGeom.edgeFontSize + "pt",
      });
    }

    // DEFER STAND NUMBER RENDERING - Will be placed AFTER all edge labels
    // This allows stand numbers to find white space without colliding with edge labels
    // Store data needed for deferred rendering
    parcel._standLabelData = {
      stand,
      labelText,
      standFontSize,
      coords,
      pdfCoords,
      parcelGeom,
    };

    // RENDER EDGE LABELS - delegated to LabelingSystem (topology-aware, collision-free)
    {
      const elResult = labelingSystem.renderEdgeLabels(parcel, pdfCoords);
      logger.info(
        `[Edge Debug] Parcel ${parcel.properties.stand}: edges labeled=${elResult.labeled}/${elResult.totalEdges} skipped=${elResult.skipped}`
      );
    } // end RENDER EDGE LABELS block
  });

  // Second-pass: render bearing-only labels for shared edges (via LabelingSystem)
  const nonCommonDirectionsRendered = labelingSystem.renderSecondPassBearings();

  logger.info({
    msg: "[PDFKit] ✅ Rendered edge labels",
    parcels: parcels.features.length,
    scale: scale.label,
    nonCommonDirectionsRendered: nonCommonDirectionsRendered,
  });

  // =============================================================================
  // DEFERRED STAND NUMBER RENDERING - delegated to LabelingSystem
  // =============================================================================
  const standLabelsRendered = labelingSystem.renderDeferredStandLabels(parcels);
  logger.info(
    `[PDFKit] Rendered ${standLabelsRendered} stand numbers (via LabelingSystem, after edge labels)`
  );

  // Return label crowding info for paper/scale escalation
  return { labelCollisions: labelingSystem.labelCollisions, standLabelRects: labelingSystem.standLabelRects };
}

/**
 * Reorder pre-calculated edges to start from northmost vertex in clockwise order
 * This ensures consistency with the standard survey convention used in Area/Consistency
 *
 * @param {Array} edges - Pre-calculated edges with from/to coordinates
 * @returns {Array} Reordered edges starting from northmost vertex, clockwise
 */
function reorderEdgesToNorthmostClockwise(edges) {
  if (!edges || edges.length < 3) return edges;

  // Find the edge that starts at the northmost vertex (smallest X in Cape Lo)
  // Cape Lo: X increases southward, so smallest X = northmost
  let northmostIndex = 0;
  let minX = Infinity;

  for (let i = 0; i < edges.length; i++) {
    const edge = edges[i];
    // Get X coordinate from edge.from (x is southing in Cape Lo P system)
    const fromX = edge.from?.x ?? Infinity;
    if (fromX < minX) {
      minX = fromX;
      northmostIndex = i;
    }
  }

  // Check if edges are in clockwise order by computing signed area
  // Using the from coordinates of each edge
  let signedArea = 0;
  for (let i = 0; i < edges.length; i++) {
    const current = edges[i];
    const next = edges[(i + 1) % edges.length];
    const y1 = current.from?.y ?? 0;
    const x1 = current.from?.x ?? 0;
    const y2 = next.from?.y ?? 0;
    const x2 = next.from?.x ?? 0;
    signedArea += (x2 - x1) * (y2 + y1);
  }

  // If counterclockwise (positive area), reverse the edge order
  let orderedEdges = edges.slice();
  if (signedArea > 0) {
    // Reverse and recalculate northmost
    orderedEdges.reverse();
    northmostIndex = 0;
    minX = Infinity;
    for (let i = 0; i < orderedEdges.length; i++) {
      const fromX = orderedEdges[i].from?.x ?? Infinity;
      if (fromX < minX) {
        minX = fromX;
        northmostIndex = i;
      }
    }
  }

  // Reorder to start from northmost vertex
  const reordered = [
    ...orderedEdges.slice(northmostIndex),
    ...orderedEdges.slice(0, northmostIndex),
  ];

  return reordered;
}

// ⭐ REMOVED: calculateEdgesFromGeometry() function
// This fallback function is no longer needed because edges are now computed on-the-fly
// in geopdf-vector.js using the shared edge-computation.js utility.
// This ensures a single source of truth for edge calculations across the entire application.

/**
 * Create unique edge key for topology-aware labeling
 * Sorts coordinates to ensure same key regardless of edge direction
 * This allows detection of shared boundaries between adjacent parcels
 */
function createEdgeKey(coord1, coord2) {
  // Round to 2 decimal places (10mm precision) to handle coordinate variations
  // between parcels that share edges but have slightly different stored coordinates
  const y1 = Math.round(coord1[0] * 100) / 100;
  const x1 = Math.round(coord1[1] * 100) / 100;
  const y2 = Math.round(coord2[0] * 100) / 100;
  const x2 = Math.round(coord2[1] * 100) / 100;

  // Sort coordinates to ensure consistent key regardless of direction
  const coords = [
    [y1, x1],
    [y2, x2],
  ].sort((a, b) => {
    if (a[0] !== b[0]) return a[0] - b[0];
    return a[1] - b[1];
  });

  return `${coords[0][0]},${coords[0][1]}_${coords[1][0]},${coords[1][1]}`;
}

/**
 * Calculate field-readable font size based on map scale
 *
 * FIELD READABILITY STANDARD:
 * - ICA (International Cartographic Association): 3-4mm minimum for field maps
 * - USGS: 3.5mm minimum for topographic maps
 * - Ordnance Survey: 3mm minimum for outdoor maps
 * - At 60cm viewing distance, 3mm = comfortable reading
 *
 * Formula: fontSize = (targetMM * 72 / 25.4) * (scale / 1000)
 * - 72 points per inch
 * - 25.4mm per inch
 * - Normalized to 1:1000 base scale
 */
function calculateFieldReadableFontSize(scaleValue) {
  // ENHANCED: 3.5mm minimum for field readability at arm's length
  // This ensures text is readable in bright sunlight, at various angles, and with aging eyes
  const targetMM = 3.5; // Professional field-readable size (was 2.5mm)
  const pointsPerMM = 72 / 25.4; // Convert mm to points
  const baseScale = 1000; // Normalize to 1:1000

  // Calculate font size that produces targetMM at print scale
  let fontSize = targetMM * pointsPerMM * (scaleValue / baseScale);

  // ENHANCED: Increased minimum from 6pt to 8pt for better field readability
  // Maximum increased to 14pt for larger scales
  fontSize = Math.max(8, Math.min(14, fontSize));

  return Math.round(fontSize);
}

/**
 * Calculate smart label position to keep labels wholly inside parcel
 *
 * STRATEGY:
 * 1. Start at edge midpoint with 2pt offset from boundary
 * 2. Calculate perpendicular offset toward parcel interior
 * 3. Validate all label corners are inside parcel
 * 4. Increase offset if needed to ensure complete containment
 * 5. Use point-in-polygon test for all corners
 */
function calculateSmartLabelPosition(
  p1,
  p2,
  parcelCoords,
  edgeLength,
  labelHeight,
  angle
) {
  // Calculate edge midpoint
  const midX = (p1.x + p2.x) / 2;
  const midY = (p1.y + p2.y) / 2;

  // Calculate perpendicular direction (inward to parcel)
  const edgeDx = p2.x - p1.x;
  const edgeDy = p2.y - p1.y;

  // Perpendicular vector (rotated 90° counterclockwise)
  const perpX = -edgeDy;
  const perpY = edgeDx;
  const perpLength = Math.sqrt(perpX * perpX + perpY * perpY);

  // Normalize perpendicular vector
  const perpNormX = perpX / perpLength;
  const perpNormY = perpY / perpLength;

  // Test both inward directions to find which is inside parcel
  const testOffset = 5; // Small offset for testing
  const testX1 = midX + perpNormX * testOffset;
  const testY1 = midY + perpNormY * testOffset;
  const testX2 = midX - perpNormX * testOffset;
  const testY2 = midY - perpNormY * testOffset;

  // Check which direction is inside parcel
  const inside1 = isPointInPolygonPDF({ x: testX1, y: testY1 }, parcelCoords);
  const inside2 = isPointInPolygonPDF({ x: testX2, y: testY2 }, parcelCoords);

  // Choose inward direction
  let offsetDir = 1;
  if (inside2 && !inside1) {
    offsetDir = -1;
  }

  // Start with minimum 2pt offset from boundary line
  // Increase offset progressively until label is wholly contained
  let labelOffset = 2;
  const maxOffset = labelHeight + 5; // Maximum offset to try
  let labelX, labelY;
  let isFullyInside = false;

  // Try increasing offsets until label is fully inside
  for (let offset = labelOffset; offset <= maxOffset; offset += 1) {
    labelX = midX + perpNormX * offsetDir * offset;
    labelY = midY + perpNormY * offsetDir * offset;

    // Check if label center and all corners are inside parcel
    // Label dimensions: labelHeight tall, estimate width as labelHeight * 2 for combined distance+bearing
    const labelWidth = labelHeight * 2;

    // Calculate label corners (accounting for rotation)
    const angleRad = angle * (Math.PI / 180);
    const cos = Math.cos(angleRad);
    const sin = Math.sin(angleRad);

    // Check 4 corners of label bounding box
    const corners = [
      {
        x: labelX - (labelWidth / 2) * cos + (labelHeight / 2) * sin,
        y: labelY - (labelWidth / 2) * sin - (labelHeight / 2) * cos,
      },
      {
        x: labelX + (labelWidth / 2) * cos + (labelHeight / 2) * sin,
        y: labelY + (labelWidth / 2) * sin - (labelHeight / 2) * cos,
      },
      {
        x: labelX + (labelWidth / 2) * cos - (labelHeight / 2) * sin,
        y: labelY + (labelWidth / 2) * sin + (labelHeight / 2) * cos,
      },
      {
        x: labelX - (labelWidth / 2) * cos - (labelHeight / 2) * sin,
        y: labelY - (labelWidth / 2) * sin + (labelHeight / 2) * cos,
      },
    ];

    // Check if all corners are inside
    isFullyInside = corners.every((corner) =>
      isPointInPolygonPDF(corner, parcelCoords)
    );

    if (isFullyInside) {
      labelOffset = offset;
      break;
    }
  }

  // If no valid position found, use maximum offset (best effort)
  if (!isFullyInside) {
    labelOffset = maxOffset;
    labelX = midX + perpNormX * offsetDir * labelOffset;
    labelY = midY + perpNormY * offsetDir * labelOffset;
  }

  return {
    labelX,
    labelY,
    offset: -labelHeight / 2, // Vertical offset for text rendering
  };
}

/**
 * Point-in-polygon test for PDF coordinates
 */
/**
 * Format bearing for edge labels (simplified DMS)
 * Example: 300.3778° → "300°23'"
 */
function formatBearing(decimalDegrees) {
  if (typeof decimalDegrees !== "number") return "";

  const degrees = Math.floor(decimalDegrees);
  const minutesDecimal = (decimalDegrees - degrees) * 60;
  const minutes = Math.round(minutesDecimal);

  return `${degrees}°${minutes.toString().padStart(2, "0")}'`;
}

/**
 * Format bearing in DMS (Degrees Minutes Seconds) format
 * Example: 300.3778° → "300° 22' 40""
 */
function formatBearingDMS(decimalDegrees, distance) {
  const degrees = Math.floor(decimalDegrees);
  const minutesDecimal = (decimalDegrees - degrees) * 60;
  const minutes = Math.floor(minutesDecimal);
  const secondsDecimal = (minutesDecimal - minutes) * 60;

  // Round seconds based on distance (SI 727 standard)
  let seconds;
  if (distance < 6000) {
    seconds = Math.round(secondsDecimal / 10) * 10; // Nearest 10"
  } else {
    seconds = Math.round(secondsDecimal); // Nearest 1"
  }

  // Handle overflow
  if (seconds >= 60) {
    seconds = 0;
    minutes++;
    if (minutes >= 60) {
      degrees++;
      minutes = 0;
    }
  }

  return `${degrees}° ${minutes.toString().padStart(2, "0")}' ${seconds
    .toString()
    .padStart(2, "0")}"`;
}

/**
 * Draw constraint circle clipped to parcel boundary (debug visualization)
 * Shows only the segment of the 3× radius circle that falls within the parcel
 */
function drawClippedConstraintCircle(doc, beaconPos, radius, parcelCoords) {
  // Sample points around the circle
  const numSamples = 360; // One point per degree for smooth arc
  const circlePoints = [];

  for (let i = 0; i < numSamples; i++) {
    const angle = (i * Math.PI * 2) / numSamples;
    const x = beaconPos.x + radius * Math.cos(angle);
    const y = beaconPos.y + radius * Math.sin(angle);

    // Check if this point is inside the parcel
    if (isPointInPolygonPDF({ x, y }, parcelCoords)) {
      circlePoints.push({ x, y, angle });
    }
  }

  if (circlePoints.length === 0) return; // No intersection with parcel

  // Draw arc segments (connect consecutive points inside parcel)
  doc.save();
  doc.lineWidth(0.5).dash(2, { space: 2 }).strokeColor("#00ff00");

  let inSegment = false;
  for (let i = 0; i < circlePoints.length; i++) {
    const point = circlePoints[i];
    const nextPoint = circlePoints[(i + 1) % circlePoints.length];

    // Check if points are consecutive (angle difference < 5 degrees)
    const angleDiff = Math.abs(nextPoint.angle - point.angle);
    const isConsecutive =
      angleDiff < (5 * Math.PI) / 180 || angleDiff > (355 * Math.PI) / 180;

    if (!inSegment) {
      doc.moveTo(point.x, point.y);
      inSegment = true;
    }

    if (isConsecutive) {
      doc.lineTo(nextPoint.x, nextPoint.y);
    } else {
      // Gap detected, finish this segment
      doc.stroke();
      inSegment = false;
    }
  }

  if (inSegment) {
    doc.stroke();
  }

  doc.restore();
}

/**
 * Render beacons with smart prefix-aware labeling
 * Uses shared label configuration for consistency
 * Uses beaconLabels from UI for consistent beacon-to-parcel mapping
 * - If beacon is in beaconLabels: show suffix inside parcel, near beacon circle
 * - If beacon is not in beaconLabels: show full name outside parcel, horizontally
 * @param {Set<string>} excludeBeaconNames - Set of beacon names to exclude (e.g., Outside Figure vertices already labeled)
 */
async function renderBeacons(
  doc,
  beacons,
  parcels,
  extent,
  mapBounds,
  collisionDetector,
  scale,
  beaconLabels,
  logger,
  excludeBeaconNames = new Set(),
  insetManager = null,
  avoidSegments = [],
  labelMetrics = null,
  roadNameLabels = [],
  abortSignal = null
) {
  logger.info(
    "[PDFKit] 🔴 CODE CHANGE TEST - If you see this, changes are being picked up"
  );
  logger.info(`[PDFKit] 📍 Rendering ${beacons.features.length} beacons...`);

  // Filter out excluded beacons (e.g., Outside Figure vertices already labeled)
  if (excludeBeaconNames.size > 0) {
    const originalCount = beacons.features.length;
    beacons = {
      ...beacons,
      features: beacons.features.filter((b) => {
        const name = b.properties.name || b.properties.id;
        return !excludeBeaconNames.has(name);
      }),
    };
    logger.info(
      `[PDFKit] 🚫 Excluded ${
        originalCount - beacons.features.length
      } Outside Figure vertices, rendering ${beacons.features.length} beacons`
    );
  }

  // Check for duplicate beacon names in the received data
  const beaconNames = beacons.features.map(
    (b) => b.properties.name || b.properties.id
  );
  const uniqueNames = new Set(beaconNames);
  if (beaconNames.length !== uniqueNames.size) {
    const duplicates = beaconNames.filter(
      (name, index) => beaconNames.indexOf(name) !== index
    );
    logger.warn(
      `[PDFKit] ⚠️ DUPLICATE BEACONS IN RECEIVED DATA: ${JSON.stringify([
        ...new Set(duplicates),
      ])}`
    );
    logger.warn(
      `[PDFKit] Total beacons: ${beaconNames.length}, Unique: ${uniqueNames.size}`
    );
  } else {
    logger.info(
      `[PDFKit] ✅ No duplicate beacons in received data (${uniqueNames.size} unique)`
    );
  }

  const labelConfig = BLOCKS.LABEL_CONFIG.beacons;
  let suffixInsideCount = 0;
  let fullNameOutsideCount = 0;

  // Calculate aesthetically proportional beacon circle size
  // Logarithmic scaling: circles grow gently with scale, never dominating the map
  // Target: ~1.5mm diameter at 1:500, growing to ~1.7mm at 1:5000
  // This produces small, crisp markers consistent with professional cadastral plans
  const pointsPerMM = 72 / 25.4;
  const scaleValue = scale.value;
  const baseRadiusMM = 0.75; // 1.5mm diameter base
  const scaleFactor = 1 + 0.15 * Math.log10(Math.max(500, scaleValue) / 500);
  let beaconRadius = baseRadiusMM * scaleFactor * pointsPerMM;

  // Clamp: 1.8pt (≈1.3mm dia) floor for visibility, 3.0pt (≈2.1mm dia) ceiling for aesthetics
  beaconRadius = Math.max(1.8, Math.min(3.0, beaconRadius));

  // Line width matches parcel boundary lines (0.8pt) for visual harmony
  const beaconLineWidth = 0.8;

  logger.info({
    msg: "[PDFKit] 📏 Beacon sizing (log-scaled)",
    scale: scale.label,
    scaleValue,
    diameterMM: (beaconRadius / pointsPerMM * 2).toFixed(2) + "mm",
    beaconRadius: beaconRadius.toFixed(2) + "pt",
    beaconLineWidth: beaconLineWidth.toFixed(2) + "pt",
  });

  // Create a map of beacon names to their label info from UI
  const beaconLabelMap = new Map();
  if (beaconLabels && beaconLabels.length > 0) {
    logger.info(
      `[PDFKit] 🏷️ Received ${beaconLabels.length} beacon labels from UI`
    );
    logger.info(
      `[PDFKit] 📋 Sample labels: ${JSON.stringify(beaconLabels.slice(0, 5))}`
    );
    beaconLabels.forEach((label) => {
      beaconLabelMap.set(label.beaconName, label);
    });
    logger.info(`[PDFKit] 📊 BeaconLabelMap size: ${beaconLabelMap.size}`);
    logger.info(
      `[PDFKit] 🔑 BeaconLabelMap keys (first 10): ${Array.from(
        beaconLabelMap.keys()
      )
        .slice(0, 10)
        .join(", ")}`
    );
  } else {
    logger.info(`[PDFKit] ⚠️ No beacon labels received from UI`);
  }

  // SMART SPLAY POINT DETECTION: Identify beacons that are very close together
  // These need special handling to prevent label overlaps
  const beaconPositions = new Map();
  const splayGroups = new Map(); // Groups of close beacons

  beacons.features.forEach((beacon) => {
    const pos = transformCoords(
      beacon.geometry.coordinates[0],
      beacon.geometry.coordinates[1],
      extent,
      mapBounds
    );
    const beaconName = beacon.properties.name || beacon.properties.id || "B";
    beaconPositions.set(beaconName, pos);
  });

  // Find beacons within close proximity (splay detection)
  // Floor of 18pt ensures splay groups are still detected with smaller circles
  const proximityThreshold = Math.max(18, beaconRadius * 6);
  beaconPositions.forEach((pos1, name1) => {
    const closeBeacons = [];
    beaconPositions.forEach((pos2, name2) => {
      if (name1 !== name2) {
        const dist = Math.sqrt(
          Math.pow(pos2.x - pos1.x, 2) + Math.pow(pos2.y - pos1.y, 2)
        );
        if (dist < proximityThreshold) {
          closeBeacons.push({ name: name2, distance: dist, pos: pos2 });
        }
      }
    });
    if (closeBeacons.length > 0) {
      splayGroups.set(name1, closeBeacons);
    }
  });

  // Other beacons close enough that a suffix letter could be mistaken for theirs.
  const nearbyBeacons = (name, pos) => {
    const out = [];
    beaconPositions.forEach((p, n) => {
      if (n !== name && Math.hypot(p.x - pos.x, p.y - pos.y) < 45) out.push(p);
    });
    return out;
  };

  // Deferred circle buffer: beacon circles are drawn AFTER all labels so they
  // always sit on top of label text and white knockout rectangles.
  // Rendering order: boundary lines (renderParcels) → labels → circles.
  const deferredCircles = [];
  const crampedItems = [];
  // Records an in-parcel letter as drawn, and whether a boundary line runs through
  // its glyph (width x cap height, as turned), for the label gate and the log.
  const noteLetter = (name, cx, cy, w, fs, rot) => {
    if (!labelMetrics) return;
    labelMetrics.lettersDrawn++;
    // The ink, where it actually is: 0.244 x font size above the box centre (along the
    // turn), 0.71 x font size tall. (An earlier version assumed the ink was centred
    // and so under-reported letters near a line.)
    const th = ((rot || 0) * Math.PI) / 180, k = 0.244 * fs;
    if (!rotatedBoxClear(cx + k * Math.sin(th), cy - k * Math.cos(th), w, fs * 0.71, rot || 0, avoidSegments, 0)) labelMetrics.lettersOverLines.push(name);
  };

  // Crowded corners: letters placed one by one leave the last beacon of a cluster
  // whatever spot the others left (1310A, 16pt out beside two neighbours' letters,
  // 7.7pt alone). Placed in file order OR most-constrained-first made no real
  // difference, so each cluster of 2..JOINT_MAX_CLUSTER beacons is solved at once:
  // the combination of spots, no two overlapping, with the least total squared
  // cost (squared, so one letter is not sent far to spare the rest). The chosen
  // spots are reserved in the collision registry before any beacon is drawn.
  const jointSuffixPlacements = new Map();
  const priorFont = doc._font, priorFontSize = doc._fontSize;
  {
    const JOINT_LINK_PT = 22, JOINT_MAX_CLUSTER = 5, JOINT_K = 10, JOINT_PAD = 1;
    const scaleBearingFont = scale.value <= 500 ? 6 : scale.value <= 1000 ? 6.5 : scale.value <= 2000 ? 7 : 7.5;
    // The same inputs the beacon loop gives placeSuffixLabelPOIDirected.
    const inputsOf = (beacon) => {
      const name = beacon.properties.name || beacon.properties.id || 'B';
      const pos = beaconPositions.get(name);
      const ui = beaconLabelMap.get(name);
      let parcel = null, text = null;
      if (ui) {
        if (ui.isInsideParcel && ui.displayInParcel) {
          parcel = parcels.features.find((f) => (f.properties && f.properties.id == ui.displayInParcel) || f.id == ui.displayInParcel);
          text = ui.text;
        }
      } else {
        const parts = splitBeaconName(name);
        if (parts) {
          parcel = parcels.features.find((f) => f.properties.stand?.toString() === parts.prefix && !f.properties.isOutsideFigure);
          text = labelParts(name).suffix;
        }
      }
      if (!parcel || !text || !pos) return null;
      let r0 = parcel.geometry.coordinates[0];
      if (Array.isArray(r0) && r0.length === 1 && Array.isArray(r0[0]) && Array.isArray(r0[0][0])) r0 = r0[0];
      const ring = r0.map((c) => {
        const q = Array.isArray(c) ? [c[0], c[1]] : [c.y ?? c[1], c.x ?? c[0]];
        return transformCoords(q[0], q[1], extent, mapBounds);
      });
      const geom = analyzeParcelGeometry(ring, doc);
      return { name, pos, ring, text, fontSize: Math.max(8, Math.max(geom.edgeFontSize, scaleBearingFont) * 0.95) };
    };
    const members = beacons.features.map(inputsOf).filter(Boolean);
    // Connected groups of letters' beacons within JOINT_LINK_PT of each other.
    const seen = new Set();
    for (const m of members) {
      await yieldOrCancel(abortSignal);
      if (seen.has(m.name)) continue;
      const group = [m];
      seen.add(m.name);
      for (let gi = 0; gi < group.length; gi++) {
        for (const o of members) {
          if (seen.has(o.name) || Math.hypot(o.pos.x - group[gi].pos.x, o.pos.y - group[gi].pos.y) >= JOINT_LINK_PT) continue;
          seen.add(o.name);
          group.push(o);
        }
      }
      if (group.length < 2 || group.length > JOINT_MAX_CLUSTER) continue;
      // The candidate spots of each member, tested against what is already on the sheet.
      const options = group.map((g) => fitSuffixLabel({
        beaconPos: g.pos, polygon: g.ring, fontSize: g.fontSize, beaconRadius, ink: true, pull: false,
        topK: JOINT_K, neighbours: nearbyBeacons(g.name, g.pos),
        widthAt: (fs) => { doc.font('Helvetica-Bold').fontSize(fs); return doc.widthOfString(g.text); },
        collides: (r) => collisionDetector.hasCollision(r.x, r.y, r.w, r.h, 1),
      }));
      if (options.some((o) => !o.fitted || o.tier !== 0 || !o.alternatives)) continue;
      const alts = options.map((o) => o.alternatives);
      const overlap = (a, b) => a.x < b.x + b.w + JOINT_PAD && b.x < a.x + a.w + JOINT_PAD && a.y < b.y + b.h + JOINT_PAD && b.y < a.y + a.h + JOINT_PAD;
      // A letter over a neighbour's circle reads as that neighbour's.
      const overCircle = (box, g) => {
        const nx = Math.max(box.x, Math.min(g.pos.x, box.x + box.w)), ny = Math.max(box.y, Math.min(g.pos.y, box.y + box.h));
        return Math.hypot(g.pos.x - nx, g.pos.y - ny) < beaconRadius + 0.6;
      };
      const order = group.map((_, i) => i).sort((a, b) => alts[a].length - alts[b].length);
      const pick = new Array(group.length);
      let bestPick = null, bestTotal = Infinity;
      const dfs = (k, total) => {
        if (total >= bestTotal) return;
        if (k === order.length) { bestTotal = total; bestPick = pick.slice(); return; }
        const i = order[k];
        for (const c of alts[i]) {
          if (group.some((g, j) => j !== i && overCircle(c.box, g))) continue;
          if (order.slice(0, k).some((j) => overlap(c.box, pick[j].box))) continue;
          pick[i] = c;
          dfs(k + 1, total + c.cost * c.cost);
        }
      };
      dfs(0, 0);
      if (!bestPick) continue;
      group.forEach((g, i) => {
        const placed = suffixPlacementFromFit(bestPick[i], g.text, doc, true);
        jointSuffixPlacements.set(g.name, placed);
        // Reserved as the beacon loop would register it (the line box, as turned).
        const rr = (placed.rotation * Math.PI) / 180;
        const lw = doc.widthOfString(g.text), lh = placed.fontSize * 1.2;
        const ew = Math.abs(Math.cos(rr)) * lw + Math.abs(Math.sin(rr)) * lh, eh = Math.abs(Math.sin(rr)) * lw + Math.abs(Math.cos(rr)) * lh;
        collisionDetector.addRegion(bestPick[i].cx - ew / 2, bestPick[i].cy - eh / 2, ew, eh);
      });
    }
  }
  // The beacon loop measures in the font the document was left in: leave it as found.
  doc._font = priorFont;
  doc._fontSize = priorFontSize;

  // Each pass of this loop is the unchanged callback; the loop only lets the event loop run between beacons.
  for (const beacon of beacons.features) {
    await yieldOrCancel(abortSignal);
    ((beacon) => {
    const pos = transformCoords(
      beacon.geometry.coordinates[0],
      beacon.geometry.coordinates[1],
      extent,
      mapBounds
    );

    // Defer beacon circle — drawn after all labels in this forEach
    deferredCircles.push({ x: pos.x, y: pos.y });

    const beaconName = beacon.properties.name || beacon.properties.id || "B";

    // PRIORITY 1: Use refined labels from UI if available
    // This ensures frontend and PDF use the same labeling logic
    const uiLabel = beaconLabelMap.get(beaconName);

    // DEBUG: Log first 5 beacon lookups to diagnose mismatch
    if (beacons.features.indexOf(beacon) < 5) {
      logger.info(
        `[PDFKit] 🔍 Looking up beacon "${beaconName}" in map (has ${
          beaconLabelMap.size
        } entries): ${uiLabel ? "FOUND" : "NOT FOUND"}`
      );
    }

    let displayLabel, config, labelPos, isInsideLabel;

    let suffixRotationAngle = 0;
    let suffixCramped = false;
    let suffixFontSize = null;
    let suffixLabelParcelCoords = null;

    let fullOutsidePolygons = null;
    let fullOutsideForced = false;

    let fullNameFontSize = null;
    let incidentPdfCoordsList = null;

    if (uiLabel) {
      // Use label TEXT and METADATA from UI, but calculate position SERVER-SIDE
      // IGNORE frontend coordinates - they are in WGS84, we need Cape Lo positioning
      displayLabel = uiLabel.text;
      isInsideLabel = uiLabel.isInsideParcel;
      config = isInsideLabel
        ? labelConfig.insideParcel
        : labelConfig.outsideParcel;

      logger.info(
        `[PDFKit] 🎨 Using UI label for "${beaconName}": "${displayLabel}" (${
          isInsideLabel ? "inside" : "outside"
        }) - SERVER-SIDE POSITIONING`
      );
      logger.info(
        `[PDFKit] 🔍 Label metadata: isInsideLabel=${isInsideLabel}, displayInParcel="${uiLabel.displayInParcel}"`
      );

      if (isInsideLabel && uiLabel.displayInParcel) {
        // Find the parcel this label should be displayed in
        // Match against properties.id (database ID) or id field
        const displayParcel = parcels.features.find(
          (p) =>
            (p.properties && p.properties.id == uiLabel.displayInParcel) ||
            p.id == uiLabel.displayInParcel
        );
        logger.info(
          `[PDFKit] 🔍 Looking for parcel with id=${
            uiLabel.displayInParcel
          }, found: ${displayParcel ? "YES" : "NO"}`
        );
        if (displayParcel) {
          // Convert parcel coordinates to PDF space (unwrap double-nested [[ring]] → [ring])
          let _ring0 = displayParcel.geometry.coordinates[0];
          if (Array.isArray(_ring0) && _ring0.length === 1 && Array.isArray(_ring0[0]) && Array.isArray(_ring0[0][0])) _ring0 = _ring0[0];
          const pdfCoords = _ring0.map((coord) => {
            const _c = Array.isArray(coord) ? [coord[0], coord[1]] : [coord.y ?? coord[1], coord.x ?? coord[0]];
            return transformCoords(_c[0], _c[1], extent, mapBounds);
          });

          const scaleValue = scale.value;
          let scaleBasedBearingFont;
          if (scaleValue <= 500) {
            scaleBasedBearingFont = 6;
          } else if (scaleValue <= 1000) {
            scaleBasedBearingFont = 6.5;
          } else if (scaleValue <= 2000) {
            scaleBasedBearingFont = 7;
          } else {
            scaleBasedBearingFont = 7.5;
          }

          const parcelGeom = analyzeParcelGeometry(pdfCoords, doc);
          const baseEdgeFontSize = Math.max(
            parcelGeom.edgeFontSize,
            scaleBasedBearingFont
          );
          suffixFontSize = Math.max(8, baseEdgeFontSize * 0.95);
          suffixLabelParcelCoords = pdfCoords;

          // POI-directed placement (replaces edge-following + multi-strategy chain)
          const poiResult = jointSuffixPlacements.get(beaconName) ?? placeSuffixLabelPOIDirected(
            pos, pdfCoords, displayLabel, doc, suffixFontSize, beaconRadius, collisionDetector,
            nearbyBeacons(beaconName, pos)
          );
          labelPos = { x: poiResult.x, y: poiResult.y };
          suffixFontSize = poiResult.fontSize;
          suffixRotationAngle = poiResult.rotation;
          suffixCramped = poiResult.cramped;
        } else {
          logger.error(
            `[PDFKit] ❌ Could not find parcel ${uiLabel.displayInParcel} for beacon "${beaconName}"`
          );
        }
      }

      // Fallback position for labels outside parcels (non-matching beacons)
      if (!labelPos) {
        const closeOffset = beaconRadius + 3;
        labelPos = {
          x: pos.x + closeOffset,
          y: pos.y - closeOffset,
        };
        logger.info(
          `[PDFKit] 📍 Outside parcel label for "${beaconName}" at default offset`
        );
      }

      if (isInsideLabel) {
        suffixInsideCount++;
      } else {
        fullNameOutsideCount++;
      }
    } else {
      // FALLBACK: Backend labeling logic (only if UI labels not provided)
      logger.info(
        `[PDFKit] ⚠️ No UI label for "${beaconName}", using backend logic`
      );

      const parts = splitBeaconName(beaconName);

      // Control/reference beacons (no numeric prefix) - always show full name
      if (!parts) {
        config = labelConfig.outsideParcel;
        displayLabel = beaconName;
        isInsideLabel = false;

        const closeOffset = beaconRadius + 3;
        labelPos = {
          x: pos.x + closeOffset,
          y: pos.y - closeOffset,
        };

        fullNameOutsideCount++;
        logger.info(
          `[PDFKit] 🎯 Control beacon "${beaconName}": showing full name`
        );
      } else {
        const beaconSuffix = labelParts(beaconName).suffix;

        // PRIMARY: Find the display parcel directly by stand name.
        // The beacon name encodes the stand (e.g. "2475A" → stand "2475"), so
        // coordinate-proximity matching is unnecessary and fragile (floating-point
        // mismatches cause it to silently fall through to full-name rendering).
        const displayParcel = parcels.features.find(
          (p) => p.properties.stand?.toString() === parts.prefix &&
                 !p.properties.isOutsideFigure
        );

        if (displayParcel) {
          config = labelConfig.insideParcel;
          displayLabel = beaconSuffix;
          isInsideLabel = true;

          logger.info(
            `[PDFKit] ✂️ Suffix match: "${beaconName}" → suffix "${beaconSuffix}" inside stand ${displayParcel.properties.stand}`
          );

          // Position near beacon circle, avoiding boundaries (unwrap double-nested [[ring]] → [ring])
          let _ring1 = displayParcel.geometry.coordinates[0];
          if (Array.isArray(_ring1) && _ring1.length === 1 && Array.isArray(_ring1[0]) && Array.isArray(_ring1[0][0])) _ring1 = _ring1[0];
          const pdfCoords = _ring1.map((coord) => {
            const _c = Array.isArray(coord) ? [coord[0], coord[1]] : [coord.y ?? coord[1], coord.x ?? coord[0]];
            return transformCoords(_c[0], _c[1], extent, mapBounds);
          });

          const scaleValue = scale.value;
          let scaleBasedBearingFont;
          if (scaleValue <= 500) {
            scaleBasedBearingFont = 6;
          } else if (scaleValue <= 1000) {
            scaleBasedBearingFont = 6.5;
          } else if (scaleValue <= 2000) {
            scaleBasedBearingFont = 7;
          } else {
            scaleBasedBearingFont = 7.5;
          }

          const parcelGeom = analyzeParcelGeometry(pdfCoords, doc);
          const baseEdgeFontSize = Math.max(
            parcelGeom.edgeFontSize,
            scaleBasedBearingFont
          );
          suffixFontSize = Math.max(8, baseEdgeFontSize * 0.95);
          suffixLabelParcelCoords = pdfCoords;

          // POI-directed placement
          const poiResult2 = jointSuffixPlacements.get(beaconName) ?? placeSuffixLabelPOIDirected(
            pos, pdfCoords, displayLabel, doc, suffixFontSize, beaconRadius, collisionDetector,
            nearbyBeacons(beaconName, pos)
          );
          labelPos = { x: poiResult2.x, y: poiResult2.y };
          suffixFontSize = poiResult2.fontSize;
          suffixRotationAngle = poiResult2.rotation;
          suffixCramped = poiResult2.cramped;

          suffixInsideCount++;
        } else {
          // No parcel found with this stand prefix - show full name outside
          config = labelConfig.outsideParcel;
          displayLabel = beaconName;
          isInsideLabel = false;

          logger.info(
            `[PDFKit] ⚠️ No parcel with stand "${parts.prefix}" found for beacon "${beaconName}": showing full name outside`
          );

          const closeOffset = beaconRadius + 3;
          labelPos = {
            x: pos.x + closeOffset,
            y: pos.y - closeOffset,
          };

          fullNameOutsideCount++;
        }
      }
    }

    if (!isInsideLabel && typeof displayLabel === "string") {
      const incidentParcels = findParcelsWithBeaconVertex(
        beacon.geometry.coordinates,
        parcels
      );
      if (incidentParcels.length > 0) {
        incidentPdfCoordsList = incidentParcels.map((p) => {
          let _ring2 = p.geometry.coordinates[0];
          if (Array.isArray(_ring2) && _ring2.length === 1 && Array.isArray(_ring2[0]) && Array.isArray(_ring2[0][0])) _ring2 = _ring2[0];
          return _ring2.map((coord) => {
            const _c = Array.isArray(coord) ? [coord[0], coord[1]] : [coord.y ?? coord[1], coord.x ?? coord[0]];
            return transformCoords(_c[0], _c[1], extent, mapBounds);
          });
        });
        fullOutsidePolygons = incidentPdfCoordsList.map((ring) =>
          Array.isArray(ring) ? ring.map((pt) => [pt.x, pt.y]) : null
        );

        const scaleValue = Number(scale?.value) || 500;
        let scaleBasedBearingFont;
        if (scaleValue <= 500) {
          scaleBasedBearingFont = 6;
        } else if (scaleValue <= 1000) {
          scaleBasedBearingFont = 6.5;
        } else if (scaleValue <= 2000) {
          scaleBasedBearingFont = 7;
        } else {
          scaleBasedBearingFont = 7.5;
        }

        let bestBaseEdgeFontSize = scaleBasedBearingFont;
        for (const pdfCoords of incidentPdfCoordsList) {
          const parcelGeom = analyzeParcelGeometry(pdfCoords, doc);
          const baseEdgeFontSize = Math.max(
            parcelGeom.edgeFontSize,
            scaleBasedBearingFont
          );
          bestBaseEdgeFontSize = Math.max(bestBaseEdgeFontSize, baseEdgeFontSize);
        }
        fullNameFontSize = Math.max(8, bestBaseEdgeFontSize * 0.95);
      }
    }

    const isSuffixLabel =
      isInsideLabel &&
      typeof displayLabel === "string" &&
      /^[A-Z]+$/.test(displayLabel) &&
      Number.isFinite(suffixFontSize) &&
      Array.isArray(suffixLabelParcelCoords);

    // CARTOGRAPHIC PRINCIPLE: Label size proportional to symbol size
    // Optimal ratio: label height = 70% of beacon diameter for visual harmony
    // This ensures labels are clearly readable relative to the beacon circles
    const beaconDiameter = beaconRadius * 2;
    const optimalLabelHeight = beaconDiameter * 0.7;

    // Convert label height to font size (font size ≈ label height / 1.2)
    // Range 8-11pt for field readability — minimum 8pt ensures legibility in field conditions
    const fontSize = isSuffixLabel
      ? suffixFontSize
      : Number.isFinite(fullNameFontSize)
        ? fullNameFontSize
        : Math.max(8, Math.min(11, optimalLabelHeight / 1.2));

    const fontFamily = isSuffixLabel ? "Helvetica-Bold" : config.font.family;

    if (isSuffixLabel && jointSuffixPlacements.has(beaconName)) doc.font(fontFamily).fontSize(fontSize);
    const labelWidth = doc.widthOfString(displayLabel, {
      font: fontFamily,
      size: fontSize,
    });
    const labelHeight = fontSize * 1.2;

    const isOutsideFullLabel = !isInsideLabel && !isSuffixLabel;

    if (isOutsideFullLabel) {
      const paddingFromCircle = 0.8;
      const tight = tryTightFullBeaconLabelPosition(
        pos,
        labelWidth,
        labelHeight,
        beaconRadius,
        paddingFromCircle,
        fullOutsidePolygons,
        collisionDetector
      );
      if (tight) {
        labelPos = { x: tight.x, y: tight.y };
        fullOutsideForced = true;
      }
    }

    if (!isInsideLabel && !isSuffixLabel && Array.isArray(incidentPdfCoordsList)) {
      const edgeBase = calculateFullBeaconLabelOutsideOnEdge(
        pos,
        incidentPdfCoordsList,
        displayLabel,
        doc,
        scale,
        beaconRadius,
        fontSize,
        fontFamily,
        collisionDetector
      );
      if (edgeBase) {
        labelPos = edgeBase;
        fullOutsideForced = true;
      }
    }

    // For inside-parcel labels: check collision detector and try parcel-constrained nudges
    // For outside-parcel labels: use collision detector freely
    let finalPos;
    if (isInsideLabel) {
      finalPos = labelPos;  // placeSuffixLabelPOIDirected handles collision internally
    } else if (!isSuffixLabel && fullOutsideForced) {
      finalPos = labelPos;
    } else {
      const candidate = collisionDetector.findOptimalPosition(
        labelPos.x,
        labelPos.y,
        labelWidth,
        labelHeight,
        mapBounds
      );
      if (!candidate) {
        // All positions collide — render at original labelPos rather than skip
        finalPos = labelPos;
      } else if (
        !isSuffixLabel &&
        Array.isArray(fullOutsidePolygons) &&
        fullOutsidePolygons.length > 0
      ) {
        const rect = {
          x: candidate.x,
          y: candidate.y,
          width: labelWidth,
          height: labelHeight,
        };
        if (isRectOutsidePolygons(rect, fullOutsidePolygons)) {
          finalPos = candidate;
        } else {
          const centroids = fullOutsidePolygons
            .filter((poly) => Array.isArray(poly) && poly.length >= 3)
            .map((poly) => {
              const pts = poly.map(([x, y]) => ({ x, y }));
              return calculateCentroidFromPDFCoords(pts);
            })
            .filter((c) => c && Number.isFinite(c.x) && Number.isFinite(c.y));
          let cx = pos.x;
          let cy = pos.y;
          if (centroids.length > 0) {
            cx =
              centroids.reduce((acc, c) => acc + c.x, 0) / centroids.length;
            cy =
              centroids.reduce((acc, c) => acc + c.y, 0) / centroids.length;
          }
          let dx = pos.x - cx;
          let dy = pos.y - cy;
          const len = Math.sqrt(dx * dx + dy * dy) || 1;
          dx /= len;
          dy /= len;

          const scaleValue = Number(scale?.value) || 500;
          const groundClearanceMeters = 1.5;
          const mmPerPoint = 0.352778;
          const clearanceOnPageMM =
            groundClearanceMeters * 1000 * (1 / scaleValue);
          const clearanceOnPagePt = clearanceOnPageMM / mmPerPoint;
          const distanceBaseOffset = Math.max(
            1.5,
            Math.min(6, clearanceOnPagePt)
          );
          const basePush = beaconRadius + distanceBaseOffset + labelHeight * 0.5 + 0.8;

          const multipliers = [1, 1.25, 1.5, 1.8, 2.1, 2.6, 3.2];
          let found = null;
          for (const m of multipliers) {
            const centerX = pos.x + dx * basePush * m;
            const centerY = pos.y + dy * basePush * m;
            const x = centerX - labelWidth / 2;
            const y = centerY - labelHeight / 2;
            const testRect = { x, y, width: labelWidth, height: labelHeight };
            if (!isRectOutsidePolygons(testRect, fullOutsidePolygons)) continue;
            if (!collisionDetector.hasCollision(x, y, labelWidth, labelHeight)) {
              found = { x, y };
              break;
            }
          }
          if (!found) {
            for (const m of multipliers) {
              const centerX = pos.x + dx * basePush * m;
              const centerY = pos.y + dy * basePush * m;
              const x = centerX - labelWidth / 2;
              const y = centerY - labelHeight / 2;
              const testRect = { x, y, width: labelWidth, height: labelHeight };
              if (!isRectOutsidePolygons(testRect, fullOutsidePolygons)) continue;
              // Second-pass: accept polygon-clear position even if it has a label collision,
              // but prefer a collision-free one when available.
              if (!found && collisionDetector && !collisionDetector.hasCollision(x, y, labelWidth, labelHeight)) {
                found = { x, y };
                break;
              }
              if (!found) {
                found = { x, y }; // polygon-clear fallback, collision tolerated
              }
            }
          }
          finalPos = found || candidate;
        }
      } else {
        finalPos = candidate;
      }
    }

    doc.save();

    if (isOutsideFullLabel && collisionDetector) {
      const nudged = nudgeOutsideFullBeaconLabelTowardCircle(
        pos,
        finalPos,
        labelWidth,
        labelHeight,
        beaconRadius,
        mapBounds,
        fullOutsidePolygons,
        collisionDetector
      );
      if (nudged) {
        finalPos = nudged;
      }
    }

    let verticalOffset = isSuffixLabel ? 0 : 2.5;
    if (isOutsideFullLabel) verticalOffset = 0;

    // A letter that could only be squeezed in (shrunk well down, or against a
    // boundary) is not drawn here: its crowded neighbourhood goes to an inset,
    // where it fits at full size. See beaconClusterInset.js. Drawn later, as it
    // would have been, if the cluster does not get an inset.
    const _standOfBeacon = splitBeaconName(beaconName)?.prefix ?? '';
    if (isSuffixLabel && suffixCramped && insetManager && _standOfBeacon) {
      doc.restore();
      crampedItems.push({
        name: beaconName, stand: _standOfBeacon, pos, rawCoord: beacon.geometry.coordinates,
        draw: { finalPos, labelWidth, labelHeight, fontSize, fontFamily, color: config.color,
          text: displayLabel, rotation: suffixRotationAngle },
      });
      return;
    }

    if (isSuffixLabel) {
      const centerX = finalPos.x + labelWidth / 2;
      const centerY = finalPos.y + verticalOffset + labelHeight / 2;
      if (labelMetrics) {
        labelMetrics.minSuffixFont = Math.min(labelMetrics.minSuffixFont, fontSize);
        noteLetter(beaconName, centerX, centerY, labelWidth, fontSize, suffixRotationAngle);
      }

      doc.translate(centerX, centerY);
      // Horizontal unless the fit stood the letter across a thin strip.
      if (suffixRotationAngle) doc.rotate(suffixRotationAngle);
      doc
        .fontSize(fontSize)
        .font(fontFamily)
        .fillColor(config.color)
        .text(displayLabel, -labelWidth / 2, -labelHeight / 2, {
          lineBreak: false,
        });
    } else {
      doc
        .fontSize(fontSize)
        .font(fontFamily)
        .fillColor(config.color)
        .text(displayLabel, finalPos.x, finalPos.y + verticalOffset, {
          lineBreak: false,
        });
    }
    doc.restore();

    // Register ALL beacon labels with collision detector
    // This ensures distance/bearing labels and parcel labels avoid beacon labels
    if (isSuffixLabel) {
      const centerX = finalPos.x + labelWidth / 2;
      const centerY = finalPos.y + verticalOffset + labelHeight / 2;
      // Register the axis-aligned extent of the (possibly rotated) box.
      const rr = (suffixRotationAngle * Math.PI) / 180;
      const ew = Math.abs(Math.cos(rr)) * labelWidth + Math.abs(Math.sin(rr)) * labelHeight;
      const eh = Math.abs(Math.sin(rr)) * labelWidth + Math.abs(Math.cos(rr)) * labelHeight;
      collisionDetector.addRegion(centerX - ew / 2, centerY - eh / 2, ew, eh);
    } else {
      collisionDetector.addRegion(
        finalPos.x,
        finalPos.y + verticalOffset,
        labelWidth,
        labelHeight
      );
    }
    })(beacon);
  }

  // Cramped beacons: one inset per crowded cluster. A letter drawn in place that
  // cannot clear the lines lies across a boundary, so every cluster gets its
  // inset; the cap below is only a sanity limit for a plan with no room left.
  if (crampedItems.length > 0 && insetManager) {
    const drawSuffix = (it) => {
      const d = it.draw;
      if (labelMetrics) labelMetrics.minSuffixFont = Math.min(labelMetrics.minSuffixFont, d.fontSize);
      const cx = d.finalPos.x + d.labelWidth / 2, cy = d.finalPos.y + d.labelHeight / 2;
      if (labelMetrics) noteLetter(it.name, cx, cy, d.labelWidth, d.fontSize, d.rotation);
      doc.save();
      doc.translate(cx, cy);
      if (d.rotation) doc.rotate(d.rotation);
      doc.fontSize(d.fontSize).font(d.fontFamily).fillColor(d.color)
        .text(d.text, -d.labelWidth / 2, -d.labelHeight / 2, { lineBreak: false });
      doc.restore();
    };
    const MAX_BEACON_INSETS = 30;
    const toPdf = (yy, xx) => transformCoords(yy, xx, extent, mapBounds);
    const beaconRows = beacons.features.map((b) => {
      const nm = b.properties.name || b.properties.id || "B";
      const parts = splitBeaconName(nm);
      return {
        name: String(nm), stand: parts?.prefix ?? '', suffix: parts ? labelParts(nm).suffix : '',
        y: b.geometry.coordinates[0], x: b.geometry.coordinates[1],
      };
    });
    // Stand outlines in PDF space, for keeping inset tags off the stands.
    const standPolys = [];
    for (const f of parcels.features) {
      if (f.properties?.isOutsideFigure) continue;
      let ring = f.geometry?.coordinates?.[0];
      if (Array.isArray(ring) && ring.length === 1 && Array.isArray(ring[0]) && Array.isArray(ring[0][0])) ring = ring[0];
      if (!Array.isArray(ring) || ring.length < 3) continue;
      standPolys.push({
        stand: String(f.properties?.stand ?? ''),
        poly: ring.map((c) => {
          const cc = Array.isArray(c) ? [c[0], c[1]] : [c.y ?? c[1], c.x ?? c[0]];
          return toPdf(cc[0], cc[1]);
        }),
      });
    }
    const inAnyStand = (px, py) => standPolys.some((sp) => isPointInPolygonPDF({ x: px, y: py }, sp.poly));
    // The road edges a cluster's beacons sit on: boundary segments through one of
    // them (8pt or longer) with a stand on ONE side only -- a stand's frontage, or
    // the figure's outline. Longest first; each as {ang, L} with ang in (-90, 90].
    const frontageCandidates = (cluster) => {
      const out = [];
      for (const sg of avoidSegments) {
        const L = Math.hypot(sg.x2 - sg.x1, sg.y2 - sg.y1);
        if (L < 8) continue;
        const onIt = cluster.some((m) => {
          const t = Math.max(0, Math.min(1, ((m.pos.x - sg.x1) * (sg.x2 - sg.x1) + (m.pos.y - sg.y1) * (sg.y2 - sg.y1)) / (L * L)));
          return Math.hypot(m.pos.x - (sg.x1 + t * (sg.x2 - sg.x1)), m.pos.y - (sg.y1 + t * (sg.y2 - sg.y1))) < 1.5;
        });
        if (!onIt) continue;
        const mx = (sg.x1 + sg.x2) / 2, my = (sg.y1 + sg.y2) / 2;
        const nx = -(sg.y2 - sg.y1) / L, ny = (sg.x2 - sg.x1) / L;
        const front = inAnyStand(mx + nx * 3, my + ny * 3) !== inAnyStand(mx - nx * 3, my - ny * 3);
        let ang = (Math.atan2(sg.y2 - sg.y1, sg.x2 - sg.x1) * 180) / Math.PI;
        if (ang > 90) ang -= 180;
        if (ang <= -90) ang += 180;
        out.push({ ang: Math.round(ang * 10) / 10, L, front });
      }
      return out.sort((p, q) => q.L - p.L);
    };
    const primaryOf = (cands) => cands.find((c) => c.front) ?? null;
    const allClusters = clusterCramped(crampedItems);
    const clusterInfo = allClusters.map((c) => ({
      cands: frontageCandidates(c),
      cx: c.reduce((a, m) => a + m.pos.x, 0) / c.length,
      cy: c.reduce((a, m) => a + m.pos.y, 0) / c.length,
    }));
    // Labels for beacons along the same road read as one run: where a cluster sits
    // at the meeting of two lines, it takes the one nearest in direction to the
    // nearest other cluster's, instead of whichever is longer.
    const alignAngleOf = (ci) => {
      const me = clusterInfo[ci];
      const mine = primaryOf(me.cands);
      // Other directions the label may also take: every road-edge line through the
      // cluster's beacons and the direction of the nearest runs (filled in below).
      me.extraAngles = me.cands.filter((c) => c.front).map((c) => c.ang);
      // The nearest other cluster that has a road edge of its own sets the run's
      // direction. Any line through THIS cluster's beacons within 10 degrees of it
      // (the far boundary of the same road included) beats a longer line pointing
      // elsewhere -- e.g. the figure's outline where it meets the road.
      let nb = null, nbD = Infinity;
      clusterInfo.forEach((o, j) => {
        if (j === ci || !primaryOf(o.cands)) return;
        const d = Math.hypot(o.cx - me.cx, o.cy - me.cy);
        if (d < nbD) { nbD = d; nb = o; }
      });
      if (nb && nbD <= 600) {
        const want = primaryOf(nb.cands).ang;
        let best = null;
        for (const c of me.cands) {
          const diff = Math.abs(c.ang - want);
          if (diff <= 10 && (!best || diff < best.diff - 1e-6 || (Math.abs(diff - best.diff) <= 1e-6 && c.front && !best.c.front))) best = { c, diff };
        }
        me.extraAngles.push(want);
        if (best) return best.c.ang;
      }
      // None of its own lines runs with the road. If it nevertheless lies ALONG
      // another cluster's road line (within RUN_BAND_PT of it, sideways), it is part
      // of the same run -- the beacons of one road's frontage, or the far side of
      // it -- and takes that line's direction so the labels read as one run.
      const RUN_BAND_PT = 70;
      let run = null;
      clusterInfo.forEach((o, j) => {
        const p = j === ci ? null : primaryOf(o.cands);
        if (!p) return;
        const r = (p.ang * Math.PI) / 180;
        const vx = me.cx - o.cx, vy = me.cy - o.cy;
        const along = Math.abs(vx * Math.cos(r) + vy * Math.sin(r));
        const across = Math.abs(-vx * Math.sin(r) + vy * Math.cos(r));
        if (across <= RUN_BAND_PT && along <= 700 && (!run || along < run.along)) run = { along, ang: p.ang };
        if (across <= RUN_BAND_PT && along <= 700) me.extraAngles.push(p.ang);
      });
      if (run) return run.ang;
      return mine ? mine.ang : null;
    };
    if (labelMetrics) labelMetrics.crampedLetters += crampedItems.length;
    // Marks one cluster on the plan with its inset label (the cell label, e.g. "3a").
    const placeTag = (cluster, idx, inset, label) => {
      // Mark the cluster on the plan with the inset's number alone, written like
      // a contiguous-parcel label in the open ground (the road) beside the
      // beacon(s) it magnifies: no ring, so the plan carries one small label per
      // inset rather than a drawn shape. It must lie outside every stand (a number
      // inside a stand reads as that stand's), clear of boundary lines and of every
      // label already placed, and it may turn when that is the only way to find
      // room. The nearest such spot to ANY of the cluster's beacons wins; a turn
      // costs a little, so horizontal wins whenever it is clear.
      const tag = `Inset ${label}`;
      doc.fontSize(8).font('Helvetica-Bold');
      const tw = doc.widthOfString(tag), th = 8;
      // The line the cluster's beacons sit on, for the label to run along: of the
      // boundary segments passing through any of them (and long enough to read as a
      // line), the one nearest horizontal. The turn is therefore only ever a few
      // degrees, so the label still reads left to right; where every line through
      // the cluster is steeper than ALIGN_MAX_DEG the label stays horizontal.
      const ALIGN_MAX_DEG = 45;
      let align = 0;
      // Beacons spread along a frontage (the stands' road edge) define its direction
      // better than any one segment does -- a stand's long side lines run square to
      // the road and would otherwise win. Their principal axis is the road's
      // direction, whatever its angle: the label runs the way the road label does.
      let alignedToFrontage = false;
      // First choice: the road edge the cluster's beacons sit on (see
      // frontageCandidates / alignAngleOf above).
      {
        const pre = alignAngleOf(idx);
        if (pre !== null) { align = pre; alignedToFrontage = true; }
      }
      if (!alignedToFrontage) {
        const pts = [];
        for (const m of cluster) if (!pts.some((q) => Math.hypot(q.x - m.pos.x, q.y - m.pos.y) < 1)) pts.push(m.pos);
        if (pts.length >= 2) {
          const mx = pts.reduce((a, p) => a + p.x, 0) / pts.length;
          const my = pts.reduce((a, p) => a + p.y, 0) / pts.length;
          let sxx = 0, syy = 0, sxy = 0;
          for (const p of pts) { sxx += (p.x - mx) ** 2; syy += (p.y - my) ** 2; sxy += (p.x - mx) * (p.y - my); }
          const spread = Math.sqrt(Math.max(sxx, syy) / pts.length);
          if (spread >= 3) {
            let ang = (0.5 * Math.atan2(2 * sxy, sxx - syy) * 180) / Math.PI;
            if (ang > 90) ang -= 180;
            if (ang <= -90) ang += 180;
            align = Math.round(ang * 10) / 10;
            alignedToFrontage = true;
          }
        }
      }
      if (!alignedToFrontage) {
        let bestAbs = Infinity, bestLen = 0;
        for (const sg of avoidSegments) {
          const L = Math.hypot(sg.x2 - sg.x1, sg.y2 - sg.y1);
          if (L < 8) continue;
          const onIt = cluster.some((m) => {
            const t = Math.max(0, Math.min(1, ((m.pos.x - sg.x1) * (sg.x2 - sg.x1) + (m.pos.y - sg.y1) * (sg.y2 - sg.y1)) / (L * L)));
            return Math.hypot(m.pos.x - (sg.x1 + t * (sg.x2 - sg.x1)), m.pos.y - (sg.y1 + t * (sg.y2 - sg.y1))) < 1.5;
          });
          if (!onIt) continue;
          let ang = (Math.atan2(sg.y2 - sg.y1, sg.x2 - sg.x1) * 180) / Math.PI;
          if (ang > 90) ang -= 180;
          if (ang <= -90) ang += 180;
          const ab = Math.abs(ang);
          if (ab < bestAbs - 1e-6 || (Math.abs(ab - bestAbs) <= 1e-6 && L > bestLen)) { bestAbs = ab; bestLen = L; align = ang; }
        }
        if (Math.abs(align) > ALIGN_MAX_DEG) align = 0;
        align = Math.round(align * 10) / 10;
      }
      // A label may lie inside a stand only if its beacons are in-parcel beacons of
      // THAT stand. Written in a neighbouring stand it reads as that stand's, so
      // the cluster's own stands are the only ones it may overlap.
      // A road name close by gives the road's direction outright: the label is
      // oriented to it ("same way as the road label"). Frontage lines between
      // close beacons can be too short to measure, and a direction borrowed from a
      // neighbouring cluster can belong to a different road altogether.
      const ROAD_DIR_REACH_PT = 60;
      {
        const ccx = cluster.reduce((a, m) => a + m.pos.x, 0) / cluster.length;
        const ccy = cluster.reduce((a, m) => a + m.pos.y, 0) / cluster.length;
        let bd = ROAD_DIR_REACH_PT, ra = null;
        for (const r of roadNameLabels) {
          const d = Math.hypot(r.cx - ccx, r.cy - ccy);
          if (d <= bd) { bd = d; ra = r.angle; }
        }
        if (ra !== null) {
          if (ra > 90) ra -= 180;
          if (ra <= -90) ra += 180;
          ra = Math.round(ra * 10) / 10;
          if (ra !== align) {
            if (clusterInfo[idx]) clusterInfo[idx].extraAngles = [...(clusterInfo[idx].extraAngles ?? []), align];
            align = ra;
          }
        }
      }
      const ownStands = new Set(cluster.map((m) => String(m.stand)));
      // Lettered like the nearest road name (within ROAD_FONT_REACH_PT of the
      // cluster): its size is the one that fits that road's narrow reserve, so
      // the tag can sit right at the beacons and reads as part of the road.
      // Without a road name nearby the size trades off against distance, 8 down to 6.
      const ROAD_FONT_REACH_PT = 120;
      let roadFont = null;
      {
        const ccx = cluster.reduce((a, m) => a + m.pos.x, 0) / cluster.length;
        const ccy = cluster.reduce((a, m) => a + m.pos.y, 0) / cluster.length;
        let bd = ROAD_FONT_REACH_PT;
        for (const r of roadNameLabels) {
          const d = Math.hypot(r.cx - ccx, r.cy - ccy);
          if (d <= bd) { bd = d; roadFont = r.fontSize; }
        }
      }
      // Never above the usual 8pt (it would not fit beside the beacons) nor below 5pt
      // (the smallest a road name shrinks to and still legible).
      if (roadFont) roadFont = Math.round(Math.max(5, Math.min(8, roadFont)) * 10) / 10;
      const FONTS = [8, 7, 6.5, 6];
      const FONT_COST_PT = 8; // distance traded for one point of lettering size
      // The road direction first, then the other road directions around (a corridor
      // between two roads' edges may run at an angle the primary line does not),
      // then a few degrees either side and the small turns.
      const extraAngles = [...new Set((clusterInfo[idx]?.extraAngles ?? []).map((a) => Math.round(a * 10) / 10))].filter((a) => a !== align);
      const rots = [...new Set([align, ...extraAngles, align + 8, align - 8, 0, 15, -15, 30, -30, 45, -45])];
      // How far a turn is from a road direction: nothing for the primary one, a little for another.
      const turnCost = (rot) => {
        if (rot === align) return 0;
        if (extraAngles.includes(rot)) return 3;
        return Math.abs(rot - align) < 9 ? 2 : 10 + Math.abs(rot - align) * 0.1;
      };
      const anchors = tagAnchorMembers(cluster);
      const build = (fs, gaps, ref = FONTS[0]) => {
        doc.fontSize(fs).font('Helvetica-Bold');
        const w = doc.widthOfString(tag), h = fs;
        const out = [];
        for (const rot of rots) {
          const rr = (rot * Math.PI) / 180;
          const ew = Math.abs(Math.cos(rr)) * w + Math.abs(Math.sin(rr)) * h;
          const eh = Math.abs(Math.sin(rr)) * w + Math.abs(Math.cos(rr)) * h;
          for (const m of anchors) {
            for (let a = 0; a < 360; a += 15) {
              const dx = Math.cos((a * Math.PI) / 180), dy = Math.sin((a * Math.PI) / 180);
              // How far the label reaches from its centre along this bearing: its
              // support function on ITS OWN axes. (Using the axis-aligned extent
              // overstates it badly for a turned label -- 12pt for a 20x7pt label at
              // 56 degrees where the truth across the road is 3.4pt -- and sets the
              // label out beyond the road it was meant to sit in.)
              const ux = Math.cos(rr), uy = Math.sin(rr);
              const reach = (Math.abs(dx * ux + dy * uy) * w + Math.abs(-dx * uy + dy * ux) * h) / 2;
              for (const gap of gaps) {
                const d = beaconRadius + gap + reach;
                out.push({ rot, ew, eh, dx, dy, reach, gap, fs, tw: w, th: h, bx: m.pos.x, by: m.pos.y,
                  x: m.pos.x + dx * d, y: m.pos.y + dy * d,
                  // Along the road costs nothing. A label off its road's direction
                  // pays enough that it only wins when nothing aligned fits within
                  // reach, so the labels along one road keep reading as one run.
                  // A smaller label costs FONT_COST_PT per point shrunk, so a 6pt label
                  // beside its beacons beats an 8pt one a stand away.
                  cost: gap + (ref - fs) * FONT_COST_PT
                    + turnCost(rot) });
              }
            }
          }
        }
        // A narrow road: positions by bearing and gap are too sparse to find the few
        // that fit between two lines, so for the road's own directions the label is
        // also slid ALONG the road at several sideways offsets from each beacon.
        for (const rot of [...new Set([align, ...extraAngles])]) {
          const rr = (rot * Math.PI) / 180;
          const ux = Math.cos(rr), uy = Math.sin(rr), nx = -Math.sin(rr), ny = Math.cos(rr);
          const ew = Math.abs(ux) * w + Math.abs(uy) * h, eh = Math.abs(uy) * w + Math.abs(ux) * h;
          for (const m of anchors) {
            for (let side = 2.5; side <= 10; side += 0.75) {
              for (const sg of [1, -1]) {
                for (let along = -36; along <= 36; along += 2) {
                  // Nearest the label's box comes to the beacon, in the label's own frame.
                  const gapToCircle = Math.hypot(Math.max(Math.abs(along) - w / 2, 0), Math.max(side - h / 2, 0)) - beaconRadius;
                  if (gapToCircle < 0.4) continue;
                  out.push({ rot, ew, eh, gap: Math.round(gapToCircle * 10) / 10, fs, tw: w, th: h, bx: m.pos.x, by: m.pos.y,
                    x: m.pos.x + ux * along + nx * side * sg, y: m.pos.y + uy * along + ny * side * sg,
                    cost: gapToCircle + (ref - fs) * FONT_COST_PT + turnCost(rot) });
                }
              }
            }
          }
        }
        return out.sort((p, q) => p.cost - q.cost);
      };
      // The dashed ring that marks the inset's area on the plan. It takes in the
      // cluster's own beacon circles and neither touches nor cuts across any other
      // circle or label. The tag goes wholly inside it when there is open ground
      // there (the ring then grows a little to make room), else beside it, but
      // never across the line.
      const _members = new Set(cluster.map((m) => m.name));
      const _xs = cluster.map((m) => m.pos.x), _ys = cluster.map((m) => m.pos.y);
      const ringArgs = {
        cx: (Math.min(..._xs) + Math.max(..._xs)) / 2, cy: (Math.min(..._ys) + Math.max(..._ys)) / 2,
        cluster: cluster.map((m) => m.pos),
        otherBeacons: beaconRows.filter((b) => !_members.has(b.name)).map((b) => toPdf(b.y, b.x)),
        rects: collisionDetector.occupiedRegions,
        beaconRadius,
      };
      const ringBase = fitIndicatorRing(ringArgs);
      let ring = null; // set only while looking for a spot wholly inside a ring
      let insideOnly = false;
      const ringOk = (o, testRing = ring) => {
        if (!testRing) return true;
        const ring = testRing;
        const x0 = o.x - o.ew / 2, x1 = o.x + o.ew / 2, y0 = o.y - o.eh / 2, y1 = o.y + o.eh / 2;
        const nx = Math.max(x0, Math.min(ring.cx, x1)), ny = Math.max(y0, Math.min(ring.cy, y1));
        const dmin = Math.hypot(nx - ring.cx, ny - ring.cy);
        const dmax = Math.max(Math.hypot(x0 - ring.cx, y0 - ring.cy), Math.hypot(x1 - ring.cx, y0 - ring.cy), Math.hypot(x0 - ring.cx, y1 - ring.cy), Math.hypot(x1 - ring.cx, y1 - ring.cy));
        const inside = dmax <= ring.r - 0.8;
        return insideOnly ? inside : (inside || dmin >= ring.r + 0.8);
      };
      const fits = (o) =>
        ringOk(o) &&
        o.x - o.ew / 2 >= mapBounds.x && o.x + o.ew / 2 <= mapBounds.x + mapBounds.width &&
        o.y - o.eh / 2 >= mapBounds.y && o.y + o.eh / 2 <= mapBounds.y + mapBounds.height &&
        rotatedBoxClear(o.x, o.y, o.tw, o.th, o.rot, avoidSegments, 1) &&
        !collisionDetector.hasCollision(o.x - o.ew / 2, o.y - o.eh / 2, o.ew, o.eh, 1);
      // fits() has already ruled out any boundary line crossing the label, so it
      // lies wholly inside one stand or wholly outside them all: its centre says
      // which. (Testing its axis-aligned extent instead overstates a turned label
      // badly -- a label at 54 degrees would "overlap" the stands either side of a
      // narrow road that it actually fits down.)
      const standsHit = (o) =>
        standPolys.filter((sp) => isPointInPolygonPDF({ x: o.x, y: o.y }, sp.poly)).map((sp) => sp.stand);
      const allowed = (hit) => hit.every((st) => ownStands.has(st));
      // Beside the beacon with no leader line. Each size is tried over the near
      // gaps first: the nearest clear spot in no foreign stand, preferring one in
      // no stand at all (within a few points) to one in the cluster's own stand.
      // The letter shrinks, never below FLOOR, before a spot further out is taken.
      const NEAR_GAPS = [1.5, 3, 5, 8, 12, 18, 26];
      const FAR_GAPS = [...NEAR_GAPS, 36, 50, 70];
      // outsideOnly: the road (or open ground) only. Otherwise the cluster's own
      // stands are allowed too.
      const pick = (opts, outsideOnly) => {
        for (const o of opts) {
          if (!fits(o)) continue;
          const hit = standsHit(o);
          if (outsideOnly ? hit.length === 0 : allowed(hit)) return { o, hit };
        }
        return null;
      };
      // In the road at any size first; only then in the cluster's own stand.
      // Every size at once, nearest-and-largest first, so size and distance trade
      // off through the cost rather than the largest size always winning.
      // Candidates in the order to try them (cheapest first, ties in generation order), made one at a
      // time as pick() asks for them: the first that fits is usually within the first few hundred of
      // millions, so nothing needs building or sorting up front. See pdfkitGeoPDF/insetTagCandidates.js,
      // whose test checks the sequence equals the one build() + sort used to give.
      const tagWidthAt = (fs) => { doc.fontSize(fs).font('Helvetica-Bold'); return doc.widthOfString(tag); };
      const candidatesFor = (fonts, gaps, ref) => insetTagCandidates({
        fonts, gaps, ref, anchors, rots, alongRots: [...new Set([align, ...extraAngles])],
        widthAt: tagWidthAt, beaconRadius, turnCost, fontCostPt: FONT_COST_PT,
      });
      const allSizes = (gaps) => candidatesFor(FONTS, gaps, FONTS[0]);
      let picked = null;
      // Inside the ring first, on open ground, growing the ring a little at a time.
      for (const extra of [0, 3, 6, 10, 14, 18]) {
        const cand = extra === 0 ? ringBase : fitIndicatorRing({ ...ringArgs, minR: ringBase.r + extra });
        if (!cand.clear) continue;
        ring = cand;
        insideOnly = true;
        // Only if the tag still sits beside the beacons it marks: a big ring that
        // lets the tag drift away from them defeats the point of marking the spot.
        const inRing = pick(allSizes(NEAR_GAPS), true);
        if (inRing && inRing.o.gap <= 12) { picked = inRing; break; }
      }
      insideOnly = false;
      // Otherwise the tag is placed as usual and the ring is fitted round it afterwards.
      const insideRing = picked ? ring : null;
      ring = null;
      // The spot for the tag: the road's own size beside the beacons, then any size
      // near, then further out.
      const pickSpot = () => {
        let got = null;
        if (roadFont) {
          const roadNear = candidatesFor([roadFont], NEAR_GAPS, roadFont);
          got = pick(roadNear, true) || pick(roadNear, false);
        }
        if (!got) {
          const near = allSizes(NEAR_GAPS);
          got = pick(near, true) || pick(near, false);
        }
        if (!got) {
          const far = allSizes(FAR_GAPS);
          got = pick(far, true) || pick(far, false);
        }
        return got;
      };
      if (!picked) picked = pickSpot();
      // The ring, fitted BEFORE the tag is registered so the tag is never what holds it
      // back from clearing a stand letter: if the tag then lies across the ring, it is
      // the tag that moves (to a spot wholly inside or outside the ring).
      // A ring with room round the beacons, not one hugging them: at least RING_MARGIN_PT
      // beyond the cluster's circles. It must not cut an in-parcel letter or label; a
      // neighbour's beacon circle is spared if that can be had too, else it is cut
      // (a cut circle reads better than a cut letter).
      const fitRing = (extraRects = []) => {
        const RING_MARGIN_PT = 6;
        const enclose = Math.max(...cluster.map((m) => Math.hypot(m.pos.x - ringArgs.cx, m.pos.y - ringArgs.cy))) + beaconRadius + 2;
        const args = { ...ringArgs, rects: [...collisionDetector.occupiedRegions, ...extraRects], minR: enclose + RING_MARGIN_PT };
        // A full circle is wanted, so look further before giving up on a clear one: first
        // as is, then sparing no beacon circles, then letting the ring grow well past the
        // cluster (a road name beside it is then wholly inside) and its centre drift.
        const WIDE = { reach: 70, offsets: [1.5, 3, 5, 8, 12, 16] };
        for (const extra of [{}, { softBeacons: true }, WIDE, { ...WIDE, softBeacons: true }]) {
          const fit = fitIndicatorRing({ ...args, ...extra });
          if (fit.clear) return fit;
        }
        // Still none: the full ring that cuts the least (never a broken one).
        return fitIndicatorRing({ ...args, ...WIDE, softBeacons: true, leastCut: true });
      };
      let drawRing = insideRing ?? fitRing();
      if (!insideRing && picked && !ringOk(picked.o, drawRing)) {
        // The tag lies across the ring. Move the tag to a spot wholly inside or outside it,
        // but only to one as good as the tag's own rules (beside its beacons, in the open,
        // along the road): else the tag stays and the ring is fitted round it instead.
        ring = drawRing;
        const again = pickSpot();
        ring = null;
        const alongRoad = (o) => [align, ...extraAngles].some((a) => Math.abs(o.rot - a) <= 10);
        if (again && again.o.gap <= 12 && again.hit.length === 0 && alongRoad(again.o)) {
          picked = again;
        } else {
          const t = picked.o;
          drawRing = fitRing([{ x: t.x - t.ew / 2, y: t.y - t.eh / 2, width: t.ew, height: t.eh }]);
        }
      }
      if (!picked) {
        // Nowhere clear of foreign stands at any size: the nearest clear spot, so
        // the number is never lost.
        const o = build(FONTS[0], NEAR_GAPS).find(fits) || build(FONTS[0], NEAR_GAPS)[0];
        picked = { o, hit: standsHit(o) };
      }
      const chosen = picked.o;
      logger.info(`[PDFKit] 🏷️ Inset ${label} (${cluster.map((m) => m.name).join('/')}) label: ${chosen.gap}pt from its beacon, ${chosen.fs}pt, ${picked.hit.length === 0 ? 'outside' : allowed(picked.hit) ? 'in its own stand' : 'IN a FOREIGN stand ' + picked.hit.join(',')}, turned ${chosen.rot}° (line ${align}°)`);
      if (labelMetrics) {
        labelMetrics.insetLabels.push({
          number: inset.number, label, members: cluster.map((m) => m.name), gap: chosen.gap, fontSize: chosen.fs, roadFont, rotation: chosen.rot, align,
          // Every road direction at the cluster (a corner can have two); the label
          // runs along the road when it is within a few degrees of any of them.
          roadAngles: [align, ...extraAngles],
          // True distance from the label's centre to the nearest beacon it refers to.
          distance: Math.min(...cluster.map((m) => Math.hypot(chosen.x - m.pos.x, chosen.y - m.pos.y))),
          foreignStands: picked.hit.filter((st) => !ownStands.has(st)),
          outsideAll: picked.hit.length === 0,
        });
      }
      doc.save();
      doc.translate(chosen.x, chosen.y);
      if (chosen.rot) doc.rotate(chosen.rot);
      doc.fontSize(chosen.fs).font('Helvetica-Bold').fillColor('#000000')
        .text(tag, -chosen.tw / 2, -chosen.th / 2, { lineBreak: false });
      doc.restore();
      collisionDetector.addRegion(chosen.x - chosen.ew / 2, chosen.y - chosen.eh / 2, chosen.ew, chosen.eh);
      // The ring (fitted above, before the tag was registered).
      doc.save();
      doc.lineWidth(0.5).dash(2, { space: 1.5 }).strokeColor('#000000').circle(drawRing.cx, drawRing.cy, drawRing.r).stroke();
      doc.restore();
    };

    // Neighbouring clusters share ONE inset block: each keeps its own magnified
    // window (two cannot share a window and stay legible), laid out as the cells
    // of one block, so the sheet carries a few tidy blocks and one number apiece
    // ("Inset 3", cells 3a, 3b) rather than a scatter of boxes. A cluster joins a
    // group when it is within GROUP_REACH_PT of a member; a group holds at most
    // GROUP_MAX cells (two across, two down).
    const GROUP_REACH_PT = 150, GROUP_MAX = 4;
    const taken = new Set();
    const groups = [];
    allClusters.forEach((_, i) => {
      if (taken.has(i)) return;
      const g = [i];
      taken.add(i);
      while (g.length < GROUP_MAX) {
        let best = -1, bd = GROUP_REACH_PT;
        clusterInfo.forEach((o, j) => {
          if (taken.has(j)) return;
          const d = Math.min(...g.map((k) => Math.hypot(o.cx - clusterInfo[k].cx, o.cy - clusterInfo[k].cy)));
          if (d <= bd) { bd = d; best = j; }
        });
        if (best < 0) break;
        g.push(best);
        taken.add(best);
      }
      groups.push(g);
    });
    for (const [gi, g] of groups.entries()) {
      await yieldOrCancel(abortSignal);
      ((g, gi) => {
      if (gi >= MAX_BEACON_INSETS) {
        for (const i of g) {
          if (labelMetrics) labelMetrics.crampedInPlace += allClusters[i].length;
          allClusters[i].forEach(drawSuffix);
        }
        return;
      }
      // West to east, so the cells read in the order the clusters lie on the plan.
      g.sort((p, q) => clusterInfo[p].cx - clusterInfo[q].cx || clusterInfo[p].cy - clusterInfo[q].cy);
      if (labelMetrics) { labelMetrics.insetClusters += g.length; labelMetrics.insetBlocks++; }
      const inset = insetManager.createBeaconClusterGroupInset({
        clusters: g.map((i) => allClusters[i]), beacons: beaconRows, parcels: parcels.features,
        mainScale: scale.value, toPdf, beaconRadius, textColor: labelConfig.insideParcel.color,
      });
      g.forEach((i, ci) =>
        placeTag(allClusters[i], i, inset, g.length > 1 ? `${inset.number}${'abcd'[ci]}` : String(inset.number)));
      })(g, gi);
    }
  }

  // Draw all deferred beacon circles on top of labels.
  // White fill knocks out anything underneath; black stroke stays crisp.
  for (const c of deferredCircles) {
    doc.save();
    doc
      .circle(c.x, c.y, beaconRadius)
      .lineWidth(beaconLineWidth)
      .fillColor('#FFFFFF')
      .strokeColor('#000000')
      .fillAndStroke();
    doc.restore();
  }

  logger.info({
    msg: "[PDFKit] ✅ Rendered beacons with prefix-aware labels",
    total: beacons.features.length,
    suffixInside: suffixInsideCount,
    fullNameOutside: fullNameOutsideCount,
    scale: scale.label,
  });
}

/**
 * Check if a beacon point is inside any parcel polygon
 */
function isBeaconInsideAnyParcel(beaconCoords, parcels) {
  if (!parcels || !parcels.features) return false;

  for (const parcel of parcels.features) {
    let coords = parcel.geometry.coordinates[0];
    if (Array.isArray(coords) && coords.length === 1 && Array.isArray(coords[0]) && Array.isArray(coords[0][0])) coords = coords[0];
    if (isPointInPolygon(beaconCoords, coords)) {
      return true;
    }
  }

  return false;
}

/**
 * Check if label bounding box is fully inside parcel polygon (PDF coordinate space)
 * Tests all 4 corners AND midpoints along edges to ensure complete containment
 * This prevents labels from extending outside boundaries even when corners are inside
 */
function isBeaconLabelInsideParcel(
  labelX,
  labelY,
  labelWidth,
  labelHeight,
  parcelCoords
) {
  // Check all 4 corners of the label
  const corners = [
    { x: labelX, y: labelY }, // Top-left
    { x: labelX + labelWidth, y: labelY }, // Top-right
    { x: labelX, y: labelY + labelHeight }, // Bottom-left
    { x: labelX + labelWidth, y: labelY + labelHeight }, // Bottom-right
  ];

  // All corners must be inside the polygon
  for (const corner of corners) {
    if (!isPointInPolygonPDF(corner, parcelCoords)) {
      return false;
    }
  }

  // CRITICAL: Also check midpoints along all 4 edges
  // This prevents labels from bulging outside even when corners are inside
  const edgeMidpoints = [
    { x: labelX + labelWidth / 2, y: labelY }, // Top edge midpoint
    { x: labelX + labelWidth / 2, y: labelY + labelHeight }, // Bottom edge midpoint
    { x: labelX, y: labelY + labelHeight / 2 }, // Left edge midpoint
    { x: labelX + labelWidth, y: labelY + labelHeight / 2 }, // Right edge midpoint
  ];

  // All edge midpoints must be inside the polygon
  for (const midpoint of edgeMidpoints) {
    if (!isPointInPolygonPDF(midpoint, parcelCoords)) {
      return false;
    }
  }

  return true;
}

/**
 * Calculate distance from a point to a line segment in PDF coordinates
 */
function distanceFromPointToSegmentPDF(point, segStart, segEnd) {
  const px = point.x;
  const py = point.y;
  const x1 = segStart.x;
  const y1 = segStart.y;
  const x2 = segEnd.x;
  const y2 = segEnd.y;

  const dx = x2 - x1;
  const dy = y2 - y1;
  const lengthSquared = dx * dx + dy * dy;

  if (lengthSquared === 0) {
    // Segment is a point
    const dpx = px - x1;
    const dpy = py - y1;
    return Math.sqrt(dpx * dpx + dpy * dpy);
  }

  // Calculate projection parameter
  let t = ((px - x1) * dx + (py - y1) * dy) / lengthSquared;
  t = Math.max(0, Math.min(1, t)); // Clamp to segment

  // Calculate closest point on segment
  const closestX = x1 + t * dx;
  const closestY = y1 + t * dy;

  // Return distance to closest point
  const distX = px - closestX;
  const distY = py - closestY;
  return Math.sqrt(distX * distX + distY * distY);
}

/**
 * Smart beacon label positioning using cartographic best practices
 * Based on Imhof's placement rules and industry standards (ESRI, ICA, USGS)
 * Uses 8-position model with quality scoring for optimal placement
 */
function findOptimalBeaconLabelPosition(
  beaconPos,
  parcelCoords,
  labelText,
  config,
  doc,
  scale,
  beaconRadius,
  splayContext = null,
  logger = null
) {
  // ENHANCED: PROFESSIONAL CADASTRAL STANDARD for field readability at arm's length
  // SI 727 recommends 6-8pt minimum, but field conditions require larger sizes
  // Increased to 8-10pt for better readability in bright sunlight and at various angles
  const beaconDiameter = beaconRadius * 2;
  const optimalLabelHeight = beaconDiameter * 0.6; // Reduced from 0.7 for tighter fit
  let fontSize = Math.max(8, Math.min(10, optimalLabelHeight / 1.2)); // Increased from 6-8pt to 8-10pt

  // Calculate parcel centroid for directional placement
  const centroid = calculateCentroidFromPDFCoords(parcelCoords);

  // ENHANCED: Try progressively smaller font sizes to find valid position
  // Minimum 8pt for field readability (matches renderBeacons)
  const fontSizes = [
    fontSize,
    Math.max(8, fontSize - 1),
    Math.max(8, fontSize - 2),
  ];

  for (const tryFontSize of fontSizes) {
    const result = tryBeaconLabelPlacement(
      beaconPos,
      parcelCoords,
      labelText,
      config,
      doc,
      beaconRadius,
      tryFontSize,
      splayContext,
      scale,
      centroid,
      logger
    );
    if (result) {
      return result;
    }
  }

  // If all font sizes fail, return null to trigger fallback
  return null;
}

/**
 * Calculate centroid from PDF coordinates
 */
function calculateCentroidFromPDFCoords(pdfCoords) {
  let sumX = 0,
    sumY = 0;
  for (const coord of pdfCoords) {
    sumX += coord.x;
    sumY += coord.y;
  }
  return {
    x: sumX / pdfCoords.length,
    y: sumY / pdfCoords.length,
  };
}

/**
 * Place a beacon suffix label (Type 2) using POI-directed inward push.
 * Labels are always rendered at 0° (horizontal). The POI direction is
 * clamped to ±45° from horizontal.
 *
 * @param {{x:number,y:number}} beaconPos  - PDF coordinate of beacon centre
 * @param {Array<{x:number,y:number}>} parcelCoords - Parcel ring in PDF space (may include closing duplicate)
 * @param {string} labelText
 * @param {object} doc  - PDFKit document (for widthOfString)
 * @param {number} fontSize
 * @param {number} beaconRadius
 * @param {object|null} collisionDetector
 * @returns {{x:number, y:number, fontSize:number, rotation:number, cramped:boolean}}
 */
/**
 * Place a beacon suffix label inside the parcel, pushed inward from the
 * beacon corner along the interior bisector of the two meeting edges.
 *
 * Convention (matches SI 727 reference plans): the suffix letter belongs
 * wholly within the land parcel whose number is the numeric prefix of the
 * beacon name (e.g. label "A" for beacon "1714A" lives inside parcel 1714).
 *
 * Algorithm:
 *  1. Locate the beacon as the closest vertex of the parcel ring.
 *  2. Compute the bisector of the two edges meeting at that vertex.
 *  3. Orient it toward the parcel interior (toward the centroid).
 *  4. Walk outward from dMin in steps, checking each candidate centre is
 *     inside the polygon and collision-free.
 *  5. Hard fallback: centroid, no leader.
 */
function placeSuffixLabelPOIDirected(
  beaconPos, parcelCoords, labelText, doc, fontSize, beaconRadius, collisionDetector, neighbours = []
) {
  // Geometry lives in diagram/suffixLabelFit.js so the box-clears-every-edge rule,
  // the acute-corner push, per-beacon font shrink and strip rotation are shared.
  const fit = fitSuffixLabel({
    beaconPos,
    polygon: parcelCoords,
    widthAt: (fs) => doc.widthOfString(labelText, { font: 'Helvetica-Bold', size: fs }),
    fontSize,
    beaconRadius,
    neighbours,
    // Fit the letter's real ink, not its whole line box (see INK_HEIGHT).
    ink: true,
    collides: collisionDetector
      ? (r) => collisionDetector.hasCollision(r.x, r.y, r.w, r.h, 1)
      : null,
  });
  return suffixPlacementFromFit(fit, labelText, doc);
}

/** A fit as the placement the beacon loop draws: the line box's top-left, size and turn. */
function suffixPlacementFromFit(fit, labelText, doc, exact = false) {
  // widthOfString ignores a font/size option and measures in whatever the document
  // last set, so a placement made ahead of the beacon loop sets them itself.
  if (exact) doc.font('Helvetica-Bold').fontSize(fit.fontSize);
  const lw = doc.widthOfString(labelText, { font: 'Helvetica-Bold', size: fit.fontSize });
  const lh = fit.fontSize * 1.2;
  return {
    x: fit.cx - lw / 2,
    y: fit.cy - lh / 2,
    fontSize: fit.fontSize,
    rotation: fit.rotation,
    cramped: fit.cramped,
  };
}


function tryBeaconLabelPlacement(
  beaconPos,
  parcelCoords,
  labelText,
  config,
  doc,
  beaconRadius,
  fontSize,
  splayContext,
  scale,
  centroid,
  logger = null
) {
  const labelWidth = doc.widthOfString(labelText, {
    font: config.font.family,
    size: fontSize,
  });
  const labelHeight = fontSize * 1.2;

  // CENTROID-BASED DIRECTIONAL PLACEMENT
  // Calculate angle from beacon to centroid (preferred direction)
  const toCentroidAngle = centroid
    ? Math.atan2(centroid.y - beaconPos.y, centroid.x - beaconPos.x) *
      (180 / Math.PI)
    : null;

  // SMART SPLAY POINT HANDLING: If this beacon is close to others, avoid those directions
  let avoidAngles = [];
  if (splayContext && splayContext.closeBeacons) {
    // Calculate angles to avoid (directions toward close beacons)
    avoidAngles = splayContext.closeBeacons.map((cb) => {
      const dx = cb.pos.x - beaconPos.x;
      const dy = cb.pos.y - beaconPos.y;
      const angle = Math.atan2(dy, dx) * (180 / Math.PI);
      return { angle: (angle + 360) % 360, distance: cb.distance };
    });
  }

  // CENTROID-PRIORITIZED 16-POSITION MODEL
  // Prioritize direction toward centroid, then try other angles
  let positions = [
    { angle: 45, name: "NE", priority: 1 },
    { angle: 135, name: "NW", priority: 2 },
    { angle: 315, name: "SE", priority: 3 },
    { angle: 225, name: "SW", priority: 4 },
    { angle: 0, name: "E", priority: 5 },
    { angle: 180, name: "W", priority: 6 },
    { angle: 270, name: "N", priority: 7 },
    { angle: 90, name: "S", priority: 8 },
    { angle: 22.5, name: "ENE", priority: 9 },
    { angle: 67.5, name: "ESE", priority: 10 },
    { angle: 112.5, name: "WNW", priority: 11 },
    { angle: 157.5, name: "WSW", priority: 12 },
    { angle: 202.5, name: "SSW", priority: 13 },
    { angle: 247.5, name: "SSE", priority: 14 },
    { angle: 292.5, name: "NNW", priority: 15 },
    { angle: 337.5, name: "NNE", priority: 16 },
  ];

  // PRIORITIZE CENTROID DIRECTION: Boost priority of angles toward centroid
  if (toCentroidAngle !== null) {
    const normalizedCentroidAngle = (toCentroidAngle + 360) % 360;
    positions = positions.map((pos) => {
      const angleDiff = Math.abs(pos.angle - normalizedCentroidAngle);
      const normalizedDiff = Math.min(angleDiff, 360 - angleDiff);

      // Boost priority for angles within 45° of centroid direction
      if (normalizedDiff < 45) {
        return { ...pos, priority: pos.priority - 10 }; // Higher priority (lower number)
      }
      return pos;
    });
  }

  // SPLAY POINT OPTIMIZATION: Deprioritize angles toward close beacons
  if (avoidAngles.length > 0) {
    positions = positions.map((pos) => {
      // Check if this position angle is close to any avoid angle
      const isNearAvoidAngle = avoidAngles.some((avoid) => {
        const angleDiff = Math.abs(pos.angle - avoid.angle);
        const normalizedDiff = Math.min(angleDiff, 360 - angleDiff);
        return normalizedDiff < 45; // Within 45° of a close beacon
      });

      if (isNearAvoidAngle) {
        // Heavily deprioritize this direction
        return { ...pos, priority: pos.priority + 20 };
      }
      return pos;
    });

    // Re-sort by priority
    positions.sort((a, b) => a.priority - b.priority);
  }

  // PROFESSIONAL CADASTRAL LABELING with 3mm PRINT-SCALE OFFSET
  // Calculate 3mm ground clearance from beacon circle edge
  const mmPerPoint = 0.352778; // 1 point = 0.352778mm
  const targetOffsetMM = 3; // 3mm at print scale
  const targetOffsetPt = targetOffsetMM / mmPerPoint; // Convert to points

  // Scale-responsive offset: 3mm at print translates to different page points at different scales
  const scaleValue = scale?.value || 1000;
  const groundToPageRatio = 1 / scaleValue;
  const offsetOnPageMM = targetOffsetMM; // 3mm on printed page
  const offsetOnPagePt = offsetOnPageMM / mmPerPoint; // ~8.5pt

  const minClearance = 0.5; // Minimum 0.5pt from circle edge (reduced from 1.0pt for tighter placement)
  const preferredOffset = beaconRadius + Math.max(minClearance, offsetOnPagePt); // 3mm from circle edge
  const maxDistance = beaconRadius * 4.0; // Maximum 4× radius for more flexibility (increased from 3×)

  // Re-sort positions by priority (after centroid boost)
  positions.sort((a, b) => a.priority - b.priority);

  // Try each position in priority order (centroid direction first)
  for (const position of positions) {
    // Try multiple offset distances, starting with preferred 3mm offset
    // ENHANCED: More offset variations for better coverage
    const offsets = [
      beaconRadius + minClearance, // Minimum: just outside circle (try first for tight placement)
      beaconRadius + minClearance + 1, // +1pt from circle
      beaconRadius + minClearance + 2, // +2pt from circle
      preferredOffset * 0.6, // 60% of preferred
      preferredOffset * 0.8, // 80% of preferred
      preferredOffset, // Preferred: 3mm from circle edge
      preferredOffset * 1.2, // 120% of preferred
      beaconRadius + minClearance + 4, // +4pt from circle
      preferredOffset * 1.5, // 150% of preferred
      preferredOffset * 2.0, // 200% of preferred
      maxDistance * 0.75, // 75% of maximum
      maxDistance, // Maximum: 4× radius
    ];

    for (const offset of offsets) {
      const radians = (position.angle * Math.PI) / 180;

      // Calculate label center position
      const centerX = beaconPos.x + offset * Math.cos(radians);
      const centerY = beaconPos.y + offset * Math.sin(radians);

      // Enforce maximum distance constraint (2× radius for professional appearance)
      const distanceFromBeacon = Math.sqrt(
        Math.pow(centerX - beaconPos.x, 2) + Math.pow(centerY - beaconPos.y, 2)
      );
      if (distanceFromBeacon > maxDistance) {
        continue; // Skip if outside constraint zone
      }

      // Convert to top-left corner for rendering
      const labelX = centerX - labelWidth / 2;
      const labelY = centerY - labelHeight / 2;

      // CRITICAL: Ensure NO part of label bounding box overlaps beacon circle
      // Use smart edge-based detection: find closest point on label box to beacon center
      const closestX = Math.max(
        labelX,
        Math.min(beaconPos.x, labelX + labelWidth)
      );
      const closestY = Math.max(
        labelY,
        Math.min(beaconPos.y, labelY + labelHeight)
      );
      const distToLabel = Math.sqrt(
        Math.pow(closestX - beaconPos.x, 2) +
          Math.pow(closestY - beaconPos.y, 2)
      );

      if (distToLabel < beaconRadius + minClearance) {
        continue; // Skip this position - label would overlap beacon circle
      }

      // SPLAY POINT SPACING: Check minimum distance from other close beacon labels
      let tooCloseToOtherLabel = false;
      if (splayContext && splayContext.closeBeacons) {
        const minLabelSpacing = 1.75; // 1.75pt minimum spacing between splay labels

        for (const closeBeacon of splayContext.closeBeacons) {
          // Estimate where the close beacon's label might be
          // (We don't know exact position yet, but we can check beacon proximity)
          const beaconDist = Math.sqrt(
            Math.pow(closeBeacon.pos.x - beaconPos.x, 2) +
              Math.pow(closeBeacon.pos.y - beaconPos.y, 2)
          );

          // Check if this label position is too close to the other beacon's likely label zone
          // The other beacon's label will be within 2.5× radius of its center
          const labelToOtherBeacon = Math.sqrt(
            Math.pow(centerX - closeBeacon.pos.x, 2) +
              Math.pow(centerY - closeBeacon.pos.y, 2)
          );

          // If our label center is within the other beacon's label zone + spacing buffer
          const otherBeaconLabelZone =
            beaconRadius * 2.5 + labelWidth / 2 + minLabelSpacing;
          if (labelToOtherBeacon < otherBeaconLabelZone) {
            tooCloseToOtherLabel = true;
            break;
          }
        }
      }

      if (tooCloseToOtherLabel) {
        continue; // Skip this position - too close to another splay beacon's label zone
      }

      // Validate position
      const insideParcel = isBeaconLabelInsideParcel(
        labelX,
        labelY,
        labelWidth,
        labelHeight,
        parcelCoords
      );
      if (insideParcel) {
        // Calculate quality score for this position
        const score = calculateLabelPositionQuality(
          { x: labelX, y: labelY },
          labelWidth,
          labelHeight,
          parcelCoords,
          beaconPos,
          position.priority
        );

        // Log successful placement with centroid direction info
        const isCentroidDirection =
          toCentroidAngle !== null &&
          Math.abs(position.angle - ((toCentroidAngle + 360) % 360)) < 45;

        // FIELD READABILITY: Accept position if quality meets threshold
        // CRITICAL: Prioritize containment over perfect positioning
        // For suffix labels (single letter), accept ANY position that's inside the correct parcel
        // This ensures beacons like 2474C and 2475C have their suffix wholly inside their stand
        const isShortLabel = labelText.length <= 2; // Suffix labels are typically 1-2 characters
        const acceptanceThreshold = isShortLabel ? 0.05 : 0.15; // Much lower threshold for suffix labels

        if (score > acceptanceThreshold) {
          if (logger) {
            logger.info(
              `[PDFKit] ✅ Beacon label "${labelText}" placed at ${
                position.name
              } (${position.angle}°), offset: ${offset.toFixed(
                1
              )}pt, centroid-dir: ${isCentroidDirection}, score: ${score.toFixed(
                2
              )}, threshold: ${acceptanceThreshold}`
            );
          }
          return { x: labelX, y: labelY };
        }
      }
    }
  }

  // No valid position found with this font size
  return null;
}

/**
 * Calculate quality score for a label position (0-1 scale)
 * Higher score = better position
 */
function calculateLabelPositionQuality(
  labelPos,
  labelWidth,
  labelHeight,
  parcelCoords,
  beaconPos,
  priority
) {
  let score = 1.0;

  // Factor 1: Position priority (Imhof's rules)
  // Priority 1 (NE) gets full score, priority 8 (S) gets reduced score
  const priorityScore = 1.0 - (priority - 1) * 0.08; // 0.08 reduction per priority level
  score *= priorityScore;

  // Factor 2: Distance from boundaries (CRITICAL for field readability)
  // Labels too close to boundaries are hard to read in field conditions
  // Calculate minimum distance from label edges to parcel boundaries
  let minBoundaryDist = Infinity;

  const labelCorners = [
    { x: labelPos.x, y: labelPos.y },
    { x: labelPos.x + labelWidth, y: labelPos.y },
    { x: labelPos.x, y: labelPos.y + labelHeight },
    { x: labelPos.x + labelWidth, y: labelPos.y + labelHeight },
  ];

  for (const corner of labelCorners) {
    for (let i = 0; i < parcelCoords.length - 1; i++) {
      const dist = distanceFromPointToSegmentPDF(
        corner,
        parcelCoords[i],
        parcelCoords[i + 1]
      );
      minBoundaryDist = Math.min(minBoundaryDist, dist);
    }
  }

  // ENHANCED: Boundary clearance requirement balanced for small parcels
  // Field readability: Labels should be separated from edges, but containment is priority
  // 12pt clearance = full score, 3pt clearance = 0.5 score, <1pt = penalty
  const minRequiredClearance = 1; // Minimum 1pt clearance (reduced from 3pt for small parcels)
  if (minBoundaryDist < minRequiredClearance) {
    score *= 0.3; // Moderate penalty for labels very close to edges
  } else {
    const boundaryScore = Math.min(
      1.0,
      (minBoundaryDist - minRequiredClearance) / 11
    );
    score *= 0.5 + boundaryScore * 0.5; // Weight: 50% (preference for clearance)
  }

  // Factor 3: Distance from beacon (CRITICAL for field readability)
  // At arm's length, labels must be clearly associated with their beacons
  // Too far = ambiguous association, too close = cramped appearance
  const labelCenterX = labelPos.x + labelWidth / 2;
  const labelCenterY = labelPos.y + labelHeight / 2;
  const distFromBeacon = Math.sqrt(
    Math.pow(labelCenterX - beaconPos.x, 2) +
      Math.pow(labelCenterY - beaconPos.y, 2)
  );

  // Field readability: Optimal range is 1.2× to 2.5× beacon radius
  // Within 35pt is ideal for clear association at arm's length
  const proximityScore = Math.max(0.6, 1.0 - distFromBeacon / 70);
  score *= 0.7 + proximityScore * 0.3; // Weight: 30%

  return score;
}

/**
 * Check if a label fits horizontally inside a parcel
 * Uses simple bounding box check with padding
 */
function checkLabelFitsInParcel(
  centerX,
  centerY,
  labelWidth,
  labelHeight,
  parcelCoords
) {
  // Calculate label corners
  const labelLeft = centerX - labelWidth / 2;
  const labelRight = centerX + labelWidth / 2;
  const labelTop = centerY - labelHeight / 2;
  const labelBottom = centerY + labelHeight / 2;

  // Get parcel bounding box
  const xs = parcelCoords.map((p) => p.x);
  const ys = parcelCoords.map((p) => p.y);
  const parcelLeft = Math.min(...xs);
  const parcelRight = Math.max(...xs);
  const parcelTop = Math.min(...ys);
  const parcelBottom = Math.max(...ys);

  // Add 5pt padding for safety
  const padding = 5;

  // Check if label fits within parcel bounds
  const fitsHorizontally =
    labelLeft >= parcelLeft + padding &&
    labelRight <= parcelRight - padding &&
    labelTop >= parcelTop + padding &&
    labelBottom <= parcelBottom - padding;

  return fitsHorizontally;
}

/**
 * Find the angle of the longest side of a polygon
 * Returns angle in degrees for text rotation
 */
function findLongestSideAngle(coords) {
  let maxLength = 0;
  let longestSideAngle = 0;

  for (let i = 0; i < coords.length - 1; i++) {
    const p1 = coords[i];
    const p2 = coords[i + 1];

    // Calculate side length
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const length = Math.sqrt(dx * dx + dy * dy);

    if (length > maxLength) {
      maxLength = length;
      // Calculate angle in degrees
      // atan2 returns angle in radians, convert to degrees
      const angleRad = Math.atan2(dy, dx);
      let angleDeg = angleRad * (180 / Math.PI);

      // Normalize angle to -90 to +90 range for text readability
      // (avoid upside-down text)
      if (angleDeg > 90) angleDeg -= 180;
      if (angleDeg < -90) angleDeg += 180;

      longestSideAngle = angleDeg;
    }
  }

  return longestSideAngle;
}

/**
 * Count stands wholly contained within the Outside Figure polygon.
 * Uses each parcel's centroid and a ray-casting point-in-polygon test.
 * Falls back to designation string parsing when parcel data is unavailable.
 *
 * @param {Array} parcels - Array of parcel objects with {vertices: [{x,y}]}
 * @param {Object} outsideFigureData - Outside figure data with {edges: [{y,x}]}
 * @param {string} designation - Fallback designation string
 * @returns {number} Count of stands inside the Outside Figure
 */
function countStandsInOutsideFigure(parcels, outsideFigureData, designation) {
  // Build Outside Figure polygon from edge start-points (Cape Lo {x,y})
  const polygon =
    outsideFigureData?.edges?.length > 0
      ? outsideFigureData.edges.map((e) => ({ x: e.x, y: e.y }))
      : null;

  // Normalise parcels to an array of centroid {x,y} points.
  // Supports two formats:
  //   1. Raw preview format: Array<{vertices: [{x,y}]}>
  //   2. GeoJSON FeatureCollection: {features: [{geometry:{type,coordinates}, properties}]}
  let centroids = null;
  if (polygon && polygon.length >= 3) {
    if (Array.isArray(parcels) && parcels.length > 0) {
      // Raw preview format
      centroids = parcels
        .filter((p) => p.vertices && p.vertices.length > 0)
        .map((p) => {
          let sumX = 0, sumY = 0;
          for (const v of p.vertices) { sumX += v.x; sumY += v.y; }
          return { x: sumX / p.vertices.length, y: sumY / p.vertices.length };
        });
    } else if (parcels?.features?.length > 0) {
      // GeoJSON FeatureCollection — coordinates are [CapeLoY (Westing), CapeLoX (Southing)]
      // The Outside Figure polygon uses { x: Southing, y: Westing } from edge data.
      // So: coord[0] = Westing = polygon.y, coord[1] = Southing = polygon.x
      centroids = parcels.features
        .filter((f) => f.geometry?.type === 'Polygon' && f.geometry.coordinates?.[0]?.length > 0)
        .map((f) => {
          let ring = f.geometry.coordinates[0];
          if (ring.length === 1 && Array.isArray(ring[0]) && Array.isArray(ring[0][0])) ring = ring[0];
          let sumWesting = 0, sumSouthing = 0;
          for (const coord of ring) { sumWesting += coord[0]; sumSouthing += coord[1]; }
          return { x: sumSouthing / ring.length, y: sumWesting / ring.length };
        });
    }
  }

  if (polygon && polygon.length >= 3 && centroids && centroids.length > 0) {
    let count = 0;
    for (const { x: cx, y: cy } of centroids) {
      let inside = false;
      for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const xi = polygon[i].x, yi = polygon[i].y;
        const xj = polygon[j].x, yj = polygon[j].y;
        if ((yi > cy) !== (yj > cy) && cx < ((xj - xi) * (cy - yi)) / (yj - yi) + xi) {
          inside = !inside;
        }
      }
      if (inside) count++;
    }
    return count;
  }

  // Fallback: parse designation string
  if (!designation) return 0;
  const ranges = designation.match(/(\d+)\s*-\s*(\d+)/g);
  const singles = designation.match(/(?<!\d-)\b(\d{4})\b(?!-\d)/g);
  let total = 0;
  if (ranges) {
    ranges.forEach((range) => {
      const [start, end] = range.split(/\s*-\s*/).map(Number);
      total += end - start + 1;
    });
  }
  if (singles) total += singles.length;
  return total;
}

/**
 * Compress an array of stand name strings into compact range notation.
 * Purely numeric stands are grouped into ranges (e.g. [131,133,134,135,136] → "131, 133 - 136").
 * Non-numeric stand names are appended individually after numeric ranges.
 * @param {string[]} standNames
 * @returns {string}
 */
function formatStandRanges(standNames) {
  if (!standNames || standNames.length === 0) return '';

  const numeric = [];
  const nonNumeric = [];

  for (const name of standNames) {
    const n = parseInt(name, 10);
    if (!isNaN(n) && String(n) === String(name).trim()) {
      numeric.push(n);
    } else {
      nonNumeric.push(name);
    }
  }

  numeric.sort((a, b) => a - b);

  const parts = [];
  let i = 0;
  while (i < numeric.length) {
    let j = i;
    while (j + 1 < numeric.length && numeric[j + 1] === numeric[j] + 1) j++;
    if (j === i) {
      parts.push(String(numeric[i]));
    } else {
      parts.push(`${numeric[i]} - ${numeric[j]}`);
    }
    i = j + 1;
  }

  for (const name of nonNumeric) parts.push(name);
  return parts.join(', ');
}

const REMAINDER_NAME = /^(rem|rem\.|rem\.?\/|remainder|outside[\s_]*figure)$/i;
/** Stands that may appear in a running designation: any non-blank name that is
 *  not the remainder of a subdivision (REM, REM./, REMAINDER) and not the
 *  computing Outside Figure pseudo-parcel. The remainder is drawn as the
 *  remaining extent and stated by the figure description, never the title. */
function isSurveyStandName(name) {
  const n = String(name || '').trim().toLowerCase();
  // Nor a road digitised as a parcel: road reserve, not a stand (isRoadName).
  return Boolean(n) && !REMAINDER_NAME.test(n) && !n.includes('outside figure') && !isRoadName(n);
}

/**
 * Return the stand names of parcels whose centroids fall inside the Outside Figure polygon.
 * Falls back to all non-Outside-Figure parcel stand names when the geometric test yields nothing.
 * The remainder of a subdivision (REM/REMAINDER) and the Outside Figure pseudo-parcel are
 * excluded from both paths — they are never stands in a running designation.
 * @param {Object} parcels - GeoJSON FeatureCollection or raw array
 * @param {Object} outsideFigureData - Outside figure data with edges
 * @returns {string[]} Array of stand name strings
 */
export function getStandsInsideOutsideFigure(parcels, outsideFigureData) {
  const polygon =
    outsideFigureData?.edges?.length > 0
      ? outsideFigureData.edges.map((e) => ({ x: e.x, y: e.y }))
      : null;

  // Build list of {stand, cx, cy} entries from GeoJSON features
  let entries = [];
  if (polygon && polygon.length >= 3 && parcels?.features?.length > 0) {
    entries = parcels.features
      .filter((f) => f.geometry?.type === 'Polygon' && f.geometry.coordinates?.[0]?.length > 0)
      .map((f) => {
        let ring = f.geometry.coordinates[0];
        if (ring.length === 1 && Array.isArray(ring[0]) && Array.isArray(ring[0][0])) ring = ring[0];
        let sumWesting = 0, sumSouthing = 0;
        for (const coord of ring) { sumWesting += coord[0]; sumSouthing += coord[1]; }
        return {
          stand: f.properties?.stand || f.properties?.designation || '',
          x: sumSouthing / ring.length,
          y: sumWesting / ring.length,
        };
      });

    // Ray-casting containment test
    const inside = entries.filter(({ x: cx, y: cy }) => {
      let hit = false;
      for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const xi = polygon[i].x, yi = polygon[i].y;
        const xj = polygon[j].x, yj = polygon[j].y;
        if ((yi > cy) !== (yj > cy) && cx < ((xj - xi) * (cy - yi)) / (yj - yi) + xi) {
          hit = !hit;
        }
      }
      return hit;
    });

    if (inside.length > 0) {
      return inside
        .map((e) => e.stand)
        .filter(isSurveyStandName);
    }
  }

  // Fallback: all non-Outside-Figure parcels
  if (parcels?.features?.length > 0) {
    return parcels.features
      .map((f) => f.properties?.stand || f.properties?.designation || '')
      .filter(isSurveyStandName);
  }

  return [];
}

/**
 * Calculate title block width based on actual text content
 * @param {number} widthFactor - Width adjustment factor (0.75 to 1.25, default 1.0)
 */
/**
 * Single source of truth for the title block's textual content. Both
 * calculateTitleBlockHeight (to measure) and drawTitleBlock (to render) build
 * their lines from here so the reserved band height always matches what is
 * actually drawn (no drift → no figure overlap).
 *
 * Returns the ordered, ready-to-render strings:
 *   { designation, sheetText, figureText, videText, hasFigure }
 * Any field may be '' / null when not applicable.
 */
function _buildTitleBlockTexts(metadata, outsideFigureData, parcels, sheetInfo, logger = null) {
  const config = BLOCKS.TITLE_BLOCK;
  const isMultiSheet = !!(sheetInfo && sheetInfo.totalSheets > 1);
  const district = placeCase(metadata.district);

  // ── Designation: "Stands 16 - 18 Maglas Township of Shabani Mine" ──
  // The full township phrase (including the "of <parent>" clause) is kept in
  // this headline; only `townshipDescription` below is clipped for the figure
  // sentence where the parent is re-attached via the structured parentProperty.
  const standsInside = getStandsInsideOutsideFigure(parcels, outsideFigureData);
  const dynamicStandList = formatStandRanges(standsInside);
  const rawSurveyOf = (metadata.surveyOf || metadata.township || "").trim();
  const withoutStandsPrefix = rawSurveyOf.replace(/^Stands?\s+[\d,\s\-–]+/i, "").trim();
  const townshipDescription = withoutStandsPrefix.replace(/\s+of\s+.+$/i, "").trim();
  const hasInlineParent = /\s+of\s+/i.test(withoutStandsPrefix);
  const parentProperty = (metadata.parentProperty || "").trim();
  const designationTownship = hasInlineParent
    ? withoutStandsPrefix
    : (parentProperty && townshipDescription ? `${townshipDescription} OF ${parentProperty}` : (withoutStandsPrefix || townshipDescription));
  let designation;
  if (dynamicStandList) {
    designation = designationTownship
      ? placeCase(parcelsOfLand(dynamicStandList, designationTownship, 'Stands'))
      : placeCase(withStandWord(dynamicStandList, 'Stands'));
  } else {
    const rawDesig = (metadata.designation || "").trim();
    designation = placeCase(rawDesig || designationTownship);
  }

  const sheetText = isMultiSheet ? `SHEET ${sheetInfo.sheetNumber}` : "";

  // ── Figure description sentence + Vide line (only when there is a figure) ──
  const vertices = getOutsideFigureVertices(outsideFigureData, logger);
  const standCount = standsInside.length;
  const hasFigure = !!(designation && vertices.sequence && standCount > 0);

  let figureText = "";
  let videText = "";
  if (hasFigure) {
    const rawFullDesig = (metadata.surveyOf || metadata.designation || '').trim();
    const standRangeMatch = rawFullDesig.match(/Stands?\s+([\d]+)\s*[-–]\s*([\d]+)/i);
    let projectStandRange;
    if (standRangeMatch) {
      projectStandRange = `${parseInt(standRangeMatch[1], 10)}–${parseInt(standRangeMatch[2], 10)}`;
    } else {
      const sortedFallback = standsInside.map(s => parseInt(s, 10)).filter(n => !isNaN(n)).sort((a, b) => a - b);
      projectStandRange = sortedFallback.length > 1
        ? `${sortedFallback[0]}–${sortedFallback[sortedFallback.length - 1]}`
        : (sortedFallback[0] ?? standCount).toString();
    }

    const wholePortion = figurePortionWording(metadata.wholePortion || 'the whole');
    const township = placeCase(townshipDescription || (metadata.township || '').trim());
    const parentProp = placeCase(metadata.parentProperty);
    // The township is not named in the description; it identifies the parent
    // property only (the township name appears in the designation instead).
    const ofTarget = parentProp || township;

    if (isMultiSheet) {
      const { sheetNumber, totalSheets } = sheetInfo;
      const otherNums = Array.from({ length: totalSheets }, (_, i) => i + 1).filter(n => n !== sheetNumber);
      const otherSheets = otherNums.length === 1
        ? `sheet ${otherNums[0]}`
        : otherNums.slice(0, -1).map(n => `sheet ${n}`).join(', ') + ` and sheet ${otherNums[otherNums.length - 1]}`;
      // SI 727 Seventh Schedule, General Plans 1(b): every sheet states the WHOLE township's stands.
      const planStands = Array.isArray(sheetInfo.planStands) && sheetInfo.planStands.length ? sheetInfo.planStands : standsInside;
      const projectStandRangeFormatted = formatStandRanges(planStands.length > 0 ? planStands : []) || projectStandRange;
      const figureLabel = sheetInfo.fullFigureLabel || vertices.sequence;
      figureText = config.figureDescription.multiSheetTemplate
        .replace('{figureLabel}',     figureLabel)
        .replace('{otherSheets}',     otherSheets)
        .replace('{township}',        township)
        .replace('{totalStandCount}', planStands.length)
        .replace('{standRange}',      projectStandRangeFormatted)
        .replace('{wholePortion}',    wholePortion)
        .replace('{ofTarget}',        ofTarget)
        .replace('{district}',        district);
    } else {
      const tileStandRange = formatStandRanges(standsInside);
      figureText = config.figureDescription.template
        .replace('{beaconSequence}', vertices.sequence)
        .replace('{township}',       township)
        .replace('{standCount}',     standCount)
        .replace('{standRange}',     tileStandRange)
        .replace('{wholePortion}',   wholePortion)
        .replace('{ofTarget}',       ofTarget)
        .replace('{district}',       district);
    }
    videText = figureVideText(metadata);
    // The lengths the plan leaves off the sides are stated here, once (see standardSideLengths).
    if (metadata?.planType === 'general-undeveloped') {
      const phrase = standardLengthsPhrase(standardSideLengths(parcels));
      if (phrase) videText = `${videText}  Unless otherwise shown, the sides of stands measure ${phrase} metres.`.trim();
    }
  }

  return { designation, sheetText, figureText, videText, hasFigure, isMultiSheet };
}

function calculateTitleBlockWidth(
  doc,
  metadata,
  outsideFigureData,
  mapBounds,
  widthFactor = 1.0,
  parcels = null
) {
  const config = BLOCKS.TITLE_BLOCK;
  const district = placeCase(metadata.district);

  // Dynamic designation from parcels inside Outside Figure (mirrors drawTitleBlock logic)
  const standsInsideW = getStandsInsideOutsideFigure(parcels, outsideFigureData);
  const dynamicStandListW = formatStandRanges(standsInsideW);
  const rawSurveyOfW = (metadata.surveyOf || metadata.township || "").trim();
  const townshipDescW = rawSurveyOfW.replace(/^Stands?\s+[\d,\s\-–]+/i, "").trim();
  const designation = dynamicStandListW
    ? placeCase(townshipDescW ? parcelsOfLand(dynamicStandListW, townshipDescW, 'Stands') : withStandWord(dynamicStandListW, 'Stands'))
    : placeCase(metadata.designation);

  doc.save();

  let maxWidth = 0;

  // Measure title text
  doc.fontSize(config.mainTitle.font.size).font(config.mainTitle.font.family);
  const titleWidth = doc.widthOfString(config.mainTitle.text);
  maxWidth = Math.max(maxWidth, titleWidth);

  // Measure designation text
  if (designation) {
    const surveyText = config.designation.template
      .replace("{designation}", designation);

    doc
      .fontSize(config.designation.font.size)
      .font(config.designation.font.family);
    const designationWidth = doc.widthOfString(surveyText);
    maxWidth = Math.max(maxWidth, designationWidth);

    // Measure figure description
    const vertices = getOutsideFigureVertices(outsideFigureData, null);
    const standCount = standsInsideW.length || countStandsInOutsideFigure(parcels, outsideFigureData, designation);

    if (vertices.sequence && standCount > 0) {
      const figureText = config.figureDescription.template
        .replace("{beaconSequence}", vertices.sequence)
        .replace("{standCount}", standCount)
        .replace("{district}", district);

      doc
        .fontSize(config.figureDescription.font.size)
        .font(config.figureDescription.font.family);
      const figureWidth = doc.widthOfString(figureText);
      maxWidth = Math.max(maxWidth, figureWidth);
    }
  }

  doc.restore();

  // Add padding and cap at reasonable maximum
  const paddedWidth = maxWidth + 40; // 20pt padding on each side
  const cappedWidth = Math.min(paddedWidth, mapBounds.width - 40); // Leave 20pt margin on each side
  const baseWidth = Math.max(300, cappedWidth); // Ensure minimum 300pt

  // Apply width factor (0.75 to 1.25 range)
  return baseWidth * widthFactor;
}

/**
 * Calculate actual title block height based on content
 * This ensures accurate positioning of blocks below the title block
 */
/**
 * Greedy word-wrap line count for `text` at `width`, using the doc's font
 * metrics (real PDFKit doc, or the measure-proxy used by the DXF planner —
 * both expose font/fontSize/widthOfString; save/restore are optional).
 */
function _wrapLineCount(doc, text, fontFamily, fontSize, width) {
  if (!text) return 0;
  doc.save?.();
  doc.font(fontFamily).fontSize(fontSize);
  const words = String(text).split(/\s+/).filter(Boolean);
  if (words.length === 0) { doc.restore?.(); return 0; }
  let lines = 1, cur = words[0];
  for (let i = 1; i < words.length; i++) {
    const trial = `${cur} ${words[i]}`;
    if (doc.widthOfString(trial) <= width) cur = trial;
    else { lines++; cur = words[i]; }
  }
  doc.restore?.();
  return lines;
}

/**
 * How far the title block advances after drawing the designation: one line plus
 * the 6pt gap, plus a full line for every extra line it wraps onto.
 *
 * The designation is a stand list (STANDS 2283, 2288 - 2293, ... MAGLAS TOWNSHIP)
 * and can wrap at the 600pt text width. Both the height measurement and
 * drawTitleBlock must use THIS number: the drawer used to advance by one line
 * regardless, so the SHEET label and the figure description were drawn where the
 * designation's second line already was -- printed on top of it -- while the
 * measurement, which did count the wrapped lines, reserved the right band.
 * Takes the larger of the nominal line advance and the font's own measured height
 * so a wrapped line is never overdrawn.
 */
function _designationAdvance(doc, text, config, width) {
  const size = config.designation.font.size;
  const family = config.designation.font.family;
  const lines = _wrapLineCount(doc, text, family, size, width);
  const oneLine = size + 6;
  if (lines <= 1) return oneLine;
  const nominal = oneLine + (lines - 1) * (size + 2);
  if (typeof doc.heightOfString !== 'function') return nominal;
  doc.save?.();
  doc.font(family).fontSize(size);
  const measured = doc.heightOfString(text, { width, lineGap: 2 });
  doc.restore?.();
  return Math.max(nominal, measured + 4);
}

/**
 * Accurate height of the title block as a single cohesive block, covering ALL
 * its elements — GENERAL PLAN, "of", optional SHEET N, the designation, the
 * figure-description sentence, AND the Vide line — measured at the width they
 * are actually drawn (so the reserved band never under-shoots and the outside
 * figure, fitted below it, never overlaps the lower elements). Uses the shared
 * _buildTitleBlockTexts builder so render and measurement can't drift.
 */
function calculateTitleBlockHeight(doc, metadata, outsideFigureData, mapBounds, logger, parcels = null, sheetInfo = null, textWidthCap = Infinity) {
  const config = BLOCKS.TITLE_BLOCK;
  const { designation, figureText, videText, hasFigure, isMultiSheet } =
    _buildTitleBlockTexts(metadata, outsideFigureData, parcels, sheetInfo, logger);

  // Match drawTitleBlock's text column width (figure description + Vide wrap here).
  const MARGIN = 10;
  const actualTextWidth = Math.min(600, mapBounds.width - MARGIN * 2, textWidthCap);

  let h = config.mainTitle.font.size;            // GENERAL PLAN
  h += config.spacing.afterMainTitle;
  h += config.ofText.font.size;                  // of
  h += config.spacing.afterOf;

  // Designation line(s): the same advance drawTitleBlock uses, wrapped lines included.
  h += designation
    ? _designationAdvance(doc, config.designation.template.replace('{designation}', designation),
        config, actualTextWidth)
    : config.designation.font.size + 6;

  // Optional SHEET N line (multi-sheet only).
  if (isMultiSheet) {
    h += config.sheetLabel.font.size + config.spacing.afterSheet;
  }

  // Figure description + Vide line (always drawn together for general plans).
  if (hasFigure) {
    h += config.spacing.afterDesignation;
    const figLines = _wrapLineCount(doc, figureText,
      config.figureDescription.font.family, config.figureDescription.font.size, actualTextWidth);
    h += figLines * (config.figureDescription.font.size + config.figureDescription.lineGap);
    h += 4; // videY = doc.y + 4
    const videLines = _wrapLineCount(doc, videText,
      config.vide.font.family, config.vide.font.size, actualTextWidth);
    h += videLines * (config.vide.font.size + config.vide.lineGap);
  }

  h += 8; // bottom padding
  return h;
}

/**
 * Draw title block using centrally calculated position.
 * @param {Object} sheetInfo  Optional { sheetNumber, totalSheets } for SI 727 multi-sheet plans.
 *                            When provided renders "SHEET N", inter-sheet description, and Vide line.
 */
function drawTitleBlock(
  doc,
  metadata,
  mapBounds,
  outsideFigureData,
  position,
  logger,
  parcels = null,
  sheetInfo = null
) {
  const config = BLOCKS.TITLE_BLOCK;
  const isMultiSheet = !!(sheetInfo && sheetInfo.totalSheets > 1);

  // Use dynamic width from collision detection (includes widthFactor adjustment)
  const titleWidth = position?.width || 300;
  const titleHeight = isMultiSheet ? 130 : 100; // always includes Vide line; multi-sheet adds SHEET N line

  // Use centrally calculated position (collision detection already done)
  // position.x is already the left edge of the centered block, calculate center from it
  const centerX = position?.x
    ? position.x + titleWidth / 2
    : mapBounds.x + mapBounds.width / 2;
  const titleY = position?.y || mapBounds.y + 10;

  doc.save();

  // Calculate safe text widths that stay within map bounds
  const MARGIN = 10; // 10pt margin from map edges
  // A block narrower than the usual 650 pt (seated beside a tall figure) wraps its text inside itself.
  const maxTextWidth = Math.min(600, mapBounds.width - MARGIN * 2, position?.width ? position.width - 10 : Infinity);
  const titleTextWidth = Math.min(300, maxTextWidth / 2);
  const ofTextWidth = Math.min(100, maxTextWidth / 6);

  // Calculate safe X positions that keep text within bounds
  const safeLeftX = Math.max(mapBounds.x + MARGIN, centerX - maxTextWidth / 2);
  const safeRightX = Math.min(
    mapBounds.x + mapBounds.width - MARGIN,
    centerX + maxTextWidth / 2
  );
  const actualTextWidth = safeRightX - safeLeftX;

  // Main title: "GENERAL PLAN"
  const titleX = safeLeftX + (actualTextWidth - titleTextWidth) / 2;
  doc
    .fontSize(config.mainTitle.font.size)
    .fillColor("#000000")
    .font(config.mainTitle.font.family)
    .text(config.mainTitle.text, titleX, titleY, {
      width: titleTextWidth,
      align: config.mainTitle.alignment,
    });

  // "of" in italics
  const ofY = titleY + config.spacing.afterMainTitle;
  const ofX = safeLeftX + (actualTextWidth - ofTextWidth) / 2;
  doc
    .fontSize(config.ofText.font.size)
    .font(config.ofText.font.family)
    .text(config.ofText.text, ofX, ofY, {
      width: ofTextWidth,
      align: config.ofText.alignment,
    });

  // Survey of (designation), (District) District
  const district = placeCase(metadata.district);

  // Build dynamic designation from stands inside the Outside Figure polygon.
  // Combines dynamic stand numbers with the immediate township name only (no "of ..." suffix).
  // Result: "Stands 16 - 18 Maglas Township"
  const standsInside = getStandsInsideOutsideFigure(parcels, outsideFigureData);
  const dynamicStandList = formatStandRanges(standsInside);
  // Strip any leading "Stands X - Y" / "Stand X" prefix from surveyOf, since
  // project.designation in the DB may store the full formatted string including stand numbers.
  // We only want the township description part (e.g. "Maglas Township of Shabani Mine Surface Rights A").
  const rawSurveyOf = (metadata.surveyOf || metadata.township || "").trim();
  // Remove any leading "Stands X - Y" prefix the DB may have stored
  const withoutStandsPrefix = rawSurveyOf
    .replace(/^Stands?\s+[\d,\s\-–]+/i, "")
    .trim();
  // Keep only the immediate township name — strip " of <anything>" suffix
  // e.g. "Maglas Township of Shabani Mine Surface Rights A" → "Maglas Township"
  const townshipDescription = withoutStandsPrefix
    .replace(/\s+of\s+.+$/i, "")
    .trim();
  let designation;
  if (dynamicStandList) {
    designation = townshipDescription
      ? placeCase(parcelsOfLand(dynamicStandList, townshipDescription, 'Stands'))
      : placeCase(withStandWord(dynamicStandList, 'Stands'));
  } else {
    // Fallback: use the full user-supplied designation as-is (also strip " of ..." suffix)
    const rawDesig = (metadata.designation || "").trim();
    designation = placeCase(rawDesig.replace(/\s+of\s+.+$/i, ""));
  }

  if (logger) {
    logger.info({
      msg: "[PDFKit] 📋 Dynamic designation",
      standsInside: standsInside,
      townshipDescription: townshipDescription,
      designation: designation,
    });
  }

  // SI 727 Seventh Schedule (b) order:
  //   GENERAL PLAN / of / Stands 1–20 Widdicombe Township / SHEET 1 / <figure description>
  const designationY = ofY + config.spacing.afterOf;

  if (designation) {
    const surveyText = config.designation.template
      .replace("{designation}", designation);

    doc
      .fontSize(config.designation.font.size)
      .font(config.designation.font.family)
      .text(surveyText, safeLeftX, designationY, {
        width: actualTextWidth,
        align: config.designation.alignment,
        lineGap: 2,
      });

    // ── SI 727 Seventh Schedule (b): "SHEET N" line below designation ──
    // Below ALL of the designation's lines, not just the first: a long stand list
    // wraps, and a one-line advance drew SHEET N over the wrapped second line.
    let afterDesignationY = designationY + _designationAdvance(doc, surveyText, config, actualTextWidth);
    if (isMultiSheet) {
      const sheetLabelText = `SHEET ${sheetInfo.sheetNumber}`;
      const sheetLabelWidth = Math.min(200, actualTextWidth / 2);
      const sheetLabelX = safeLeftX + (actualTextWidth - sheetLabelWidth) / 2;
      doc
        .fontSize(config.sheetLabel.font.size)
        .font(config.sheetLabel.font.family)
        .fillColor('#000000')
        .text(sheetLabelText, sheetLabelX, afterDesignationY, {
          width: sheetLabelWidth,
          align: config.sheetLabel.alignment,
        });
      afterDesignationY = afterDesignationY + config.sheetLabel.font.size + config.spacing.afterSheet;
    }

    // Figure description with beacon sequence and stand count
    const vertices = getOutsideFigureVertices(outsideFigureData, logger);
    const standCount = standsInside.length;

    if (logger) {
      logger.info({
        msg: "[PDFKit] 📋 Title Block figure description check",
        hasSequence: !!vertices.sequence,
        sequence: vertices.sequence,
        standCount: standCount,
        isMultiSheet,
        willRender: !!(vertices.sequence && standCount > 0),
      });
    }

    const figureY = afterDesignationY + config.spacing.afterDesignation;

    if (vertices.sequence && standCount > 0) {
      let figureText;

      // ── Project-level stand totals (whole survey, not just this tile) ──
      // These come from the project's full designation stored in metadata.
      // Parse total stand count and range from metadata.surveyOf / metadata.designation,
      // e.g. "Stands 1 - 60 Maglas Township of Shabani Mine Surface Rights A" → 60, "1–60"
      const rawFullDesig = (metadata.surveyOf || metadata.designation || '').trim();
      const standRangeMatch = rawFullDesig.match(/Stands?\s+([\d]+)\s*[-–]\s*([\d]+)/i);
      let projectTotalStandCount;
      let projectStandRange;
      if (standRangeMatch) {
        const first = parseInt(standRangeMatch[1], 10);
        const last  = parseInt(standRangeMatch[2], 10);
        projectTotalStandCount = last - first + 1;
        projectStandRange = `${first}–${last}`;
      } else {
        // Fallback: use tile-clipped stand count
        projectTotalStandCount = standCount;
        const sortedFallback = standsInside.map(s => parseInt(s, 10)).filter(n => !isNaN(n)).sort((a, b) => a - b);
        projectStandRange = sortedFallback.length > 1
          ? `${sortedFallback[0]}–${sortedFallback[sortedFallback.length - 1]}`
          : (sortedFallback[0] ?? standCount).toString();
      }

      // wholePortion: from metadata (set in Project Setup), default "the whole"
      const wholePortion = figurePortionWording(metadata.wholePortion || 'the whole');

      // Immediate township name (already stripped of " of ..." suffix), in caps
      const township = placeCase(townshipDescription || (metadata.township || '').trim());

      // parentProperty: e.g. "Shabani Mine Surface Rights A", in caps
      // ofTarget: "SHABANI MINE SURFACE RIGHTS A" (the township only if there is no parent property)
      const parentProp = placeCase(metadata.parentProperty);
      const ofTarget = parentProp || township;

      if (isMultiSheet) {
        // SI 727 Seventh Schedule (b): inter-sheet description
        const { sheetNumber, totalSheets } = sheetInfo;
        const otherNums = Array.from({ length: totalSheets }, (_, i) => i + 1)
          .filter(n => n !== sheetNumber);
        const otherSheets = otherNums.length === 1
          ? `sheet ${otherNums[0]}`
          : otherNums.slice(0, -1).map(n => `sheet ${n}`).join(', ') + ` and sheet ${otherNums[otherNums.length - 1]}`;

        // Use compressed range notation for multi-sheet stand range too
        // SI 727 Seventh Schedule, General Plans 1(b): every sheet states the WHOLE township's stands.
        const planStands = Array.isArray(sheetInfo.planStands) && sheetInfo.planStands.length ? sheetInfo.planStands : standsInside;
        const projectStandRangeFormatted = formatStandRanges(
          planStands.length > 0 ? planStands : []
        ) || projectStandRange;

        // Use the pre-computed full figure label (complete beacon sequence from unclipped
        // outsideFigureData) so every sheet shows the same closed notation, e.g.
        // "M4, M5, M6, M7, M8, M9, M4" — not just the beacons visible on this tile.
        const figureLabel = sheetInfo.fullFigureLabel || vertices.sequence;

        figureText = config.figureDescription.multiSheetTemplate
          .replace('{figureLabel}',     figureLabel)
          .replace('{otherSheets}',     otherSheets)
          .replace('{township}',        township)
          .replace('{totalStandCount}', planStands.length)
          .replace('{standRange}',      projectStandRangeFormatted)
          .replace('{wholePortion}',    wholePortion)
          .replace('{ofTarget}',        ofTarget)
          .replace('{district}',        district);
      } else {
        // Single-sheet: use compressed range notation showing actual parcel numbers with gaps
        // e.g. "1213, 1687 - 1737, 1868, 1871 - 1989" instead of simple "1213–1989"
        const tileStandRange = formatStandRanges(standsInside);

        figureText = config.figureDescription.template
          .replace('{beaconSequence}', vertices.sequence)
          .replace('{township}',       township)
          .replace('{standCount}',     standCount)
          .replace('{standRange}',     tileStandRange)
          .replace('{wholePortion}',   wholePortion)
          .replace('{ofTarget}',       ofTarget)
          .replace('{district}',       district);
      }

      if (logger) logger.info({ msg: "[PDFKit] ✅ Rendering figure description", text: figureText, isMultiSheet });

      doc
        .fontSize(config.figureDescription.font.size)
        .font(config.figureDescription.font.family)
        .text(figureText, safeLeftX, figureY, {
          width: actualTextWidth,
          align: config.figureDescription.alignment,
          lineGap: config.figureDescription.lineGap,
        });

      // ── SI 727: "Vide diagram S.G. No. ..." line — present on every general plan ──
      const videY = doc.y + 4;
      doc
        .fontSize(config.vide.font.size)
        .font(config.vide.font.family)
        .text(figureVideText(metadata), safeLeftX, videY, {
          width: actualTextWidth,
          align: config.vide.alignment,
          lineGap: config.vide.lineGap,
        });
    } else {
      if (logger) {
        logger.warn("[PDFKit] ⚠️  Figure description NOT rendered - missing sequence or standCount");
      }
    }
  } else {
    // Fallback if no designation
    doc
      .fontSize(config.designation.font.size)
      .font(config.designation.font.family)
      .text(`Survey of , ${district} District`, safeLeftX, designationY, {
        width: actualTextWidth,
        align: config.designation.alignment,
        lineGap: 2,
      });
  }

  doc.restore();

  // Return actual Title Block bounds for North Arrow positioning
  return {
    x: centerX - titleWidth / 2,
    y: titleY,
    width: titleWidth,
    height: titleHeight,
    centerX: centerX,
  };
}

/**
 * Draw SI 727 compliant scale bar using centrally calculated position
 * Features:
 * - Alternating black/white segments (SI 727 Section 63)
 * - Bold borders (0.5mm minimum per SI 727)
 * - Round graduation values (aesthetically pleasing, field-readable)
 * - "METRES" label and scale notation below
 * @param {Object} position - Centrally calculated collision-free position
 * @param {Object} figureBounds - Map figure bounds (scale bar must stay within this)
 */
/**
 * Scale bar geometry in PDF points -- a straight conversion of the shared
 * mm-based layout, shared by the planner and the drawer so the slot reserved is
 * the bar actually drawn.
 *
 * They used to work it out separately and disagreed four ways: metres-per-point
 * from the figure box instead of the stated scale, a 40-POINT segment target
 * instead of 40 MM, and four
 * segments instead of three. On a 1:1250 general plan that reserved 241pt for a
 * bar drawn 389pt wide. Harmless while the bar sat alone with empty space to its
 * right; it put the north arrow on top of the bar the moment the two became a
 * group. Both callers now read the same numbers from here -- and the numbers
 * themselves come from app-shared/scaleBar.js, which the DXF and the diagram
 * renderers read too.
 */
const PT_PER_MM = 72 / 25.4;
const mmToPt = (mm) => mm * PT_PER_MM;

export function scaleBarMetrics(scale, refWidth) {
  const L = scaleBarLayout(scale);
  for (const w of L.warnings) console.warn(`[scale bar] ${w}`);

  // SI 727 fixes the bar's ground span, so the width is whatever the print scale
  // makes it -- there is no "reduce the segments" fallback, and inventing one is
  // how the bar used to end up wider than its slot. Warn instead.
  const scaleBarWidth = mmToPt(L.reserved.widthMm);
  if (refWidth > 0 && scaleBarWidth > refWidth - 20) {
    console.warn(
      `[scale bar] 1:${L.denominator}: the SI 727 bar needs ` +
      `${(scaleBarWidth / PT_PER_MM).toFixed(1)}mm but the figure offers ` +
      `${((refWidth - 20) / PT_PER_MM).toFixed(1)}mm.`
    );
  }

  return {
    layout: L,
    denominator: L.denominator,
    // kept for the planner, which reserves a width in points
    scaleBarWidth,
    scaleBarHeight: mmToPt(L.reserved.heightMm),
  };
}

/**
 * The map-furniture group — scale bar + north arrow, side by side — as one rect.
 *
 * This exists as a single function because the sheet has to reserve the SAME
 * number in two places that cannot see each other: the planner, which seats the
 * pair `title.bottom + MAP_FURNITURE_TITLE_GAP`, and the renderer, which insets
 * the figure below the title band. When those two disagreed the bar landed INSIDE
 * the figure box — the band was reserved as `titleHeight + 12` while the bar was
 * seated at `titleHeight + 8` with the furniture's own height below it, so the
 * bar's top edge overtook the figure's top edge by 10pt and there was no
 * collision-free slot for it at all.
 *
 * The height is deliberately scale-independent: the bar's vertical print
 * geometry is fixed millimetres (SI 727 pins it), so only the WIDTH moves with
 * the denominator. That is what lets the renderer reserve the space before the
 * scale is even known.
 */
export const MAP_FURNITURE_TITLE_GAP = 8;   // bar top to title bottom
// Clear paper between the bottom of the furniture group and the top of the
// figure. Without it the two abut exactly and the bar reads as part of the
// drawing — the user asked for a gap, and the extra 10pt is cheap next to the
// ~100pt the figure has already given up to the band.
export const MAP_FURNITURE_FIGURE_GAP = 10;
const _FURNITURE_INTERNAL_GAP = 12;          // bar to arrow, within the group

export function mapFurnitureMetrics(scale) {
  const arrow = BLOCKS.NORTH_ARROW;
  const bar = scaleBarMetrics(scale);
  // The group is as tall as its taller member. The scale bar's height is fixed
  // print millimetres (SI 727 pins the whole vertical stack), so the group height
  // does not move with the plan scale — only the bar's WIDTH does, and that is why
  // `scale` is a parameter here. Pass the real denominator: the bar is 60 m of
  // ground, so the wrong scale here is a 60 000 mm bar.
  return {
    scaleBarHeight: bar.scaleBarHeight,
    northArrowHeight: arrow.blockHeight,
    height: Math.max(bar.scaleBarHeight, arrow.blockHeight),
    width: bar.scaleBarWidth + _FURNITURE_INTERNAL_GAP + arrow.blockWidth,
    titleGap: MAP_FURNITURE_TITLE_GAP,
  };
}

/**
 * Clear space the sheet must leave below the drawing-area top for the figure.
 *
 * Measured from the drawing-area's own top edge, so it has to include the inset
 * the engine seats blocks at, not just the block stack: the title does not start
 * at the very top of the area, it starts EDGE_PADDING in. Every term here is
 * fixed and scale-independent, so the renderer can reserve this BEFORE the plan
 * scale is known — which it has to, since the scale is itself fitted into the
 * space this frees.
 */
// Scale rungs the figure-fit guard may climb when the figure is taller than the room under the title band.
const MAX_FIGURE_FIT_STEPS = 3;

export function titleBandHeight(titleHeight) {
  // The scale bar stands BESIDE the title block (see _preferredSlots.scaleBar), not under it, so the band
  // is the title alone: the 30 mm the bar used to cost is figure room (a General Plan whose figure needs
  // 592 mm of a 578 mm area fits at 1:500 instead of running off the sheet).
  return EDGE_PADDING + titleHeight + MAP_FURNITURE_FIGURE_GAP;
}


function drawScaleBar(doc, extent, mapBounds, scale, position, figureBounds) {
  const _ref = figureBounds || mapBounds;
  // One derivation, shared with the planner, so the slot it reserves is the bar
  // that actually gets drawn here. See scaleBarMetrics.
  const { layout: L, scaleBarWidth, scaleBarHeight } = scaleBarMetrics(scale, _ref.width);

  const slot = {
    x: position?.x ?? (_ref.x + _ref.width - scaleBarWidth - 20),
    y: position?.y ?? (_ref.y + _ref.height - scaleBarHeight - 20),
    width: scaleBarWidth,
    height: scaleBarHeight,
  };
  // The y flip and the off-centre 0 graduation are the frame's problem, not ours.
  const { X, Y, textTop, pt } = scaleBarFrame(L, slot);

  doc.save();
  doc.strokeColor('#000000').fillColor('#000000');

  // --- The two horizontal rules, bottom and middle ---
  for (const h of L.horizontals) {
    doc.lineWidth(pt(h.weightMm))
      .moveTo(X(h.x0Mm), Y(h.yMm))
      .lineTo(X(h.x1Mm), Y(h.yMm))
      .stroke();
  }

  // --- The vertical bars: -20, -10, 0, 20, 40 labelled, the 2 m ones not ---
  for (const v of L.verticals) {
    doc.lineWidth(pt(v.weightMm))
      .moveTo(X(v.xMm), Y(v.y0Mm))
      .lineTo(X(v.xMm), Y(v.y1Mm))
      .stroke();
  }

  // --- Graduation labels, above the bar, centred on their rule ---
  doc.font('Helvetica');
  for (const t of L.labels) {
    doc.fontSize(pt(t.heightMm));
    const w = doc.widthOfString(t.text);
    doc.text(t.text, X(t.xMm) - w / 2, textTop(t.yMm, t.heightMm), { lineBreak: false });
  }

  // --- Unit label beside the right end, vertically centred on the bar ---
  doc.fontSize(pt(L.unitLabel.heightMm))
    .text(L.unitLabel.text, X(L.unitLabel.xMm),
      textTop(L.unitLabel.yMm, L.unitLabel.heightMm), { lineBreak: false });

  // --- Caption ("Scale 1 : n") below the bar, centred ---
  doc.fontSize(pt(L.caption.heightMm));
  const cw = doc.widthOfString(L.caption.text);
  doc.text(L.caption.text, X(L.caption.xMm) - cw / 2,
    textTop(L.caption.yMm - L.caption.heightMm, L.caption.heightMm), { lineBreak: false });

  doc.restore();

  return slot;
}

/**
 * Calculate the bounding box of map features in PDF coordinates
 */
function calculateMapFeatureBounds(
  outsideFigureBoundary,
  extent,
  figureBounds
) {
  if (!outsideFigureBoundary || outsideFigureBoundary.length === 0) {
    return null;
  }

  // Transform all boundary vertices to PDF coordinates
  const pdfPoints = outsideFigureBoundary.map((vertex) =>
    transformCoords(vertex[0], vertex[1], extent, figureBounds)
  );

  // Calculate bounding box
  const minX = Math.min(...pdfPoints.map((p) => p.x));
  const maxX = Math.max(...pdfPoints.map((p) => p.x));
  const minY = Math.min(...pdfPoints.map((p) => p.y));
  const maxY = Math.max(...pdfPoints.map((p) => p.y));

  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
    right: maxX,
    bottom: maxY,
    pdfPoints, // Include actual polygon points for precise collision detection
  };
}

/**
 * Find best fallback position when no collision-free position exists
 * Prioritizes polygon avoidance over block collision
 * @returns {Object|null} Best candidate with score, or null if none found
 */
/**
 * Calculate minimum distance to move rect1 to avoid collision with rect2
 */
function calculateAvoidanceVector(rect1, rect2, spacing) {
  // Calculate overlap amounts in each direction
  const overlapLeft = rect1.x + rect1.width + spacing - rect2.x;
  const overlapRight = rect2.x + rect2.width + spacing - rect1.x;
  const overlapTop = rect1.y + rect1.height + spacing - rect2.y;
  const overlapBottom = rect2.y + rect2.height + spacing - rect1.y;

  // Find minimum overlap direction
  const minOverlap = Math.min(
    overlapLeft,
    overlapRight,
    overlapTop,
    overlapBottom
  );

  if (minOverlap === overlapLeft) {
    return { dx: -overlapLeft - spacing, dy: 0, distance: overlapLeft };
  } else if (minOverlap === overlapRight) {
    return { dx: overlapRight + spacing, dy: 0, distance: overlapRight };
  } else if (minOverlap === overlapTop) {
    return { dx: 0, dy: -overlapTop - spacing, distance: overlapTop };
  } else {
    return { dx: 0, dy: overlapBottom + spacing, distance: overlapBottom };
  }
}

function findBestFallbackPosition(
  candidates,
  blockWidth,
  blockHeight,
  mapFeatureBounds,
  placedBlocks,
  polygonBuffer,
  blockSpacing,
  logger,
  blockName,
  mapBounds   // REQUIRED: drawing area — blocks must never leave this boundary
) {
  logger.warn(
    `[PDFKit] ⚠️  No collision-free position found for ${blockName} - attempting iterative adjustment`
  );

  // Helper: clamp testRect so it never exits mapBounds
  const clampToBounds = (rect) => {
    if (!mapBounds) return; // safety: no-op if caller didn't pass mapBounds
    const minX = mapBounds.x;
    const minY = mapBounds.y;
    const maxX = mapBounds.x + mapBounds.width  - rect.width;
    const maxY = mapBounds.y + mapBounds.height - rect.height;
    rect.x = Math.max(minX, Math.min(rect.x, maxX));
    rect.y = Math.max(minY, Math.min(rect.y, maxY));
  };

  // Try each candidate and iteratively adjust to avoid collisions
  for (const candidate of candidates) {
    let testRect = {
      x: candidate.x,
      y: candidate.y,
      width: blockWidth,
      height: blockHeight,
    };

    // Skip candidates that start outside mapBounds
    if (mapBounds) {
      const outsideBounds =
        testRect.x < mapBounds.x ||
        testRect.y < mapBounds.y ||
        testRect.x + testRect.width  > mapBounds.x + mapBounds.width ||
        testRect.y + testRect.height > mapBounds.y + mapBounds.height;
      if (outsideBounds) continue;
    }

    let attempts = 0;
    const maxAttempts = 50;

    while (attempts < maxAttempts) {
      let overlapsPolygon = false;
      if (
        mapFeatureBounds &&
        mapFeatureBounds.pdfPoints &&
        mapFeatureBounds.pdfPoints.length > 0
      ) {
        overlapsPolygon = rectangleOverlapsPolygon(
          testRect,
          mapFeatureBounds.pdfPoints,
          polygonBuffer
        );
      }

      const collidingBlocks = placedBlocks.filter((block) =>
        rectanglesOverlap(testRect, block, blockSpacing)
      );

      // Success: no collisions and still within bounds
      if (!overlapsPolygon && collidingBlocks.length === 0) {
        logger.info(
          `[PDFKit] ✅ ${blockName} adjusted to collision-free position after ${attempts} attempts`
        );
        return {
          ...candidate,
          x: testRect.x,
          y: testRect.y,
          score: 3,
          overlapsBlock: false,
          overlapsPolygon: false,
        };
      }

      // Move away from collisions, then clamp back inside mapBounds
      if (collidingBlocks.length > 0) {
        const avoidance = calculateAvoidanceVector(
          testRect,
          collidingBlocks[0],
          blockSpacing
        );
        testRect.x += avoidance.dx;
        testRect.y += avoidance.dy;
        clampToBounds(testRect);
      } else if (overlapsPolygon) {
        testRect.y += 20;
        clampToBounds(testRect);
        if (
          testRect.y + testRect.height >
          mapFeatureBounds.bottom + polygonBuffer
        ) {
          testRect.y = candidate.y;
          testRect.x += 20;
          clampToBounds(testRect);
        }
      }

      attempts++;
    }
  }

  // If all iterative attempts failed, return best non-colliding position
  logger.error(
    `[PDFKit] ❌ ${blockName} - could not find collision-free position after all attempts`
  );

  // Last resort: find position that at least avoids polygon AND stays within bounds
  for (const candidate of candidates) {
    const testRect = {
      x: candidate.x,
      y: candidate.y,
      width: blockWidth,
      height: blockHeight,
    };

    // Must be within mapBounds
    if (mapBounds) {
      const outsideBounds =
        testRect.x < mapBounds.x ||
        testRect.y < mapBounds.y ||
        testRect.x + testRect.width  > mapBounds.x + mapBounds.width ||
        testRect.y + testRect.height > mapBounds.y + mapBounds.height;
      if (outsideBounds) continue;
    }

    let overlapsPolygon = false;
    if (
      mapFeatureBounds &&
      mapFeatureBounds.pdfPoints &&
      mapFeatureBounds.pdfPoints.length > 0
    ) {
      overlapsPolygon = rectangleOverlapsPolygon(
        testRect,
        mapFeatureBounds.pdfPoints,
        polygonBuffer
      );
    }

    if (!overlapsPolygon) {
      logger.warn(
        `[PDFKit] ⚠️  ${blockName} using polygon-free fallback (may overlap blocks)`
      );
      return {
        ...candidate,
        score: 2,
        overlapsBlock: true,
        overlapsPolygon: false,
      };
    }
  }

  // Absolute worst case: use first candidate that is within bounds
  const firstInBounds = mapBounds
    ? candidates.find(c =>
        c.x >= mapBounds.x &&
        c.y >= mapBounds.y &&
        c.x + blockWidth  <= mapBounds.x + mapBounds.width &&
        c.y + blockHeight <= mapBounds.y + mapBounds.height
      )
    : candidates[0];
  const fallback = firstInBounds || candidates[0];
  logger.error(
    `[PDFKit] ❌ ${blockName} using absolute fallback (may overlap everything)`
  );
  return {
    ...fallback,
    score: 0,
    overlapsBlock: true,
    overlapsPolygon: true,
  };
}

/**
 * Check if a rectangle overlaps with a polygon (with buffer)
 * Uses existing isPointInPolygon function defined earlier in the file
 */
/**
 * Generate candidate positions for block placement
 * Reserves top 25pt band exclusively for Title Block
 */
function generateCandidatePositions(
  mapBounds,
  blockWidth,
  blockHeight,
  reserveTopBand = true
) {
  const SPACING = 10;
  const TITLE_BLOCK_RESERVED_BAND = 25; // Top 25pt reserved for Title Block only
  const positions = [];

  // Calculate minimum Y position (below Title Block reserved band if applicable)
  const minY = reserveTopBand
    ? mapBounds.y + TITLE_BLOCK_RESERVED_BAND
    : mapBounds.y + SPACING;

  // Left side positions (top to bottom, respecting Title Block band)
  for (
    let y = minY;
    y < mapBounds.y + mapBounds.height - blockHeight - 50;
    y += 50
  ) {
    positions.push({
      x: mapBounds.x + SPACING,
      y: y,
      zone: "left",
      priority: 1,
    });
  }

  // Right side positions (top to bottom, respecting Title Block band)
  for (
    let y = minY;
    y < mapBounds.y + mapBounds.height - blockHeight - 50;
    y += 50
  ) {
    positions.push({
      x: mapBounds.x + mapBounds.width - blockWidth - SPACING,
      y: y,
      zone: "right",
      priority: 2,
    });
  }

  // Bottom positions (left to right, multiple Y levels for better distribution)
  // Generate 3 horizontal bands at different Y levels to prevent clustering
  const bottomYLevels = [
    mapBounds.y + mapBounds.height - blockHeight - 50, // Very bottom (priority 3)
    mapBounds.y + mapBounds.height - blockHeight - 120, // Mid-bottom (priority 4)
    mapBounds.y + mapBounds.height - blockHeight - 190, // Upper-bottom (priority 5)
  ];

  bottomYLevels.forEach((yLevel, levelIndex) => {
    // Finer X spacing (50pt instead of 100pt) for more position options
    for (
      let x = mapBounds.x + SPACING;
      x < mapBounds.x + mapBounds.width - blockWidth - 50;
      x += 50
    ) {
      positions.push({
        x: x,
        y: yLevel,
        zone: "bottom",
        priority: 3 + levelIndex, // Priority increases with distance from bottom
      });
    }
  });

  // Top positions only if not reserving top band (for Title Block itself)
  if (!reserveTopBand) {
    for (
      let x = mapBounds.x + SPACING;
      x < mapBounds.x + mapBounds.width - blockWidth - 50;
      x += 100
    ) {
      positions.push({
        x: x,
        y: mapBounds.y + SPACING,
        zone: "top",
        priority: 4,
      });
    }
  }

  return positions.sort((a, b) => a.priority - b.priority);
}

/**
 * Find optimal position for Title Block (special handling)
 * Title Block is constrained to top 25pt band, center-justified with 10pt offset from top
 * Dynamically adjusts horizontally to avoid outside figure polygon collision
 */
function findTitleBlockPosition(
  blockWidth,
  blockHeight,
  mapBounds,
  mapFeatureBounds,
  logger,
  scale
) {
  const TITLE_BLOCK_TOP_OFFSET = 10; // 10pt from top border
  const TITLE_BLOCK_RESERVED_BAND = 25; // Top 25pt band reserved
  const MARGIN = 10; // Minimum margin from map edges

  // Calculate buffer for polygon collision (20 meters)
  const BUFFER_METERS = 20;
  const BUFFER_MM = BUFFER_METERS * 1000;
  const BUFFER_PT = (BUFFER_MM / scale.value) * MM_TO_PT;

  const titleY = mapBounds.y + TITLE_BLOCK_TOP_OFFSET;

  // Try center position first (preferred)
  const centerX = mapBounds.x + mapBounds.width / 2 - blockWidth / 2;

  // Generate candidate X positions (center, then left-to-right sweep)
  const candidateXPositions = [centerX];

  // Add positions from center to right
  for (
    let x = centerX + 50;
    x <= mapBounds.x + mapBounds.width - blockWidth - MARGIN;
    x += 50
  ) {
    candidateXPositions.push(x);
  }

  // Add positions from center to left
  for (let x = centerX - 50; x >= mapBounds.x + MARGIN; x -= 50) {
    candidateXPositions.push(x);
  }

  // Test each position for polygon collision
  for (const testX of candidateXPositions) {
    const rect = {
      x: testX,
      y: titleY,
      width: blockWidth,
      height: blockHeight,
    };

    // Check if within bounds
    const isWithinBounds =
      testX >= mapBounds.x + MARGIN &&
      testX + blockWidth <= mapBounds.x + mapBounds.width - MARGIN;

    if (!isWithinBounds) {
      continue;
    }

    // Check collision with outside figure polygon
    let hasPolygonCollision = false;
    if (mapFeatureBounds && mapFeatureBounds.pdfPoints) {
      if (
        rectangleOverlapsPolygon(rect, mapFeatureBounds.pdfPoints, BUFFER_PT)
      ) {
        hasPolygonCollision = true;
        logger.info(
          `[PDFKit] ⚠️  Title Block position (${testX.toFixed(
            1
          )}, ${titleY.toFixed(1)}) collides with Outside Figure polygon`
        );
      }
    }

    if (!hasPolygonCollision) {
      const positionType =
        testX === centerX
          ? "center"
          : testX > centerX
          ? "right-shifted"
          : "left-shifted";
      logger.info(
        `[PDFKit] 📍 Title Block positioned at top ${positionType}: (${testX.toFixed(
          1
        )}, ${titleY.toFixed(1)})`
      );
      logger.info(
        `[PDFKit] 🎯 Title Block reserves top ${TITLE_BLOCK_RESERVED_BAND}pt band (y: ${
          mapBounds.y
        } to ${mapBounds.y + TITLE_BLOCK_RESERVED_BAND})`
      );

      return {
        x: testX,
        y: titleY,
        width: blockWidth,
        height: blockHeight,
        offsets: {
          top: 0,
          left: blockWidth / 2, // Centered text extends half-width left
          right: blockWidth / 2, // Centered text extends half-width right
          bottom: 0,
        },
      };
    }
  }

  // Fallback: use center position even if it collides (shouldn't happen)
  logger.warn(
    `[PDFKit] ⚠️  No collision-free position found for Title Block, using center position`
  );
  return {
    x: centerX,
    y: titleY,
    width: blockWidth,
    height: blockHeight,
    offsets: {
      top: 0,
      left: blockWidth / 2,
      right: blockWidth / 2,
      bottom: 0,
    },
  };
}

/**
 * Check if two rectangles overlap
 */
/**
 * Find optimal position for a block avoiding all obstacles
 * @param {number} topOffset - Optional offset for elements drawn above the position (e.g., title)
 * @param {number} leftOffset - Optional offset for elements drawn left of the position (e.g., compass rose)
 * @param {number} rightOffset - Optional offset for elements drawn right of the position (e.g., compass rose)
 * @param {number} bottomOffset - Optional offset for elements drawn below the position (e.g., label)
 */
function findOptimalPosition(
  blockWidth,
  blockHeight,
  mapBounds,
  mapFeatureBounds,
  placedBlocks,
  logger,
  blockName,
  scale,
  topOffset = 0,
  leftOffset = 0,
  rightOffset = 0,
  bottomOffset = 0
) {
  // Validate scale parameter
  if (!scale || !scale.value) {
    logger.error(
      `[PDFKit] ❌ Invalid scale parameter: ${JSON.stringify(scale)}`
    );
    throw new Error(
      "Scale parameter is required and must have a value property"
    );
  }

  // Convert 60 meters to PDF points based on scale (increased for maximum safety margin)
  // scale.value is the denominator (e.g., 2000 for 1:2000)
  // 60 meters = 60,000mm in real world
  // PDF points = (real_world_mm / scale) * MM_TO_PT
  const BUFFER_METERS = 60;
  const BUFFER_MM = BUFFER_METERS * 1000; // 60,000mm
  const BUFFER_PT = (BUFFER_MM / scale.value) * MM_TO_PT;

  // Reserve top band for Title Block (all other blocks stay 25pt+ from top)
  const TITLE_BLOCK_RESERVED_BAND = 25;
  const candidates = generateCandidatePositions(
    mapBounds,
    blockWidth,
    blockHeight,
    true
  );

  logger.info(
    `[PDFKit] 🔍 Finding position for ${blockName} (${blockWidth}x${blockHeight})`
  );
  logger.info(
    `[PDFKit] 🎯 Top ${TITLE_BLOCK_RESERVED_BAND}pt band reserved for Title Block - candidates start at y=${
      mapBounds.y + TITLE_BLOCK_RESERVED_BAND
    }`
  );
  logger.info(
    `[PDFKit] 📏 Buffer: ${BUFFER_METERS}m = ${BUFFER_PT.toFixed(
      1
    )}pt at scale ${scale.label}`
  );
  logger.info(`[PDFKit] 📊 Generated ${candidates.length} candidate positions`);
  if (candidates.length > 0) {
    logger.info(
      `[PDFKit] 📍 First candidate: (${candidates[0].x.toFixed(
        1
      )}, ${candidates[0].y.toFixed(1)}) in ${candidates[0].zone} zone`
    );
  }

  for (const candidate of candidates) {
    const rect = {
      x: candidate.x,
      y: candidate.y,
      width: blockWidth,
      height: blockHeight,
    };

    // Check if block is fully within map bounds with 10pt minimum margin
    // Account for elements drawn in all directions from the position
    const MARGIN = 10;
    const isWithinBounds =
      rect.x - leftOffset >= mapBounds.x + MARGIN && // Check left including offset
      rect.y - topOffset >= mapBounds.y + MARGIN && // Check top including offset
      rect.x + rect.width + rightOffset <=
        mapBounds.x + mapBounds.width - MARGIN && // Check right including offset
      rect.y + rect.height + bottomOffset <=
        mapBounds.y + mapBounds.height - MARGIN; // Check bottom including offset

    if (!isWithinBounds) {
      continue; // Skip positions that extend beyond boundaries
    }

    // Create expanded rect that includes all offsets for accurate collision detection
    // This MUST be created BEFORE polygon collision check
    const expandedRect = {
      x: rect.x - leftOffset,
      y: rect.y - topOffset,
      width: rect.width + leftOffset + rightOffset,
      height: rect.height + topOffset + bottomOffset,
    };

    // Check collision with map features (polygon) - use expandedRect to account for offsets
    if (mapFeatureBounds && mapFeatureBounds.pdfPoints) {
      if (
        rectangleOverlapsPolygon(
          expandedRect,
          mapFeatureBounds.pdfPoints,
          BUFFER_PT
        )
      ) {
        logger.info(
          `[PDFKit] ⚠️  ${blockName} position (${candidate.x.toFixed(
            1
          )}, ${candidate.y.toFixed(
            1
          )}) overlaps Outside Figure polygon (buffer: ${BUFFER_PT.toFixed(
            1
          )}pt)`
        );
        continue; // Skip this position
      }
    }

    // Check collision with already placed blocks (20pt minimum separation)

    let hasCollision = false;
    for (const placedBlock of placedBlocks) {
      // Expand placed block if it has offset metadata
      const placedExpandedRect = placedBlock.offsets
        ? {
            x: placedBlock.x - placedBlock.offsets.left,
            y: placedBlock.y - placedBlock.offsets.top,
            width:
              placedBlock.width +
              placedBlock.offsets.left +
              placedBlock.offsets.right,
            height:
              placedBlock.height +
              placedBlock.offsets.top +
              placedBlock.offsets.bottom,
          }
        : placedBlock;

      if (rectanglesOverlap(expandedRect, placedExpandedRect, 20)) {
        hasCollision = true;
        break;
      }
    }

    if (!hasCollision) {
      logger.info(
        `[PDFKit] ✅ Found position for ${blockName} at (${candidate.x.toFixed(
          1
        )}, ${candidate.y.toFixed(1)}) in ${candidate.zone} zone`
      );
      // Store position with offset metadata for accurate future collision checks
      return {
        x: candidate.x,
        y: candidate.y,
        width: blockWidth,
        height: blockHeight,
        offsets: {
          top: topOffset,
          left: leftOffset,
          right: rightOffset,
          bottom: bottomOffset,
        },
      };
    }
  }

  // Fallback: try safe zones at map edges if no position found
  logger.warn(
    `[PDFKit] ⚠️  No optimal position found for ${blockName}, trying safe zone fallbacks`
  );

  // Define safe zones at map edges (far from polygon center)
  const safeZones = [
    // Top-left corner
    {
      x: mapBounds.x + 10,
      y: mapBounds.y + TITLE_BLOCK_RESERVED_BAND + 10,
      zone: "top-left",
    },
    // Top-right corner
    {
      x: mapBounds.x + mapBounds.width - blockWidth - 10,
      y: mapBounds.y + TITLE_BLOCK_RESERVED_BAND + 10,
      zone: "top-right",
    },
    // Bottom-right corner (far from typical polygon extent)
    {
      x: mapBounds.x + mapBounds.width - blockWidth - 10,
      y: mapBounds.y + mapBounds.height - blockHeight - 10,
      zone: "bottom-right",
    },
    // Mid-right edge
    {
      x: mapBounds.x + mapBounds.width - blockWidth - 10,
      y: mapBounds.y + mapBounds.height / 2 - blockHeight / 2,
      zone: "mid-right",
    },
  ];

  // Try each safe zone
  for (const safeZone of safeZones) {
    const rect = {
      x: safeZone.x,
      y: safeZone.y,
      width: blockWidth,
      height: blockHeight,
    };

    const expandedRect = {
      x: rect.x - leftOffset,
      y: rect.y - topOffset,
      width: rect.width + leftOffset + rightOffset,
      height: rect.height + topOffset + bottomOffset,
    };

    // Check polygon collision for this safe zone
    let hasPolygonCollision = false;
    if (mapFeatureBounds && mapFeatureBounds.pdfPoints) {
      hasPolygonCollision = rectangleOverlapsPolygon(
        expandedRect,
        mapFeatureBounds.pdfPoints,
        BUFFER_PT
      );
    }

    if (!hasPolygonCollision) {
      logger.warn(
        `[PDFKit] 🆘 Using safe zone fallback for ${blockName} at ${
          safeZone.zone
        } (${safeZone.x.toFixed(1)}, ${safeZone.y.toFixed(1)})`
      );
      return {
        x: safeZone.x,
        y: safeZone.y,
        width: blockWidth,
        height: blockHeight,
        offsets: {
          top: topOffset,
          left: leftOffset,
          right: rightOffset,
          bottom: bottomOffset,
        },
      };
    }
  }

  // Ultimate fallback: top-right corner (least likely to have polygon)
  logger.error(
    `[PDFKit] ❌ All safe zones failed for ${blockName}, using ultimate fallback at top-right`
  );
  return {
    x: mapBounds.x + mapBounds.width - blockWidth - 10,
    y: mapBounds.y + TITLE_BLOCK_RESERVED_BAND + 10,
    width: blockWidth,
    height: blockHeight,
    offsets: {
      top: topOffset,
      left: leftOffset,
      right: rightOffset,
      bottom: bottomOffset,
    },
  };
}

/**
 * Calculate collision-free positions for ALL blocks with comprehensive smart placement
 * Includes: Schedule of Areas, Outside Figure Data, Beacon Description, Survey Statement, Scale Bar, North Arrow
 * @param {Array} tickMarkBounds - Array of tick mark reserved regions that blocks should avoid
 */
export function calculateBlockPositions(
  doc,
  metadata,
  parcels,
  outsideFigureData,
  beacons,
  mapBounds,
  mapFeatureBounds,
  logger,
  scale,
  extent,
  tickMarkBounds = [],
  zOrderCollisionRegistry = null,
  figureBounds = null,
  polyPts = [],
  scheduleColumnWidthsPt = null,
  accurateFigurePolygon = null,   // NEW: real (non-re-centered) figure polygon,
                                   // used ONLY for the escalation-gate collision
                                   // checks below, never for placement search.
) {
  // The escalation gate must check against the REAL figure position, not the
  // idealized/re-centered polygon buildPlannerObstacles() hands the engine's
  // own candidate search (mapFeatureBounds.pdfPoints / polyPts stay as-is for
  // that search — changing those would reintroduce PDF/DXF placement
  // divergence). Falls back to mapFeatureBounds.pdfPoints only if no caller
  // supplies the accurate polygon (should not happen after this change).
  // See docs/superpowers/specs/2026-08-11-block-placement-real-paper-robustness-design.md.
  const _gatePolyPts = (accurateFigurePolygon && accurateFigurePolygon.length >= 3)
    ? accurateFigurePolygon
    : mapFeatureBounds?.pdfPoints;

  // Validate scale parameter
  if (!scale || !scale.value || !scale.label) {
    logger.error({
      msg: "[PDFKit] ❌ Invalid scale parameter in calculateBlockPositions",
      scale: scale,
      scaleType: typeof scale,
    });
    throw new Error(
      "Scale parameter is required with value and label properties"
    );
  }

  // =========================================================================
  // STEP 1 — Compute all block dimensions from actual content.
  //           Zero hardcoded positions; every size is derived from data.
  // =========================================================================

  // --- Title Block ---
  let titleWidth  = 650;
  let titleHeight = calculateTitleBlockHeight(doc, metadata, outsideFigureData, mapBounds, logger, parcels);

  // --- Outside Figure Data ---
  // Column widths: col1 is DYNAMIC (matches drawOutsideFigureData logic)
  const _ofdCol2 = 40; // Metres
  const _ofdCol3 = 70; // DIRECTION (increased from 55pt for bearings)
  const _ofdCol4 = 55; // Constants — MUST match col4=55 in drawOutsideFigureData
  const _ofdCol5 = 65; // Y (increased from 55pt for coordinates)
  const _ofdCol6 = 70; // X (increased from 60pt for coordinates)
  // Measure col1 (SIDES) from actual content — same logic as drawOutsideFigureData
  let _ofdCol1 = 45; // minimum
  if (outsideFigureData?.edges?.length) {
    doc.fontSize(9).font("Helvetica");
    for (const edge of outsideFigureData.edges) {
      const w = doc.widthOfString(edge.side || "") + 8;
      if (w > _ofdCol1) _ofdCol1 = w;
    }
    _ofdCol1 = Math.max(45, Math.ceil(_ofdCol1));
  }
  const ofdWidth  = _ofdCol1 + _ofdCol2 + _ofdCol3 + _ofdCol4 + _ofdCol5 + _ofdCol6;
  const ofdRows   = outsideFigureData?.edges?.length ?? 0;
  // Exact values from drawOutsideFigureData: headerBoxHeight=40, rowHeight=12.
  // pos.y = header top; tableY = pos.y + 40; rows start at pos.y + 40. The
  // column-header row height is sourced from the shared config (it grew to fit
  // the DIRECTION "° ' \"" unit sub-line).
  const ofdHeight = 40 + BLOCKS.OUTSIDE_FIGURE_DATA.headerHeight + ofdRows * 12;

  // --- Schedule of Areas ---
  // Exact values from drawScheduleOfAreasSingleColumn:
  //   titleHeight=15, titleSpacing=15, headerHeight=25, rowHeight=15, bottomPadding=10
  // These are hardcoded in the draw function and MUST match here.
  const _sch = BLOCKS.SCHEDULE_OF_AREAS.singleColumn;
  const _schedSingleColWidth = Array.isArray(scheduleColumnWidthsPt) && scheduleColumnWidthsPt.length === 6
    ? scheduleColumnWidthsPt.reduce((s, w) => s + w, 0)
    : _sch.columns.reduce((s, c) => s + c.width, 0);
  const schedRows   = parcels?.features?.length ?? 0;
  const _SCHED_TITLE   = 15;
  const _SCHED_SPACING = 15;
  const _SCHED_HEADER  = scheduleHeaderBandPt();
  const _SCHED_ROW     = BLOCKS.SCHEDULE_OF_AREAS.singleColumn.rowHeight;
  const _SCHED_PAD     = 10;
  // Everything in a table that is not a data row: title, its spacing, the
  // column header band and the bottom pad. planScheduleSplit calls this the
  // "headerHeight" when turning a slot's height into a row capacity.
  const _SCHED_CHROME  = _SCHED_TITLE + _SCHED_SPACING + _SCHED_HEADER + _SCHED_PAD;
  const _schedSingleColHeight = _SCHED_TITLE + _SCHED_SPACING + _SCHED_HEADER + schedRows * _SCHED_ROW + _SCHED_PAD;

  // Detect overflow: if a single column is taller than the available map height,
  // split into multiple side-by-side tables.
  const _schedAvailableHeight = mapBounds.height - 28; // 14pt margin top + bottom
  const _schedTableSpacing    = 10; // pt gap between side-by-side tables
  let   _schedNeedsSplit      = _schedSingleColHeight > _schedAvailableHeight && schedRows > 0;
  let schedWidth, schedHeight, _schedNumCols, _schedRowsPerCol;
  if (_schedNeedsSplit) {
    // Link each sub-table's height to the DRAWING height, not an arbitrary
    // fraction of it. The sub-table is allowed to fill the full usable height,
    // which maximises rows-per-table and so MINIMISES the number of side-by-side
    // tables — and therefore the composite width. The old 0.95 factor left each
    // sub-table 5% short; for 240 rows that was the difference between 126 rows
    // (two tables, composite 860pt) and 119 rows flattened to 80 (three tables,
    // composite 1296pt), which is what drove the schedule over the figure.
    // 100% is safe: _schedAvailableHeight already keeps 14pt clear top and bottom.
    const _schedTargetHeight  = _schedAvailableHeight;
    const _schedRowsAtTarget  = Math.max(1, Math.floor(
      (_schedTargetHeight - _SCHED_TITLE - _SCHED_SPACING - _SCHED_HEADER - _SCHED_PAD) / _SCHED_ROW
    ));
    const _schedColsForTarget = Math.ceil(schedRows / _schedRowsAtTarget);
    // Cap so composite width never exceeds available map width
    const _schedMaxCols = Math.floor(
      (mapBounds.width + _schedTableSpacing) / (_schedSingleColWidth + _schedTableSpacing)
    );
    _schedNumCols    = Math.min(_schedColsForTarget, Math.max(2, _schedMaxCols));
    _schedRowsPerCol = Math.ceil(schedRows / _schedNumCols);
    schedHeight      = _SCHED_TITLE + _SCHED_SPACING + _SCHED_HEADER + _schedRowsPerCol * _SCHED_ROW + _SCHED_PAD;
    schedWidth       = _schedNumCols * _schedSingleColWidth + (_schedNumCols - 1) * _schedTableSpacing;
    const _schedHeightPct = ((schedHeight / _schedAvailableHeight) * 100).toFixed(0);
    logger.info(`[PDFKit] 📊 Schedule of Areas: ${schedRows} rows — ${_schedNumCols} columns × ${_schedRowsPerCol} rows (composite ${schedWidth.toFixed(0)}×${schedHeight.toFixed(0)}pt, ${_schedHeightPct}% of available height)`);
  } else {
    _schedNumCols    = 1;
    _schedRowsPerCol = schedRows;
    schedWidth       = _schedSingleColWidth;
    schedHeight      = _schedSingleColHeight;
  }

  // --- Schedule of Areas: seat it in the whitespace strips beside the figure --
  // A split schedule used to be sized as ONE contiguous composite (numCols ×
  // colWidth) and handed to the placement search. On a centred figure that
  // composite is wider than either side gutter, so the search returned no
  // candidate and the schedule was dropped at top-left, over the figure.
  //
  // Seat it the way a General Plan is drawn instead: one full column down each
  // side strip — as tall as the SI 727 height cap allows — and subdivision only
  // for stands those ideal columns cannot hold. Doing this HERE, before the
  // placement engine runs, is what makes the schedule a primary: its tables go
  // into preOccupied so every other block is placed around them, rather than
  // the schedule having to dodge seven already-placed blocks and failing.
  let _schedStripTables = null;
  let _schedStripComposite = null;
  // Outside Figure Data reserved at the top of the strip the schedule stacks
  // under, so the two share one column instead of the table forcing the schedule
  // into a second corner. Null when no strip can hold both.
  let _schedOfdReservation = null;
  // Called once the fixed blocks (title, North arrow, scale bar) are known, so
  // their rects can be excluded from the whitespace: those are pre-placed, not
  // engine-placed, so nothing will move them out of the schedule's way later.
  const _seatScheduleInStrips = (obstacles = [], _figClear = 14) => {
    if (!(schedRows > 0)) return;
    // Take the figure's extent from the POLYGON, not from mapFeatureBounds'
    // x/y/width/height. Those fields do not mean the same thing in both callers:
    // the PDF fills them with the drawn figure box, but the DXF passes the whole
    // content area there (dxfGenerator.js:2167) and carries the real figure only
    // in pdfPoints. Trusting the rect made the "figure" fill the DXF's sheet, so
    // every strip collapsed, no slot was found, and its schedule fell back to the
    // top-left — over the figure — while the PDF seated correctly. The polygon is
    // the same shape in both frames, so deriving from it keeps them congruent.
    const _figRing = (mapFeatureBounds?.pdfPoints?.length >= 3 && mapFeatureBounds.pdfPoints)
      || (polyPts?.length >= 3 && polyPts)
      || null;
    const _figBox = _figRing
      ? (() => {
          const xs = _figRing.map((p) => p.x), ys = _figRing.map((p) => p.y);
          const x = Math.min(...xs), y = Math.min(...ys);
          return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
        })()
      : mapFeatureBounds?.width > 0
        ? { x: mapFeatureBounds.x, y: mapFeatureBounds.y, w: mapFeatureBounds.width, h: mapFeatureBounds.height }
        : figureBounds?.width > 0
          ? { x: figureBounds.x, y: figureBounds.y, w: figureBounds.width, h: figureBounds.height }
          : null;
    if (_figBox) {
      const _contentArea = {
        x: mapBounds.x + 14, y: mapBounds.y + 14,
        w: mapBounds.width - 28, h: mapBounds.height - 28,
      };
      // Cut the strips against the figure INFLATED by `_figClear`: the room the
      // figure's own ink needs, not just its outline. 14pt is the floor -- the
      // placement engine's edge padding, and enough that a flush strip does not
      // hand back a table that technically bites into the figure. Beacon symbols
      // and their name labels (2459C, 2283T ...) stand out from the outline by
      // more than that, so the caller asks for more whenever the strip has it
      // (see _seatScheduleInStripsClear) and comes down to 14 only when it must.
      const _strips = measureFigureWhitespace({
        figureBBox: {
          x: _figBox.x - _figClear, y: _figBox.y - _figClear,
          w: _figBox.w + 2 * _figClear, h: _figBox.h + 2 * _figClear,
        },
        contentArea: _contentArea,
      });

      // A schedule that fits the sheet height is not "split", yet one that is
      // nearly as tall as the sheet (fcmag3: 143 rows, 1827pt of 2240pt) needs a
      // whole column of clear paper. Beside a wide figure no such column exists,
      // the engine finds no slot, and the fallback drops it top-left over the
      // figure -- while the DXF, planning at a different scale, finds a corner.
      // So when a tall single column fits NO whitespace strip, take the strip
      // path for it too: split it into columns that do. Short schedules are left
      // to the engine as before, and a failed seating restores the single column.
      let _forcedSplit = false;
      // A tall single column that fits a strip is still seated HERE, schedule
      // first, so the Outside Figure Data table (placed before it by the engine)
      // yields to it. Leaving it to the engine meant OFD claimed the corner first,
      // the schedule found "no collision-free slot", and the relaxed fallback put
      // it on the OFD table. It stays ONE table: never split, never tiled.
      let _singleOnly = false;
      const _orig = { schedWidth, schedHeight, _schedNumCols, _schedRowsPerCol };
      if (!_schedNeedsSplit) {
        if (_schedSingleColHeight < _contentArea.h * 0.5) return;
        const _whole = seatScheduleAsComposite({
          strips: [_strips.left, _strips.right, _strips.bottom, _strips.top],
          numCols: 1, totalRows: schedRows,
          colWidth: _schedSingleColWidth, spacing: _schedTableSpacing,
          headerHeight: _SCHED_CHROME, rowHeight: _SCHED_ROW,
          obstacles, bounds: _contentArea,
        });
        if (_whole) {
          _singleOnly = true;                  // fits whole: seat it whole, schedule-first
        } else {
          _schedNeedsSplit = true;
          _forcedSplit = true;
          _schedNumCols    = 2;
          _schedRowsPerCol = Math.ceil(schedRows / _schedNumCols);
          schedHeight = _SCHED_CHROME + _schedRowsPerCol * _SCHED_ROW;
          schedWidth  = _schedNumCols * _schedSingleColWidth + (_schedNumCols - 1) * _schedTableSpacing;
          logger.info(`[PDFKit] 📊 Tall single-column schedule (${_schedSingleColHeight.toFixed(0)}pt) fits no whitespace strip — seating it as columns instead`);
        }
      }
      const _restoreIfForced = () => {
        if (_forcedSplit && !_schedStripTables) {
          _schedNeedsSplit = false;
          ({ schedWidth, schedHeight, _schedNumCols, _schedRowsPerCol } = _orig);
        }
      };
      // Everything from here seats the schedule given a set of obstacles; it runs
      // once with the Outside Figure Data reserved at a strip top and, failing
      // that, once without. A failed attempt leaves _schedStripTables null.
      const _trySeat = (obstacles) => {
      // Side strips first — one tall column down each side is the General Plan
      // look — then the horizontal bands above and below the figure, which a
      // left-aligned wide figure leaves as the only remaining room. (The helper
      // names those two for a y-up frame; the rects are correct either way, only
      // the labels swap in PDF's y-down space, and both are candidates here.)
      // Pre-placed blocks (title, North arrow, scale bar) are fixed before the
      // engine runs, so unlike the engine-placed blocks nothing will move them
      // aside for the schedule. They are passed in as obstacles so each column
      // tiles AROUND them: an 85pt North arrow clipping the top corner of an
      // 1850pt column should push that column down, not delete it.
      // Composite first. A split schedule is ONE table broken into columns, so
      // seat it as one wherever a strip can hold it: columns adjacent, sharing a
      // top. Slot-tiling below is the last resort -- it seats each column in
      // whatever gap fits, which on a real general plan left the two halves of
      // the same table 545pt apart at different heights.
      const _compositeTables = seatScheduleAsComposite({
        strips: [_strips.left, _strips.right, _strips.bottom, _strips.top],
        numCols:      _schedNumCols,
        totalRows:    schedRows,
        colWidth:     _schedSingleColWidth,
        spacing:      _schedTableSpacing,
        headerHeight: _SCHED_CHROME,
        rowHeight:    _SCHED_ROW,
        obstacles,
        bounds: _contentArea,
        // Narrower columns are allowed if that is what makes the composite fit:
        // 240 rows over 2 columns was 187% of the available height here, the same
        // rows over 3 are 94%. Too many columns simply outgrow the strip's width,
        // so the search stops itself. A schedule that is not being split stays one.
        maxCols: _singleOnly ? 1 : 6,
      });
      if (_compositeTables) {
        _schedStripTables = _compositeTables;
        const _cl = Math.min(..._schedStripTables.map((t) => t.x));
        const _cr = Math.max(..._schedStripTables.map((t) => t.x + t.width));
        const _ct = Math.min(..._schedStripTables.map((t) => t.y));
        const _cb = Math.max(..._schedStripTables.map((t) => t.y + t.height));
        schedWidth  = _cr - _cl;
        schedHeight = _cb - _ct;
        _schedStripComposite = { x: _cl, y: _ct, width: schedWidth, height: schedHeight };
        _schedNumCols    = _schedStripTables.length;
        _schedRowsPerCol = Math.max(..._schedStripTables.map((t) => t.rowCount));
        logger.info(
          `[PDFKit] 📊 Schedule seated as one composite: ` +
          _schedStripTables.map((t) => `${t.rowCount}r@(${t.x.toFixed(0)},${t.y.toFixed(0)})`).join(' ')
        );
        return;
      }

      if (_singleOnly) return;                 // one table, one slot: no tiling

      // Bands above/below the figure hold what the side strips cannot. Seat them
      // from the end that meets the side strip carrying the main column, so a
      // remainder table sits beside its siblings rather than at the far end of
      // the band. (Left-to-right is kept when only the left strip is usable.)
      const _sideUsable = (st) => st && st.w >= _schedSingleColWidth;
      const _bandAnchor = _sideUsable(_strips.right) ? 'right' : 'left';
      const _slots = subdivideStripsForCap({
        strips: [_strips.left, _strips.right,
          { ..._strips.bottom, anchor: _bandAnchor }, { ..._strips.top, anchor: _bandAnchor }],
        maxTableHeight: _contentArea.h * SCHEDULE_MAX_HEIGHT_FRACTION,
        tableWidth: _schedSingleColWidth,
        spacing: _schedTableSpacing,
        headerHeight: _SCHED_CHROME,
        rowHeight: _SCHED_ROW,
        obstacles,
        // Never let a band slot spill into the sheet margin.
        bounds: _contentArea,
      });
      const { plan: _slotPlan, residualRows: _slotResidual } = planScheduleSplit({
        totalRows: schedRows,
        availableGaps: _slots,
        tableWidth: _schedSingleColWidth,
        headerHeight: _SCHED_CHROME,
        rowHeight: _SCHED_ROW,
        // A remainder table is a continuation by construction, so it may be
        // shorter than the 3-row minimum a standalone table has to meet.
        minRowsPerTable: 1,
      });
      // planScheduleSplit decides HOW MANY tables are needed by filling each to
      // capacity, which leaves the last one holding whatever remains — often a
      // handful of parcels next to two full columns. Same slots, same total,
      // spread evenly.
      const _levelledPlan = levelScheduleTables({
        plan: _slotPlan,
        slots: _slots,
        headerHeight: _SCHED_CHROME,
        rowHeight: _SCHED_ROW,
      });

      // All-or-nothing: a partial seating would silently drop stands, so fall
      // back to the legacy composite path and let escalation handle it.
      if (_slotResidual === 0 && _levelledPlan.length > 0) {
        _schedStripTables = _levelledPlan.map((entry) => {
          const gap = _slots[entry.gapIndex];
          return {
            x: gap.x,
            y: gap.y,
            width: _schedSingleColWidth,
            height: _SCHED_CHROME + entry.rowCount * _SCHED_ROW,
            rowCount: entry.rowCount,
            parcelsStartIndex: entry.startRow,
            isContinuation: entry.isContinuation,
          };
        });
        const _cl = Math.min(..._schedStripTables.map((t) => t.x));
        const _cr = Math.max(..._schedStripTables.map((t) => t.x + t.width));
        const _ct = Math.min(..._schedStripTables.map((t) => t.y));
        const _cb = Math.max(..._schedStripTables.map((t) => t.y + t.height));
        schedWidth  = _cr - _cl;
        schedHeight = _cb - _ct;
        _schedStripComposite = { x: _cl, y: _ct, width: schedWidth, height: schedHeight };
        _schedNumCols    = _schedStripTables.length;
        _schedRowsPerCol = Math.max(..._schedStripTables.map((t) => t.rowCount));
        logger.info(
          `[PDFKit] 📊 Schedule seated in ${_schedStripTables.length} strip slot(s): ` +
          _schedStripTables.map((t) => `${t.rowCount}r@(${t.x.toFixed(0)},${t.y.toFixed(0)})`).join(' ') +
          ` — cap ${(_contentArea.h * SCHEDULE_MAX_HEIGHT_FRACTION).toFixed(0)}pt, ` +
          `tallest ${Math.max(..._schedStripTables.map((t) => t.height)).toFixed(0)}pt`
        );
      } else {
        logger.warn(
          `[PDFKit] 📊 Strip slotting seated ${schedRows - _slotResidual}/${schedRows} stands ` +
          `(${_slots.length} slot(s)) — keeping the composite path`
        );
      }
      };   // _trySeat

      // Reserve the Outside Figure Data at the top of a strip and stack the
      // schedule beneath it. The table is a fixed-size block with a known
      // footprint, so it should share a column with the schedule rather than
      // push it into a second corner. Strips are tried in the order the schedule
      // prefers; the first that seats EVERY stand with the table in place wins.
      if (ofdRows > 0) {
        const _overlap = (a, b) => a.x < b.x + b.width && a.x + a.width > b.x &&
                                   a.y < b.y + b.height && a.y + a.height > b.y;
        for (const s of [_strips.right, _strips.left, _strips.bottom, _strips.top]) {
          if (!s || s.w < ofdWidth || s.h < ofdHeight) continue;
          const r = { x: s.x, y: s.y, width: ofdWidth, height: ofdHeight };
          if (obstacles.some((o) => o && _overlap(r, o))) continue;
          _trySeat([...obstacles, r]);
          if (_schedStripTables) {
            _schedOfdReservation = r;
            logger.info(`[PDFKit] 📊 Outside Figure Data reserved at (${r.x.toFixed(0)},${r.y.toFixed(0)}); schedule seated clear of it`);
            break;
          }
        }
      }
      if (!_schedStripTables) _trySeat(obstacles);
      _restoreIfForced();
    }
  };

  // --- Beacon Description ---
  // Exact values from drawBeaconDescription:
  //   title renders at boxY (14pt line), tableY = boxY + 14
  //   each group renders at lineHeight=18 (from BLOCKS.BEACON_DESCRIPTION.groupFormat.lineHeight)
  // Beacon groups are classified by type (not by description property).
  const _beaconLineHeight = BLOCKS.BEACON_DESCRIPTION.groupFormat.lineHeight; // 18
  // Same shared grouping drawBeaconDescription uses, so the reserved height
  // matches the rendered block exactly.
  const beaconGroupCount = classifyBeaconGroups(beacons).length;
  const beaconWidth  = 400;
  const beaconHeight = beaconGroupCount > 0
    ? 14 + beaconGroupCount * _beaconLineHeight + 10  // title(14) + groups*lineHeight + padding
    : 0;

  // --- Survey Statement ---
  // statement(14) + sig space(30) + name(14) + title(12) + license(12) + padding(18)
  const ssWidth  = 300;
  const ssHeight = 110;

  // --- Scale Bar ---
  // The slot must be the size of the bar that gets drawn, so BOTH dimensions come
  // from scaleBarMetrics. The width used to come from there while the height came
  // from a hand-set 85pt in the shared config — the same class of drift as the S-G
  // box, and it reserved 30mm of sheet for a bar that draws 8.3mm.
  const _sbMetrics = scaleBarMetrics(scale, (figureBounds || mapBounds).width);
  const scaleBarWidth  = _sbMetrics.scaleBarWidth;
  const scaleBarHeight = _sbMetrics.scaleBarHeight;

  // --- North Arrow --- reserved bbox sourced from shared config (matches the
  // renderer's boxW/boxH exactly; single source of truth).
  const northArrowWidth  = BLOCKS.NORTH_ARROW.blockWidth;
  const northArrowHeight = BLOCKS.NORTH_ARROW.blockHeight;

  // --- SG Signature ---
  // Source from the shared config so the planner reserves EXACTLY what
  // drawSurveyorGeneralSignature (and the DXF renderer) draw. A hardcoded copy
  // here once drifted (80 vs the box's 110), so the taller box overflowed its
  // reserved slot into the bottom margin/footer.
  const sgWidth  = BLOCKS.SURVEYOR_GENERAL_BOX.width;
  const sgHeight = BLOCKS.SURVEYOR_GENERAL_BOX.height;

  // --- Servitude Statement (General Plans only) ---
  // The bordered party-wall statement + two-column mini-table. Dimensions are
  // measured from real content (widthOfString) so a row's text never overflows;
  // the drawer reads them back from `position.columns`. Absent on diagrams /
  // working plans / plans with no party-wall servitudes.
  const SV = BLOCKS.SERVITUDE_STATEMENT ?? ({
    heading: 'Party-wall servitudes data',
    headingFont: { family: 'Helvetica-Bold', size: 8.5 },
    columns: [
      { key: 'stands', label: 'STAND NUMBER', align: 'left' },
      { key: 'boundary', label: 'BOUNDARY', align: 'left' },
    ],
    font: { family: 'Helvetica', size: 8 },
    headerFont: { family: 'Helvetica-Bold', size: 7.5 },
    padTop: 6, padBottom: 6, headingGap: 4, headingLineHeight: 11,
    headerHeight: 15, rowHeight: 14, cellPad: 6, tableInset: 4,
    minWidth: 250, maxWidth: 340,
  });
  const _svPlanType = metadata?.planType;
  const _svRows = (_svPlanType === 'general-developed' || _svPlanType === 'general-undeveloped')
    && Array.isArray(metadata?.servitudeStatement?.rows)
    ? metadata.servitudeStatement.rows.filter((r) => r && (r.stands || r.boundary))
    : [];
  const svHasRows = _svRows.length > 0;
  let svWidth = 0, svHeight = 0, svColumns = null;
  if (svHasRows) {
    doc.font(SV.headingFont.family).fontSize(SV.headingFont.size);
    const svHeadingW = doc.widthOfString(String(SV.heading));
    doc.font(SV.headerFont.family).fontSize(SV.headerFont.size);
    const svHStandW = doc.widthOfString(SV.columns[0].label);
    const svHBoundW = doc.widthOfString(SV.columns[1].label);
    doc.font(SV.font.family).fontSize(SV.font.size);
    let svStandW = 0, svBoundW = 0;
    for (const r of _svRows) {
      const sw = doc.widthOfString(String(r.stands ?? ''));
      const bw = doc.widthOfString(String(r.boundary ?? ''));
      if (sw > svStandW) svStandW = sw;
      if (bw > svBoundW) svBoundW = bw;
    }
    const svColStand = Math.max(svStandW, svHStandW) + 2 * SV.cellPad;
    const svColBound = Math.max(svBoundW, svHBoundW) + 2 * SV.cellPad;
    const svTableW = svColStand + svColBound;
    svWidth = Math.max(SV.minWidth, Math.ceil(svHeadingW) + 2 * SV.tableInset, svTableW + 2 * SV.tableInset);
    if (svWidth > SV.maxWidth) svWidth = Math.min(Math.max(SV.minWidth, svTableW + 2 * SV.tableInset), SV.maxWidth);
    // Grow both columns proportionally so they keep the heading-width box.
    const svScale = (svWidth - 2 * SV.tableInset) / svTableW;
    svColumns = [Math.round(svColStand * svScale), Math.round(svColBound * svScale)];
    svHeight = SV.padTop + SV.headingLineHeight + SV.headingGap + SV.headerHeight
      + _svRows.length * SV.rowHeight + SV.padBottom;
    logger.info(`[PDFKit] 🛠️  Servitude statement: ${_svRows.length} party-wall row(s) → ${svWidth}×${svHeight}pt`);
  }

  logger.info({
    msg: "[PDFKit] 📐 Dynamic block dimensions",
    title:        `${titleWidth.toFixed(0)}×${titleHeight.toFixed(0)}`,
    outsideFig:   `${ofdWidth}×${ofdHeight}`,
    schedule:     `${schedWidth}×${schedHeight}`,
    beacon:       `${beaconWidth}×${beaconHeight}`,
    surveyStmt:   `${ssWidth}×${ssHeight}`,
    scaleBar:     `${scaleBarWidth.toFixed(0)}×${scaleBarHeight}`,
    northArrow:   `${northArrowWidth}×${northArrowHeight}`,
    sgSignature:  `${sgWidth}×${sgHeight}`,
    mapBounds:    `(${mapBounds.x.toFixed(0)},${mapBounds.y.toFixed(0)}) ${mapBounds.width.toFixed(0)}×${mapBounds.height.toFixed(0)}`,
  });

  // =========================================================================
  // STEP 2 — Declare blocks in placement priority order.
  //           mandatory=false means a missing engine placement is not fatal;
  //           the deterministic stacker in STEP 4 handles any unplaced blocks.
  // =========================================================================

  // =========================================================================
  // Title Block: preferred at top-center, but avoid polygon collision.
  // Strategy:
  //   1. Try center position at the top.
  //   2. Sweep left then right along the same Y row.
  //   3. If no horizontal slot clears the polygon, step Y down in 20pt
  //      increments until a clear slot is found (stays within top-half).
  // The result is injected as a pre-occupied rect so all other blocks
  // automatically avoid it.
  // =========================================================================
  const _TITLE_EDGE = 14; // pt from top margin line
  const _TITLE_MARGIN = 10; // minimum margin from map edges
  const _titlePolyPts = mapFeatureBounds?.pdfPoints ?? [];
  // A figure that rises into the title row (it was seated with no title band because it would not otherwise fit the
  // drawing margin at the declared scale) leaves no room ABOVE it, only the paper beside it. The title is then
  // set narrower to fit the wider strip, flush to the margin, rather than overlapping the figure.
  let _titleFlushRight = false;
  let _titleBesideX = null;
  if (_titlePolyPts.length >= 3) {
    const _top = Math.min(..._titlePolyPts.map((p) => p.y));
    if (_top < mapBounds.y + _TITLE_EDGE + titleHeight + 6) {
      const _figR = Math.max(..._titlePolyPts.map((p) => p.x)), _figL = Math.min(..._titlePolyPts.map((p) => p.x));
      const _right = (mapBounds.x + mapBounds.width - _TITLE_MARGIN) - (_figR + 6);
      const _left = (_figL - 6) - (mapBounds.x + _TITLE_MARGIN);
      const _strip = Math.max(_right, _left);
      if (_strip >= 380 && _strip < titleWidth) {
        // Leave the north arrow its own corner (top right, 70 pt wide) beside the title.
        titleWidth = Math.floor(_strip - (_right >= _left ? 100 : 0));
        titleHeight = calculateTitleBlockHeight(doc, metadata, outsideFigureData, mapBounds, logger, parcels, null, titleWidth - 10);
        _titleFlushRight = _right >= _left;
        _titleBesideX = _titleFlushRight ? _figR + 8 : null;
        logger.info(`[PDFKit] 📐 Figure rises into the title row: title block narrowed to ${titleWidth}pt, ${titleHeight.toFixed(0)}pt tall, seated beside the figure`);
      }
    }
  }

  function _findTitleSlot() {
    const centerX = mapBounds.x + (mapBounds.width - titleWidth) / 2;
    // scan Y rows from top downward (stop at mid-map so it stays a title block)
    const maxY = mapBounds.y + mapBounds.height / 2 - titleHeight;
    // A tall schedule wants a whole column of clear paper beside the figure. A
    // title block centred over a figure narrower than itself reaches into that
    // column and costs it the title's height -- enough, on fcmag3, to turn one
    // 143-row column into 123 rows plus a remainder stranded elsewhere. So
    // prefer slots that stay above the figure rather than over a side strip.
    // This only reorders candidates; if none clear the strips, the original
    // centre-first order still applies.
    let _intrudesStrip = () => false;
    if (_titlePolyPts.length >= 3 && _schedSingleColHeight >= (mapBounds.height - 28) * 0.5) {
      const xs = _titlePolyPts.map((p) => p.x);
      const figL = Math.min(...xs) - 14, figR = Math.max(...xs) + 14;
      const rightUsable = (mapBounds.x + mapBounds.width - 14) - figR >= _schedSingleColWidth;
      const leftUsable  = figL - (mapBounds.x + 14) >= _schedSingleColWidth;
      _intrudesStrip = (tx) => (rightUsable && tx + titleWidth > figR) || (leftUsable && tx < figL);
    }
    for (let ty = mapBounds.y + _TITLE_EDGE; ty <= maxY; ty += 20) {
      // build candidate X list: center first, then alternate left/right in 40pt steps
      const candidates = [centerX];
      if (_titleBesideX != null) candidates.unshift(_titleBesideX);
      for (let dx = 40; centerX - dx >= mapBounds.x + _TITLE_MARGIN || centerX + dx + titleWidth <= mapBounds.x + mapBounds.width - _TITLE_MARGIN; dx += 40) {
        if (centerX + dx + titleWidth <= mapBounds.x + mapBounds.width - _TITLE_MARGIN) candidates.push(centerX + dx);
        if (centerX - dx >= mapBounds.x + _TITLE_MARGIN) candidates.push(centerX - dx);
      }
      candidates.sort((a, b) => Number(_intrudesStrip(a)) - Number(_intrudesStrip(b)));   // stable
      for (const tx of candidates) {
        if (tx < mapBounds.x + _TITLE_MARGIN || tx + titleWidth > mapBounds.x + mapBounds.width - _TITLE_MARGIN) continue;
        const rect = { x: tx, y: ty, width: titleWidth, height: titleHeight };
        if (_titlePolyPts.length === 0 || !rectangleOverlapsPolygon(rect, _titlePolyPts, 2)) {
          return { x: tx, y: ty };
        }
      }
    }
    // ultimate fallback: top-center even if it overlaps
    return { x: centerX, y: mapBounds.y + _TITLE_EDGE };
  }

  const _titleSlot = _findTitleSlot();
  const prePlacedTitleBlock = {
    name: "titleBlock",
    x: _titleSlot.x,
    y: _titleSlot.y,
    width: titleWidth,
    height: titleHeight,
  };
  logger.info(`[PDFKit] 📌 Title Block pre-placed at (${_titleSlot.x.toFixed(0)}, ${_titleSlot.y.toFixed(0)}) w=${titleWidth.toFixed(0)} h=${titleHeight.toFixed(0)} poly=${_titlePolyPts.length} bounds=${JSON.stringify(_titlePolyPts.length ? [Math.min(..._titlePolyPts.map(p=>p.x)), Math.min(..._titlePolyPts.map(p=>p.y)), Math.max(..._titlePolyPts.map(p=>p.x)), Math.max(..._titlePolyPts.map(p=>p.y))].map(Math.round) : null)} mb=${JSON.stringify([mapBounds.x, mapBounds.y, mapBounds.width, mapBounds.height].map(Math.round))}`);

  // =========================================================================
  // STEP 2b — Polygon-coverage-aware zone assignment.
  //
  // Strategy:
  //   1. Compute the fraction of each quadrant's area covered by the polygon
  //      BOUNDING BOX (fast, conservative — real polygon is never larger).
  //   2. Rank the four quadrants by coverage ascending (least covered = best).
  //   3. Assign preferred zones to blocks in priority order using that ranking.
  //      Each block gets the NEXT least-covered quadrant so no two primary blocks
  //      compete for the same zone on the first scan pass.
  //   4. If overall polygon coverage > 60% (large polygon), log a warning and
  //      let the engine's full-map fallback handle placement — the zone hints
  //      still help spread blocks initially.
  // =========================================================================

  const _mapCx = mapBounds.x + mapBounds.width  / 2;
  const _mapCy = mapBounds.y + mapBounds.height / 2;

  // Sample each quadrant with a coarse grid using actual polygon vertices (_topoPolyPts).
  // This correctly handles diagonal polygons whose AABB covers the full map.
  const _SAMPLE_STEPS = 6;
  const _pipTest = (px, py, pts) => {
    if (!pts || pts.length < 3) return false;
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i].x, yi = pts[i].y, xj = pts[j].x, yj = pts[j].y;
      if (((yi > py) !== (yj > py)) && (px < (xj - xi) * (py - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  };
  const _sampleCoverage = (qx1, qy1, qx2, qy2) => {
    if (!polyPts || polyPts.length < 3) return 0;
    let inside = 0, total = 0;
    const dx = (qx2 - qx1) / _SAMPLE_STEPS, dy = (qy2 - qy1) / _SAMPLE_STEPS;
    for (let r = 0; r <= _SAMPLE_STEPS; r++) {
      for (let c = 0; c <= _SAMPLE_STEPS; c++) {
        total++;
        if (_pipTest(qx1 + c * dx, qy1 + r * dy, polyPts)) inside++;
      }
    }
    return total > 0 ? inside / total : 0;
  };

  const _quadrants = [
    { zone: 'topLeft',     x1: mapBounds.x,  y1: mapBounds.y,  x2: _mapCx,                        y2: _mapCy },
    { zone: 'topRight',    x1: _mapCx,        y1: mapBounds.y,  x2: mapBounds.x + mapBounds.width, y2: _mapCy },
    { zone: 'bottomLeft',  x1: mapBounds.x,  y1: _mapCy,       x2: _mapCx,                        y2: mapBounds.y + mapBounds.height },
    { zone: 'bottomRight', x1: _mapCx,        y1: _mapCy,       x2: mapBounds.x + mapBounds.width, y2: mapBounds.y + mapBounds.height },
  ].map(q => ({ ...q, coverage: _sampleCoverage(q.x1, q.y1, q.x2, q.y2) }))
   .sort((a, b) => a.coverage - b.coverage); // best (least polygon-covered) first

  const _overallCoverage = _sampleCoverage(mapBounds.x, mapBounds.y, mapBounds.x + mapBounds.width, mapBounds.y + mapBounds.height);

  logger.info({
    msg:             '[PDFKit] Polygon actual coverage by quadrant (point-sample)',
    overallCoverage: `${(_overallCoverage * 100).toFixed(1)}%`,
    quadrants:       _quadrants.map(q => `${q.zone}:${(q.coverage * 100).toFixed(1)}%`).join(' | '),
  });

  if (_overallCoverage > 0.60) {
    logger.warn(`[PDFKit] Polygon covers ${(_overallCoverage * 100).toFixed(1)}% of map — perimeter-biased placement active`);
  }

  // Assign one zone per block from the ranked list (least covered first)
  // Blocks that share a quadrant rank fall back to full-map scan automatically.
  let _zoneIdx = 0;
  const _nextZone = () => _quadrants[(_zoneIdx++) % _quadrants.length].zone;

  // Coordinate chain for all blocks:
  //   pos.y = top of the full rendered block (including any title/header)
  //   All height calculations below match their draw functions exactly.
  //   No separate offset constants needed — heights are self-contained.

  // Log the zone assignments for diagnostics
  // (reset _zoneIdx so we can log — zones are already consumed above; rebuild log separately)
  logger.info(`[PDFKit] 🎯 Zone assignments: OFD→${_quadrants[0]?.zone} Sched→${_quadrants[1]?.zone} Beacon→${_quadrants[2]?.zone} SurveyStmt→${_quadrants[3]?.zone}`);

  const blockDescriptors = [
    // Blocks listed in placement priority order (most important first).
    // preferredZone is dynamically assigned based on polygon coverage per quadrant.
    ...(ofdRows > 0 ? [{
      name: "outsideFigureData",
      width: ofdWidth,
      height: ofdHeight,
      mandatory: true,
      preferredZone: _nextZone(),
    }] : []),
    // Schedule-first: if the strip slotting seats this (decided below, once the
    // pre-placed blocks are known) the descriptor is filtered out at the
    // placeBlocks call and the seated tables go into preOccupied instead.
    ...(schedRows > 0 ? [{
      name: "scheduleOfAreas",
      width: schedWidth,
      height: schedHeight,
      mandatory: true,
      preferredZone: _nextZone(),
    }] : []),
    ...(beaconHeight > 0 ? [{
      name: "beaconDescription",
      width: beaconWidth,
      height: beaconHeight,
      mandatory: false,
      preferredZone: _nextZone(),
    }] : []),
    {
      name: "surveyStatement",
      width: ssWidth,
      height: ssHeight,
      mandatory: true,
      preferredZone: _nextZone(),
    },
    // sgSignature is NOT an engine block: it has a fixed slot in the right
    // margin, centred above the endorsements (see marginStack.js), so the map
    // area keeps the whitespace it used to cost.
    // Party-wall servitude statement — last in priority, and only present on a
    // General Plan that actually has rows. Absent blocks are simply not placed,
    // so diagrams / working plans / servitude-free plans leave every other block
    // exactly where it would sit today.
    ...(svHasRows ? [{
      name: "servitudeStatement",
      width: svWidth,
      height: svHeight,
      mandatory: false,
      preferredZone: _nextZone(),
    }] : []),
  ];

  // =========================================================================
  // STEP 3 — Run the dynamic placement engine.
  // =========================================================================

  // Map furniture: the scale bar and the north arrow are one group, centred
  // under the title band. The arrow used to be pinned top-right, which cost the
  // schedule the top of a whole column (85pt ~ 5 rows) whenever it held that
  // corner; grouped here the corner is free for good. Both slots derive from one
  // rect, so the figure can never separate the pair — they move together.
  const _FURNITURE_GAP = _FURNITURE_INTERNAL_GAP;
  const _furnitureMetrics = mapFurnitureMetrics(scale);
  const _furnitureWidth  = _furnitureMetrics.width;
  const _furnitureHeight = _furnitureMetrics.height;

  /** Scale bar left, arrow right, each centred in the band's height. */
  const _furnitureSlots = (g) => ({
    scaleBar: {
      name: "scaleBar",
      x: g.x,
      y: g.y + (_furnitureHeight - scaleBarHeight) / 2,
      width: scaleBarWidth, height: scaleBarHeight,
    },
    northArrow: {
      name: "northArrow",
      x: g.x + scaleBarWidth + _FURNITURE_GAP,
      y: g.y + (_furnitureHeight - northArrowHeight) / 2,
      width: northArrowWidth, height: northArrowHeight,
    },
  });

  // The pair PREFERS the strip below the title band, side by side, and each is
  // pre-placed at its own slot there unless that slot sits on the figure. They are
  // independent from then on: one that cannot stay is placed by the engine on its
  // own, without dragging the other off a perfectly good slot (and without needing
  // a free rect big enough for both).
  // The two have DIFFERENT homes. The scale bar is centred under the title block
  // (the band reserved for it); the north arrow sits in the top-right corner of
  // the drawing area, well clear of the bar. They used to share a rect, which put
  // the arrow 12pt off the end of the bar's labels so the pair read as one item.
  const _EDGE = EDGE_PADDING;
  // The scale bar stands beside the title block, level with its middle: left of it, else right of it. It is
  // not under it any more, because that cost the figure 30 mm of height (titleBandHeight).
  const _BAR_SIDE_GAP = 24;
  const _barY = _titleSlot.y + Math.max(0, (titleHeight - scaleBarHeight) / 2);
  const _barLeft  = { name: "scaleBar", x: _titleSlot.x - _BAR_SIDE_GAP - scaleBarWidth, y: _barY, width: scaleBarWidth, height: scaleBarHeight };
  const _barRight = { name: "scaleBar", x: _titleSlot.x + titleWidth + _BAR_SIDE_GAP,    y: _barY, width: scaleBarWidth, height: scaleBarHeight };
  const _inMap = (r) => r.x >= mapBounds.x + EDGE_PADDING && r.x + r.width <= mapBounds.x + mapBounds.width - EDGE_PADDING;
  const _preferredSlots = {
    scaleBar: _barLeft,
    northArrow: {
      name: "northArrow",
      x: mapBounds.x + mapBounds.width - _EDGE - northArrowWidth,
      y: mapBounds.y + _EDGE,
      width: northArrowWidth, height: northArrowHeight,
    },
  };
  // 6pt, not 2: the bar and the arrow are drawn with their labels right up to the
  // edge of the slot, and a beacon symbol or vertex letter sits just outside the
  // figure's outline, so a 2pt gap reads as touching.
  const _onFigure = (r) => mapFeatureBounds?.pdfPoints?.length > 0 &&
    rectangleOverlapsPolygon(r, mapFeatureBounds.pdfPoints, 6);
  // True when the rects overlap or sit closer than `gap` -- an arrow butted
  // against a table is as unreadable as one on it.
  const _rectsHit = (a, b, gap = 0) =>
    a.x < b.x + b.width + gap && a.x + a.width + gap > b.x &&
    a.y < b.y + b.height + gap && a.y + a.height + gap > b.y;
  const prePlacedScaleBar = [_barLeft, _barRight].find((r) => _inMap(r) && !_onFigure(r)) ?? null;
  if (prePlacedScaleBar) {
    logger.info(`[PDFKit] 📌 scaleBar pre-placed beside title block (${prePlacedScaleBar.x.toFixed(0)}, ${prePlacedScaleBar.y.toFixed(0)})`);
  } else {
    logger.info(`[PDFKit] 🔄 scaleBar slot below the title overlaps the figure — engine-placed`);
    blockDescriptors.push({ name: "scaleBar", width: scaleBarWidth, height: scaleBarHeight, mandatory: true, preferredZone: _nextZone() });
  }

  // Seat the schedule in the figure's whitespace now that the title and the bar
  // are known, so its slots can steer clear of them. Everything the engine places
  // afterwards is placed AROUND the result. The North arrow is NOT an obstacle
  // here: it yields to the schedule rather than the other way round, because its
  // corner is also the top of a side strip a tall schedule wants.
  // Seat with the most clearance from the figure that still lets the schedule seat:
  // the figure's beacon symbols and name labels reach well past its outline, and a
  // table 14pt from the outline landed on them (maglas2283 sheet 1, with 345pt of
  // free paper beside it). Each step down is only taken if the one above fails.
  const _FIGURE_INK_CLEARANCES = [60, 45, 30, 14];
  for (const _clear of _FIGURE_INK_CLEARANCES) {
    _seatScheduleInStrips([prePlacedTitleBlock, prePlacedScaleBar].filter(Boolean), _clear);
    if (_schedStripTables) {
      if (_clear !== _FIGURE_INK_CLEARANCES[0]) {
        logger.info(`[PDFKit] 📊 Schedule seated ${_clear}pt from the figure (more did not fit)`);
      }
      break;
    }
  }

  // The arrow takes its corner unless that sits on the figure or on what was just
  // seated (schedule tables, the reserved Outside Figure Data table); then it is
  // the engine's to place, on its own.
  const _seated = [...(_schedStripTables ?? []), ...(_schedOfdReservation ? [_schedOfdReservation] : [])];
  const _arrowSlot = _preferredSlots.northArrow;
  let prePlacedNorthArrow =
    (_onFigure(_arrowSlot) || _rectsHit(_arrowSlot, prePlacedTitleBlock, 14) || _seated.some((t) => _rectsHit(_arrowSlot, t, 14))) ? null : _arrowSlot;
  // With the title seated in the top-right corner the arrow's own corner is gone, and the engine finds no slot in
  // a column that crowded (it fell back onto the stands). Scan the paper right of the figure for the nearest clear
  // spot to the title instead, so the arrow stays on free paper.
  if (!prePlacedNorthArrow && _titleFlushRight) {
    const _aw = _arrowSlot.width, _ah = _arrowSlot.height;
    const _figRight = _titlePolyPts.length ? Math.max(..._titlePolyPts.map((p) => p.x)) : mapBounds.x;
    const _usableBottom = mapBounds.y + mapBounds.height - 14;
    const _spots = [];
    for (let x = mapBounds.x + mapBounds.width - 14 - _aw; x >= _figRight + 20; x -= 10) {
      for (let y = mapBounds.y + 14; y + _ah <= _usableBottom; y += 10) {
        _spots.push({ x, y, name: 'northArrow', width: _aw, height: _ah, d: Math.hypot(x - (mapBounds.x + mapBounds.width), y - (prePlacedTitleBlock.y + prePlacedTitleBlock.height)) });
      }
    }
    _spots.sort((p, q) => p.d - q.d);
    const _fit = _spots.find((r) => !_onFigure(r) && !_rectsHit(r, prePlacedTitleBlock, 14) &&
      !(prePlacedScaleBar && _rectsHit(r, prePlacedScaleBar, 14)) && !_seated.some((t) => _rectsHit(r, t, 14)));
    if (_fit) {
      prePlacedNorthArrow = { name: 'northArrow', x: _fit.x, y: _fit.y, width: _aw, height: _ah };
      logger.info(`[PDFKit] 📌 northArrow seated on free paper beside the title (${_fit.x.toFixed(0)}, ${_fit.y.toFixed(0)})`);
    }
  }
  if (prePlacedNorthArrow) {
    logger.info(`[PDFKit] 📌 northArrow pre-placed in the top-right corner (${_arrowSlot.x.toFixed(0)}, ${_arrowSlot.y.toFixed(0)})`);
  } else {
    logger.info(`[PDFKit] 🔄 northArrow corner is taken — engine-placed on its own`);
    blockDescriptors.push({ name: "northArrow", width: northArrowWidth, height: northArrowHeight, mandatory: true, preferredZone: _nextZone() });
  }

  let { placements: _enginePlacements, unplaceable, needsScaleUp } = placeBlocks({
    mapBounds,
    mapFeatureBounds,
    // A seated schedule is not the engine's to place — it is an obstacle below.
    blocks: _schedStripTables
      ? blockDescriptors.filter((b) => b.name !== "scheduleOfAreas" &&
          !(_schedOfdReservation && b.name === "outsideFigureData"))
      : blockDescriptors,
    tickMarkBounds,
    logger,
    rectangleOverlapsPolygon,
    preOccupied: [
      prePlacedTitleBlock, prePlacedNorthArrow, prePlacedScaleBar,
      // Schedule-first ordering: each seated schedule table is an obstacle the
      // engine must place the other blocks around.
      ...(_schedStripTables ?? []).map((t, i) => ({ name: `scheduleOfAreas#${i}`, ...t })),
      ...(_schedOfdReservation ? [{ name: "outsideFigureData", ..._schedOfdReservation }] : []),
    ].filter(Boolean),
    parcelSegments: mapFeatureBounds?.parcelSegments ?? [],
  });

  // TOPOLOGY PRE-CHECK: Before propagating needsScaleUp for the schedule, verify whether
  // the actual whitespace around the polygon (derived from its boundary profile) can
  // accommodate the schedule. The placement engine uses a coarse grid and may underestimate
  // available space; render-time drawScheduleOfAreasMultiTable uses a finer 40 pt polygon
  // buffer and the topology-aware zone search, so it often succeeds where the engine failed.
  if (needsScaleUp && unplaceable.includes('scheduleOfAreas')) {
    const _topoCheckPts = mapFeatureBounds?.pdfPoints ?? [];
    const _topoZones = computeWhitespaceZones(_topoCheckPts, mapBounds, scale?.value, 40, 260);
    const _totalZoneArea = _topoZones.reduce((s, z) => s + z.area, 0);
    const _neededArea    = (schedWidth ?? 260) * (schedHeight ?? 100);
    if (_topoZones.length > 0 && _totalZoneArea >= _neededArea * 1.1) {
      logger.info(
        `[PDFKit] Topology pre-check: ${_topoZones.length} zone(s), ` +
        `${(_totalZoneArea / _neededArea).toFixed(1)}× schedule area — ` +
        `suppressing needsScaleUp, deferring schedule placement to render-time`
      );
      needsScaleUp = false;
      unplaceable  = unplaceable.filter(n => n !== 'scheduleOfAreas');
    } else {
      logger.warn(
        `[PDFKit] Topology pre-check: insufficient whitespace ` +
        `(${_topoZones.length} zones, ${(_totalZoneArea / _neededArea).toFixed(2)}× needed) — ` +
        `needsScaleUp stands`
      );
    }
  }

  // Merge ALL pre-placed blocks into engine placements (single source of truth)
  const placements = {
    titleBlock:  prePlacedTitleBlock,
    ...(prePlacedNorthArrow ? { northArrow: prePlacedNorthArrow } : {}),
    ...(prePlacedScaleBar ? { scaleBar: prePlacedScaleBar } : {}),
    ...(_schedOfdReservation ? { outsideFigureData: _schedOfdReservation } : {}),
    ..._enginePlacements,
  };

  if (needsScaleUp) {
    logger.warn({
      msg: "[PDFKit] ⚠️  Some mandatory blocks could not be placed — map may need a larger scale",
      unplaceable,
    });
  } else {
    logger.info("[PDFKit] ✅ All blocks placed collision-free by dynamic engine");
  }

  // =========================================================================
  // STEP 4 — Resolve final positions for every block.
  //
  // Strategy (in order of preference):
  //   A. Use engine placement if the engine found a valid slot.
  //   B. Use 2D grid scan fallback (_stackScan2D) if the engine had no slot.
  //
  // 2D scan stacker: performs the same grid scan as the engine's _scanRegion —
  // hard-rejects polygon overlaps (with buffer) and block-to-block collisions,
  // scores by separation from placed blocks + edge alignment.
  // A cycling preferred quadrant (BL→BR→TR→TL) spreads successive stacker
  // blocks across different map regions.
  // =========================================================================

  const P = 14; // edge padding (matches EDGE_PADDING in engine)
  const GAP = 8; // gap between blocks (matches BLOCK_GAP in blockPlacementEngine.js)

  // All engine-placed rects (pre-placed + engine placements) that stacker must avoid.
  // Built lazily: includes pre-placed title/northArrow/scaleBar plus any block the
  // engine successfully placed before the stacker runs.
  const _enginePlacedRects = [
    prePlacedTitleBlock,
    prePlacedNorthArrow,
    prePlacedScaleBar,
    ...Object.values(placements),
    // A schedule seated in the side strips is not one of the engine's placements, so
    // it was missing here and the stacker, which seats whatever the engine could not
    // (a tall servitude statement, say), could land a block on top of the schedule.
    ...(_schedStripTables ?? []),
  ].filter(Boolean);

  // All stacker-placed rects so far (for intra-stacker collision avoidance).
  const _stackerPlacedRects = [];

  // Polygon points for stacker overlap checks (same source as the engine).
  const _stackerPolyPts = mapFeatureBounds?.pdfPoints ?? [];
  const _STACKER_POLY_BUFFER = 2; // must match POLY_BUFFER in blockPlacementEngine.js

  // Parcel line segments for segment-clearance check (topology-aware placement).
  const _stackerSegments = mapFeatureBounds?.parcelSegments ?? [];
  const _SEG_BUF = 8; // clearance buffer around each segment

  // Topology scoring helper: minimum distance from rect corners to any parcel segment.
  const _stackerMinSegClearance = (rx, ry, rw, rh) => {
    if (_stackerSegments.length === 0) return 9999;
    const corners = [[rx, ry], [rx+rw, ry], [rx+rw, ry+rh], [rx, ry+rh]];
    let md = 9999;
    for (const s of _stackerSegments) {
      for (const [px, py] of corners) {
        const dx = s.x2-s.x1, dy = s.y2-s.y1, ll = dx*dx+dy*dy;
        const t = ll < 1e-10 ? 0 : Math.max(0, Math.min(1, ((px-s.x1)*dx+(py-s.y1)*dy)/ll));
        const d = Math.hypot(px-(s.x1+t*dx), py-(s.y1+t*dy));
        if (d < md) md = d;
      }
    }
    return md;
  };

  // Inline segment-rect intersection helper (mirrors _rectIntersectsSegments in blockPlacementEngine.js)
  const _stackerSegIntersects = (rect) => {
    if (_stackerSegments.length === 0) return false;
    const rx1 = rect.x - _SEG_BUF, ry1 = rect.y - _SEG_BUF;
    const rx2 = rect.x + rect.width + _SEG_BUF, ry2 = rect.y + rect.height + _SEG_BUF;
    const _cross = (ax, ay, bx, by, cx, cy, dx, dy) => {
      const d1x = bx-ax, d1y = by-ay, d2x = dx-cx, d2y = dy-cy;
      const cr = d1x*d2y - d1y*d2x;
      if (Math.abs(cr) < 1e-10) return false;
      const t = ((cx-ax)*d2y - (cy-ay)*d2x) / cr;
      const u = ((cx-ax)*d1y - (cy-ay)*d1x) / cr;
      return t>=0 && t<=1 && u>=0 && u<=1;
    };
    for (const s of _stackerSegments) {
      if (Math.min(s.x1,s.x2) > rx2 || Math.max(s.x1,s.x2) < rx1) continue;
      if (Math.min(s.y1,s.y2) > ry2 || Math.max(s.y1,s.y2) < ry1) continue;
      if (s.x1>=rx1&&s.x1<=rx2&&s.y1>=ry1&&s.y1<=ry2) return true;
      if (s.x2>=rx1&&s.x2<=rx2&&s.y2>=ry1&&s.y2<=ry2) return true;
      if (_cross(s.x1,s.y1,s.x2,s.y2, rx1,ry1,rx2,ry1)) return true;
      if (_cross(s.x1,s.y1,s.x2,s.y2, rx2,ry1,rx2,ry2)) return true;
      if (_cross(s.x1,s.y1,s.x2,s.y2, rx2,ry2,rx1,ry2)) return true;
      if (_cross(s.x1,s.y1,s.x2,s.y2, rx1,ry2,rx1,ry1)) return true;
    }
    return false;
  };

  // _overlapsAny: true if candidate overlaps any already-committed rect (engine or stacker)
  //               OR overlaps the outside figure polygon (with buffer)
  //               OR any parcel line segment passes within SEG_BUF pts of the rect.
  // This is a hard rejection — same behaviour as the engine's _scanRegion.
  const _overlapsAny = (rect) => {
    // 1. Block-to-block collision
    const allCommitted = [..._enginePlacedRects, ..._stackerPlacedRects];
    if (allCommitted.some(p =>
      !(rect.x + rect.width  + GAP <= p.x ||
        p.x + p.width  + GAP <= rect.x ||
        rect.y + rect.height + GAP <= p.y ||
        p.y + p.height + GAP <= rect.y)
    )) return true;

    // 2. Outside figure polygon overlap (hard reject — prevents blocks on survey figure)
    if (_stackerPolyPts.length > 0 &&
        rectangleOverlapsPolygon(rect, _stackerPolyPts, _STACKER_POLY_BUFFER)) {
      return true;
    }

    return false;
  };

  // Grid step for the 2D scan (matches blockPlacementEngine GRID_STEP)
  const _STACK_GRID = 8;

  // _stackScan2D: full 2D grid scan over the entire map area.
  // Hard-rejects: polygon overlap (with buffer), block collisions.
  // Scores candidates by separation from placed blocks, proximity to map edges,
  // AND distance from parcel line segments (topology-aware bonus).
  // preferredZone constrains the first-pass scan; full map is tried if no slot found.
  const _stackScan2D = (w, h, preferredZone) => {
    const xMin = mapBounds.x + P;
    const xMax = mapBounds.x + mapBounds.width  - w - P;
    const yMin = mapBounds.y + P;
    const yMax = mapBounds.y + mapBounds.height - h - P;
    if (xMax < xMin || yMax < yMin) return null;

    // Zone bounds helper (mirrors _zoneBounds in blockPlacementEngine)
    const mapCx = mapBounds.x + mapBounds.width  / 2;
    const mapCy = mapBounds.y + mapBounds.height / 2;
    const zoneMap = {
      topLeft:     { x1: xMin,  y1: yMin,  x2: Math.min(mapCx - w, xMax), y2: Math.min(mapCy - h, yMax) },
      topRight:    { x1: Math.max(mapCx, xMin), y1: yMin, x2: xMax, y2: Math.min(mapCy - h, yMax) },
      bottomLeft:  { x1: xMin,  y1: Math.max(mapCy, yMin), x2: Math.min(mapCx - w, xMax), y2: yMax },
      bottomRight: { x1: Math.max(mapCx, xMin), y1: Math.max(mapCy, yMin), x2: xMax, y2: yMax },
    };

    const _runScan = (sx1, sy1, sx2, sy2) => {
      if (sx2 < sx1 || sy2 < sy1) return null;
      let best = null, bestScore = -Infinity;
      const allPlaced = [..._enginePlacedRects, ..._stackerPlacedRects];
      const mapCxS = mapBounds.x + mapBounds.width  / 2;
      const mapCyS = mapBounds.y + mapBounds.height / 2;
      for (let y = sy1; y <= sy2; y += _STACK_GRID) {
        for (let x = sx1; x <= sx2; x += _STACK_GRID) {
          const rect = { x, y, width: w, height: h };
          // Hard rejects
          if (_stackerPolyPts.length > 0 &&
              rectangleOverlapsPolygon(rect, _stackerPolyPts, _STACKER_POLY_BUFFER)) continue;
          if (_overlapsAny(rect)) continue;
          // Score: maximise min-distance to all placed blocks
          let minDist = 9999;
          for (const p of allPlaced) {
            const dx = Math.max(0, Math.max(p.x - (x + w), x - (p.x + p.width)));
            const dy = Math.max(0, Math.max(p.y - (y + h), y - (p.y + p.height)));
            const d  = Math.sqrt(dx * dx + dy * dy);
            if (d < minDist) minDist = d;
          }
          // Edge-snap bonus: prefer slots near map boundary edges
          const edgeBonus =
            (Math.abs(x - xMin) < _STACK_GRID * 2 || Math.abs(x + w - (mapBounds.x + mapBounds.width  - P)) < _STACK_GRID * 2 ? 15 : 0) +
            (Math.abs(y - yMin) < _STACK_GRID * 2 || Math.abs(y + h - (mapBounds.y + mapBounds.height - P)) < _STACK_GRID * 2 ? 15 : 0);
          // Map-centre penalty: penalise slots near the map centre (where polygon likely is)
          const cx = x + w / 2, cy = y + h / 2;
          const distFromCentre = Math.sqrt((cx - mapCxS) ** 2 + (cy - mapCyS) ** 2);
          const centrePenalty = Math.max(0, 80 - distFromCentre * 0.15);
          // Topology bonus: prefer slots farthest from all parcel line segments
          const segClearance = _stackerMinSegClearance(x, y, w, h);
          const topoBonus = Math.min(segClearance, 200) * 0.5;
          const score = minDist + edgeBonus - centrePenalty + topoBonus;
          if (score > bestScore) { bestScore = score; best = rect; }
        }
      }
      return best;
    };

    // Pass 1: preferred zone
    if (preferredZone && zoneMap[preferredZone]) {
      const z = zoneMap[preferredZone];
      const result = _runScan(z.x1, z.y1, z.x2, z.y2);
      if (result) {
        logger.info(`[PDFKit] 🎯 [stacker] placed in preferred zone '${preferredZone}'`);
        return result;
      }
      logger.warn(`[PDFKit] ⚠️  [stacker] preferred zone '${preferredZone}' had no clear slot — full map scan`);
    }

    // Pass 2: full map
    return _runScan(xMin, yMin, xMax, yMax);
  };

  // _stackPlace: thin wrapper that calls _stackScan2D with a spread-biasing preferred zone.
  // Cycles through quadrants so successive stacker blocks land in different map regions.
  const _stackQuadrants = ['bottomLeft', 'bottomRight', 'topRight', 'topLeft'];
  let _stackQuadIdx = 0;

  // _stackRelaxedScan: like _stackScan2D full-map pass but polygon overlap is a soft
  // PENALTY instead of a hard reject.  Only block-to-block collisions remain hard.
  // This finds the "least-bad" position when no polygon-clear slot exists.
  // True when an edge of the closed polygon passes through the rectangle's interior (Liang-Barsky clip).
  const _polyEdgeCrossesRect = (rect, pts) => {
    const x0 = rect.x, x1 = rect.x + rect.width, y0 = rect.y, y1 = rect.y + rect.height;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const dx = b.x - a.x, dy = b.y - a.y;
      let t0 = 0, t1 = 1;
      for (const [p, q] of [[-dx, a.x - x0], [dx, x1 - a.x], [-dy, a.y - y0], [dy, y1 - a.y]]) {
        if (p === 0) { if (q < 0) { t0 = 2; break; } continue; }
        const r = q / p;
        if (p < 0) { if (r > t1) { t0 = 2; break; } if (r > t0) t0 = r; }
        else { if (r < t0) { t0 = 2; break; } if (r < t1) t1 = r; }
      }
      if (t0 <= t1 && t1 - t0 > 1e-9) return true;
    }
    return false;
  };
  const _stackRelaxedScan = (w, h) => {
    const xMin = mapBounds.x + P;
    const xMax = mapBounds.x + mapBounds.width  - w - P;
    const yMin = mapBounds.y + P;
    const yMax = mapBounds.y + mapBounds.height - h - P;
    if (xMax < xMin || yMax < yMin) return null;

    let best = null, bestScore = -Infinity;
    const allPlaced = [..._enginePlacedRects, ..._stackerPlacedRects];
    const mapCxR = mapBounds.x + mapBounds.width  / 2;
    const mapCyR = mapBounds.y + mapBounds.height / 2;

    for (let y = yMin; y <= yMax; y += _STACK_GRID) {
      for (let x = xMin; x <= xMax; x += _STACK_GRID) {
        const rect = { x, y, width: w, height: h };
        // Block-to-block collision is still a HARD reject
        const allCommitted = [..._enginePlacedRects, ..._stackerPlacedRects];
        if (allCommitted.some(p =>
          !(rect.x + rect.width  + GAP <= p.x ||
            p.x + p.width  + GAP <= rect.x ||
            rect.y + rect.height + GAP <= p.y ||
            p.y + p.height + GAP <= rect.y)
        )) continue;

        // Polygon overlap: very heavy PENALTY (not hard reject, but strongly discouraged)
        let polyPenalty = 0;
        if (_stackerPolyPts.length > 0 &&
            rectangleOverlapsPolygon(rect, _stackerPolyPts, _STACKER_POLY_BUFFER)) {
          polyPenalty = 2000;
          // A block lying wholly inside the figure's outline is a smaller fault than one straddling it: the outline
          // would run through its text. Prefer the inside.
          if (_polyEdgeCrossesRect(rect, _stackerPolyPts)) polyPenalty += 1500;
        }

        // Score: prefer positions far from other blocks and polygon center
        let minDist = 9999;
        for (const p of allPlaced) {
          const dx = Math.max(0, Math.max(p.x - (x + w), x - (p.x + p.width)));
          const dy = Math.max(0, Math.max(p.y - (y + h), y - (p.y + p.height)));
          const d  = Math.sqrt(dx * dx + dy * dy);
          if (d < minDist) minDist = d;
        }
        // Edge-snap bonus
        const edgeBonus =
          (Math.abs(x - xMin) < _STACK_GRID * 2 || Math.abs(x + w - (mapBounds.x + mapBounds.width  - P)) < _STACK_GRID * 2 ? 20 : 0) +
          (Math.abs(y - yMin) < _STACK_GRID * 2 || Math.abs(y + h - (mapBounds.y + mapBounds.height - P)) < _STACK_GRID * 2 ? 20 : 0);
        // Centre penalty
        const cx = x + w / 2, cy = y + h / 2;
        const distFromCentre = Math.sqrt((cx - mapCxR) ** 2 + (cy - mapCyR) ** 2);
        const centrePenalty = Math.max(0, 80 - distFromCentre * 0.15);

        const score = minDist + edgeBonus - centrePenalty - polyPenalty;
        if (score > bestScore) { bestScore = score; best = rect; }
      }
    }
    return best;
  };

  const _stackPlace = (name, w, h) => {
    const zone = _stackQuadrants[_stackQuadIdx % _stackQuadrants.length];
    const placed = _stackScan2D(w, h, zone);
    if (placed) {
      _stackQuadIdx++;
      _stackerPlacedRects.push(placed);
      logger.info(`[PDFKit] 📦 ${name} stacked (2D scan, zone=${zone}) → (${placed.x.toFixed(0)},${placed.y.toFixed(0)})`);
      return placed;
    }
    // Pass 3: relaxed scan — polygon overlap as soft penalty, not hard reject
    const relaxed = _stackRelaxedScan(w, h);
    if (relaxed) {
      _stackQuadIdx++;
      _stackerPlacedRects.push(relaxed);
      logger.warn(`[PDFKit] 📦 ${name} stacked (RELAXED scan — may overlap polygon) → (${relaxed.x.toFixed(0)},${relaxed.y.toFixed(0)})`);
      return relaxed;
    }
    // Absolute last resort
    logger.warn(`[PDFKit] ⚠️  ${name} — no slot even with relaxed scan; using top-left fallback`);
    return { x: mapBounds.x + P, y: mapBounds.y + P, width: w, height: h };
  };

  // _pos: use engine result if available, otherwise deterministic stacker.
  const _pos = (name, w, h) => {
    const p = placements[name];
    if (p) {
      logger.info(`[PDFKit] ✅ ${name} engine-placed at (${p.x.toFixed(0)},${p.y.toFixed(0)})`);
      return p;
    }
    logger.warn(`[PDFKit] ⚠️  ${name} not engine-placed — using deterministic stacker`);
    return _stackPlace(name, w, h);
  };

  const titleBlockPos = _pos("titleBlock", titleWidth, titleHeight);

  // All block heights are exact rendered heights — no offsets needed.
  const outsideFigurePos = ofdRows > 0
    ? _pos("outsideFigureData", ofdWidth, ofdHeight)
    : { x: mapBounds.x + 14, y: mapBounds.y + 14, width: ofdWidth, height: 0 };

  const schedulePos = _schedStripComposite
    ? { ..._schedStripComposite }
    : schedRows > 0
      ? _pos("scheduleOfAreas", schedWidth, schedHeight)
      : { x: mapBounds.x + 14, y: mapBounds.y + mapBounds.height - 14, width: schedWidth, height: 0 };

  const beaconPos = beaconHeight > 0
    ? _pos("beaconDescription", beaconWidth, beaconHeight)
    : { x: mapBounds.x + 14, y: mapBounds.y + mapBounds.height - 14, width: beaconWidth, height: 0 };

  // Map furniture: one rect was reserved for the pair, pre-placed below the
  // title or found by the engine. Both slots come out of it, so the bar and the
  // arrow stay side by side wherever the group ended up.
  const scaleBarPos   = _pos("scaleBar",   scaleBarWidth,   scaleBarHeight);
  const northArrowPos = _pos("northArrow", northArrowWidth, northArrowHeight);

  const surveyStatementPos = _pos("surveyStatement", ssWidth, ssHeight);

  const sgSignaturePos = marginStackSlots(mapBounds, sgWidth, sgHeight).sgSignature;

  const servitudeStatementPos = svHasRows
    ? { ..._pos("servitudeStatement", svWidth, svHeight), columns: svColumns }
    : null;

  // =========================================================================
  // Build authoritative allPlacedBlocks — includes EVERY block:
  //   • pre-placed fixed blocks (title, northArrow, scaleBar)
  //   • engine-placed blocks (outsideFigureData, scheduleOfAreas, etc.)
  //   • post-engine fixed blocks (surveyStatement, sgSignature)
  //   • conditional blocks (servitudeStatement — party-wall tables only)
  // This is the single source of truth for collision detection and registry.
  // For blocks with offsets (outsideFigureData, beaconDescription), expand
  // the rect to the full rendered bounds so downstream checks are accurate.
  // =========================================================================
  const _expandBlock = (name, pos) => {
    if (!pos) return null;
    const offsets = pos.offsets || { top: 0, left: 0, right: 0, bottom: 0 };
    return {
      name,
      x:      pos.x - offsets.left,
      y:      pos.y - offsets.top,
      width:  pos.width  + offsets.left + offsets.right,
      height: pos.height + offsets.top  + offsets.bottom,
    };
  };

  const allPlacedBlocks = [
    _expandBlock("titleBlock",        titleBlockPos),
    _expandBlock("northArrow",        northArrowPos),
    _expandBlock("scaleBar",          scaleBarPos),
    _expandBlock("outsideFigureData", outsideFigurePos),
    // A schedule seated in both side strips is NOT one rectangle: its composite
    // spans the figure between the columns, so every block placed in between
    // would read as colliding with it. Enter the tables that are actually
    // drawn — which also makes them exact obstacles for the tick-mark pass.
    ...(_schedStripTables
      ? _schedStripTables.map((t) => _expandBlock("scheduleOfAreas", t))
      : [_expandBlock("scheduleOfAreas", schedulePos)]),
    _expandBlock("beaconDescription", beaconPos),
    _expandBlock("surveyStatement",   surveyStatementPos),
    _expandBlock("sgSignature",       sgSignaturePos),
    _expandBlock("servitudeStatement", servitudeStatementPos),
  ].filter(b => b && b.height > 0);

  // Legacy alias used by downstream callers
  const placedBlocks = allPlacedBlocks;

  // =========================================================================
  // STEP 5 — Register ALL placed blocks in the Z-order collision registry
  //           (Layer 6 — text overlays) so tick-mark pass 2 sees them.
  // =========================================================================
  if (zOrderCollisionRegistry) {
    for (const blk of allPlacedBlocks) {
      zOrderCollisionRegistry.register(6, blk, blk.name, "text-overlay");
    }
  }

  // =========================================================================
  // STEP 6 — Final collision validation log
  //           Checks: block↔block AND block↔polygon overlaps
  // =========================================================================
  let collisionCount = 0;

  // 6a. Block-to-block overlap check (all blocks against each other)
  for (let i = 0; i < allPlacedBlocks.length; i++) {
    for (let j = i + 1; j < allPlacedBlocks.length; j++) {
      if (rectanglesOverlap(allPlacedBlocks[i], allPlacedBlocks[j], 0)) {
        collisionCount++;
        logger.error({
          msg: "[PDFKit] ❌ Block↔Block collision",
          block1: allPlacedBlocks[i].name,
          block2: allPlacedBlocks[j].name,
          b1: `(${allPlacedBlocks[i].x.toFixed(0)},${allPlacedBlocks[i].y.toFixed(0)}) ${allPlacedBlocks[i].width.toFixed(0)}×${allPlacedBlocks[i].height.toFixed(0)}`,
          b2: `(${allPlacedBlocks[j].x.toFixed(0)},${allPlacedBlocks[j].y.toFixed(0)}) ${allPlacedBlocks[j].width.toFixed(0)}×${allPlacedBlocks[j].height.toFixed(0)}`,
        });
      }
    }
  }

  // 6b. Block-to-polygon overlap check (2pt buffer — tight check for actual overlap)
  // Mandatory blocks that overlap the polygon trigger paper-size escalation.
  // The servitude statement is not placement-mandatory (a clear stacker slot is fine),
  // but one that ends up ON the figure must buy paper like the rest rather than print there.
  const _mandatoryBlockNames = new Set(["outsideFigureData", "scheduleOfAreas", "scaleBar", "northArrow", "surveyStatement", "servitudeStatement"]);
  let _polyCollisionOnMandatory = false;
  const _collisionPolyPts = _gatePolyPts;
  if (_collisionPolyPts?.length > 0) {
    for (const blk of allPlacedBlocks) {
      if (blk.height === 0) continue;
      if (rectangleOverlapsPolygon(blk, _collisionPolyPts, 2)) {
        collisionCount++;
        const isMandatory = _mandatoryBlockNames.has(blk.name);
        // Multi-table schedules use a fluid white-space search at render time — the stacker
        // position used here is a hint, not the final rendered position. Escalating on it
        // causes 3× redundant generation passes while the fluid table always finds clear slots.
        const isScheduleWithFluidFallback = (blk.name === 'scheduleOfAreas' && _schedNeedsSplit)
          // the party-wall statement splits into tables at render time (planServitudePieces): its stacker slot is a hint too
          || (blk.name === 'servitudeStatement' && (metadata?.servitudeStatement?.rows?.length ?? 0) >= 2);
        if (isMandatory && !isScheduleWithFluidFallback) _polyCollisionOnMandatory = true;
        logger.error({
          msg: `[PDFKit] ❌ Block↔Polygon collision${isMandatory && !isScheduleWithFluidFallback ? ' (MANDATORY — triggers escalation)' : isMandatory ? ' (mandatory but fluid-table will reposition — no escalation)' : ''}`,
          block: blk.name,
          pos: `(${blk.x.toFixed(0)},${blk.y.toFixed(0)}) ${blk.width.toFixed(0)}×${blk.height.toFixed(0)}`,
        });
      }
    }
  }

  // Promote needsScaleUp if any mandatory block still overlaps the polygon
  if (_polyCollisionOnMandatory && !needsScaleUp) {
    needsScaleUp = true;
    logger.warn("[PDFKit] ⚠️  Mandatory block overlaps polygon after stacker — promoting needsScaleUp for paper-size escalation");
  }

  if (collisionCount === 0) {
    logger.info("[PDFKit] ✅ No collisions — all blocks placed clear of each other and the polygon");
  } else {
    logger.warn(`[PDFKit] ⚠️  ${collisionCount} collision(s) remain after dynamic placement`);
  }

  logger.info({
    msg: "[PDFKit] 📍 Final dynamic block positions",
    titleBlock:       `(${titleBlockPos.x.toFixed(0)},${titleBlockPos.y.toFixed(0)})`,
    outsideFigureData:`(${outsideFigurePos.x.toFixed(0)},${outsideFigurePos.y.toFixed(0)})`,
    scheduleOfAreas:  `(${schedulePos.x.toFixed(0)},${schedulePos.y.toFixed(0)})`,
    beaconDescription:`(${beaconPos.x.toFixed(0)},${beaconPos.y.toFixed(0)})`,
    scaleBar:         `(${scaleBarPos.x.toFixed(0)},${scaleBarPos.y.toFixed(0)})`,
    surveyStatement:  `(${surveyStatementPos.x.toFixed(0)},${surveyStatementPos.y.toFixed(0)})`,
    northArrow:       `(${northArrowPos.x.toFixed(0)},${northArrowPos.y.toFixed(0)})`,
    sgSignature:      `(${sgSignaturePos.x.toFixed(0)},${sgSignaturePos.y.toFixed(0)})`,
    servitudeStatement: servitudeStatementPos
      ? `(${servitudeStatementPos.x.toFixed(0)},${servitudeStatementPos.y.toFixed(0)})`
      : null,
  });

  // 3-v8 follow-up: when the schedule splits into multiple sub-tables, the PDF
  // renderer previously ran its own polygon-aware search at draw-time. Both
  // formats now share the search by running it HERE (planner side) and storing
  // the chosen sub-table positions on blockPositions.scheduleOfAreas.placedTables.
  // - PDF renderer: drawScheduleOfAreasMultiTable is called with
  //   precomputedPlacedTables, so it skips its internal search.
  // - DXF emitter: reads placedTables and emits each sub-table at its
  //   (planner-pt → ground-metre converted) position.
  let scheduleOfAreasFinal = schedulePos;
  if (_schedStripTables) {
    // Already seated in the side strips, every stand accounted for — the
    // composite search would only re-derive a worse answer.
    scheduleOfAreasFinal = {
      ..._schedStripComposite,
      placedTables:  _schedStripTables,
      standsPlaced:  schedRows,
      missingStands: 0,
      // Already one column per side strip — a second balancing pass would
      // mirror the remainder onto the column it was split off from.
      scheduleBalanced: true,
    };
  } else if (_schedNeedsSplit && parcels?.features?.length > 0 && schedulePos) {
    const _allForSched = {
      titleBlock:        titleBlockPos,
      outsideFigureData: outsideFigurePos,
      scheduleOfAreas:   schedulePos,
      beaconDescription: beaconPos,
      scaleBar:          scaleBarPos,
      surveyStatement:   surveyStatementPos,
      northArrow:        northArrowPos,
      sgSignature:       sgSignaturePos,
      servitudeStatement: servitudeStatementPos,
    };
    try {
      const _schedSearch = drawScheduleOfAreasMultiTable(
        null, parcels, schedulePos.x, schedulePos.y, mapBounds,
        _schedRowsPerCol, 10, logger, _allForSched, mapFeatureBounds,
        tickMarkBounds, scale?.value ?? 500, scheduleColumnWidthsPt,
        { searchOnly: true },
      );
      if (_schedSearch?.composite && Array.isArray(_schedSearch.placedTables) && _schedSearch.placedTables.length > 0) {
        // Balance HERE, once, so PDF and DXF both consume the same tables. This
        // used to run at draw time in the DXF only, in its own frame, which is
        // why the two formats laid the same schedule out differently. The guards
        // in balanceScheduleTables (content bounds, sibling blocks and tables,
        // the real figure) are what make a mirror safe on a wide pool too.
        let _balancedTables = _schedSearch.placedTables;
        if (_collisionPolyPts?.length >= 3) {
          const _px = _collisionPolyPts.map((p) => p.x);
          const _figCX = (Math.min(..._px) + Math.max(..._px)) / 2;
          const _otherBlocks = [
            titleBlockPos, outsideFigurePos, beaconPos, scaleBarPos,
            surveyStatementPos, northArrowPos, sgSignaturePos, servitudeStatementPos,
            ...(tickMarkBounds || []),
          ].filter((b) => b && b.width > 0 && b.height > 0);
          _balancedTables = balanceScheduleTables(
            _schedSearch.placedTables, _figCX,
            mapBounds.x + 14, mapBounds.x + mapBounds.width - 14,
            _otherBlocks, _collisionPolyPts, { yDown: true },
          );
        }
        const _bx0 = Math.min(..._balancedTables.map((t) => t.x));
        const _by0 = Math.min(..._balancedTables.map((t) => t.y));
        const _bx1 = Math.max(..._balancedTables.map((t) => t.x + t.width));
        const _by1 = Math.max(..._balancedTables.map((t) => t.y + t.height));
        scheduleOfAreasFinal = {
          x:      _bx0,
          y:      _by0,
          width:  _bx1 - _bx0,
          height: _by1 - _by0,
          placedTables: _balancedTables,
          standsPlaced:  _schedSearch.standsPlaced,
          missingStands: _schedSearch.missingStands,
          // The planner has now balanced; the DXF must not mirror a second time.
          scheduleBalanced: true,
        };
        logger.info(`[PDFKit] 📊 Planner-side schedule search: ${_schedSearch.placedTables.length} sub-tables at composite (${_schedSearch.composite.x.toFixed(0)}, ${_schedSearch.composite.y.toFixed(0)}) ${_schedSearch.composite.width.toFixed(0)}×${_schedSearch.composite.height.toFixed(0)} (${_schedSearch.standsPlaced}/${_schedSearch.standsPlaced + _schedSearch.missingStands} stands)`);
      } else {
        logger.warn('[PDFKit] 📊 Planner-side schedule search returned no placedTables — falling back to engine-placed schedulePos');
      }
    } catch (e) {
      logger.warn(`[PDFKit] 📊 Planner-side schedule search threw — keeping engine-placed schedulePos. err=${e?.message}`);
    }
  }

  // Escalate if the fluid multi-table search still leaves the schedule
  // composite overlapping the figure. isScheduleWithFluidFallback (above)
  // blanket-suppressed this on the assumption the fluid search always finds
  // a clear slot — it doesn't: drawScheduleOfAreasMultiTable's fallback
  // tiers (bounds-only / engine-startXY) can accept an overlapping anchor
  // when no polygon-clear slot exists. Mirrors the single-table
  // mandatory-block promotion above (same buffer=2 convention).
  // Note: this checks the search's pre-balance composite, not the final
  // rendered rect — draw-time balanceScheduleTables (below) can still shift
  // the schedule after this decision is made, same as the single-table
  // check above. Pre-existing property of the whole escalation system, not
  // specific to this gate.
  if (_schedNeedsSplit && _collisionPolyPts?.length > 0 && scheduleOfAreasFinal) {
    // Tables seated in BOTH side strips give a composite that spans the figure
    // between them, so the composite always "overlaps" — escalating on it would
    // step the paper up forever on a layout that is in fact clear. Gate on the
    // tables that are actually drawn whenever we have them.
    const _schedRects = Array.isArray(scheduleOfAreasFinal.placedTables) && scheduleOfAreasFinal.placedTables.length > 0
      ? scheduleOfAreasFinal.placedTables.map((t) => ({ x: t.x, y: t.y, width: t.width, height: t.height }))
      : [{
          x: scheduleOfAreasFinal.x,
          y: scheduleOfAreasFinal.y,
          width: scheduleOfAreasFinal.width,
          height: scheduleOfAreasFinal.height,
        }];
    if (_schedRects.some((r) => rectangleOverlapsPolygon(r, _collisionPolyPts, 2)) && !needsScaleUp) {
      needsScaleUp = true;
      logger.warn(
        "[PDFKit] ⚠️  Split schedule composite overlaps polygon after fluid search — promoting needsScaleUp for paper-size escalation"
      );
    }
  }

  // ── ① Schedule balancing is applied at DRAW time by each generator (via the
  // shared balanceScheduleTables helper), NOT here. The planner can't reach the
  // figure polygon on the PDF side (polyPts=[] and mapFeatureBounds.pdfPoints is
  // empty in the planner for dense plans), so the mirror is done where each
  // generator already knows its own figure centre + content edges in its own
  // coordinate frame. See dxfGenerator.js (ground-metres) and the PDF schedule
  // renderer (PDF points).

  return {
    titleBlock:        titleBlockPos,
    outsideFigureData: outsideFigurePos,
    scheduleOfAreas:   scheduleOfAreasFinal,
    beaconDescription: beaconPos,
    scaleBar:          scaleBarPos,
    surveyStatement:   surveyStatementPos,
    northArrow:        northArrowPos,
    sgSignature:       sgSignaturePos,
    servitudeStatement: servitudeStatementPos,
    placedBlocks,
    mapFeatureBounds,
    needsScaleUp,
    // Schedule of Areas split metadata — consumed by drawScheduleOfAreas at render time
    _schedNeedsSplit:  _schedNeedsSplit,
    _schedNumCols:     _schedNumCols,
    _schedRowsPerCol:  _schedRowsPerCol,
  };
}
/**
 * Calculate positions for inset boxes within map boundary with collision detection
 * Insets are treated as regular data blocks and positioned using the same system
 */
export function calculateInsetPositions(
  insetManager,
  mapBounds,
  mapFeatureBounds,
  placedBlocks,
  logger,
  extra = {}
) {
  // extra.obstacles: rects already drawn that the blocks list does not know of
  // (coordinate crosses); extra.collisionDetector: every label placed so far;
  // extra.footerReserve: the band along the bottom that carries the footer text.
  const {
    obstacles = [], collisionDetector: labelCollisions = null, footerReserve = 0,
    segments = [], figureRing = [], unplaced = null,
  } = extra;
  const usableBottom = mapBounds.y + mapBounds.height - footerReserve;
  const _hitsRect = (r, o, pad) =>
    r.x < o.x + o.width + pad && o.x < r.x + r.width + pad &&
    r.y < o.y + o.height + pad && o.y < r.y + r.height + pad;
  // The geometry as it is actually DRAWN (the planner's figure outline predates
  // the final scale, so it can sit somewhere else): no boundary line may cross an
  // inset, and an inset may not sit on the figure itself.
  const _ringPairs = figureRing.map((p) => [p.x, p.y]);
  const _onFigure = (r) =>
    _ringPairs.length >= 3 &&
    [[r.x, r.y], [r.x + r.width, r.y], [r.x, r.y + r.height], [r.x + r.width, r.y + r.height],
      [r.x + r.width / 2, r.y + r.height / 2]].some((pt) => isPointInPolygonSimple(pt, _ringPairs));
  const blockedByExtras = (r) =>
    obstacles.some((o) => o && [o.x, o.y, o.width, o.height].every(Number.isFinite) && _hitsRect(r, o, 3)) ||
    (labelCollisions ? labelCollisions.hasCollision(r.x, r.y, r.width, r.height, 2) : false) ||
    _hitsSegments({ x: r.x - 3, y: r.y - 3, width: r.width + 6, height: r.height + 6 }, segments) ||
    _onFigure(r);
  const insetDimensions = insetManager.getInsetDimensions();

  if (insetDimensions.length === 0) {
    return {};
  }

  logger.info(
    `[PDFKit] 📦 Positioning ${insetDimensions.length} inset boxes within map boundary...`
  );

  const SAFE_MARGIN = 5;
  const POLYGON_BUFFER = 30;
  const BLOCK_MIN_SPACING = 8;
  const insetPositions = {};

  insetDimensions.forEach((inset, index) => {
    const { id, width, height } = inset;

    // Generate candidate positions within map boundary
    // Try corners and edges first, then center positions
    const candidates = [
      // Top-right corner (preferred for insets)
      {
        x: mapBounds.x + mapBounds.width - width - SAFE_MARGIN,
        y: mapBounds.y + SAFE_MARGIN,
        zone: "top-right",
      },
      // Top-left corner
      {
        x: mapBounds.x + SAFE_MARGIN,
        y: mapBounds.y + SAFE_MARGIN,
        zone: "top-left",
      },
      // Bottom-right corner
      {
        x: mapBounds.x + mapBounds.width - width - SAFE_MARGIN,
        y: mapBounds.y + mapBounds.height - height - SAFE_MARGIN,
        zone: "bottom-right",
      },
      // Bottom-left corner
      {
        x: mapBounds.x + SAFE_MARGIN,
        y: mapBounds.y + mapBounds.height - height - SAFE_MARGIN,
        zone: "bottom-left",
      },
      // Right edge, stacked vertically
      {
        x: mapBounds.x + mapBounds.width - width - SAFE_MARGIN,
        y: mapBounds.y + 100,
        zone: "right-mid-1",
      },
      {
        x: mapBounds.x + mapBounds.width - width - SAFE_MARGIN,
        y: mapBounds.y + 200,
        zone: "right-mid-2",
      },
      {
        x: mapBounds.x + mapBounds.width - width - SAFE_MARGIN,
        y: mapBounds.y + 300,
        zone: "right-mid-3",
      },
      // Left edge, stacked vertically
      {
        x: mapBounds.x + SAFE_MARGIN,
        y: mapBounds.y + 100,
        zone: "left-mid-1",
      },
      {
        x: mapBounds.x + SAFE_MARGIN,
        y: mapBounds.y + 200,
        zone: "left-mid-2",
      },
      {
        x: mapBounds.x + SAFE_MARGIN,
        y: mapBounds.y + 300,
        zone: "left-mid-3",
      },
      // Center positions
      {
        x: mapBounds.x + mapBounds.width / 2 - width / 2,
        y: mapBounds.y + SAFE_MARGIN,
        zone: "top-center",
      },
      {
        x: mapBounds.x + mapBounds.width / 2 - width / 2,
        y: mapBounds.y + mapBounds.height - height - SAFE_MARGIN,
        zone: "bottom-center",
      },
    ];

    let positioned = false;

    // A beacon-cluster inset belongs near its cluster: scan the whole sheet for the
    // free rectangle nearest to it that clears the figure, every placed block, the
    // coordinate crosses, the labels and the footer band.
    const win = inset.insetData?.win;
    if (win) {
      const STEP = 10;
      const spots = [];
      for (let x = mapBounds.x + SAFE_MARGIN; x + width <= mapBounds.x + mapBounds.width - SAFE_MARGIN; x += STEP) {
        for (let y = mapBounds.y + SAFE_MARGIN; y + height <= usableBottom - SAFE_MARGIN; y += STEP) {
          spots.push({ x, y, d: Math.hypot(x + width / 2 - win.cx, y + height / 2 - win.cy) });
        }
      }
      spots.sort((a, b) => a.d - b.d);
      for (const sp of spots) {
        const r = { x: sp.x, y: sp.y, width, height };
        if (r.x < win.cx + win.radius && win.cx - win.radius < r.x + r.width &&
            r.y < win.cy + win.radius && win.cy - win.radius < r.y + r.height) continue; // not on its own ring
        if (mapFeatureBounds?.pdfPoints?.length > 0 &&
            rectangleOverlapsPolygon(r, mapFeatureBounds.pdfPoints, 6)) continue;
        if (hasBlockToBlockCollision(r, placedBlocks, BLOCK_MIN_SPACING)) continue;
        if (blockedByExtras(r)) continue;
        insetPositions[id] = { x: r.x, y: r.y, width, height };
        placedBlocks.push({ ...r, name: id });
        logger.info(`[PDFKit] ✅ ${id} placed near its cluster at (x=${r.x.toFixed(1)}, y=${r.y.toFixed(1)}), ${sp.d.toFixed(0)}pt away`);
        positioned = true;
        break;
      }
    }

    for (const candidate of positioned ? [] : candidates) {
      const testRect = {
        x: candidate.x,
        y: candidate.y,
        width: width,
        height: height,
      };

      // Check if within map bounds
      const withinBounds =
        testRect.y >= mapBounds.y &&
        testRect.y + testRect.height <= usableBottom &&
        testRect.x >= mapBounds.x &&
        testRect.x + testRect.width <= mapBounds.x + mapBounds.width;

      if (!withinBounds) {
        continue;
      }

      // Check polygon collision
      let overlapsPolygon = false;
      if (
        mapFeatureBounds &&
        mapFeatureBounds.pdfPoints &&
        mapFeatureBounds.pdfPoints.length > 0
      ) {
        overlapsPolygon = rectangleOverlapsPolygon(
          testRect,
          mapFeatureBounds.pdfPoints,
          POLYGON_BUFFER
        );
      }

      // Check block-to-block collision
      const overlapsBlock = hasBlockToBlockCollision(
        testRect,
        placedBlocks,
        BLOCK_MIN_SPACING
      );

      if (!overlapsPolygon && !overlapsBlock && !blockedByExtras(testRect)) {
        insetPositions[id] = {
          x: testRect.x,
          y: testRect.y,
          width: width,
          height: height,
        };
        placedBlocks.push({ ...testRect, name: id });
        logger.info(
          `[PDFKit] ✅ ${id} placed at ${
            candidate.zone
          } (x=${testRect.x.toFixed(1)}, y=${testRect.y.toFixed(1)})`
        );
        positioned = true;
        break;
      }
    }

    if (!positioned) {
      // Fallback: place at top-right even if it overlaps
      const fallbackPos = {
        x: mapBounds.x + mapBounds.width - width - SAFE_MARGIN,
        y: mapBounds.y + SAFE_MARGIN + index * (height + 10),
      };
      // A title block seated in the top-right corner (beside a figure that rises into the title row) is not
      // something the stack may start on top of: begin below it.
      const _tb = placedBlocks.find((b) => b.name === 'titleBlock');
      if (_tb && fallbackPos.x < _tb.x + _tb.width && _tb.x < fallbackPos.x + width && fallbackPos.y < _tb.y + _tb.height) {
        fallbackPos.y = _tb.y + _tb.height + 10 + index * (height + 10);
      }
      // The stack grows by one inset a step, so with enough insets it ran below the sheet, and each one there made a
      // page of its own. An inset with no room ON the sheet is not drawn, and the caller says so.
      if (fallbackPos.y + height > usableBottom - SAFE_MARGIN) {
        if (Array.isArray(unplaced)) unplaced.push(inset.insetNumber ?? id);
        logger.warn(`[PDFKit] ⚠️  ${id} has no room on the sheet and is not drawn`);
        return;
      }
      insetPositions[id] = {
        x: fallbackPos.x,
        y: fallbackPos.y,
        width: width,
        height: height,
      };
      placedBlocks.push({ ...fallbackPos, width, height, name: id });
      logger.warn(`[PDFKit] ⚠️  ${id} using fallback position (may overlap)`);
    }
  });

  return insetPositions;
}

/**
 * Format area for Schedule of Areas (banker's rounding to whole numbers)
 * Uses shared block definitions for consistency
 */
const formatAreaSquareMetres = BLOCKS.formatAreaValue;

/**
 * Draw Schedule of Areas table (SI 727 full 6-column format)
 * Always uses full format: Stand No., Areas Square Metres, Diagram Number, Deed (Number/Date), Surveyor-General
 * Automatically splits into multiple side-by-side tables when the single-column height
 * would exceed the available map height (margin-to-margin).
 * @param {Array} tickMarkBounds - Tick mark regions to avoid
 * @param {Object} splitParams - Pre-computed split params from block dimension calculation
 *   { needsSplit: boolean, numCols: number, rowsPerCol: number }
 */
function drawScheduleOfAreas(
  doc,
  parcels,
  mapBounds,
  position,
  logger,
  allBlockPositions = {},
  mapFeatureBounds = null,
  tickMarkBounds = [],
  splitParams = null,
  scaleDenominator = 1000,
  scheduleColumnWidthsPt = null,   // 3-v7: caller-provided widths from planner
) {
  if (!parcels || parcels.features.length === 0) return;

  const standCount = parcels.features.length;

  // Use centrally calculated position
  const tableX = position?.x ?? mapBounds.x + 5;
  const tableY = position?.y ?? mapBounds.y + 100;

  // Shared dimension constants — must match drawScheduleOfAreasSingleColumn exactly
  const _SCHED_TITLE   = 15;
  const _SCHED_SPACING = 15;
  const _SCHED_HEADER  = scheduleHeaderBandPt();
  const _SCHED_ROW     = BLOCKS.SCHEDULE_OF_AREAS.singleColumn.rowHeight;
  const _SCHED_PAD     = 10;
  const _SCHED_SPACING_BETWEEN = 10; // gap between side-by-side tables
  // Column widths must match drawScheduleOfAreasSingleColumn exactly: 35+60+40+40+35+50=260
  const _schedSingleColWidth = 35 + 60 + 40 + 40 + 35 + 50;

  // Determine whether to split — use pre-computed params if provided,
  // otherwise re-derive from available height (fallback for direct callers).
  let needsSplit, numCols, rowsPerCol;
  if (splitParams) {
    needsSplit  = splitParams.needsSplit;
    numCols     = splitParams.numCols;
    rowsPerCol  = splitParams.rowsPerCol;
  } else {
    const availH  = mapBounds.height - 28;
    const singleH = _SCHED_TITLE + _SCHED_SPACING + _SCHED_HEADER + standCount * _SCHED_ROW + _SCHED_PAD;
    needsSplit = singleH > availH && standCount > 0;
    if (needsSplit) {
      // Match calculateBlockPositions: link sub-table height to the full
      // drawing height (not 0.95 of it) so rows-per-table is maximised and the
      // number of side-by-side tables — hence composite width — is minimised.
      const targetH      = availH;
      const rowsAtTarget = Math.max(1, Math.floor(
        (targetH - _SCHED_TITLE - _SCHED_SPACING - _SCHED_HEADER - _SCHED_PAD) / _SCHED_ROW
      ));
      const colsForTarget = Math.ceil(standCount / rowsAtTarget);
      const maxCols = Math.floor(
        (mapBounds.width + _SCHED_SPACING_BETWEEN) / (_schedSingleColWidth + _SCHED_SPACING_BETWEEN)
      );
      numCols    = Math.min(colsForTarget, Math.max(2, maxCols));
      rowsPerCol = Math.ceil(standCount / numCols);
    } else {
      rowsPerCol = standCount;
      numCols    = 1;
    }
  }

  if (needsSplit && numCols > 1) {
    logger.info(`[PDFKit] 📊 Schedule of Areas: splitting ${standCount} stands into ${numCols} side-by-side tables (${rowsPerCol} rows each) at (${tableX.toFixed(0)},${tableY.toFixed(0)})`);
    // 3-v8 follow-up: when the planner stored placedTables on the schedule
    // block (single source — same list the DXF emitter will use), thread them
    // through as precomputedPlacedTables so the render path skips the redundant
    // search and emits at the planner-chosen positions verbatim.
    // NOTE: schedule balancing is NOT applied here yet. The PDF's planner
    // `placedTables` are arranged as a WIDE pool (spanning toward the content
    // centre) rather than the DXF's narrow side-strip, so mirroring them across
    // the content centre lands a table mid-page instead of in the opposite
    // strip. Balancing the PDF cleanly first needs the PDF↔DXF `placedTables`
    // reconciled (the divergence comes from PDFKit vs heuristic text widths).
    // The shared `balanceScheduleTables` helper is ready; wire it in once the
    // PDF schedule pools into a narrow strip like the DXF. See the plan.
    const _plannerPlacedTables = allBlockPositions?.scheduleOfAreas?.placedTables;
    // Temporarily remove the oversized pre-estimated scheduleOfAreas bounds from allBlockPositions
    // so that the multi-table placement engine does not treat its own estimated footprint as an
    // obstacle (circular self-collision that prevents any table from being placed).
    const _savedScheduleBounds = allBlockPositions ? allBlockPositions.scheduleOfAreas : undefined;
    if (allBlockPositions) delete allBlockPositions.scheduleOfAreas;
    const _multiTableBounds = drawScheduleOfAreasMultiTable(
      doc, parcels, tableX, tableY, mapBounds, rowsPerCol,
      _SCHED_SPACING_BETWEEN, logger,
      allBlockPositions,   // needed for block↔block collision avoidance
      mapFeatureBounds,    // needed for polygon overlap rejection
      tickMarkBounds,      // needed for tick mark avoidance
      scaleDenominator,
      scheduleColumnWidthsPt,   // 3-v7: caller-provided widths
      {
        precomputedPlacedTables: (Array.isArray(_plannerPlacedTables) && _plannerPlacedTables.length > 0)
          ? _plannerPlacedTables
          : null,
      },
    );
    // Patch blockPositions with the actual composite bounds so that tick mark label
    // collision checks (which run after this call) use the real rendered rect.
    if (allBlockPositions) {
      if (_multiTableBounds) {
        allBlockPositions.scheduleOfAreas = _multiTableBounds;
        logger.info(`[PDFKit] 📊 Patched blockPositions.scheduleOfAreas → actual composite (${_multiTableBounds.x.toFixed(0)},${_multiTableBounds.y.toFixed(0)}) ${_multiTableBounds.width.toFixed(0)}×${_multiTableBounds.height.toFixed(0)}`);
      } else {
        // No tables placed — restore original estimate so collision checks have something
        if (_savedScheduleBounds) allBlockPositions.scheduleOfAreas = _savedScheduleBounds;
        logger.warn(`[PDFKit] ⚠️  drawScheduleOfAreasMultiTable returned null — no tables placed`);
      }
    }
  } else {
    const totalHeight = _SCHED_TITLE + _SCHED_SPACING + _SCHED_HEADER + standCount * _SCHED_ROW + _SCHED_PAD;
    logger.info(`[PDFKit] 📊 Schedule of Areas: drawing ${standCount} stands at (${tableX.toFixed(0)},${tableY.toFixed(0)}), totalHeight=${totalHeight.toFixed(0)}pt`);
    drawScheduleOfAreasSingleColumn(doc, parcels, tableX, tableY, scheduleColumnWidthsPt);
    // Patch blockPositions with actual rendered bounds for single-column path too
    // 3-v7: width derived from caller-provided dynamic widths when available,
    // else falls back to the static 260pt sum.
    const _renderedSchedWidth =
      Array.isArray(scheduleColumnWidthsPt) && scheduleColumnWidthsPt.length === 6
        ? scheduleColumnWidthsPt.reduce((s, w) => s + w, 0)
        : _schedSingleColWidth;
    if (allBlockPositions) {
      allBlockPositions.scheduleOfAreas = { x: tableX, y: tableY, width: _renderedSchedWidth, height: totalHeight };
      logger.info(`[PDFKit] 📊 Patched blockPositions.scheduleOfAreas (single-col) → (${tableX.toFixed(0)},${tableY.toFixed(0)}) ${_renderedSchedWidth.toFixed(0)}×${totalHeight.toFixed(0)}`);
    }
  }
}

/**
 * Sample the polygon boundary at `step`-pt intervals to build directional profiles:
 *   rightAt[y]  = rightmost polygon x at scan-line y
 *   leftAt[y]   = leftmost  polygon x at scan-line y
 *   bottomAt[x] = lowest    polygon y at vertical scan x
 *   topAt[x]    = highest   polygon y at vertical scan x
 * These are used by computeWhitespaceZones() to find whitespace inside the polygon
 * bounding box (e.g. the open corner of an L-shaped parcel).
 */
function computePolygonProfile(pdfPoints, step = 20) {
  const rightAt = {}, leftAt = {}, bottomAt = {}, topAt = {};

  for (let i = 0; i < pdfPoints.length - 1; i++) {
    const p1 = pdfPoints[i], p2 = pdfPoints[i + 1];

    // Horizontal profiles (rightAt / leftAt) — sample at y intervals
    if (Math.abs(p2.y - p1.y) > 0.001) {
      const yMin = Math.min(p1.y, p2.y);
      const yMax = Math.max(p1.y, p2.y);
      for (let y = Math.ceil(yMin / step) * step; y <= yMax; y += step) {
        const t = (y - p1.y) / (p2.y - p1.y);
        const x = p1.x + t * (p2.x - p1.x);
        rightAt[y] = Math.max(rightAt[y] ?? -Infinity, x);
        leftAt[y]  = Math.min(leftAt[y]  ??  Infinity, x);
      }
    }

    // Vertical profiles (bottomAt / topAt) — sample at x intervals
    if (Math.abs(p2.x - p1.x) > 0.001) {
      const xMin = Math.min(p1.x, p2.x);
      const xMax = Math.max(p1.x, p2.x);
      for (let x = Math.ceil(xMin / step) * step; x <= xMax; x += step) {
        const t = (x - p1.x) / (p2.x - p1.x);
        const y = p1.y + t * (p2.y - p1.y);
        bottomAt[x] = Math.max(bottomAt[x] ?? -Infinity, y);
        topAt[x]    = Math.min(topAt[x]    ??  Infinity, y);
      }
    }
  }
  return { rightAt, leftAt, bottomAt, topAt };
}

/**
 * Derive rectangular whitespace zones from the actual polygon boundary profile.
 * For each directional strip (right / left / bottom / top), consecutive scan lines
 * where available width ≥ tableMinWidth are grouped into a conservative rectangle.
 *
 * Topology-aware: an L-shaped polygon exposes its open corner as a valid zone,
 * whereas a simple bounding-box approach would exclude that corner entirely.
 *
 * @param {Array}  pdfPoints      - Polygon vertices {x,y} in PDF coordinate space
 * @param {Object} mapBounds      - {x,y,width,height} of the usable map area
 * @param {number} scaleDenominator - e.g. 500 for 1:500 (used for groundWidthM annotation)
 * @param {number} bufferPt        - Min clear distance between zone edge and polygon
 * @param {number} tableMinWidth   - Minimum zone width to be considered usable (e.g. 260 pt)
 * @param {number} [scanStep=20]   - Scan resolution in PDF points
 * @returns {Array} zones sorted by preferred side (right first) then area descending
 */
function computeWhitespaceZones(
  pdfPoints, mapBounds, scaleDenominator, bufferPt, tableMinWidth, scanStep = 20
) {
  const MM_TO_PT = 1 / 0.352778;
  const mLeft   = mapBounds.x;
  const mRight  = mapBounds.x + mapBounds.width;
  const mTop    = mapBounds.y;
  const mBottom = mapBounds.y + mapBounds.height;

  const toGroundM = pts =>
    scaleDenominator ? (pts / MM_TO_PT / 1000) * scaleDenominator : null;

  if (!pdfPoints || pdfPoints.length < 3) {
    return [{ x: mLeft, y: mTop, width: mapBounds.width, height: mapBounds.height,
              side: 'full', area: mapBounds.width * mapBounds.height, groundWidthM: null }];
  }

  const profile = computePolygonProfile(pdfPoints, scanStep);
  const zones   = [];

  // Align scan starts to multiples of scanStep so they hit the same keys that
  // computePolygonProfile() wrote (which also samples at ceil(coord/step)*step).
  const yStart = Math.ceil(mTop / scanStep) * scanStep;
  const xStart = Math.ceil(mLeft / scanStep) * scanStep;

  // RIGHT strip — scan y top→bottom; available x = rightAt[y]+buf → mRight
  {
    let bandStart = null, bandMinRight = Infinity;
    const flush = (yEnd) => {
      if (bandStart === null) return;
      const x = bandMinRight + bufferPt;
      const w = mRight - x;
      if (w >= tableMinWidth)
        zones.push({ x, y: bandStart, width: w, height: yEnd - bandStart,
                     side: 'right', area: w * (yEnd - bandStart),
                     groundWidthM: toGroundM(w) });
      bandStart = null; bandMinRight = Infinity;
    };
    for (let y = yStart; y <= mBottom; y += scanStep) {
      const rx = profile.rightAt[y];
      if (rx == null || rx + bufferPt >= mRight - tableMinWidth) { flush(y); continue; }
      const avail = mRight - (rx + bufferPt);
      if (avail < tableMinWidth) { flush(y); continue; }
      if (bandStart === null) bandStart = y;
      bandMinRight = Math.min(bandMinRight, rx); // most conservative (rightmost) boundary
    }
    flush(mBottom);
  }

  // LEFT strip — scan y top→bottom; available x = mLeft → leftAt[y]-buf
  {
    let bandStart = null, bandMaxLeft = -Infinity;
    const flush = (yEnd) => {
      if (bandStart === null) return;
      const right = bandMaxLeft - bufferPt;
      const w = right - mLeft;
      if (w >= tableMinWidth)
        zones.push({ x: mLeft, y: bandStart, width: w, height: yEnd - bandStart,
                     side: 'left', area: w * (yEnd - bandStart),
                     groundWidthM: toGroundM(w) });
      bandStart = null; bandMaxLeft = -Infinity;
    };
    for (let y = yStart; y <= mBottom; y += scanStep) {
      const lx = profile.leftAt[y];
      if (lx == null || lx - bufferPt <= mLeft + tableMinWidth) { flush(y); continue; }
      const avail = (lx - bufferPt) - mLeft;
      if (avail < tableMinWidth) { flush(y); continue; }
      if (bandStart === null) bandStart = y;
      bandMaxLeft = Math.max(bandMaxLeft, lx); // most conservative (leftmost) boundary
    }
    flush(mBottom);
  }

  // BOTTOM strip — scan x left→right; available y = bottomAt[x]+buf → mBottom
  {
    let bandStart = null, bandMinBottom = Infinity;
    const flush = (xEnd) => {
      if (bandStart === null) return;
      const y = bandMinBottom + bufferPt;
      const h = mBottom - y;
      if (h >= tableMinWidth / 2 && xEnd - bandStart >= tableMinWidth)
        zones.push({ x: bandStart, y, width: xEnd - bandStart, height: h,
                     side: 'bottom', area: (xEnd - bandStart) * h,
                     groundWidthM: toGroundM(xEnd - bandStart) });
      bandStart = null; bandMinBottom = Infinity;
    };
    for (let x = xStart; x <= mRight; x += scanStep) {
      const by = profile.bottomAt[x];
      if (by == null || by + bufferPt >= mBottom) { flush(x); continue; }
      if (bandStart === null) bandStart = x;
      bandMinBottom = Math.min(bandMinBottom, by);
    }
    flush(mRight);
  }

  // TOP strip — scan x left→right; available y = mTop → topAt[x]-buf
  {
    let bandStart = null, bandMaxTop = -Infinity;
    const flush = (xEnd) => {
      if (bandStart === null) return;
      const bottom = bandMaxTop - bufferPt;
      const h = bottom - mTop;
      if (h >= tableMinWidth / 2 && xEnd - bandStart >= tableMinWidth)
        zones.push({ x: bandStart, y: mTop, width: xEnd - bandStart, height: h,
                     side: 'top', area: (xEnd - bandStart) * h,
                     groundWidthM: toGroundM(xEnd - bandStart) });
      bandStart = null; bandMaxTop = -Infinity;
    };
    for (let x = xStart; x <= mRight; x += scanStep) {
      const ty = profile.topAt[x];
      if (ty == null || ty - bufferPt <= mTop) { flush(x); continue; }
      if (bandStart === null) bandStart = x;
      bandMaxTop = Math.max(bandMaxTop, ty);
    }
    flush(mRight);
  }

  // Sort: right preferred (SI 727 natural block side), then by area descending
  const sideOrder = { right: 0, bottom: 1, left: 2, top: 3 };
  return zones
    .filter(z => z.width > 0 && z.height > 0)
    .sort((a, b) => {
      const d = (sideOrder[a.side] ?? 9) - (sideOrder[b.side] ?? 9);
      return d !== 0 ? d : b.area - a.area;
    });
}

/**
 * Draw Schedule of Areas - Multi-table layout (when single table exceeds available height)
 * Splits parcels into multiple side-by-side tables, each anchored at bottom and growing upwards
 * @param {Array} tickMarkBounds - Tick mark regions to avoid
 */
/**
 * 2026-06-06: PDF text-width measurer for computeScheduleColumnWidths.
 * Switches between Helvetica-Bold (headers) and Helvetica (body) based on
 * the supplied fontSize so doc.widthOfString returns metrics for the
 * correct font. Saves and restores the prior font/size so callers aren't
 * surprised by the side-effect.
 *
 * @param {PDFKit.PDFDocument} doc
 * @param {number} headerFontSize  - schedule header pt (typically 6)
 * @param {number} bodyFontSize    - schedule body pt   (typically 7)
 * @returns {(text:string, fontSize:number) => number}
 */
// 3-v8 follow-up: must match SCHEDULE_COLUMN_PAD_FACTOR in scheduleMeasurer.js
// so PDF (this measurer) and DXF (shared scheduleMeasurer) feed the planner
// identical scheduleColumnWidthsPt — otherwise the schedule's compositeW
// differs between formats and the side-by-side anchor lands at different x.
const _PDF_SCHEDULE_COLUMN_PAD_FACTOR = 1.15;

function buildPdfScheduleMeasurer(doc, headerFontSize, bodyFontSize) {
  return (text, fontSize) => {
    const prevFont = doc._font?.name || 'Helvetica'
    const prevSize = doc._fontSize || 10
    try {
      if (fontSize === headerFontSize) {
        doc.font('Helvetica-Bold').fontSize(fontSize)
      } else {
        doc.font('Helvetica').fontSize(fontSize)
      }
      return doc.widthOfString(String(text)) * _PDF_SCHEDULE_COLUMN_PAD_FACTOR
    } finally {
      doc.font(prevFont).fontSize(prevSize)
    }
  }
}

export function drawScheduleOfAreasMultiTable(
  doc,
  parcels,
  startX,
  startY,
  mapBounds,
  maxRowsPerTable,
  tableSpacingParam = 10,
  logger = console,
  allBlockPositions = {},
  mapFeatureBounds = null,
  tickMarkBounds = [],
  scaleDenominator = 1000,
  scheduleColumnWidthsPt = null,   // 3-v7: caller-provided widths from planner
  // 3-v8 follow-up: dual-mode support so the planner and the DXF generator can
  // share PDF's smart layout search ("one source").
  //   searchOnly=true  → run the search + per-table picking, return the chosen
  //                      placedTables without touching `doc`. doc may be null.
  //   precomputedPlacedTables → skip the search entirely and render at the
  //                      caller-supplied positions. Used by PDF render-time when
  //                      the planner has already chosen positions in searchOnly
  //                      mode.
  { searchOnly = false, precomputedPlacedTables = null } = {},
) {
  // Filter out Outside Figure parcels
  const surveyedParcels = parcels.features.filter((parcel) => {
    const stand = (parcel.properties.stand || "").toLowerCase();
    const designation = (parcel.properties.designation || "").toLowerCase();
    return (
      !stand.includes("outside figure") &&
      !designation.includes("outside figure")
    );
  });

  const standCount = surveyedParcels.length;

  // 3-v7: caller-provided widths take precedence over internal computation.
  // The planner (_generateGeoPDFInner) now computes widths once via
  // computeScheduleColumnWidths and threads them through. When absent
  // (omitted by caller), fall back to the static defaults — same values
  // the previous in-function try/catch used on font-measurer failure.
  const dynColWidths = Array.isArray(scheduleColumnWidthsPt) && scheduleColumnWidthsPt.length === 6
    ? scheduleColumnWidthsPt
    : [35, 60, 40, 40, 35, 50];
  const colStand      = dynColWidths[0];
  const colArea       = dynColWidths[1];
  const colDiagram    = dynColWidths[2];
  const colDeedNumber = dynColWidths[3];
  const colDeedDate   = dynColWidths[4];
  const colSurveyor   = dynColWidths[5];
  const tableWidth    = dynColWidths.reduce((s, w) => s + w, 0);
  const rowHeight = BLOCKS.SCHEDULE_OF_AREAS.singleColumn.rowHeight;
  // The drawn band must match the reserve, and both follow the header font:
  // a fixed 25 left METRES struck through by its own bottom rule at 3mm.
  const headerHeight = scheduleHeaderBandPt();
  const titleSpacing = 15;
  const tableSpacing = tableSpacingParam; // Space between tables horizontally
  const rowSpacing = 20; // Space between table rows vertically

  // Calculate table height
  let tableHeight =
    titleSpacing + headerHeight + maxRowsPerTable * rowHeight + 10;

  // Calculate how many tables needed
  let numTables = Math.ceil(standCount / maxRowsPerTable);
  let _maxRowsPerTable = maxRowsPerTable; // mutable local — may be increased during consolidation

  // Calculate map boundary constraints (match EDGE_PADDING = 14pt from placement engine)
  const mapLeftEdge = mapBounds.x + 14;
  const mapRightEdge = mapBounds.x + mapBounds.width - 14;
  const mapTopEdge = mapBounds.y + 14;
  const mapBottomEdge = mapBounds.y + mapBounds.height - 14;

  // Collect all OTHER block positions for collision avoidance
  // This prevents Schedule of Areas tables from overlapping with other blocks
  const otherBlocks = [];
  const blockSpacing = 10; // Minimum spacing between blocks

  if (allBlockPositions.titleBlock) {
    otherBlocks.push({ ...allBlockPositions.titleBlock, name: "titleBlock" });
  }
  if (allBlockPositions.outsideFigureData) {
    otherBlocks.push({
      ...allBlockPositions.outsideFigureData,
      name: "outsideFigureData",
    });
  }
  if (allBlockPositions.beaconDescription) {
    otherBlocks.push({
      ...allBlockPositions.beaconDescription,
      name: "beaconDescription",
    });
  }
  if (allBlockPositions.scaleBar) {
    otherBlocks.push({ ...allBlockPositions.scaleBar, name: "scaleBar" });
  }
  if (allBlockPositions.surveyStatement) {
    otherBlocks.push({
      ...allBlockPositions.surveyStatement,
      name: "surveyStatement",
    });
  }
  if (allBlockPositions.northArrow) {
    otherBlocks.push({ ...allBlockPositions.northArrow, name: "northArrow" });
  }
  if (allBlockPositions.sgSignature) {
    otherBlocks.push({ ...allBlockPositions.sgSignature, name: "sgSignature" });
  }

  logger.info(
    `[PDFKit] 📊 Schedule of Areas collision avoidance: tracking ${otherBlocks.length} other blocks`
  );

  // TOPOLOGICALLY-AWARE WHITE SPACE DETECTION
  // Test map corners to find which are OUTSIDE the polygon AND don't overlap other blocks
  const candidateZones = [];
  const polygonPoints = mapFeatureBounds?.pdfPoints || [];

  // Helper: Check if a point is inside the polygon
  const isInsidePolygon = (px, py) => {
    if (polygonPoints.length === 0) return false;
    return isPointInPolygon(
      [py, px],
      polygonPoints.map((p) => [p.y, p.x])
    );
  };

  // Helper: Check if a rectangle overlaps with any other block
  const overlapsOtherBlocks = (testX, testY, testW, testH) => {
    const spacing = 15; // 15pt spacing between blocks
    for (const block of otherBlocks) {
      if (!block.x || !block.y || !block.width || !block.height) continue;
      const overlap = !(
        testX + testW + spacing < block.x ||
        testX > block.x + block.width + spacing ||
        testY + testH + spacing < block.y ||
        testY > block.y + block.height + spacing
      );
      if (overlap) return block.name;
    }
    return null;
  };

  // Helper: Check if position overlaps with any tick mark
  const overlapsTickMarkLocal = (testX, testY, testW, testH) => {
    if (!tickMarkBounds || tickMarkBounds.length === 0) return null;
    const buffer = 10;
    for (const tick of tickMarkBounds) {
      const overlap = !(
        testX + testW + buffer < tick.x ||
        testX > tick.x + tick.width + buffer ||
        testY + testH + buffer < tick.y ||
        testY > tick.y + tick.height + buffer
      );
      if (overlap) return tick.name;
    }
    return null;
  };

  // Helper: Check if position is valid (outside polygon AND not overlapping blocks AND not overlapping tick marks)
  const isValidPosition = (x, y, w, h) => {
    // Check polygon overlap
    if (polygonPoints.length > 0) {
      const testRect = { x, y, width: w, height: h };
      if (rectangleOverlapsPolygon(testRect, polygonPoints, 40)) {
        return { valid: false, reason: "polygon" };
      }
    }
    // Check block overlap
    const blockOverlap = overlapsOtherBlocks(x, y, w, h);
    if (blockOverlap) {
      return { valid: false, reason: blockOverlap };
    }
    // Check tick mark overlap
    const tickOverlap = overlapsTickMarkLocal(x, y, w, h);
    if (tickOverlap) {
      return { valid: false, reason: `tick-${tickOverlap}` };
    }
    return { valid: true };
  };

  // Log other blocks and tick marks for debugging
  logger.info(
    `[PDFKit] 📊 Other blocks to avoid: ${otherBlocks
      .map((b) => `${b.name}(${b.x?.toFixed(0)},${b.y?.toFixed(0)})`)
      .join(", ")}`
  );
  logger.info(
    `[PDFKit] 📐 Tick marks to avoid: ${
      tickMarkBounds.length > 0
        ? tickMarkBounds
            .map((t) => `${t.name}(${t.x?.toFixed(0)},${t.y?.toFixed(0)})`)
            .join(", ")
        : "none"
    }`
  );

  // Add tick marks to otherBlocks for unified collision detection
  tickMarkBounds.forEach((tick) => {
    otherBlocks.push({ ...tick });
  });

  // PRIORITY 1 (TOPOLOGY): Derive candidate positions from actual polygon boundary profile.
  // This finds whitespace inside the polygon's bounding box (e.g. open corners of L-shaped
  // parcels) that a simple bounding-box strip approach would miss entirely.
  const gridStep = 20;
  const polygonBuffer = 40; // matches isValidPosition polygon buffer
  const topoZones = computeWhitespaceZones(
    polygonPoints, mapBounds, scaleDenominator, polygonBuffer, tableWidth, gridStep
  );

  if (topoZones.length > 0) {
    logger.info(
      `[PDFKit] Topology zones: ${topoZones.map(z =>
        `${z.side}(${z.width.toFixed(0)}×${z.height.toFixed(0)}pt` +
        (z.groundWidthM != null ? `, ~${z.groundWidthM.toFixed(0)}m` : '') + ')'
      ).join(', ')}`
    );
    for (const zone of topoZones) {
      // Allow the table's TOP to be anywhere within the zone; the table's bottom may
      // extend below the zone's banded y range (e.g. where leftAt drops near a polygon
      // vertex). isValidPosition() validates the full rectangle against the actual
      // polygon, so candidates whose bottoms overlap the polygon are filtered there.
      // This is critical: when the band height < tableHeight (common for large polygons
      // with a vertex near the bottom), the old `zone.height - tableHeight` constraint
      // produced zero candidates even when valid positions existed.
      const yEnd = Math.min(
        zone.y + zone.height,
        mapBottomEdge - tableHeight
      );
      for (let x = zone.x; x <= zone.x + zone.width - tableWidth; x += gridStep) {
        for (let y = zone.y; y <= yEnd; y += gridStep) {
          if (!isValidPosition(x, y, tableWidth, tableHeight).valid) continue;
          const dup = candidateZones.some(
            c => Math.abs(c.x - x) < gridStep && Math.abs(c.y - y) < gridStep
          );
          if (!dup) candidateZones.push({ x, y, zone: `${zone.side}-topo` });
        }
      }
    }
    logger.info(`[PDFKit] Topology scan added ${candidateZones.length} candidate positions`);
  }

  // PRIORITY 2 (FALLBACK): Full grid scan when topology scan finds nothing.
  // Retained for irregular polygons or edge cases where profile scan misses zones.
  if (candidateZones.length === 0) {
    logger.info(`[PDFKit] Topology scan found no candidates — falling back to full grid scan`);
    for (
      let x = mapRightEdge - tableWidth - 14;
      x >= mapLeftEdge + 14;
      x -= gridStep
    ) {
      for (
        let y = mapTopEdge + 14;
        y + tableHeight <= mapBottomEdge - 14;
        y += gridStep
      ) {
        const result = isValidPosition(x, y, tableWidth, tableHeight);
        if (result.valid) {
          const exists = candidateZones.some(
            (c) => Math.abs(c.x - x) < gridStep && Math.abs(c.y - y) < gridStep
          );
          if (!exists) {
            candidateZones.push({ x, y, zone: "grid-right-to-left" });
          }
        }
      }
    }
    for (
      let x = mapLeftEdge + 14;
      x + tableWidth <= mapRightEdge - 14;
      x += gridStep
    ) {
      for (
        let y = mapTopEdge + 14;
        y + tableHeight <= mapBottomEdge - 14;
        y += gridStep
      ) {
        const result = isValidPosition(x, y, tableWidth, tableHeight);
        if (result.valid) {
          const exists = candidateZones.some(
            (c) => Math.abs(c.x - x) < gridStep && Math.abs(c.y - y) < gridStep
          );
          if (!exists) {
            candidateZones.push({ x, y, zone: "grid-left-to-right" });
          }
        }
      }
    }
  }

  // PRIORITY 3: Original validated position — only if it passes all checks
  if (
    startX + tableWidth <= mapRightEdge &&
    startY + tableHeight <= mapBottomEdge &&
    isValidPosition(startX, startY, tableWidth, tableHeight).valid
  ) {
    candidateZones.push({ x: startX, y: startY, zone: "validated-original" });
  }

  // FLUID APPROACH: If not enough candidates found, try with SMALLER table heights
  // This allows tables to fit in smaller white space pockets
  if (candidateZones.length < numTables) {
    const smallerHeights = [
      tableHeight * 0.75, // 75% height
      tableHeight * 0.5, // 50% height
      tableHeight * 0.33, // 33% height
    ];

    for (const smallHeight of smallerHeights) {
      // Scan for positions that fit smaller tables - use isValidPosition
      for (
        let x = mapRightEdge - tableWidth - 14;
        x >= mapLeftEdge + 14;
        x -= gridStep
      ) {
        for (
          let y = mapTopEdge + 14;
          y + smallHeight <= mapBottomEdge - 14;
          y += gridStep
        ) {
          const result = isValidPosition(x, y, tableWidth, smallHeight);
          if (result.valid) {
            const exists = candidateZones.some(
              (c) =>
                Math.abs(c.x - x) < gridStep && Math.abs(c.y - y) < gridStep
            );
            if (!exists) {
              candidateZones.push({
                x,
                y,
                zone: "fluid-smaller",
                adaptedHeight: smallHeight,
              });
            }
          }
        }
      }
    }
    logger.info(
      `[PDFKit] 📊 Fluid scan added positions for smaller table heights`
    );
  }

  logger.info(
    `[PDFKit] 📊 Topological scan found ${candidateZones.length} candidate positions for Schedule of Areas`
  );
  logger.info(
    `[PDFKit] 📊 Splitting ${standCount} stands into ${numTables} tables (${_maxRowsPerTable} rows each)`
  );

  // Track placed tables to avoid overlaps
  const placedTables = [];

  // Helper to check if a position overlaps with placed tables, other blocks, OR the outside figure polygon
  const overlapsPlacedTable = (testX, testY, testWidth, testHeight) => {
    const testRect = {
      x: testX,
      y: testY,
      width: testWidth,
      height: testHeight,
    };

    // Check MAP BOUNDS - table must stay within map area
    if (
      testX < mapLeftEdge ||
      testX + testWidth > mapRightEdge ||
      testY < mapTopEdge ||
      testY + testHeight > mapBottomEdge
    ) {
      return true; // Silent rejection for bounds
    }

    // STRICT POLYGON CHECK with rectangle-polygon overlap detection
    if (polygonPoints.length > 0) {
      const polygonBuffer = 40; // 40pt buffer — matches isValidPosition and engine POLY_BUFFER
      if (rectangleOverlapsPolygon(testRect, polygonPoints, polygonBuffer)) {
        return true; // Reject any overlap with polygon
      }
    }

    // Check against placed Schedule of Areas tables
    for (const placed of placedTables) {
      const overlap = !(
        testX + testWidth + blockSpacing < placed.x ||
        testX > placed.x + placed.width + blockSpacing ||
        testY + testHeight + blockSpacing < placed.y ||
        testY > placed.y + placed.height + blockSpacing
      );
      if (overlap) return true;
    }

    // Check against OTHER blocks (Outside Figure Data, Beacon Description, etc.)
    for (const block of otherBlocks) {
      if (!block.x || !block.y || !block.width || !block.height) continue;
      const overlap = !(
        testX + testWidth + blockSpacing < block.x ||
        testX > block.x + block.width + blockSpacing ||
        testY + testHeight + blockSpacing < block.y ||
        testY > block.y + block.height + blockSpacing
      );
      if (overlap) {
        logger.info(
          `[PDFKit] ⚠️  Schedule table at (${testX.toFixed(0)}, ${testY.toFixed(
            0
          )}) overlaps ${block.name}`
        );
        return true;
      }
    }

    return false;
  };

  // PRE-FLIGHT: simulate placement to find how many non-overlapping tables actually fit.
  // The grid scan finds hundreds of candidate positions but only N distinct strips exist —
  // when a large polygon (e.g. developed plan at 1:500) fills most of the map, N may be
  // smaller than numTables. Pre-flight detects this and consolidates into fewer taller tables
  // that pack more rows per table, so all stands are placed.
  {
    let _dryIdx = 0, _feasible = 0;
    const _feasiblePos = [];

    for (let _t = 0; _t < numTables; _t++) {
      let _hit = false;
      while (_dryIdx < candidateZones.length) {
        const c = candidateZones[_dryIdx++];
        if (c.adaptedHeight) continue; // fluid-smaller positions use reduced heights — skip in pre-flight
        if (!overlapsPlacedTable(c.x, c.y, tableWidth, tableHeight)) {
          placedTables.push({ x: c.x, y: c.y, width: tableWidth, height: tableHeight });
          _feasiblePos.push({ x: c.x, y: c.y });
          _hit = true;
          break;
        }
      }
      if (!_hit) break;
      _feasible++;
    }

    // Reset the dry-run additions (placedTables was empty before this block)
    placedTables.length = 0;

    if (_feasible > 0 && _feasible < numTables) {
      // Re-validate positions for the consolidated (taller) table height.
      //
      // PASS 1: scan existing candidateZones for positions where the full consolidated
      //   height clears the polygon (40pt buffer) and map bounds.
      //   Checking all candidates (not just _feasiblePos) is critical: _feasiblePos
      //   was found at the original height and its y-offset may put the taller table
      //   bottom inside the polygon (rotated boundary extends into strips at lower y).
      //
      // PASS 2: fresh bounds-only grid scan — candidateZones was built for the original
      //   tableHeight, so it contains NO candidates where y + _h ≤ mapBottomEdge when
      //   _h > tableHeight (all grid positions at those small y-values were rejected by
      //   isValidPosition because the original table overlapped the polygon there).
      //   A fresh scan generates positions purely by bounds, ignoring polygon — the
      //   schedule is a mandatory SI 727 element and must show all stands even at the
      //   cost of the table overlapping polygon boundary lines in the margin strips.
      const _rows = Math.ceil(standCount / _feasible);
      const _h    = titleSpacing + headerHeight + _rows * rowHeight + 10;

      // --- Pass 1: scan existing candidateZones, polygon-aware, with adaptive heights ---
      // Positions where availH >= _h get a full-height slot.
      // Positions where availH < _h but >= minH get an adaptive slot — the main drawing
      // loop derives their row count from adaptedHeight, and greedy allocation distributes
      // all stands across variable-height tables without overlapping the north arrow strip.
      //
      // Polygon check uses tableHeight (the already-verified height from isValidPosition),
      // NOT the extended adaptive height. Extending beyond tableHeight may overlap the polygon
      // boundary in marginal areas — that is acceptable for a mandatory schedule element.
      const _findInCandidates = () => {
        const _found = [];
        const _minH = titleSpacing + headerHeight + rowHeight + 10; // at least 1 data row
        for (const cand of candidateZones) {
          if (cand.adaptedHeight) continue;
          if (cand.x < mapLeftEdge || cand.x + tableWidth > mapRightEdge) continue;
          if (cand.y < mapTopEdge  || cand.y >= mapBottomEdge) continue;
          // Cap available height at the nearest block boundary below this position
          // so consolidated heights never extend into annotation blocks.
          let _availH = mapBottomEdge - cand.y;
          for (const bl of otherBlocks) {
            if (!bl.x || !bl.y || !bl.width || !bl.height) continue;
            const _horizOverlap = cand.x + tableWidth + 15 >= bl.x && cand.x <= bl.x + bl.width + 15;
            if (_horizOverlap && bl.y > cand.y + _minH) {
              _availH = Math.min(_availH, bl.y - cand.y - 15);
            }
          }
          if (_availH < _minH) continue;
          let _self = false;
          for (const ok of _found) {
            const _okEff = Math.min(ok.availH, _h);
            const _myEff = Math.min(_availH, _h);
            if (!(cand.x + tableWidth + 10 < ok.x || cand.x > ok.x + tableWidth + 10 ||
                  cand.y + _myEff + 10 < ok.y      || cand.y > ok.y + _okEff + 10)) {
              _self = true; break;
            }
          }
          if (!_self) {
            _found.push({ x: cand.x, y: cand.y, availH: _availH, isFull: _availH >= _h });
            if (_found.length >= numTables) break;
          }
        }
        return _found;
      };

      // --- Pass 2: fresh grid scan, bottom-to-top y, skip polygon but honour critical blocks ---
      // Scans from the BOTTOM of the valid y-range upward so tables land below the header
      // zone (title, north arrow, scale bar) rather than at the top where blocks cluster.
      // Checks high-priority text blocks (survey statement, north arrow, title, etc.) to
      // avoid obscuring them; non-critical blocks (beaconDescription, outsideFigureData)
      // are skipped since polygon-area overlaps are visually tolerable for mandatory tables.
      const CRITICAL_BLOCK_NAMES = new Set([
        'titleBlock', 'northArrow', 'scaleBar', 'sgSignature', 'surveyStatement',
      ]);
      const criticalBlocks = otherBlocks.filter(b => CRITICAL_BLOCK_NAMES.has(b.name));
      const overlapsCritical = (bx, by, bw, bh) => {
        const sp = 15;
        for (const bl of criticalBlocks) {
          if (!bl.x || !bl.y || !bl.width || !bl.height) continue;
          const overlap = !(
            bx + bw + sp < bl.x || bx > bl.x + bl.width  + sp ||
            by + bh + sp < bl.y || by > bl.y + bl.height + sp
          );
          if (overlap) return bl.name;
        }
        return null;
      };

      const _findFreshSkipPolygon = () => {
        const _found = [];
        const step = 20;
        scanDone:
        for (let bx = mapRightEdge - tableWidth - 14; bx >= mapLeftEdge + 14; bx -= step) {
          // Scan y bottom-to-top so we prefer positions furthest from the header blocks
          for (let by = mapBottomEdge - 14 - _h; by >= mapTopEdge + 14; by -= step) {
            if (overlapsCritical(bx, by, tableWidth, _h)) continue;
            let _self = false;
            for (const ok of _found) {
              if (!(bx + tableWidth + 10 < ok.x || bx > ok.x + tableWidth + 10 ||
                    by + _h + 10 < ok.y          || by > ok.y + _h + 10)) {
                _self = true; break;
              }
            }
            if (!_self) {
              _found.push({ x: bx, y: by, boundsOnly: true });
              if (_found.length >= _feasible) break scanDone;
            }
          }
        }
        return _found;
      };

      // --- Pass 3: pure bounds-only, bottom-to-top (absolute last resort) ---
      const _findFreshBoundsOnly = () => {
        const _found = [];
        const step = 20;
        scanDone:
        for (let bx = mapRightEdge - tableWidth - 14; bx >= mapLeftEdge + 14; bx -= step) {
          for (let by = mapBottomEdge - 14 - _h; by >= mapTopEdge + 14; by -= step) {
            let _self = false;
            for (const ok of _found) {
              if (!(bx + tableWidth + 10 < ok.x || bx > ok.x + tableWidth + 10 ||
                    by + _h + 10 < ok.y          || by > ok.y + _h + 10)) {
                _self = true; break;
              }
            }
            if (!_self) {
              _found.push({ x: bx, y: by, boundsOnly: true });
              if (_found.length >= _feasible) break scanDone;
            }
          }
        }
        return _found;
      };

      // --- Pass 4: bounds-only scan at ORIGINAL tableHeight, numTables positions ---
      // Used when consolidation is impossible — either _h exceeds the page, or the
      // adaptive branch below finds positions whose combined capacity can't fit
      // standCount. Accepts polygon overlap since the schedule is mandatory.
      const _findBoundsOnlyOriginalHeight = () => {
        const _found = [];
        const step = 20;
        scanOrigHeight:
        for (let bx = mapRightEdge - tableWidth - 14; bx >= mapLeftEdge + 14; bx -= step) {
          for (let by = mapBottomEdge - 14 - tableHeight; by >= mapTopEdge + 14; by -= step) {
            if (overlapsCritical(bx, by, tableWidth, tableHeight)) continue;
            let _self = false;
            for (const ok of _found) {
              if (!(bx + tableWidth + 10 < ok.x || bx > ok.x + tableWidth + 10 ||
                    by + tableHeight + 10 < ok.y || by > ok.y + tableHeight + 10)) {
                _self = true; break;
              }
            }
            if (!_self) {
              _found.push({ x: bx, y: by, boundsOnly: true, origHeight: true });
              if (_found.length >= numTables) break scanOrigHeight;
            }
          }
        }
        return _found;
      };

      const _applyBoundsOnlyOrig = (positions, reason) => {
        // Distribute standCount rows across the found positions. Each position uses the
        // original tableHeight; if that height can't hold ceil(standCount/N) rows, the
        // main loop will truncate (all stands must still appear elsewhere — this is the
        // last-resort branch so truncation is the trade-off for mandatory placement).
        const _rowsPerTable = Math.ceil(standCount / positions.length);
        const _neededH = titleSpacing + headerHeight + _rowsPerTable * rowHeight + 10;
        const _pageH   = mapBottomEdge - mapTopEdge - 14 * 2;
        // Bump tableHeight up to fit required rows if it still fits on the page;
        // otherwise keep original and log the capacity shortfall.
        const _newTableHeight = Math.min(_neededH, _pageH);
        const _effRows = Math.floor((_newTableHeight - titleSpacing - headerHeight - 10) / rowHeight);
        logger.info(
          `[PDFKit] 📊 Pre-flight: bounds-only at original height (${reason}) found ${positions.length} positions ` +
          `— ${_effRows} rows/table × ${positions.length} tables = ${_effRows * positions.length} capacity ` +
          `(${standCount} stands), polygon overlap accepted for mandatory schedule`
        );
        candidateZones.length = 0;
        positions.forEach(p => candidateZones.push({
          x: p.x, y: p.y, zone: 'bounds-only-orig',
          skipBlockCheck: true,
          skipPolygonCheck: true,
        }));
        numTables        = positions.length;
        tableHeight      = _newTableHeight;
        _maxRowsPerTable = _effRows;
      };

      let _ok = _findInCandidates();
      if (_ok.length === 0) {
        logger.warn(
          `[PDFKit] 📊 Pre-flight: no polygon-clear candidates at ${_h.toFixed(0)}pt ` +
          `— fresh scan skipping polygon but honouring critical blocks`
        );
        _ok = _findFreshSkipPolygon();
      }
      if (_ok.length === 0) {
        logger.warn(
          `[PDFKit] 📊 Pre-flight: critical blocks also block all positions — pure bounds-only fallback`
        );
        _ok = _findFreshBoundsOnly();
      }
      // Final fallback: consolidated _h exceeds page height (happens when _feasible=1 and
      // standCount × rowHeight > available page height). Keep the ORIGINAL numTables at
      // the ORIGINAL tableHeight and do a bounds-only scan for numTables positions that
      // fit on the page, accepting polygon overlap.
      if (_ok.length === 0 && _h > mapBottomEdge - mapTopEdge - 14 * 2) {
        logger.warn(
          `[PDFKit] 📊 Pre-flight: consolidated _h=${_h.toFixed(0)}pt exceeds page — ` +
          `falling back to ${numTables}× original tableHeight=${tableHeight.toFixed(0)}pt bounds-only`
        );
        const _boundsOnlyOrig = _findBoundsOnlyOriginalHeight();
        if (_boundsOnlyOrig.length > 0) {
          _applyBoundsOnlyOrig(_boundsOnlyOrig, '_h exceeds page');
          _ok = []; // skip consolidation block — candidateZones already populated
        }
      }

      if (_ok.length > 0) {
        const _n = _ok.length;
        // fresh-scan positions (boundsOnly) have no isFull property — treat as full
        const _allFull = _ok.every(p => p.isFull !== false);

        if (_allFull) {
          // Uniform distribution — all positions fit the full consolidated height
          const _finalRows = Math.ceil(standCount / _n);
          const _finalH    = titleSpacing + headerHeight + _finalRows * rowHeight + 10;
          logger.info(
            `[PDFKit] 📊 Pre-flight: ${numTables} tables needed but only ${_feasible} non-overlapping ` +
            `positions fit — consolidating to ${_n} × ${_finalRows} rows (${_finalH.toFixed(0)}pt)` +
            (_ok.some(p => p.boundsOnly) ? ' [bounds-only — polygon overlap accepted for mandatory schedule]' : ' [polygon-clear]')
          );
          numTables        = _n;
          _maxRowsPerTable = _finalRows;
          tableHeight      = _finalH;
          candidateZones.length = 0;
          _ok.forEach(p => candidateZones.push({
            x: p.x, y: p.y, zone: 'consolidated',
            skipBlockCheck:  true,
            skipPolygonCheck: !!p.boundsOnly,
          }));
        } else {
          // Adaptive distribution — some positions have less than _h available.
          // Compute max rows per position from its available height, then allocate
          // rows greedily so all stands are shown without forcing tables into the
          // north arrow strip or other critical blocks.
          const _perPos = _ok.map(p => ({
            ...p,
            _maxRows: Math.floor((p.availH - titleSpacing - headerHeight - 10) / rowHeight)
          }));
          const _totalCap = _perPos.reduce((s, p) => s + p._maxRows, 0);

          if (_totalCap >= standCount) {
            let _remaining = standCount;
            const _adapted = _perPos.map(p => {
              const _r = Math.min(p._maxRows, _remaining);
              _remaining -= _r;
              return { ...p, _rows: _r, _adaptedH: titleSpacing + headerHeight + _r * rowHeight + 10 };
            }).filter(p => p._rows > 0);

            logger.info(
              `[PDFKit] 📊 Pre-flight: adaptive consolidation — ${_adapted.length} positions: ` +
              _adapted.map(p => `(${p.x.toFixed(0)},${p.y.toFixed(0)})=${p._rows}rows/${p._adaptedH.toFixed(0)}pt`).join(', ')
            );
            numTables        = _adapted.length;
            tableHeight      = Math.max(..._adapted.map(p => p._adaptedH)); // sentinel; main loop uses adaptedHeight
            _maxRowsPerTable = _adapted[0]._rows;                           // sentinel; main loop uses adaptedHeight
            candidateZones.length = 0;
            _adapted.forEach(p => candidateZones.push({
              x: p.x, y: p.y, zone: 'consolidated',
              skipBlockCheck:   true,
              skipPolygonCheck: false, // positions verified at originalTableHeight; adaptedH is <= originalH
              adaptedHeight:    p._adaptedH,
            }));
          } else {
            // Adaptive capacity insufficient — found positions collectively can't hold
            // all standCount rows. Try bounds-only scan at ORIGINAL tableHeight for
            // numTables positions, accepting polygon overlap. This gives more non-overlapping
            // slots than the taller _h scan (which forces tables to fit a height that leaves
            // no room for multiple non-overlapping positions when the polygon fills the page).
            logger.warn(
              `[PDFKit] 📊 Pre-flight: adaptive capacity ${_totalCap} < ${standCount} stands ` +
              `— falling back to ${numTables}× original tableHeight=${tableHeight.toFixed(0)}pt bounds-only`
            );
            const _boundsOnlyOrig = _findBoundsOnlyOriginalHeight();
            if (_boundsOnlyOrig.length > 0) {
              _applyBoundsOnlyOrig(_boundsOnlyOrig, 'adaptive capacity insufficient');
            } else {
              logger.warn(
                `[PDFKit] 📊 Pre-flight: bounds-only scan also empty — leaving candidateZones untouched`
              );
            }
          }
        }
      }
    }
  }

  // 3-v8 follow-up: split pick from render so searchOnly/precomputedPlacedTables
  // modes work without invoking doc.* calls. Each placedTables entry carries
  // everything the render pass needs (parcelsStartIndex, rowCount, isContinuation,
  // adaptedHeight), so the planner + DXF can consume the same list.
  if (precomputedPlacedTables) {
    placedTables.length = 0;
    for (const t of precomputedPlacedTables) placedTables.push({ ...t });
  } else {
    // SIDE-BY-SIDE layout: find a single anchor where the composite
    // (numTables sub-tables in a row) fits, then derive per-table positions
    // from that anchor. Prefer candidates where the composite clears the
    // polygon + other blocks; fall back to a bounds-only right-to-left scan
    // and ultimately to the planner-supplied startX/startY.
    const _spacingPt = tableSpacingParam;
    const _compositeW = numTables * tableWidth + (numTables - 1) * _spacingPt;
    let _anchor = null;
    for (const candidate of candidateZones) {
      if (_anchor) break;
      const _testH = candidate.adaptedHeight || tableHeight;
      if (candidate.x + _compositeW > mapRightEdge) continue;
      if (candidate.x < mapLeftEdge) continue;
      if (candidate.y < mapTopEdge || candidate.y + _testH > mapBottomEdge) continue;
      const _rect = { x: candidate.x, y: candidate.y, width: _compositeW, height: _testH };
      if (candidate.skipBlockCheck && candidate.skipPolygonCheck) {
        _anchor = candidate;
      } else {
        const _polyOK = candidate.skipPolygonCheck || polygonPoints.length === 0 ||
          !rectangleOverlapsPolygon(_rect, polygonPoints, 40);
        const _blockOK = candidate.skipBlockCheck ||
          !overlapsPlacedTable(candidate.x, candidate.y, _compositeW, _testH);
        if (_polyOK && _blockOK) _anchor = candidate;
      }
    }
    if (!_anchor) {
      logger.warn(`[PDFKit] 📊 Side-by-side: no topology candidate fits composite ${_compositeW.toFixed(0)}×${tableHeight.toFixed(0)}pt — bounds-only fallback`);
      const _step = 20;
      const _CRITICAL = new Set(['titleBlock', 'northArrow', 'scaleBar', 'sgSignature', 'surveyStatement']);
      const _hitsCritical = (bx, by, bw, bh) => {
        for (const bl of otherBlocks) {
          if (!_CRITICAL.has(bl.name)) continue;
          if (!bl.x || !bl.y || !bl.width || !bl.height) continue;
          const ov = !(bx + bw + 15 < bl.x || bx > bl.x + bl.width + 15 ||
                       by + bh + 15 < bl.y || by > bl.y + bl.height + 15);
          if (ov) return true;
        }
        return false;
      };
      boundsScan:
      for (let bx = mapRightEdge - _compositeW - 14; bx >= mapLeftEdge + 14; bx -= _step) {
        for (let by = mapTopEdge + 14; by + tableHeight <= mapBottomEdge - 14; by += _step) {
          if (!_hitsCritical(bx, by, _compositeW, tableHeight)) {
            _anchor = { x: bx, y: by, zone: 'sbs-bounds-only' };
            break boundsScan;
          }
        }
      }
    }
    if (!_anchor) {
      logger.warn(`[PDFKit] 📊 Side-by-side: bounds-only fallback empty — using engine startX/Y as anchor`);
      _anchor = { x: startX, y: startY, zone: 'sbs-planner-startxy' };
    }
    logger.info(`[PDFKit] 📊 Side-by-side schedule: anchor (${_anchor.x.toFixed(0)}, ${_anchor.y.toFixed(0)}) zone=${_anchor.zone || '?'} composite=${_compositeW.toFixed(0)}×${tableHeight.toFixed(0)}pt`);
    // Build placedTables side-by-side from the anchor.
    let _pIdx = 0;
    for (let tableNum = 0; tableNum < numTables; tableNum++) {
      const _rowsIn = Math.min(_maxRowsPerTable, standCount - _pIdx);
      if (_rowsIn === 0) break;
      placedTables.push({
        x: _anchor.x + tableNum * (tableWidth + _spacingPt),
        y: _anchor.y,
        width:  tableWidth,
        height: tableHeight,
        rowCount: _rowsIn,
        parcelsStartIndex: _pIdx,
        isContinuation: tableNum > 0,
        adaptedHeight: null,
      });
      _pIdx += _rowsIn;
    }
  }

  // searchOnly mode: return the chosen placedTables without invoking doc.* calls.
  // Used by the planner (to thread positions through blockPositions) and by the
  // DXF generator (to drive its own renderer at the same positions).
  if (searchOnly) {
    if (placedTables.length === 0) return null;
    const _cX = Math.min(...placedTables.map(t => t.x));
    const _cY = Math.min(...placedTables.map(t => t.y));
    const _cR = Math.max(...placedTables.map(t => t.x + t.width));
    const _cB = Math.max(...placedTables.map(t => t.y + t.height));
    const _placed = placedTables.reduce((s, t) => s + t.rowCount, 0);
    return {
      placedTables: placedTables.map(t => ({ ...t })),
      composite: { x: _cX, y: _cY, width: _cR - _cX, height: _cB - _cY },
      standsPlaced:  _placed,
      missingStands: standCount - _placed,
    };
  }

  // Render: iterate placedTables and draw each.
  let parcelIndex = 0;
  let tablesDrawn = 0;
  for (let tableNum = 0; tableNum < placedTables.length; tableNum++) {
    const _t = placedTables[tableNum];
    const currentTableX = _t.x;
    const currentTableY = _t.y;
    const effectiveHeight = _t.height;
    const rowsInThisTable = _t.rowCount;
    parcelIndex = _t.parcelsStartIndex;
    const parcelsForThisTable = surveyedParcels.slice(parcelIndex, parcelIndex + rowsInThisTable);

    if (_t.adaptedHeight) {
      logger.info(`[PDFKit] 📊 Using fluid table with ${rowsInThisTable} rows (adapted height: ${effectiveHeight.toFixed(0)}pt)`);
    }

    doc.save();
    // Force black text: the removed title used to set the fill, and the header /
    // data draws below don't — without this they inherit the previous fill (the
    // beacon circles' white), rendering the values invisibly.
    doc.fillColor("#000000");

    // Schedule title ("SCHEDULE OF AREAS") intentionally omitted — the column
    // headers identify the table. The titleSpacing strip is retained so table
    // sizing/placement is unchanged.

    // Header
    // Same authored-at-6pt offsets as the single-column drawer.
    const _hdrScale = scheduleHeaderScale();
    const headerY = currentTableY + titleSpacing;
    doc.lineWidth(0.5);
    // Sub-header separator Y for DEED merged cell (used below for header TEXT
    // positioning; the border/divider LINES are drawn once, after all rows
    // are known, by drawScheduleTableGrid — see the end of this loop body).
    const deedHeaderY = headerY + 12 * _hdrScale;
    const deedStartX = currentTableX + colStand + colArea + colDiagram;

    // Header text — 6pt Bold, lineBreak:false to prevent wrapping within columns
    doc.fontSize(BLOCKS.SCHEDULE_OF_AREAS.singleColumn.headerFontSize).font("Helvetica-Bold");
    doc.text("STAND", currentTableX + 2, headerY + 5 * _hdrScale, {
      width: colStand - 4,
      align: "center",
      lineBreak: false,
    });
    doc.text("No.", currentTableX + 2, headerY + 12 * _hdrScale, {
      width: colStand - 4,
      align: "center",
      lineBreak: false,
    });
    doc.text("AREAS", currentTableX + colStand + 2, headerY + 2 * _hdrScale, {
      width: colArea - 4,
      align: "center",
      lineBreak: false,
    });
    doc.text("SQUARE", currentTableX + colStand + 2, headerY + 9 * _hdrScale, {
      width: colArea - 4,
      align: "center",
      lineBreak: false,
    });
    doc.text("METRES", currentTableX + colStand + 2, headerY + 16 * _hdrScale, {
      width: colArea - 4,
      align: "center",
      lineBreak: false,
    });
    doc.text("DIAGRAM", currentTableX + colStand + colArea + 2, headerY + 5 * _hdrScale, {
      width: colDiagram - 4,
      align: "center",
      lineBreak: false,
    });
    doc.text("NUMBER", currentTableX + colStand + colArea + 2, headerY + 12 * _hdrScale, {
      width: colDiagram - 4,
      align: "center",
      lineBreak: false,
    });
    doc.text("DEED", deedStartX + 2, headerY + 3 * _hdrScale, {
      width: colDeedNumber + colDeedDate - 4,
      align: "center",
      lineBreak: false,
    });
    doc.text("NUMBER", deedStartX + 2, deedHeaderY + 2 * _hdrScale, {
      width: colDeedNumber - 4,
      align: "center",
      lineBreak: false,
    });
    doc.text("DATE", deedStartX + colDeedNumber + 2, deedHeaderY + 2 * _hdrScale, {
      width: colDeedDate - 4,
      align: "center",
      lineBreak: false,
    });
    doc.text(
      "SURVEYOR-GENERAL",
      currentTableX + tableWidth - colSurveyor + 2,
      headerY + 8 * _hdrScale,
      { width: colSurveyor - 4, align: "center", lineBreak: false }
    );

    // Rows
    let currentY = headerY + headerHeight;
    parcelsForThisTable.forEach((parcel, index) => {
      const stand = parcel.properties.stand || `P${parcelIndex + index + 1}`;
      const areaM2 = parcel.properties.area_m2 || 0;
      const areaFormatted = formatAreaSquareMetres(areaM2);

      doc.fontSize(BLOCKS.SCHEDULE_OF_AREAS.singleColumn.fontSize).font("Helvetica");
      doc.text(stand, currentTableX + 2, currentY + 4, {
        width: colStand - 4,
        align: "center",
        lineBreak: false,
      });
      doc.text(areaFormatted, currentTableX + colStand + 2, currentY + 4, {
        width: colArea - 4,
        align: "center",
        lineBreak: false,
      });

      currentY += rowHeight;
    });

    drawScheduleTableGrid(doc, {
      x: currentTableX,
      headerY,
      headerHeight,
      colWidths: dynColWidths,
      rowHeight,
      rowCount: rowsInThisTable,
    });

    doc.restore();

    parcelIndex += rowsInThisTable;
    tablesDrawn++;
  }

  logger.info(
    `[PDFKit] ✅ Drew ${tablesDrawn} Schedule of Areas tables (${parcelIndex} of ${standCount} stands) using white space search`
  );

  // Return composite bounding box of all placed tables
  // Caller uses this to patch blockPositions.scheduleOfAreas with actual rendered bounds
  if (placedTables.length === 0) return null;
  const compositeX = Math.min(...placedTables.map(t => t.x));
  const compositeY = Math.min(...placedTables.map(t => t.y));
  const compositeRight  = Math.max(...placedTables.map(t => t.x + t.width));
  const compositeBottom = Math.max(...placedTables.map(t => t.y + t.height));
  return {
    x: compositeX,
    y: compositeY,
    width:  compositeRight  - compositeX,
    height: compositeBottom - compositeY,
    // The composite alone is not a usable overlap rect once tables sit in BOTH
    // side strips — it spans the figure between them. Carry the drawn tables so
    // the figure-overlap warning and the tick-mark collision checks test those.
    placedTables,
  };
}

/**
 * Draws the Schedule of Areas grid: outer top/left/bottom border (the right
 * edge is intentionally omitted — columns read as continuous vertical bands),
 * the header/body divider rule, and column dividers running the full table
 * height. The DEED-NUMBER|DEED-DATE divider only starts at the sub-header row
 * (headerY + 12) so it doesn't cut through the merged "DEED" header above it.
 * No per-row horizontal lines are drawn — rows are not individually boxed.
 *
 * Text (headers + data cells) is drawn separately by the caller; this
 * function only strokes lines.
 *
 * @param {PDFDocument} doc
 * @param {Object} args
 * @param {number} args.x - Left edge of the table.
 * @param {number} args.headerY - Top of the header row.
 * @param {number} args.headerHeight - Header row height (25pt in this table).
 * @param {number[]} args.colWidths - 6 column widths, same order as
 *        SCHEDULE_OF_AREAS.singleColumn.columns (stand, area, diagram,
 *        deedNumber, deedDate, surveyor).
 * @param {number} args.rowHeight - Height of one data row.
 * @param {number} args.rowCount - Number of data rows below the header.
 */
export function drawScheduleTableGrid(doc, { x, headerY, headerHeight, colWidths, rowHeight, rowCount }) {
  const tableWidth = colWidths.reduce((s, w) => s + w, 0);
  const deedHeaderY = headerY + 12;
  const deedStartX = x + colWidths[0] + colWidths[1] + colWidths[2];
  const bottomY = headerY + headerHeight + rowCount * rowHeight;

  doc.lineWidth(0.5);

  // Outer border: top, left, bottom — no right edge.
  doc.moveTo(x, headerY).lineTo(x + tableWidth, headerY).stroke();
  doc.moveTo(x, headerY).lineTo(x, bottomY).stroke();
  doc.moveTo(x, bottomY).lineTo(x + tableWidth, bottomY).stroke();

  // Header/body divider.
  doc.moveTo(x, headerY + headerHeight).lineTo(x + tableWidth, headerY + headerHeight).stroke();

  // DEED merged-header divider (spans just the DEED-NUMBER + DEED-DATE columns).
  doc.moveTo(deedStartX, deedHeaderY).lineTo(deedStartX + colWidths[3] + colWidths[4], deedHeaderY).stroke();

  // Column dividers — full table height, except DEED-NUMBER|DEED-DATE (index 3)
  // which starts at the sub-header row so it doesn't cut through the merged
  // DEED header.
  let cx = x;
  for (let i = 0; i < colWidths.length - 1; i++) {
    cx += colWidths[i];
    const topY = (i === 3) ? deedHeaderY : headerY;
    doc.moveTo(cx, topY).lineTo(cx, bottomY).stroke();
  }
}

/**
 * Draw Schedule of Areas - Single column (for ≤50 stands)
 * Full SI 727 6-column format
 */
function drawScheduleOfAreasSingleColumn(doc, parcels, tableX, tableY, scheduleColumnWidthsPt = null) {
  // 3-v7: caller-provided widths take precedence; falls back to the legacy
  // static [35,60,40,40,35,50] (sum = 260pt) when absent.
  const widths = Array.isArray(scheduleColumnWidthsPt) && scheduleColumnWidthsPt.length === 6
    ? scheduleColumnWidthsPt
    : [35, 60, 40, 40, 35, 50];
  const colStand      = widths[0];
  const colArea       = widths[1];
  const colDiagram    = widths[2];
  const colDeedNumber = widths[3];
  const colDeedDate   = widths[4];
  const colSurveyor   = widths[5];
  const tableWidth =
    colStand + colArea + colDiagram + colDeedNumber + colDeedDate + colSurveyor;

  const rowHeight = BLOCKS.SCHEDULE_OF_AREAS.singleColumn.rowHeight;
  // The drawn band must match the reserve, and both follow the header font:
  // a fixed 25 left METRES struck through by its own bottom rule at 3mm.
  const headerHeight = scheduleHeaderBandPt();

  doc.save();
  // Force black text: the removed title used to set the fill, and the header /
  // data draws below don't — without this they inherit the previous fill (the
  // beacon circles' white), rendering the values invisibly.
  doc.fillColor("#000000");

  // Schedule title ("SCHEDULE OF AREAS") intentionally omitted — the column
  // headers identify the table. The title strip is retained so table sizing /
  // placement is unchanged.

  // Table header - Row 1
  // These header line offsets were authored for a 6pt font at a 7pt pitch.
  // Scaling them keeps the stacked lines their leading as the font grows.
  const _hdrScale = scheduleHeaderScale();
  const headerY = tableY + 15;
  doc.lineWidth(0.5);

  // Sub-header separator Y for DEED merged cell (used below for header TEXT
  // positioning; the border/divider LINES are drawn once, after all rows are
  // known, by drawScheduleTableGrid — see the end of this function).
  const deedHeaderY = headerY + 12 * _hdrScale;
  const deedStartX = tableX + colStand + colArea + colDiagram;

  // Header text — 6pt Bold, lineBreak:false to prevent any wrapping within columns
  doc.fontSize(BLOCKS.SCHEDULE_OF_AREAS.singleColumn.headerFontSize).font("Helvetica-Bold");

  // STAND No. (rowspan 2)
  doc.text("STAND", tableX + 2, headerY + 5 * _hdrScale, {
    width: colStand - 4,
    align: "center",
    lineBreak: false,
  });
  doc.text("No.", tableX + 2, headerY + 12 * _hdrScale, {
    width: colStand - 4,
    align: "center",
    lineBreak: false,
  });

  // AREAS SQUARE METRES (rowspan 2)
  doc.text("AREAS", tableX + colStand + 2, headerY + 2 * _hdrScale, {
    width: colArea - 4,
    align: "center",
    lineBreak: false,
  });
  doc.text("SQUARE", tableX + colStand + 2, headerY + 9 * _hdrScale, {
    width: colArea - 4,
    align: "center",
    lineBreak: false,
  });
  doc.text("METRES", tableX + colStand + 2, headerY + 16 * _hdrScale, {
    width: colArea - 4,
    align: "center",
    lineBreak: false,
  });

  // DIAGRAM NUMBER (rowspan 2)
  doc.text("DIAGRAM", tableX + colStand + colArea + 2, headerY + 5 * _hdrScale, {
    width: colDiagram - 4,
    align: "center",
    lineBreak: false,
  });
  doc.text("NUMBER", tableX + colStand + colArea + 2, headerY + 12 * _hdrScale, {
    width: colDiagram - 4,
    align: "center",
    lineBreak: false,
  });

  // DEED (colspan 2)
  doc.text("DEED", deedStartX + 2, headerY + 3 * _hdrScale, {
    width: colDeedNumber + colDeedDate - 4,
    align: "center",
    lineBreak: false,
  });

  // DEED sub-headers
  doc.text("NUMBER", deedStartX + 2, deedHeaderY + 2 * _hdrScale, {
    width: colDeedNumber - 4,
    align: "center",
    lineBreak: false,
  });
  doc.text("DATE", deedStartX + colDeedNumber + 2, deedHeaderY + 2 * _hdrScale, {
    width: colDeedDate - 4,
    align: "center",
    lineBreak: false,
  });

  // SURVEYOR-GENERAL (rowspan 2, one line — the table now targets a 15cm
  // print width so this fits without wrapping)
  doc.text("SURVEYOR-GENERAL", tableX + tableWidth - colSurveyor + 2, headerY + 8 * _hdrScale, {
    width: colSurveyor - 4,
    align: "center",
    lineBreak: false,
  });

  // Table rows
  let currentY = headerY + headerHeight;

  // Filter out Outside Figure parcels
  const surveyedParcels = parcels.features.filter((parcel) => {
    const stand = (parcel.properties.stand || "").toLowerCase();
    const designation = (parcel.properties.designation || "").toLowerCase();
    return (
      !stand.includes("outside figure") &&
      !designation.includes("outside figure")
    );
  });

  surveyedParcels.forEach((parcel, index) => {
    const stand = parcel.properties.stand || `P${index + 1}`;
    const areaM2 = parcel.properties.area_m2 || 0;
    const areaFormatted = formatAreaSquareMetres(areaM2);

    // Row data — 7pt regular (≤ 6pt Bold headers)
    doc.fontSize(BLOCKS.SCHEDULE_OF_AREAS.singleColumn.fontSize).font("Helvetica");

    doc.text(stand, tableX + 2, currentY + 4, {
      width: colStand - 4,
      align: "center",
      lineBreak: false,
    });
    doc.text(areaFormatted, tableX + colStand + 2, currentY + 4, {
      width: colArea - 4,
      align: "center",
      lineBreak: false,
    });
    // Diagram Number, Deed Number, Deed Date, Surveyor-General left blank

    currentY += rowHeight;
  });

  drawScheduleTableGrid(doc, {
    x: tableX,
    headerY,
    headerHeight,
    colWidths: widths,
    rowHeight,
    rowCount: surveyedParcels.length,
  });

  doc.restore();
}

/**
 * Draw Outside Figure Data table (left side of map, collision-aware)
 * Supports pagination for large datasets
 */
/**
 * Helper function to match coordinates to beacon names from beacon list
 * Single source of truth for beacon name resolution
 */
function findBeaconNameByCoordinates(y, x, beacons, tolerance = 1.0) {
  if (!beacons || !beacons.features) return null;

  for (const beacon of beacons.features) {
    if (!beacon.geometry || beacon.geometry.type !== "Point") continue;

    const beaconCoords = beacon.geometry.coordinates; // [Y, X] in Cape Lo
    const beaconY = beaconCoords[0];
    const beaconX = beaconCoords[1];

    // Calculate distance
    const dist = Math.sqrt(Math.pow(beaconY - y, 2) + Math.pow(beaconX - x, 2));

    if (dist < tolerance) {
      // Return beacon name from properties
      return beacon.properties?.name || beacon.properties?.id || null;
    }
  }

  return null;
}

// Split an OFD direction string ("D°MM'SS\"" from the frontend, or a bare
// "D MM SS") into its degree / minute / second parts so each can be rendered
// under the "° ' \"" unit sub-headers. Returns strings ('' for any absent part).
function parseDirectionDMS(dir) {
  if (dir == null) return { d: "", m: "", s: "" };
  const str = String(dir).trim();
  if (!str) return { d: "", m: "", s: "" };
  const sym = str.match(/(-?\d+)\s*°\s*(\d+)\s*['′’]\s*(\d+)/);
  if (sym) return { d: sym[1], m: sym[2], s: sym[3] };
  const parts = str.split(/\s+/).filter(Boolean);
  if (parts.length >= 3) return { d: parts[0], m: parts[1], s: parts[2] };
  return { d: str, m: "", s: "" };
}

function drawOutsideFigureData(
  doc,
  outsideFigureData,
  mapBounds,
  position,
  beacons = null,
  logger = console
) {
  if (
    !outsideFigureData ||
    !outsideFigureData.edges ||
    outsideFigureData.edges.length === 0
  )
    return;

  // Read dimensions from block-definitions (single source of truth shared
  // with the DXF generator). Values are in PDF points by convention.
  const OFD = BLOCKS.OUTSIDE_FIGURE_DATA;
  const rowHeight       = OFD.rowHeight;
  const headerHeight    = OFD.headerHeight;
  const headerBoxHeight = OFD.headerBoxHeight;

  // Page boundary detection
  const pageHeight = doc.page.height;
  const bottomMargin = 50 * MM_TO_PT; // 50mm bottom margin (SI 727)
  const maxY = pageHeight - bottomMargin;

  doc.save();

  // ⭐ DYNAMIC COLUMN WIDTHS - Calculate based on actual content to avoid wrapping
  doc.fontSize(9).font("Helvetica");
  let maxSidesWidth = 30; // minimum
  for (const edge of outsideFigureData.edges) {
    const sideLabel = edge.side || "";
    const measuredWidth = doc.widthOfString(sideLabel) + 8; // 8pt padding
    if (measuredWidth > maxSidesWidth) maxSidesWidth = measuredWidth;
  }

  // Column widths sourced from BLOCKS.OUTSIDE_FIGURE_DATA.columns (PDF pts).
  // col1 (SIDES) is the dynamic minimum — grows to fit longer side labels.
  const col1 = Math.max(OFD.columns[0].width, Math.ceil(maxSidesWidth));
  const col2 = OFD.columns[1].width; // Metres
  const col3 = OFD.columns[2].width; // DIRECTION
  const col4 = OFD.columns[3].width; // Constants
  const col5 = OFD.columns[4].width; // Y
  const col6 = OFD.columns[5].width; // X

  // Calculate total table width dynamically
  const tableWidth = col1 + col2 + col3 + col4 + col5 + col6;

  // DIRECTION column (col3) is split into degree / minute / second sub-columns so
  // the values line up under the "° ' \"" unit sub-headers (diagram convention).
  const _dirDegW = Math.round(col3 * 0.44);
  const _dirMinW = Math.round(col3 * 0.28);
  const _dirSecW = col3 - _dirDegW - _dirMinW;
  const dirSub = (dirLeft) => ({
    deg: { x: dirLeft,                         w: _dirDegW },
    min: { x: dirLeft + _dirDegW,              w: _dirMinW },
    sec: { x: dirLeft + _dirDegW + _dirMinW,   w: _dirSecW },
  });

  // Position is guaranteed in-bounds by the placement system — do NOT clamp.
  // Clamping would move the block away from its registered position, causing overlaps.
  const OFD_HEADER_HEIGHT = 40;
  const tableX = position?.x ?? mapBounds.x + 10;
  const tableY = (position?.y != null ? position.y + OFD_HEADER_HEIGHT : mapBounds.y + 100);

  // Calculate total table height
  const totalTableHeight =
    headerBoxHeight + outsideFigureData.edges.length * rowHeight;

  logger.info(
    `[PDFKit] 📊 Outside Figure Data positioned at (${tableX.toFixed(
      1
    )}, ${tableY.toFixed(1)}), size: ${tableWidth.toFixed(
      1
    )}x${totalTableHeight.toFixed(1)}pt`
  );

  // Calculate dimensions for header section
  const leftColumnsWidth = col1 + col2 + col3 + col4; // SIDES + Metres + DIRECTION + Constants
  const coordBoxWidth = col5 + col6; // Y + X columns

  // Helper function to draw table header
  const drawTableHeader = (isFirstPage = true) => {
    const titleBoxX = tableX;
    const coordBoxX = tableX + leftColumnsWidth;
    const headerBoxY = tableY - headerBoxHeight;

    if (isFirstPage) {
      // Draw unified header box border
      doc
        .lineWidth(0.5)
        .rect(titleBoxX, headerBoxY, tableWidth, headerBoxHeight)
        .stroke();

      // Draw vertical separator between title and coordinates sections
      doc
        .moveTo(coordBoxX, headerBoxY)
        .lineTo(coordBoxX, headerBoxY + headerBoxHeight)
        .stroke();

      // Title text (centered in left section - spans first 4 columns)
      doc
        .fontSize(9)
        .font("Helvetica-Bold")
        .fillColor("#000000")
        .text("OUTSIDE FIGURE DATA", titleBoxX, headerBoxY + 15, {
          width: leftColumnsWidth,
          align: "center",
        });

      // CO-ORDINATES box content (aligned with last 2 columns)
      const loSystem = resolveLoSystem(outsideFigureData);

      // Line 1: CO-ORDINATES (bold)
      doc
        .fontSize(9)
        .font("Helvetica-Bold")
        .text("CO-ORDINATES", coordBoxX, headerBoxY + 3, {
          width: coordBoxWidth,
          align: "center",
        });

      // Line 2: System : Lo 31°
      doc
        .fontSize(9)
        .font("Helvetica")
        .text(`System : ${loSystem}°`, coordBoxX, headerBoxY + 14, {
          width: coordBoxWidth,
          align: "center",
        });

      // Line 3: Y    Metres    X (with proper spacing)
      const yMetresXY = headerBoxY + 28; // Increased spacing for larger font
      doc
        .fontSize(9)
        .font("Helvetica")
        .text("Y", coordBoxX + 5, yMetresXY, { width: 20, align: "left" })
        .text("Metres", coordBoxX + 25, yMetresXY, {
          width: coordBoxWidth - 50,
          align: "center",
        })
        .text("X", coordBoxX + coordBoxWidth - 25, yMetresXY, {
          width: 20,
          align: "right",
        });
    } else {
      // Continuation page - simpler header
      doc
        .lineWidth(0.5)
        .rect(titleBoxX, headerBoxY, tableWidth, headerBoxHeight)
        .stroke();

      doc
        .moveTo(coordBoxX, headerBoxY)
        .lineTo(coordBoxX, headerBoxY + headerBoxHeight)
        .stroke();

      doc
        .fontSize(9)
        .font("Helvetica-Bold")
        .fillColor("#000000")
        .text("OUTSIDE FIGURE DATA", titleBoxX, headerBoxY + 8, {
          width: leftColumnsWidth,
          align: "center",
        })
        .fontSize(9)
        .font("Helvetica")
        .text("(Continued)", titleBoxX, headerBoxY + 26, {
          width: leftColumnsWidth,
          align: "center",
        });

      const loSystem = resolveLoSystem(outsideFigureData);

      doc
        .fontSize(9)
        .font("Helvetica-Bold")
        .text("CO-ORDINATES", coordBoxX, coordBoxY + 6, {
          width: coordBoxWidth,
          align: "center",
        })
        .font("Helvetica")
        .text(`System : ${loSystem}°`, coordBoxX, headerBoxY + 15, {
          width: coordBoxWidth,
          align: "center",
        });

      const yMetresXY = headerBoxY + 25;
      doc
        .text("Y", coordBoxX + 5, yMetresXY, { width: 20, align: "left" })
        .text("Metres", coordBoxX + 25, yMetresXY, {
          width: coordBoxWidth - 50,
          align: "center",
        })
        .text("X", coordBoxX + coordBoxWidth - 25, yMetresXY, {
          width: 20,
          align: "right",
        });
    }

    // Table column header
    doc.lineWidth(0.5).rect(tableX, tableY, tableWidth, headerHeight).stroke();

    // Header row - all center-justified
    doc
      .fontSize(9)
      .font("Helvetica-Bold")
      .text("SIDES", tableX, tableY + 4, { width: col1, align: "center" })
      .text("Metres", tableX + col1, tableY + 4, {
        width: col2,
        align: "center",
      })
      .text("DIRECTION", tableX + col1 + col2, tableY + 4, {
        width: col3,
        align: "center",
      })
      .text("Constants", tableX + col1 + col2 + col3, tableY + 4, {
        width: col4,
        align: "center",
      })
      .text("+ 0,00", tableX + col1 + col2 + col3 + col4, tableY + 4, {
        width: col5,
        align: "center",
      })
      .text("+ 0,00", tableX + col1 + col2 + col3 + col4 + col5, tableY + 4, {
        width: col6,
        align: "center",
      });

    // "° ' \"" unit sub-headers, centred over the degree / minute / second columns
    // (below the "DIRECTION" header). ASCII °, ' and " — the Unicode prime glyphs
    // render as garbage in PDFKit's built-in Helvetica.
    {
      const ds = dirSub(tableX + col1 + col2);
      doc
        .fontSize(8)
        .font("Helvetica-Bold")
        .text("°", ds.deg.x, tableY + 14, { width: ds.deg.w, align: "center" })
        .text("'", ds.min.x, tableY + 14, { width: ds.min.w, align: "center" })
        .text('"', ds.sec.x, tableY + 14, { width: ds.sec.w, align: "center" });
    }

    // Vertical lines for columns
    let currentX = tableX + col1;
    doc
      .moveTo(currentX, tableY)
      .lineTo(currentX, tableY + headerHeight)
      .stroke();
    currentX += col2;
    doc
      .moveTo(currentX, tableY)
      .lineTo(currentX, tableY + headerHeight)
      .stroke();
    currentX += col3;
    doc
      .moveTo(currentX, tableY)
      .lineTo(currentX, tableY + headerHeight)
      .stroke();
    currentX += col4;
    doc
      .moveTo(currentX, tableY)
      .lineTo(currentX, tableY + headerHeight)
      .stroke();
    currentX += col5;
    doc
      .moveTo(currentX, tableY)
      .lineTo(currentX, tableY + headerHeight)
      .stroke();
  };

  // Draw initial header
  drawTableHeader(true);

  // Table rows - show ALL edges with pagination
  let currentY = tableY + headerHeight;
  const maxRows = outsideFigureData.edges.length;
  let isFirstPage = true;
  let pageCount = 1;

  for (let i = 0; i < maxRows; i++) {
    const edge = outsideFigureData.edges[i];

    // Check if we need a new page
    if (currentY + rowHeight > maxY) {
      logger.info(
        `[PDFKit] 📄 Outside Figure Data pagination: Adding page ${
          pageCount + 1
        } at row ${i + 1}/${maxRows}`
      );

      // Add new page
      doc.addPage({
        size: doc.page.size,
        margin: 0,
      });
      pageCount++;

      // Reset position for new page
      const topMargin = 50 * MM_TO_PT; // 50mm top margin (SI 727)
      tableY = topMargin + 20; // Start 20pt below top margin
      currentY = tableY + headerHeight;

      // Draw continuation header
      drawTableHeader(false);
      isFirstPage = false;
    }

    // Get edge properties (match frontend data structure)
    // ⭐ BANKER'S ROUNDING: Use pre-computed values from Area/Consistency (single source of truth)
    const sideLabel =
      edge.side ||
      `${String.fromCharCode(65 + i)}-${String.fromCharCode(
        65 + ((i + 1) % outsideFigureData.edges.length)
      )}`;
    // Distance is already banker's rounded from frontend - just format for display.
    // Accept `distance` or `metres` (shared helper) so the OFD Metres column is
    // never blank when the payload uses the alternate field name — and stays in
    // lockstep with the DXF OFD table + on-figure label.
    const distanceValue = edgeDistanceMetres(edge) ?? 0;
    const distance = distanceValue.toFixed(2); // Format only, value is already banker's rounded
    const direction = edge.direction || ""; // Frontend sends 'direction' (DMS format with banker's rounding)

    // ⭐ SINGLE SOURCE OF TRUTH: Use beacon names from frontend (already matched)
    let pointId = "";

    // Extract coordinates from edge structure
    // Cape Lo 31 convention: Y = Westing (~97K), X = Southing (~2.2M)
    // Frontend sends edge.y = Westing, edge.x = Southing (correct property names)
    // Display in table: Y column = Westing, X column = Southing
    const edgeY = edge.from?.y ?? edge.y; // Y column shows Westing values (~97K)
    const edgeX = edge.from?.x ?? edge.x; // X column shows Southing values (~2.2M)

    // Priority 1: Use edge.pointId from frontend (already matched to coordinate points)
    if (edge.pointId) {
      pointId = edge.pointId;
      logger.info(
        `[OutsideFigure] Edge ${i}: Using frontend beacon name: ${pointId}`
      );
    }
    // Priority 2: Try to match coordinates to actual beacon names
    else if (edgeY !== undefined && edgeX !== undefined && beacons) {
      logger.info(
        `[OutsideFigure] Edge ${i}: Attempting coordinate match for (${edgeY}, ${edgeX})`
      );
      const matchedName = findBeaconNameByCoordinates(
        edgeY,
        edgeX,
        beacons,
        2.0
      );
      if (matchedName) {
        pointId = matchedName;
        logger.info(
          `[OutsideFigure] ✅ Edge ${i} matched to beacon: ${matchedName}`
        );
      } else {
        logger.warn(
          `[OutsideFigure] ⚠️ Edge ${i} no match found for coords (${edgeY}, ${edgeX})`
        );
      }
    }

    // Final fallback to letter label
    if (!pointId) {
      pointId = String.fromCharCode(65 + i);
      logger.warn(
        `[OutsideFigure] ⚠️ Edge ${i} falling back to letter: ${pointId}`
      );
    }

    // Add +/- prefix to coordinates. SI 727 / diagram convention: comma decimal
    // separator (see the diagram's formatSI) — so "97123.45" reads "+97123,45".
    const y = edgeY
      ? (edgeY >= 0 ? `+${edgeY.toFixed(2)}` : edgeY.toFixed(2)).replace(".", ",")
      : "";
    const x = edgeX
      ? (edgeX >= 0 ? `+${edgeX.toFixed(2)}` : edgeX.toFixed(2)).replace(".", ",")
      : "";

    doc.rect(tableX, currentY, tableWidth, rowHeight).stroke();

    // Draw vertical lines
    let currentX = tableX + col1;
    doc
      .moveTo(currentX, currentY)
      .lineTo(currentX, currentY + rowHeight)
      .stroke();
    currentX += col2;
    doc
      .moveTo(currentX, currentY)
      .lineTo(currentX, currentY + rowHeight)
      .stroke();
    currentX += col3;
    doc
      .moveTo(currentX, currentY)
      .lineTo(currentX, currentY + rowHeight)
      .stroke();
    currentX += col4;
    doc
      .moveTo(currentX, currentY)
      .lineTo(currentX, currentY + rowHeight)
      .stroke();
    currentX += col5;
    doc
      .moveTo(currentX, currentY)
      .lineTo(currentX, currentY + rowHeight)
      .stroke();

    doc
      .fontSize(9)
      .font("Helvetica")
      .text(sideLabel, tableX, currentY + 4, { width: col1, align: "center" }) // SIDES: center
      .text(distance, tableX + col1, currentY + 3, {
        width: col2,
        align: "center",
      }); // Metres: center

    // DIRECTION: degree / minute / second aligned under the "° ' \"" sub-headers.
    {
      const ds = dirSub(tableX + col1 + col2);
      const dms = parseDirectionDMS(direction);
      doc
        .fontSize(9)
        .font("Helvetica")
        .text(dms.d, ds.deg.x, currentY + 3, { width: ds.deg.w, align: "center" })
        .text(dms.m, ds.min.x, currentY + 3, { width: ds.min.w, align: "center" })
        .text(dms.s, ds.sec.x, currentY + 3, { width: ds.sec.w, align: "center" });
    }

    doc
      .fontSize(9)
      .font("Helvetica")
      .text(pointId, tableX + col1 + col2 + col3, currentY + 3, {
        width: col4,
        align: "center",
      }) // Constants: center
      .text(y, tableX + col1 + col2 + col3 + col4, currentY + 3, {
        width: col5,
        align: "center",
      }) // Y: center
      .text(x, tableX + col1 + col2 + col3 + col4 + col5, currentY + 3, {
        width: col6,
        align: "center",
      }); // X: center

    currentY += rowHeight;
  }

  if (pageCount > 1) {
    logger.info(
      `[PDFKit] ✅ Outside Figure Data rendered across ${pageCount} pages (${maxRows} rows)`
    );
  }

  doc.restore();

  // Return actual bounds for collision detection with other elements
  const totalHeight = headerHeight + maxRows * rowHeight;
  return {
    x: tableX,
    y: tableY - 12, // Include title
    width: tableWidth,
    height: totalHeight + 12, // Include title space
  };
}

/**
 * Draw Beacon Description (grouped text format - SI 727 compliant)
 * Format: "M5, M6, M7, M8, M9      : Not beaconed"
 * Uses shared block definitions for consistency with UI
 * @param {Object} position - Centrally calculated collision-free position
 */
function drawBeaconDescription(doc, beacons, mapBounds, position) {
  if (!beacons || beacons.features.length === 0) return;

  const config = BLOCKS.BEACON_DESCRIPTION;
  const format = config.groupFormat;

  // Use centrally calculated position if provided, otherwise fallback.
  // position is the TOP-LEFT corner of the full bounding box (title included).
  const tableX = position?.x || mapBounds.x + 10;
  const boxY   = position?.y || mapBounds.y + mapBounds.height - 100;

  doc.save();

  // Title — rendered INSIDE the bounding box at the top
  doc
    .fontSize(config.titleFont.size)
    .font(config.titleFont.family)
    .fillColor("#000000")
    .text(config.title, tableX, boxY);

  // Content starts below the title (12pt title height + small gap)
  const tableY = boxY + 14;

  // Classify + group beacons via the shared helper (single source of truth so
  // the DXF and UI render identical groupings).
  const beaconGroups = classifyBeaconGroups(beacons);

  // Draw grouped text with proper spacing
  let currentY = tableY;

  beaconGroups.forEach(({ description, points }) => {
    const pointsText = points;

    // Measure text width to determine spacing
    doc
      .fontSize(format.beaconNamesFont.size)
      .font(format.beaconNamesFont.family);

    const textWidth = doc.widthOfString(pointsText);
    const colonX = tableX + textWidth + format.nameDescriptionSpacing;

    // Beacon names
    doc.text(pointsText, tableX + format.indent, currentY, {
      continued: false,
    });

    // Separator (colon) with spacing
    doc.text(format.separator, colonX, currentY, { continued: false });

    // Description
    doc
      .fontSize(format.descriptionFont.size)
      .font(format.descriptionFont.family)
      .text(description, colonX + format.colonDescriptionSpacing + 5, currentY);

    currentY += format.lineHeight;
  });

  doc.restore();
}

/**
 * Draw Survey Statement block using centrally calculated position
 * Format: "Surveyed in [Month] [Year] by me"
 * @param {Object} position - Centrally calculated collision-free position
 */
function drawSurveyStatement(doc, metadata, mapBounds, position) {
  // Survey Statement configuration (inline since BLOCKS constant doesn't exist here)
  const blockWidth = 300;
  const blockHeight = 100; // Approximate height including all text
  const alignment = "center";

  // Use centrally calculated collision-free position — trust it, do NOT clamp/override
  // Clamping would push the block back into other blocks that were already placed.
  const blockX = position?.x ?? mapBounds.x + mapBounds.width / 2 - blockWidth / 2;
  const blockY = position?.y ?? mapBounds.y + mapBounds.height - blockHeight - 5;

  doc.save();

  // Format survey statement with date from persistent project info
  let statementText = "Surveyed in [Month] [Year] by me";

  // Try to get survey date from metadata (passed from frontend projectInfo)
  const surveyDate = metadata.surveyDate || metadata.date;

  if (metadata.surveyedIn) {
    // The field work ran over several months: the frontend states them (utils/surveyDate.ts, surveyMonthsText).
    statementText = `Surveyed in ${metadata.surveyedIn} by me`;
  } else if (surveyDate) {
    try {
      const date = new Date(surveyDate);
      const month = date.toLocaleString("en-US", { month: "long" });
      const year = date.getFullYear();
      statementText = `Surveyed in ${month} ${year} by me`;
    } catch (error) {
      console.error("[PDFKit] Error formatting survey date:", error);
    }
  }

  // Statement text
  doc
    .fontSize(9)
    .font("Helvetica")
    .fillColor("#000000")
    .text(statementText, blockX, blockY, {
      width: blockWidth,
      align: alignment,
    });

  // Add signature space (30pt gap for manual signature)
  const signatureSpace = 30;
  const lineHeight = 14;
  const surveyorY = blockY + lineHeight + 5 + signatureSpace;

  // Signatory line. Deliberately generic: the plan carries the surveyor's
  // ROLE, never their identity. This replaced three lines — metadata.surveyor,
  // "(Land Surveyor, Zim)" and "Lic. No: <n>" — so neither the name nor the
  // licence number reaches the rendered plan. blockHeight above is a fixed
  // approximation, so dropping two lines does not disturb placement.
  doc
    .fontSize(10)
    .font("Helvetica-Bold")
    .text("Land Surveyor", blockX, surveyorY, {
      width: blockWidth,
      align: alignment,
      continued: false,
    });

  doc.restore();
}

/**
 * Draw the General Plan party-wall servitude statement block.
 *
 * A bordered statement whose heading spans full width, followed by a two-column
 * mini-table:
 *
 *   ┌──────────────────────────────────────────────────┐
 *   │             Party-wall servitudes data           │
 *   ├────────────────────────┬─────────────────────────┤
 *   │  STAND NUMBER          │  BOUNDARY               │
 *   ├────────────────────────┼─────────────────────────┤
 *   │  2833, 2469            │  2833A - 2833B          │
 *   └────────────────────────┴─────────────────────────┘
 *
 * A rule separates the heading row from the "STAND NUMBER"/"BOUNDARY" header
 * row (the middle ├────────┬─────────┤ line in the sketch above).
 * Position comes from the sheet planner (calculateBlockPositions); its `columns`
 * array (carried on the reserved rect) holds the two content-fit column widths so
 * the drawer can never drift from the planner's reserved footprint. Reads the
 * table rows from `metadata.servitudeStatement.rows` — General Plans only.
 */
export function drawServitudeStatement(doc, metadata, mapBounds, position) {
  // A statement split into pieces (planServitudePieces): each is drawn as a table of its own.
  if (Array.isArray(position?.placedTables) && position.placedTables.length > 0) {
    for (const piece of position.placedTables) drawServitudeStatement(doc, metadata, mapBounds, piece);
    return;
  }
  const rows = Array.isArray(position?.rows)
    ? position.rows
    : Array.isArray(metadata?.servitudeStatement?.rows)
      ? metadata.servitudeStatement.rows
      : [];
  if (!rows.length || !position || !position.width || !position.height) return;

  const SV = BLOCKS.SERVITUDE_STATEMENT ?? ({
    heading: 'Party-wall servitudes data',
    headingFont: { family: 'Helvetica-Bold', size: 8.5 },
    columns: [
      { key: 'stands', label: 'STAND NUMBER', align: 'left' },
      { key: 'boundary', label: 'BOUNDARY', align: 'left' },
    ],
    font: { family: 'Helvetica', size: 8 },
    headerFont: { family: 'Helvetica-Bold', size: 7.5 },
    padTop: 6, padBottom: 6, headingGap: 4, headingLineHeight: 11,
    headerHeight: 15, rowHeight: 14, cellPad: 6, tableInset: 4,
    minWidth: 250, maxWidth: 340,
  });

  const blockX = position.x;
  const blockY = position.y;
  const blockW = position.width;
  // Content-fit column widths computed by the planner (fall back to an even
  // split only if an old snapshot ever lacks them — cannot happen on a current
  // render, but keeps the drawer defensive).
  const colStand = Number.isFinite(position.columns?.[0]) ? position.columns[0]
    : Math.round((blockW - 2 * SV.tableInset) / 2);
  const colBound = Number.isFinite(position.columns?.[1])
    ? position.columns[1]
    : blockW - 2 * SV.tableInset - colStand;

  const tableX = blockX + SV.tableInset;
  const tableW = colStand + colBound;

  doc.save();
  doc.lineWidth(0.5).strokeColor("#000000");

  // Outer border.
  doc.rect(blockX, blockY, blockW, position.height).stroke();

  // Heading — the statement's first row, spanning the full box width. The
  // planner sized the box to fit this on one line, so render without wrapping.
  doc
    .font(SV.headingFont.family)
    .fontSize(SV.headingFont.size)
    .fillColor("#000000")
    .text(String(position.heading ?? SV.heading), tableX, blockY + SV.padTop, {
      width: tableW,
      align: "center",
      lineBreak: false,
    });

  let y = blockY + SV.padTop + SV.headingLineHeight + SV.headingGap;

  // Column headers ("STAND NUMBER" | "BOUNDARY").
  doc.font(SV.headerFont.family).fontSize(SV.headerFont.size);
  doc.text(SV.columns[0].label, tableX + SV.cellPad, y + 4, {
    width: colStand - 2 * SV.cellPad,
    align: "left",
    lineBreak: false,
  });
  doc.text(SV.columns[1].label, tableX + colStand + SV.cellPad, y + 4, {
    width: colBound - 2 * SV.cellPad,
    align: "left",
    lineBreak: false,
  });

  // Header divider + the vertical column divider (top of header → bottom of box).
  const headerTop = y;
  const tableBottom = blockY + position.height - SV.padBottom;
  doc.moveTo(tableX, headerTop).lineTo(tableX + tableW, headerTop).stroke();
  doc.moveTo(tableX, y + SV.headerHeight).lineTo(tableX + tableW, y + SV.headerHeight).stroke();
  doc.moveTo(tableX + colStand, headerTop).lineTo(tableX + colStand, tableBottom).stroke();
  y += SV.headerHeight;

  // Data rows.
  doc.font(SV.font.family).fontSize(SV.font.size);
  for (let i = 0; i < rows.length; i++) {
    doc.text(String(rows[i].stands ?? ""), tableX + SV.cellPad, y + 3, {
      width: colStand - 2 * SV.cellPad,
      align: "left",
      lineBreak: false,
    });
    doc.text(String(rows[i].boundary ?? ""), tableX + colStand + SV.cellPad, y + 3, {
      width: colBound - 2 * SV.cellPad,
      align: "left",
      lineBreak: false,
    });
    if (i < rows.length - 1) {
      doc.moveTo(tableX, y + SV.rowHeight).lineTo(tableX + tableW, y + SV.rowHeight).stroke();
    }
    y += SV.rowHeight;
  }

  doc.restore();
}

/** The statement's chrome (fonts, paddings, row height), with the same fallback the drawer uses. */
function servitudeChrome() {
  return BLOCKS.SERVITUDE_STATEMENT ?? ({
    heading: 'Party-wall servitudes data',
    headingFont: { family: 'Helvetica-Bold', size: 8.5 },
    columns: [
      { key: 'stands', label: 'STAND NUMBER', align: 'left' },
      { key: 'boundary', label: 'BOUNDARY', align: 'left' },
    ],
    font: { family: 'Helvetica', size: 8 },
    headerFont: { family: 'Helvetica-Bold', size: 7.5 },
    padTop: 6, padBottom: 6, headingGap: 4, headingLineHeight: 11,
    headerHeight: 15, rowHeight: 14, cellPad: 6, tableInset: 4,
    minWidth: 250, maxWidth: 340,
  });
}

/**
 * Split the party-wall statement into pieces that each find clear paper.
 *
 * A General Plan can carry dozens of party walls, which makes the one-box statement a very tall, narrow strip
 * that no pocket of white paper round the figure can hold; a box with nowhere to go was drawn across the stands.
 * The DXF has always handled that (dxfGenerator: whole first, then 2, 3, 4, 6 boxes headed "(cont'd)"); this is
 * the PDF's version of the same rule, so the two formats lay the statement out alike.
 *
 * Each piece is as narrow as its own content (the widest stand and boundary, or the "(cont'd)" heading), not the
 * planner's 250 pt minimum, so a pocket the width of a table fits one.
 *
 * @param {object} p
 * @param {object} p.doc        PDFKit document (for text widths)
 * @param {Array}  p.rows       the statement's rows, { stands, boundary }
 * @param {(w:number,h:number,trial:Array)=>({x:number,y:number}|null)} p.place
 *                              finds clear paper for a w x h box given the boxes already seated in this trial
 * @param {number[]} [p.ks]     the numbers of pieces to try, in order
 * @returns {Array<{x,y,width,height,rows,columns,heading}>|null}  null when no split finds room for every piece
 */
export function planServitudePieces({ doc, rows, place, ks = [2, 3, 4, 6] }) {
  const SV = servitudeChrome();
  const list = (rows ?? []).filter((r) => r && (r.stands || r.boundary));
  if (list.length < 2) return null;
  const contHeading = `${SV.heading} (cont'd)`;
  doc.font(SV.headingFont.family).fontSize(SV.headingFont.size);
  const headW = Math.max(doc.widthOfString(String(SV.heading)), doc.widthOfString(contHeading));
  doc.font(SV.headerFont.family).fontSize(SV.headerFont.size);
  const hStand = doc.widthOfString(SV.columns[0].label), hBound = doc.widthOfString(SV.columns[1].label);
  doc.font(SV.font.family).fontSize(SV.font.size);
  let wStand = 0, wBound = 0;
  for (const r of list) {
    wStand = Math.max(wStand, doc.widthOfString(String(r.stands ?? '')));
    wBound = Math.max(wBound, doc.widthOfString(String(r.boundary ?? '')));
  }
  let colStand = Math.max(wStand, hStand) + 2 * SV.cellPad;
  let colBound = Math.max(wBound, hBound) + 2 * SV.cellPad;
  const tableW = Math.max(colStand + colBound, Math.ceil(headW));
  const width = Math.ceil(tableW + 2 * SV.tableInset);
  // the columns fill the box, as the one-box statement's do
  const scale = tableW / (colStand + colBound);
  colStand = Math.round(colStand * scale); colBound = Math.round(tableW - colStand * 1);
  colBound = Math.round(tableW) - colStand;
  const heightFor = (n) => SV.padTop + SV.headingLineHeight + SV.headingGap + SV.headerHeight + n * SV.rowHeight + SV.padBottom;

  for (const k of ks) {
    if (k > list.length) break;
    const per = Math.ceil(list.length / k);
    const trial = [];
    const pieces = [];
    let ok = true;
    for (let i = 0; i < list.length; i += per) {
      const slice = list.slice(i, i + per);
      const height = heightFor(slice.length);
      const at = place(width, height, trial);
      if (!at) { ok = false; break; }
      const box = { x: at.x, y: at.y, width, height };
      trial.push(box);
      pieces.push({ ...box, rows: slice, columns: [colStand, colBound], heading: pieces.length === 0 ? SV.heading : contHeading });
    }
    if (ok && pieces.length > 1) return pieces;
  }
  return null;
}

/**
 * Draw Surveyor-General's Signature block
 * Format: "Approved" title, signature line, "For Surveyor General", date field
 * @param {Object} position - Centrally calculated collision-free position
 */
function drawSurveyorGeneralSignature(doc, mapBounds, position) {
  // Dimensions sourced from BLOCKS.SURVEYOR_GENERAL_BOX (PDF pts).
  const SG = BLOCKS.SURVEYOR_GENERAL_BOX;
  const blockWidth  = SG.width;
  const blockHeight = SG.height;

  // Trust the collision-free position from calculateBlockPositions — do NOT clamp/override
  const blockX = position?.x ?? mapBounds.x + mapBounds.width - blockWidth - 5;
  const blockY = position?.y ?? mapBounds.y + mapBounds.height - blockHeight - 5;

  doc.save();

  // Draw border
  doc.rect(blockX, blockY, blockWidth, blockHeight).stroke();

  // "Approved" title
  const titleY = blockY + SG.titleYOffset;
  doc
    .fontSize(SG.titleFontSize)
    .font(SG.titleFont)
    .fillColor("#000000")
    .text("Approved", blockX, titleY, {
      width: blockWidth,
      align: "center",
    });

  // Signature line (dashed)
  const signatureY = blockY + SG.signatureLineYOffset;
  const lineMargin = SG.signatureLineInset;
  doc.save();
  doc.dash(SG.signatureLineDash.dash, { space: SG.signatureLineDash.space });
  doc
    .moveTo(blockX + lineMargin, signatureY)
    .lineTo(blockX + blockWidth - lineMargin, signatureY)
    .stroke();
  doc.undash();
  doc.restore();

  // "For Surveyor General" text
  const forTextY = blockY + SG.forSGYOffset;
  doc
    .fontSize(SG.bodyFontSize)
    .font(SG.bodyFont)
    .text("For Surveyor General", blockX, forTextY, {
      width: blockWidth,
      align: "center",
    });

  // "Date ......" field — centre-justified like the other box elements.
  const dateY = blockY + SG.dateYOffset;
  doc
    .fontSize(SG.bodyFontSize)
    .font(SG.bodyFont)
    .text(SG.dateText, blockX, dateY, {
      width: blockWidth,
      align: "center",
    });

  doc.restore();
}

/**
 * Draw Endorsement block (right margin, outside map area)
 */
function drawEndorsementBlock(doc, position) {
  // Position comes from planSheetLayout's endorsement slot (right-margin,
  // 150mm × 150mm). Previously computed inline; now consumed from the planner.
  const blockX = position.x;
  const blockY = position.y;
  const blockWidth = position.width;
  const blockHeight = position.height;

  doc.save();

  // Top border line (same width as map boundary)
  doc
    .lineWidth(1.5)
    .moveTo(blockX, blockY)
    .lineTo(blockX + blockWidth, blockY)
    .stroke();

  // Title
  doc
    .fontSize(10)
    .font("Helvetica-Bold")
    .fillColor("#000000")
    .text("ENDORSEMENTS", blockX + 5, blockY + 5, {
      width: blockWidth - 10,
      align: "center",
    });

  // Table header with proper column widths
  const headerY = blockY + 25;
  const colWidths = {
    no: 30, // Narrow column for "No."
    statement: blockWidth * 0.5, // Wide column for "STATEMENT"
    date: blockWidth * 0.2, // Medium column for "Date"
    sg: blockWidth * 0.3 - 30, // Medium column for "Surveyor-General"
  };

  // Horizontal line above header row (same width as map boundary)
  doc
    .lineWidth(1.5)
    .moveTo(blockX, headerY - 2)
    .lineTo(blockX + blockWidth, headerY - 2)
    .stroke();

  // Draw header row with vertical separators
  const headerRowHeight = 20; // Increased from 12pt to 20pt
  doc.fontSize(7).font("Helvetica-Bold");

  // Calculate vertical centering for header text
  const headerTextY = headerY + (headerRowHeight - 7) / 2;

  // Column 1: No.
  doc.text("No.", blockX + 2, headerTextY, {
    width: colWidths.no - 4,
    align: "center",
  });

  // Vertical line after No.
  doc
    .moveTo(blockX + colWidths.no, headerY - 2)
    .lineTo(blockX + colWidths.no, headerY + headerRowHeight)
    .stroke();

  // Column 2: STATEMENT
  doc.text("STATEMENT", blockX + colWidths.no + 5, headerTextY, {
    width: colWidths.statement - 10,
    align: "left",
  });

  // Vertical line after STATEMENT
  const col3X = blockX + colWidths.no + colWidths.statement;
  doc
    .moveTo(col3X, headerY - 2)
    .lineTo(col3X, headerY + headerRowHeight)
    .stroke();

  // Column 3: Date
  doc.text("Date", col3X + 5, headerTextY, {
    width: colWidths.date - 10,
    align: "center",
  });

  // Vertical line after Date
  const col4X = col3X + colWidths.date;
  doc
    .moveTo(col4X, headerY - 2)
    .lineTo(col4X, headerY + headerRowHeight)
    .stroke();

  // Column 4: Surveyor-General
  doc.text("Surveyor-General", col4X + 5, headerTextY, {
    width: colWidths.sg - 10,
    align: "center",
  });

  // Horizontal separator line below header (same width as map boundary)
  doc
    .lineWidth(1.5)
    .moveTo(blockX, headerY + headerRowHeight)
    .lineTo(blockX + blockWidth, headerY + headerRowHeight)
    .stroke();

  // Entry row with 100mm height at print scale
  const rowHeight = 100 * 2.835; // 100mm = 283.5pt
  const entryY = headerY + headerRowHeight; // Start right after header separator

  doc
    .fontSize(8) // Increased from 6pt to 8pt for field readability
    .font("Helvetica");

  // Position text at top of row with 5pt spacing from top
  const textY = entryY + 5;

  // Entry number in first column (at top)
  doc.text("1.", blockX + 2, textY, {
    width: colWidths.no - 4,
    align: "center",
  });

  // Entry text in second column (at top)
  doc.text(
    "Dispensation Certificate No. .................. relates to this General Plan",
    blockX + colWidths.no + 5,
    textY,
    {
      width: colWidths.statement - 10,
    }
  );

  // Bottom of entry row
  const entryBottomY = entryY + rowHeight;

  // Vertical line after No. column
  doc
    .moveTo(blockX + colWidths.no, headerY + headerRowHeight)
    .lineTo(blockX + colWidths.no, entryBottomY)
    .stroke();

  // Vertical line after STATEMENT column
  doc
    .moveTo(col3X, headerY + headerRowHeight)
    .lineTo(col3X, entryBottomY)
    .stroke();

  // Vertical line after Date column
  doc
    .moveTo(col4X, headerY + headerRowHeight)
    .lineTo(col4X, entryBottomY)
    .stroke();

  doc.restore();
}

/**
 * Draw North Arrow using centrally calculated position
 * @param {Object} position - Centrally calculated collision-free position
 */
// Plan north arrow: true-north line length and letter height, in paper mm.
const NORTH_ARROW_LINE_MM = 28;
const NORTH_ARROW_LETTER_MM = 3;

function drawNorthArrow(doc, bounds, position) {
  // North Arrow bounding box — sourced from the shared config so the renderer
  // and the planner (calculateBlockPositions) can never drift apart.
  const boxW = BLOCKS.NORTH_ARROW.blockWidth;
  const boxH = BLOCKS.NORTH_ARROW.blockHeight;

  // Trust the collision-free position from the placement engine — do NOT clamp/override.
  // position is the TOP-LEFT corner of the bounding box.
  const boxX = position?.x ?? (bounds.x + bounds.width - boxW - 14);
  const boxY = position?.y ?? (bounds.y + 14);

  doc.save();

  // The surveyor's template north arrow (shared with the diagram and working-plan
  // renderers): a true-north line, a leaning grid-north line ending in a barb, and
  // "T" / "N" either side of the line. The true-north line is centred vertically in
  // the reserved box and 28 mm long, so it fills the 85 pt slot the planner reserves.
  const PT = 72 / 25.4;
  const arrow = northArrowForPlanMm(NORTH_ARROW_LINE_MM, NORTH_ARROW_LETTER_MM);
  const ax = boxX + boxW / 2;
  const ay = boxY + boxH / 2 - (NORTH_ARROW_LINE_MM / 2) * PT;
  doc.lineWidth(0.75).strokeColor("#000000").fillColor("#000000");
  for (const [p, q] of arrow.segments) {
    doc.moveTo(ax + p[0] * PT, ay + p[1] * PT).lineTo(ax + q[0] * PT, ay + q[1] * PT).stroke();
  }
  doc.font("Helvetica-Bold").fontSize(arrow.letterMm * PT);
  for (const l of arrow.labels) {
    doc.text(l.text, ax + l.at[0] * PT, ay + l.at[1] * PT - arrow.letterMm * PT, { lineBreak: false });
  }

  doc.restore();
}

/**
 * Calculate optimal scale from the extent and the canonical available area.
 * SI 727 Section 32(2): Prescribed scales
 * Honours requestedScale from intelligentPreview when provided.
 *
 * The block-room budget that used to live here as checkMarginConstraint's
 * MARGIN_FACTOR now lives in app-shared/planSheeting.js as FIGURE_MAX_FRACTION,
 * so the resolver, the PDF and the DXF all apply ONE budget instead of the PDF
 * applying its own. There is no step-up loop any more either: the figure is
 * drawn at exactly the scale resolved here, so there is no mismatch between a
 * printed label and a differently-sized drawing to reconcile.
 *
 * There is deliberately NO plan-type ceiling here: the old Reg 32(3)
 * developed-township mandate that forced 1:500 on small-stand townships was
 * removed. The shared resolver (app-shared/planSheeting.js) is the single
 * authority on scale — legibility and sheet fit decide it — so this function
 * only resolves the prescribed-scales index from the authoritative answer (or
 * fees itself when handed none).
 */

function calculateOptimalScale(extent, mapBounds, logger, requestedScale, forceMinDenominator = 0, planType = null, authoritativeDenominator = 0, pageSizeName = null, figureMaxFraction = FIGURE_MAX_FRACTION) {
  const extentWidth = extent.maxY - extent.minY;   // metres (Y = Westing)
  const extentHeight = extent.maxX - extent.minX;  // metres (X = Southing)

  // --- Resolve initial candidate scale ---
  let candidateIndex = -1; // index into SI727_PRESCRIBED_SCALES

  // The shared resolver (app-shared/planSheeting.js) has already applied the
  // mandate / declared-scale / auto-fit rules and DXF is using its answer, so
  // it wins over the raw requestedScale and suppresses the enlargement pass.
  if (authoritativeDenominator > 0) {
    const idx = SI727_PRESCRIBED_SCALES.findIndex(s => s.value === authoritativeDenominator);
    if (idx !== -1) candidateIndex = idx;
  }

  if (candidateIndex === -1 && requestedScale) {
    const match = String(requestedScale).match(/1\s*:\s*(\d+)/);
    if (match) {
      const denominator = parseInt(match[1], 10);
      candidateIndex = SI727_PRESCRIBED_SCALES.findIndex(s => s.value === denominator);
      if (candidateIndex === -1) {
        // Not in prescribed list — use as-is (no constraint stepping possible)
        logger.warn(`[PDFKit] ⚠️ Scale ${requestedScale} not in SI 727 prescribed list, using as-is`);
        return { value: denominator, label: `1:${denominator}`, category: 'custom' };
      }
    }
  }

  if (candidateIndex === -1) {
    // Auto: the finest prescribed scale whose figure fits inside the block-room
    // budget of the canonical available area. Falls back to the caller's
    // mapBounds only when no sheet name was supplied.
    const area = pageSizeName
      ? drawingAreaMm(pageSizeName)
      : { widthMm: mapBounds.width / MM_TO_PT, heightMm: mapBounds.height / MM_TO_PT };
    const minRequired = Math.max(
      (extentWidth  * 1000) / (area.widthMm  * figureMaxFraction),
      (extentHeight * 1000) / (area.heightMm * figureMaxFraction),
    );

    candidateIndex = SI727_PRESCRIBED_SCALES.findIndex(s => s.value >= minRequired);
    if (candidateIndex === -1) {
      candidateIndex = SI727_PRESCRIBED_SCALES.length - 1; // largest available
    }
  }

  // --- Apply forceMinDenominator (block-placement scale-up) ---
  // If a previous placement attempt failed, caller passes the current denominator
  // so we start searching from the NEXT prescribed scale above it.
  if (forceMinDenominator > 0) {
    const forceIdx = SI727_PRESCRIBED_SCALES.findIndex(s => s.value > forceMinDenominator);
    if (forceIdx !== -1) {
      // Always step up to at least forceIdx — blocks were unplaceable at forceMinDenominator.
      // The > candidateIndex guard was removed because candidateIndex may already equal
      // forceIdx when the extent-fit logic picks the same scale, preventing the step-up.
      candidateIndex = Math.max(candidateIndex, forceIdx);
      logger.info(`[PDFKit] 📏 Block placement failed at denominator ${forceMinDenominator} — stepping to index ${candidateIndex} (${SI727_PRESCRIBED_SCALES[candidateIndex]?.label})`);
    }
  }

  // The scale is resolved and the figure is drawn at exactly this size. There
  // is no plan-type ceiling: the old Reg 32(3) mandate that capped scales at
  // 1:500 (and could push a township into multi-sheet tiling) was removed.
  // The one plan-type rule that remains: a developed township is never drawn
  // finer than 1:500, however the scale was arrived at (auto-fit, declared,
  // or a retry).
  const _picked = SI727_PRESCRIBED_SCALES[candidateIndex];
  const _floored = floorDevelopedDenominator(planType, _picked.value);
  return _floored === _picked.value
    ? _picked
    : SI727_PRESCRIBED_SCALES.find(s => s.value === _floored) ?? _picked;
}

/**
 * Select appropriate page size based on survey extent
 * SI 727 Section 62(1) prescribed sizes: 500×400mm, 800×500mm, 1000×800mm
 * Uses next larger size for better label spacing and cleaner presentation
 */
function selectPageSize(extent, logger, requestedSheetSize, requestedScale) {
  // If a specific sheet size was requested (from intelligentPreview), use it directly
  if (requestedSheetSize) {
    const sheet = SI727_SHEET_SIZES.find(s => s.name === requestedSheetSize);
    if (sheet) {
      const pageSize = {
        size: [sheet.width * MM_TO_PT, sheet.height * MM_TO_PT],
        name: `${sheet.width}mm × ${sheet.height}mm`,
        code: sheet.name,
      };
      logger.info({
        msg: "[PDFKit] 📄 Page size from intelligentPreview",
        requested: requestedSheetSize,
        scale: requestedScale,
        size: pageSize.name,
      });
      return pageSize;
    }
    logger.warn(`[PDFKit] ⚠️ Requested sheet size '${requestedSheetSize}' not found, falling back to auto-select`);
  }

  const width = extent.maxY - extent.minY;
  const height = extent.maxX - extent.minX;

  let selectedIndex = -1;

  // Try each page size and check if extent fits with margins
  for (let i = 0; i < SI727_SHEET_SIZES.length; i++) {
    const sheet = SI727_SHEET_SIZES[i];
    const availableWidth =
      sheet.width - SI727_MARGINS.left - SI727_MARGINS.right;
    const availableHeight =
      sheet.height - SI727_MARGINS.top - SI727_MARGINS.bottom;

    // Calculate if extent fits at a reasonable scale (1:1000 to 1:5000)
    const scaleForWidth = (width * 1000) / availableWidth;
    const scaleForHeight = (height * 1000) / availableHeight;
    const requiredScale = Math.max(scaleForWidth, scaleForHeight);

    if (requiredScale <= 5000) {
      selectedIndex = i;
      break;
    }
  }

  // If no suitable size found, use largest
  if (selectedIndex < 0) {
    selectedIndex = SI727_SHEET_SIZES.length - 1;
  }

  const sheet = SI727_SHEET_SIZES[selectedIndex];
  const pageSize = {
    size: [sheet.width * MM_TO_PT, sheet.height * MM_TO_PT],
    name: `${sheet.width}mm × ${sheet.height}mm`,
    code: sheet.name,
  };

  logger.info({
    msg: "[PDFKit] 📄 Page size auto-selected",
    size: pageSize.name,
  });

  return pageSize;
}

/**
 * A rectangle's edges as boxesIntersect() sees them: the same arithmetic as its normalisation (a missing
 * or non-finite field counts as 0 / no extent; a negative extent is flipped), in the same order, so that
 * boundsOverlap() answers exactly what boxesIntersect(a, b, 0) did.
 */
function rectBounds(r) {
  const x1 = Number.isFinite(r?.x) ? r.x : 0;
  const y1 = Number.isFinite(r?.y) ? r.y : 0;
  const x2 = Number.isFinite(r?.width) ? x1 + r.width : x1;
  const y2 = Number.isFinite(r?.height) ? y1 + r.height : y1;
  const l = Math.min(x1, x2), t = Math.min(y1, y2);
  return { l, t, r: l + (Math.max(x1, x2) - l), b: t + (Math.max(y1, y2) - t) };
}

/** Touching counts as overlapping, as in boxesIntersect with no spacing. */
function boundsOverlap(a, b) {
  return !(a.r + 0 < b.l || b.r + 0 < a.l || a.b + 0 < b.t || b.b + 0 < a.t);
}

/**
 * Collision detection for labels
 */
export class LabelCollisionDetector {
  constructor() {
    this.occupiedRegions = [];
    // Uniform grid over occupiedRegions: placement probes hasCollision tens of
    // thousands of times per beacon, so a linear scan of every placed label is
    // quadratic in the beacon count. Regions touching a cell boundary share
    // that cell, so touching still counts as overlap, as in boxesIntersect.
    this._cell = 32;
    this._grid = new Map();
    this._oversize = [];
  }

  _cellRange(r) {
    const c = this._cell;
    return [
      Math.floor(r.x / c),
      Math.floor((r.x + r.width) / c),
      Math.floor(r.y / c),
      Math.floor((r.y + r.height) / c),
    ];
  }

  /**
   * Check if a region collides with existing labels
   */
  hasCollision(x, y, width, height, padding = 2) {
    const spacing = padding;
    const region = {
      x: x - spacing,
      y: y - spacing,
      width: width + spacing * 2,
      height: height + spacing * 2,
    };
    // Placement probes this millions of times. The registered regions' bounds are worked out once, when
    // they are added (see addRegion), and the probe's once here, so each comparison is four additions
    // and compares rather than two copied-and-normalised rectangles per pair.
    const p = rectBounds(region);

    for (const occupied of this._oversize) {
      if (boundsOverlap(p, occupied)) return true;
    }
    const [x0, x1, y0, y1] = this._cellRange(region);
    for (let ix = x0; ix <= x1; ix++) {
      for (let iy = y0; iy <= y1; iy++) {
        const bucket = this._grid.get(ix * 1048576 + iy);
        if (!bucket) continue;
        for (const occupied of bucket) {
          if (boundsOverlap(p, occupied)) return true;
        }
      }
    }
    return false;
  }

  /**
   * Register a label region as occupied
   */
  addRegion(x, y, width, height, padding = 2) {
    const spacing = padding;
    const region = {
      x: x - spacing,
      y: y - spacing,
      width: width + spacing * 2,
      height: height + spacing * 2,
    };
    this.occupiedRegions.push(region);

    const n = normalizeRect(region);
    const [x0, x1, y0, y1] = this._cellRange(n);
    // The grid and the oversize list hold the regions' precomputed bounds, not the regions: the only
    // question ever asked of them is whether a probe overlaps.
    const bounds = rectBounds(region);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 256 || !Number.isFinite(x1 + y1 + x0 + y0)) {
      this._oversize.push(bounds);
      return;
    }
    for (let ix = x0; ix <= x1; ix++) {
      for (let iy = y0; iy <= y1; iy++) {
        const key = ix * 1048576 + iy;
        const bucket = this._grid.get(key);
        if (bucket) bucket.push(bounds);
        else this._grid.set(key, [bounds]);
      }
    }
  }

  /**
   * Check if two regions overlap
   */
  regionsOverlap(r1, r2) {
    return boxesIntersect(r1, r2, 0);
  }

  /**
   * Find optimal label position with collision avoidance
   * Tries multiple positions around the point
   */
  findOptimalPosition(baseX, baseY, labelWidth, labelHeight, mapBounds) {
    // Try positions in order of preference: right, top-right, bottom-right, left, top-left, bottom-left, top, bottom
    const offsets = [
      { x: 5, y: -3, name: "right" }, // Right (default)
      { x: 5, y: -labelHeight - 3, name: "top-right" },
      { x: 5, y: 5, name: "bottom-right" },
      { x: -labelWidth - 5, y: -3, name: "left" },
      { x: -labelWidth - 5, y: -labelHeight - 3, name: "top-left" },
      { x: -labelWidth - 5, y: 5, name: "bottom-left" },
      { x: -labelWidth / 2, y: -labelHeight - 5, name: "top" },
      { x: -labelWidth / 2, y: 5, name: "bottom" },
    ];

    for (const offset of offsets) {
      const x = baseX + offset.x;
      const y = baseY + offset.y;

      // Check if within map bounds
      if (
        !isRectWithinBounds(
          { x, y, width: labelWidth, height: labelHeight },
          mapBounds,
          0
        )
      ) {
        continue;
      }

      // Check for collisions
      if (!this.hasCollision(x, y, labelWidth, labelHeight)) {
        return { x, y, position: offset.name };
      }
    }

    // If all positions collide, return null to skip rather than force-place
    return null;
  }
}

/**
 * Main GeoPDF generation function
 * MODIFIED: 2025-12-30 20:00 - File loading confirmed, investigating parcel rendering
 */
/**
 * The beacons a cluster's inset tag is tried beside. A tag is tried at many bearings, gaps, sizes and
 * turns around EACH of them, so the candidates grow with the cluster; on a plan drawn small enough that
 * 100+ beacons form one cluster that is millions of candidate objects built several times over (the
 * heap reached 4 GB and the server died). Beside a beacon in the middle of the cluster the tag is
 * always inside the cluster's own stands, never in the open ground it is looking for, so only the
 * beacons on the cluster's outline (its convex hull) are used once there are more than `limit` distinct
 * positions. A cluster of `limit` or fewer is returned as is.
 */
export function tagAnchorMembers(cluster, limit = 24) {
  const byPos = new Map()
  for (const m of cluster) {
    const k = Math.round(m.pos.x * 100) + ',' + Math.round(m.pos.y * 100)
    if (!byPos.has(k)) byPos.set(k, m)
  }
  const pts = [...byPos.values()]
  if (pts.length <= limit) return cluster
  const sorted = pts.sort((a, b) => a.pos.x - b.pos.x || a.pos.y - b.pos.y)
  const cross = (o, a, b) => (a.pos.x - o.pos.x) * (b.pos.y - o.pos.y) - (a.pos.y - o.pos.y) * (b.pos.x - o.pos.x)
  const half = (list) => {
    const h = []
    for (const p of list) {
      while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop()
      h.push(p)
    }
    h.pop()
    return h
  }
  return [...half(sorted), ...half([...sorted].reverse())]
}

// A render is one long synchronous stretch: between beacons and inset groups it hands the event loop a
// turn (yieldOrCancel) so a client that has gone away is noticed and the render stops. See utils/cancellation.js.
export { GENERATION_CANCELLED };

export async function generateGeoPDF(options, logger) {
  try {
    return await _generateGeoPDFInner(options, logger);
  } catch (topErr) {
    if (topErr?.name === GENERATION_CANCELLED) throw topErr;
    console.error(`TOP-LEVEL-ERROR: ${topErr?.message}\nSTACK: ${topErr?.stack?.slice(0, 1000)}`);
    throw topErr;
  }
}

async function _generateGeoPDFInner(options, logger) {
  let {
    parcels,
    beacons,
    annotations,
    outsideFigure, // Normalized Outside Figure boundary GeoJSON
    projection,
    extent,
    metadata,
    outputPath,
    outsideFigureData, // Full Outside Figure data with edges, constants, etc.
    beaconLabels, // UI's beacon-to-parcel mapping for consistent labeling
    scale,        // e.g. '1:2000' from intelligentPreview
    sheetSize,    // e.g. 'SI727_500x400' from intelligentPreview
    planType = null, // SI 727 plan type: 'general-developed' | 'general-undeveloped' | etc.
    tileExtent = null, // When set, override extent recalculation with this tile window {minY,maxY,minX,maxX}
    tileLabel = null,  // e.g. "Sheet 2 of 6" — added to title block when tiling
    sheetInfo = null,  // SI 727 Seventh Schedule (b): { sheetNumber, totalSheets }
    _forceMinDenominator = 0, // Internal: force scale above this denominator (scale step-up retry)
    _scaleUpAttempt = 0,      // Internal: how many scale step-ups have been attempted
    _sheetSizeUpAttempt = 0,  // Internal: how many paper-size escalations have been attempted
    _blockRoomAttempt = 0,    // Internal: block-room budget rung (see blockRoomFraction)
    _labelEscalationAttempt = 0, // Internal: how many label-crowding escalations attempted
    // NEW: True GeoPDF options
    trueGeoPDF = false, // Enable true Vector GeoPDF capabilities
    interactive = false, // Enable interactive features
    enableLayers = false, // Enable layer management
    enableMeasurements = false, // Enable measurement tools
  } = options;

  // Resolve the OUTSIDE FIGURE DATA "System : Lo NN°" label once, from the
  // project's central meridian (metadata.centralMeridian) / projection, and
  // stash it on outsideFigureData.constants.loSystem. Shared resolveLoSystem()
  // is the single source of truth with the DXF — a Lo 29 project must read
  // Lo 29, not the bare default.
  if (outsideFigureData && !outsideFigureData.constants?.loSystem) {
    outsideFigureData.constants = {
      ...(outsideFigureData.constants || {}),
      loSystem: resolveLoSystem(outsideFigureData, metadata, projection),
    };
  }

  // 3-v7: structured warnings collection, mirroring DXF's warnings.summary shape.
  const warnings = {};

  // Whether the scale was DECLARED by the surveyor (a real '1:NNN' string),
  // rather than auto-resolved. Detected exactly as the shared resolver does
  // (resolvePlanSheeting's declaredScale via `String(scale).match(...)`), so a
  // legacy { value, label } fixture object and an absent scale both keep the
  // auto path. A declared scale is NEVER stepped: the sheet escalates instead,
  // and at the largest sheet the renderer accepts residual overlaps rather than
  // silently redrawing at a different scale. Mirrors the DXF, whose block path
  // has no scale step-up at all (dxfGenerator.js:2287) and whose label path
  // deliberately skips the step-down for a declared scale (dxfGenerator.js:2234).
  const _scaleDeclared = /1\s*:\s*\d+/.test(String(scale ?? ''));

  logger.info("[PDFKit] 🎨 Starting GeoPDF generation...");
  logger.info("[PDFKit] 🔍 LabelingSystem import check:", {
    hasLabelingSystem: typeof LabelingSystem !== "undefined",
  });
  logger.info({
    msg: "[PDFKit] 📊 Input summary",
    parcels: parcels.features.length,
    beacons: beacons.features.length,
    annotations: annotations?.features?.length || 0,
    outsideFigure: outsideFigure?.features?.length || 0,
    projection,
    extent,
    hasOutsideFigureData: !!outsideFigureData,
    outsideFigureDataEdges: outsideFigureData?.edges?.length || 0,
  });

  if (beaconLabels && Array.isArray(beaconLabels)) {
    logger.info(
      `[PDFKit] 🏷️ Received ${beaconLabels.length} beacon labels from UI`
    );
    logger.info(
      `[PDFKit] 📋 Sample labels (first 3): ${JSON.stringify(
        beaconLabels.slice(0, 3)
      )}`
    );
  } else {
    logger.info(
      `[PDFKit] ⚠️ No beacon labels received from UI (beaconLabels is ${beaconLabels})`
    );
  }

  // Frontend already sends only the parcels/beacons relevant to this survey.
  // Spatial filtering via outsideFigureData.edges was incorrect — the edges array
  // contains traverse endpoint coords (not ordered polygon vertices), so the
  // reconstructed boundary failed point-in-polygon tests and removed everything.
  let filteredParcels = parcels;
  let filteredBeacons = beacons;
  // The Schedule of Areas lists stands only: a road digitised as a parcel is drawn but has no row (and the block
  // planner sizes the schedule, and the title, from this same list).
  const scheduleParcels = { ...(parcels ?? {}), features: (parcels?.features ?? []).filter((f) => !isRoadFeature(f)) };
  let calculatedExtent = extent;

  // Build outsideFigureBoundary for tick mark rendering only (not for filtering)
  let outsideFigureBoundary = null;
  if (outsideFigureData?.edges?.length > 0) {
    try {
      outsideFigureBoundary = outsideFigureData.edges.map((edge) =>
        normalizeCapeLoYX(edge.y, edge.x)
      );
      const first = outsideFigureBoundary[0];
      const last = outsideFigureBoundary[outsideFigureBoundary.length - 1];
      if (first[0] !== last[0] || first[1] !== last[1]) {
        outsideFigureBoundary.push([...first]);
      }
    } catch (error) {
      logger.warn({ msg: "⚠️ Could not build outsideFigureBoundary for tick marks", error: error.message });
    }
  }

  // ── Filter beacons: only those inside the outside figure polygon + 2m buffer ──
  if (outsideFigure?.features?.[0]?.geometry?.type === 'Polygon') {
    const _ofRing = outsideFigure.features[0].geometry.coordinates[0];
    const BUFFER_M = 2; // 2 metre buffer zone outside polygon

    // Build polygon ring in Cape Lo {y, x} (metres)
    const _polyPts = _ofRing.map(c => {
      const [y, x] = normalizeCapeLoYX(c[0], c[1]);
      return { y, x };
    });

    // Point-to-segment distance in metres
    const _distPtSeg = (py, px, ay, ax, by, bx) => {
      const dy = by - ay, dx = bx - ax;
      const lenSq = dy * dy + dx * dx;
      if (lenSq === 0) return Math.sqrt((py - ay) ** 2 + (px - ax) ** 2);
      const t = Math.max(0, Math.min(1, ((py - ay) * dy + (px - ax) * dx) / lenSq));
      const projY = ay + t * dy, projX = ax + t * dx;
      return Math.sqrt((py - projY) ** 2 + (px - projX) ** 2);
    };

    const _origCount = filteredBeacons.features.length;
    filteredBeacons = {
      ...filteredBeacons,
      features: filteredBeacons.features.filter(beacon => {
        const [bY, bX] = normalizeCapeLoYX(
          beacon.geometry.coordinates[0],
          beacon.geometry.coordinates[1]
        );

        // 1. Ray-casting point-in-polygon
        let inside = false;
        for (let i = 0, j = _polyPts.length - 1; i < _polyPts.length; j = i++) {
          const yi = _polyPts[i].x, yj = _polyPts[j].x; // X = Southing used as "y" in test
          const xi = _polyPts[i].y, xj = _polyPts[j].y; // Y = Westing used as "x" in test
          if ((yi > bX) !== (yj > bX) &&
              bY < ((xj - xi) * (bX - yi)) / (yj - yi) + xi) {
            inside = !inside;
          }
        }
        if (inside) return true;

        // 2. Within BUFFER_M of any polygon edge
        let minDist = Infinity;
        for (let i = 0; i < _polyPts.length - 1; i++) {
          const d = _distPtSeg(bY, bX,
            _polyPts[i].y, _polyPts[i].x,
            _polyPts[i + 1].y, _polyPts[i + 1].x);
          if (d < minDist) minDist = d;
        }
        return minDist <= BUFFER_M;
      }),
    };
    logger.info(`[PDFKit] 🔍 Beacon filter: ${_origCount} → ${filteredBeacons.features.length} (inside polygon + ${BUFFER_M}m buffer)`);
  }

  logger.info({
    msg: "[PDFKit] 📊 Render data summary",
    parcels: filteredParcels.features.length,
    beacons: filteredBeacons.features.length,
    hasBoundary: !!outsideFigureBoundary,
  });

  // Recalculate extent from parcels AND Outside Figure (frontend extent may be incorrect)
  // Collect ALL normalized coordinates first, then detect outliers before computing extent
  const _allYs = [];
  const _allXs = [];
  const _coordSources = []; // track source for diagnostics

  // Diagnostic: expose first parcel coord format
  const _fp = filteredParcels.features[0];
  logger.info({
    msg: "[PDFKit] 🔍 First parcel coord diagnostic",
    geomType: _fp?.geometry?.type,
    coordsLength: _fp?.geometry?.coordinates?.[0]?.length,
    firstCoord: _fp?.geometry?.coordinates?.[0]?.[0],
    coordType: typeof _fp?.geometry?.coordinates?.[0]?.[0],
    isArray: Array.isArray(_fp?.geometry?.coordinates?.[0]?.[0]),
  });

  // Include parcels in extent
  filteredParcels.features.forEach((parcel) => {
    if (parcel.geometry.type === "Polygon" && parcel.geometry.coordinates[0]) {
      let ring = parcel.geometry.coordinates[0];
      if (Array.isArray(ring) && ring.length === 1 && Array.isArray(ring[0]) && Array.isArray(ring[0][0])) {
        ring = ring[0];
      }
      ring.forEach((coord) => {
        const rawY = Array.isArray(coord) ? coord[0] : coord.y ?? coord[1];
        const rawX = Array.isArray(coord) ? coord[1] : coord.x ?? coord[0];
        const [y, x] = normalizeCapeLoYX(rawY, rawX);
        if (Number.isFinite(y) && Number.isFinite(x)) {
          _allYs.push(y);
          _allXs.push(x);
          _coordSources.push(parcel.properties.stand || 'unknown');
        }
      });
    }
  });

  // Include Outside Figure in extent
  if (outsideFigure?.features?.length > 0) {
    outsideFigure.features.forEach((feature) => {
      if (
        feature.geometry.type === "Polygon" &&
        feature.geometry.coordinates[0]
      ) {
        let _ofRing = feature.geometry.coordinates[0];
        if (Array.isArray(_ofRing) && _ofRing.length === 1 && Array.isArray(_ofRing[0]) && Array.isArray(_ofRing[0][0])) _ofRing = _ofRing[0];
        _ofRing.forEach((coord) => {
          const rawY = Array.isArray(coord) ? coord[0] : coord.y ?? coord[1];
          const rawX = Array.isArray(coord) ? coord[1] : coord.x ?? coord[0];
          const [y, x] = normalizeCapeLoYX(rawY, rawX);
          if (Number.isFinite(y) && Number.isFinite(x)) {
            _allYs.push(y);
            _allXs.push(x);
            _coordSources.push('OutsideFigure');
          }
        });
      }
    });
  }

  // ── OUTLIER DETECTION ──────────────────────────────────────────────────
  // Use IQR-based method: exclude coordinates beyond 3× IQR from median.
  // This prevents a single bad parcel coordinate from blowing up the extent
  // (e.g. one vertex 238km away making all content microscopic).
  function filterOutliers(values, label) {
    if (values.length < 4) return values;
    const sorted = [...values].sort((a, b) => a - b);
    const q1 = sorted[Math.floor(sorted.length * 0.25)];
    const q3 = sorted[Math.floor(sorted.length * 0.75)];
    const iqr = q3 - q1;
    // Use 3× IQR fence, but minimum fence of 5000m to avoid over-filtering tight clusters
    const fence = Math.max(iqr * 3, 5000);
    const lo = q1 - fence;
    const hi = q3 + fence;
    const filtered = values.filter(v => v >= lo && v <= hi);
    const removed = values.length - filtered.length;
    if (removed > 0) {
      logger.warn({
        msg: `[PDFKit] ⚠️ Outlier detection removed ${removed} ${label} coordinates`,
        q1, q3, iqr, fence: fence.toFixed(0), lo: lo.toFixed(0), hi: hi.toFixed(0),
        totalCoords: values.length, kept: filtered.length, removed,
      });
    }
    return filtered.length >= 4 ? filtered : values; // fallback to unfiltered if too aggressive
  }

  const _cleanYs = filterOutliers(_allYs, 'Y');
  const _cleanXs = filterOutliers(_allXs, 'X');

  let minY = Math.min(..._cleanYs);
  let maxY = Math.max(..._cleanYs);
  let minX = Math.min(..._cleanXs);
  let maxX = Math.max(..._cleanXs);

  // Aspect ratio sanity check: if one dimension is > 50× the other, warn loudly
  const _rawWidth = maxY - minY;
  const _rawHeight = maxX - minX;
  const _aspectRatio = _rawWidth > 0 && _rawHeight > 0 ? Math.max(_rawWidth / _rawHeight, _rawHeight / _rawWidth) : 1;
  if (_aspectRatio > 50) {
    logger.error({
      msg: `[PDFKit] 🚨 EXTREME aspect ratio ${_aspectRatio.toFixed(0)}:1 — extent may still contain outliers`,
      yRange: `${minY.toFixed(0)} to ${maxY.toFixed(0)} (${_rawWidth.toFixed(0)}m)`,
      xRange: `${minX.toFixed(0)} to ${maxX.toFixed(0)} (${_rawHeight.toFixed(0)}m)`,
    });
  }

  calculatedExtent = { minY, maxY, minX, maxX };

  // When rendering a specific tile, override the full-township extent with
  // the tile's ground window so all transforms are clamped to that sheet.
  if (tileExtent) {
    calculatedExtent = {
      minY: tileExtent.minY,
      maxY: tileExtent.maxY,
      minX: tileExtent.minX,
      maxX: tileExtent.maxX,
    };
    logger.info({
      msg: '[PDFKit] 🗺️ Tile extent override applied',
      tileLabel,
      tileExtent: calculatedExtent,
    });
  }

  logger.info({
    msg: "[PDFKit] 📐 Recalculated extent from parcels + Outside Figure",
    extent: calculatedExtent,
    width: maxY - minY,
    height: maxX - minX,
    totalCoords: _allYs.length,
    aspectRatio: _aspectRatio.toFixed(1),
  });

  // The figure's real outline, kept before outsideFigureBoundary becomes a rectangle below: the abutting base
  // parcels are judged against the outline's own sides (a sheet's outline, on a multi-sheet plan).
  const _figureOutline = (() => {
    let ring = outsideFigure?.features?.[0]?.geometry?.coordinates?.[0];
    if (Array.isArray(ring) && ring.length === 1 && Array.isArray(ring[0]?.[0])) ring = ring[0];
    if (Array.isArray(ring) && ring.length >= 4) return ring.map((c) => (Array.isArray(c) ? normalizeCapeLoYX(Number(c[0]), Number(c[1])) : normalizeCapeLoYX(Number(c?.y), Number(c?.x))));
    return Array.isArray(outsideFigureBoundary) ? outsideFigureBoundary.map((c) => [...c]) : null;
  })();

  // Rebuild outsideFigureBoundary as the bounding-box rectangle of ALL parcel geometry.
  // The 4 OFD edge endpoints form a sparse polygon that doesn't cover the full drawn
  // parcel area — blocks placed "outside" those 4 points still land on top of parcel lines.
  // Using the full extent bbox as the exclusion polygon ensures the block placement engine
  // rejects any slot that overlaps the drawn map area.
  // The bbox is a closed 5-point rectangle in geographic coords [Y, X].
  if (Number.isFinite(minY) && Number.isFinite(maxY) && Number.isFinite(minX) && Number.isFinite(maxX)) {
    outsideFigureBoundary = [
      [minY, minX],
      [maxY, minX],
      [maxY, maxX],
      [minY, maxX],
      [minY, minX], // close
    ];
    const _bboxMsg = `outsideFigureBoundary bbox: Y:${minY.toFixed(1)}-${maxY.toFixed(1)}, X:${minX.toFixed(1)}-${maxX.toFixed(1)}, pts:${outsideFigureBoundary.length}`;
    logger.info({ msg: "[PDFKit] 📐 outsideFigureBoundary rebuilt as extent bbox", bbox: _bboxMsg });
  }

  // The schedule/tick collision-avoidance polygon (mapFeatureBounds.pdfPoints,
  // fed to buildPlannerObstacles as `outsideFigure`) has historically only
  // recognized the figure via this literal `outsideFigure` GeoJSON field —
  // unlike outsideFigureBoundary above, it never fell back to the rebuilt
  // extent bbox. When outsideFigure is absent, synthesize an equivalent
  // GeoJSON Polygon from outsideFigureBoundary (the full-coverage extent
  // bbox rebuilt just above, not the sparse 4-point OFD-edges polygon) so
  // every downstream consumer of `outsideFigure` — schedule/tick-mark
  // collision avoidance, beacon filtering, map positioning — sees a real
  // figure instead of treating the whole map as empty space.
  if (!(outsideFigure?.features?.length > 0) && outsideFigureBoundary?.length >= 4) {
    outsideFigure = {
      type: 'FeatureCollection',
      features: [{
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: [outsideFigureBoundary] },
        properties: {},
      }],
    };
    logger.info('[PDFKit] 🗺️  No outsideFigure supplied — using the extent bbox as the collision-avoidance figure boundary');
  }

  // Shared sheeting ladder — the SAME resolver dxfGenerator consults, so PDF
  // and DXF cannot resolve different scales for the same survey. It encodes all
  // three rules in order: Reg 32(3) mandate → surveyor-declared scale → auto-fit.
  //
  // Escalation tightens the BUDGET rather than pinning the scale: we only ever
  // escalate because the blocks would not fit, so the retry demands more than
  // the default 25% reserve and lets the resolver pick from its ladder as
  // normal. The DXF applies the identical rule, so both use the SAME BUDGET AT
  // A GIVEN ATTEMPT NUMBER -- that much holds by construction. It does not
  // follow that they land together: the two measure block placement
  // differently and can need different escalation counts.
  // See BLOCK_ROOM_BUDGETS in app-shared/planSheeting.js.
  const _blockRoomFraction = blockRoomFraction(_blockRoomAttempt);
  const _resolvePass = (topologyGatedFraction) => resolvePlanSheeting({
    extentM: {
      widthM: calculatedExtent.maxY - calculatedExtent.minY,
      heightM: calculatedExtent.maxX - calculatedExtent.minX,
    },
    parcels,
    planType,
    declaredScale: parseInt(String(scale ?? '').match(/1\s*:\s*(\d+)/)?.[1] || '0', 10) || null,
    declaredSheet: sheetSize || null,
    figureMaxFraction: _blockRoomFraction,
    topologyGatedFraction,
  });
  // TOPOLOGY GATE — the single shared certifier both renderers consult (see the
  // DXF side). When the whitespace zones carved by the actual outside-figure
  // edges hold the schedule at this sheet's drawing-area fraction, re-resolve
  // with TOPOLOGY_GATED_FRACTION so the finer scale is admitted. Certified with
  // the same gate inputs as DXF, so PDF and DXF/.gpkg cannot disagree on whether
  // the gate opens.
  let _sheeting = _resolvePass(undefined);
  if (_blockRoomAttempt === 0 && outsideFigureData?.edges?.length >= 3 && !String(scale ?? '').match(/1\s*:\s*(\d+)/)) {
    const _contentMm = sheetContentMm(sheetSize || 'SI727_1000x800');
    if (_contentMm) {
      const _gatePolygon = outsideFigureData.edges.map((e) => ({ x: e.x, y: e.y }));
      const _contentWM = _contentMm.width;   // mmToGround(mm, 1000) === mm — but keep explicit for parity reads
      const _contentHM = _contentMm.height;
      const _topologyCert = certifyTopologyGate({
        polygon: _gatePolygon,
        contentMeters: { width: _contentWM, height: _contentHM },
        scheduleMeters:    { width: 260 * 0.352778, height: 100 * 0.352778 },
        bufferMeters:      40 * 0.352778,
        tableMinWidthMeters: 260 * 0.352778,
        scanStepMeters:    20 * 0.352778,
      });
      if (_topologyCert.certified) {
        logger.info(
          `[PDFKit] Topology gate: ${_topologyCert.zoneCount} zone(s), ` +
          `${_topologyCert.ratio.toFixed(1)}× schedule area — opening 0.98 gate`
        );
        _sheeting = _resolvePass(TOPOLOGY_GATED_FRACTION);
      }
    }
  }
  if (_blockRoomAttempt > 0) {
    logger.info(
      `[PDFKit] 📐 Block-room retry ${_blockRoomAttempt}: figure budget tightened to ${_blockRoomFraction} of the drawing area`,
    );
  }

  // Select appropriate page size per SI 727 Section 62. The resolver's best
  // candidate names the sheet, rather than selectPageSize's hardcoded
  // "fits at ≤1:5000" rule.
  //
  // A declared sheet is a starting point, not a cap — see sheetLadder() in
  // app-shared/planSheeting.js. Now that the figure is drawn at its true size
  // rather than fitted to the box, a sheet too small for the honoured scale
  // would push the figure off the page, so fall through to the smallest
  // candidate that actually fits.
  const _declaredSheetFits = sheetSize
    && _sheeting.candidates.some((c) => c.sheetSize === sheetSize && !c.needsTiling);
  const _resolvedSheetName = (sheetSize && !_declaredSheetFits)
    ? (_sheeting.candidates[0]?.sheetSize ?? sheetSize)
    : (sheetSize || _sheeting.candidates[0]?.sheetSize);
  if (sheetSize && !_declaredSheetFits) {
    logger.info(
      `[PDFKit] 📐 Declared sheet ${sheetSize} cannot fit the figure at the honoured scale — escalating to ${_resolvedSheetName}`,
    );
  }
  const pageSize = selectPageSize(calculatedExtent, logger, _resolvedSheetName, scale);

  // The candidate for the sheet actually being rendered. Authoritative: the
  // enlargement pass in calculateOptimalScale is skipped for it, so PDF cannot
  // drift finer than the shared answer DXF is using.
  const _sheetingPick = _sheeting.candidates.find((c) => c.sheetSize === pageSize.code)
                     ?? _sheeting.candidates[0]
                     ?? null;
  if (_sheetingPick) {
    logger.info(`[PDFKit] 📐 Shared sheeting: ${_sheetingPick.reason}`);
  }

  // Create PDF document
  const pdfDoc = new PDFDocument({
    size: pageSize.size,
    layout: "portrait",
    margin: 0,
    info: {
      Title: tileLabel
        ? `${metadata?.title || "Survey Plan"} — ${tileLabel}`
        : (metadata?.title || "Survey Plan"),
      Author: metadata?.surveyor || "SurveyPro",
      Creator: "SurveyPro v1.0 - PDFKit GeoPDF Generator (SI 727 Compliant)",
      Producer: "SurveyPro",
      Subject: `Survey Plan - ${pageSize.name}`,
      CreationDate: new Date(),
    },
  });

  // Text below the sheet is clipped by it, never moved onto a page of its own (see pinPageToSheet).
  pinPageToSheet(pdfDoc);

  // Tests/DXF ask for the drawing as page-space operations; the recorder forwards every call, so the PDF is unchanged.
  const _recorder = options.recordOps ? recordPdfOps(pdfDoc) : null;
  // Every label and line in black; outside the recorder so the DXF written from its ops is black too.
  const doc = blackInk(_recorder ? _recorder.doc : pdfDoc);
  if (!_recorder) pdfDoc.layer = function () { return this; };

  // Add georeferencing metadata
  addGeoreferencingMetadata(doc, projection, calculatedExtent);

  // ENHANCEMENT: Initialize True GeoPDF capabilities if requested
  let trueGeoPDFGenerator = null;
  let layerManager = null;
  let adaptiveRenderer = null;

  if (trueGeoPDF) {
    logger.info("[PDFKit] 🚀 Initializing True GeoPDF capabilities...");

    // Initialize enhanced components
    trueGeoPDFGenerator = new TrueGeoPDFGenerator(
      doc,
      projection,
      calculatedExtent
    );
    layerManager = new LayerManager();
    adaptiveRenderer = new AdaptiveRenderer();

    // Add layers with interactive capabilities
    layerManager.addLayer(
      "parcels",
      filteredParcels.features.map(
        (parcel) =>
          new GeospatialFeature(parcel.geometry, parcel.properties, "parcels")
      ),
      {
        interactive: interactive,
        scaleDependent: true,
        zIndex: 10,
      }
    );

    layerManager.addLayer(
      "beacons",
      filteredBeacons.features.map(
        (beacon) =>
          new GeospatialFeature(beacon.geometry, beacon.properties, "beacons")
      ),
      {
        interactive: interactive,
        zIndex: 20,
      }
    );

    if (outsideFigure?.features?.length > 0) {
      layerManager.addLayer("outsideFigure", outsideFigure.features, {
        interactive: false,
        zIndex: 5,
      });
    }

    logger.info("[PDFKit] ✅ True GeoPDF layers initialized");
  }

  // Calculate map bounds (main for blocks, figure for map features)
  const pageWidth = pageSize.size[0];
  const pageHeight = pageSize.size[1];
  const boundaries = calculateMapBounds(pageWidth, pageHeight);
  const mapBounds = boundaries.main; // For blocks and tables
  let figureBounds = boundaries.figure; // For parcels, beacons, outside figure (will be adjusted)

  // Measurer signature matches block-definitions.js' computeScheduleColumnWidths
  // contract: (text, fontSize) => widthInPt. Headers render in Helvetica-Bold,
  // body in Helvetica, matching drawScheduleOfAreasSingleColumn. Hoisted BEFORE
  // the figure-box sizing so the alignment decision (chooseFigureAlignX) can see
  // the measured schedule width — 'left' alignment is only chosen when the
  // centered side columns are too narrow for this exact table.
  const _pdfScheduleMeasurer = buildPdfScheduleMeasurer(doc, 6, 7);
  const _scheduleColumnWidthsPt = (() => {
    try {
      // 3-v8 follow-up: exclude the Outside Figure parcel from the measurer
      // input. DXF already filters it (dxfGenerator.surveyedFeatures), and the
      // PDF schedule itself only ever renders stand rows — so the OF row was
      // inflating column 1 to ~91 pt ("OUTSIDE FIGURE M1686") without ever
      // being drawn, which caused the planner to see a wider schedule on PDF
      // than DXF and place it differently.
      const _scheduleRows = scheduleParcels.features.filter(f => {
        const st = String(f.properties?.stand || '').toLowerCase();
        return !f.properties?.isOutsideFigure && !st.includes('outside figure');
      });
      const _rawWidths = computeScheduleColumnWidths({
        dataRows: _scheduleRows.map(extractScheduleRow),
        headerFontSize: BLOCKS.SCHEDULE_OF_AREAS.singleColumn.headerFontSize,
        bodyFontSize:   BLOCKS.SCHEDULE_OF_AREAS.singleColumn.fontSize,
        measureText:    _pdfScheduleMeasurer,
      });
      // STAND No. / AREAS SQUARE METRES pinned to fixed widths; the remaining
      // 4 columns split what's left of the 15cm target equally.
      return layoutScheduleColumnsFixedStandArea(_rawWidths, SCHEDULE_TARGET_WIDTH_PT);
    } catch (e) {
      logger.warn?.(`[PDFKit] computeScheduleColumnWidths fell back to static: ${e.message}`);
      return null;   // planner falls back to static via the Task 4 guard
    }
  })();

  // The band actually reserved below; the planner polygon needs it to sit where
  // the figure is really drawn (see buildPlannerObstacles' figureTop).
  let _titleBandApplied = 0;
  let _figureClearPt = 0;
  // The room the figure has with NO title band above it (set in the band block below); used to seat the figure
  // beside the title instead of under it when the declared scale leaves it too tall for the room under the band.
  let _figureRoomNoBand = null;

  // ── Reserve a top band for the title block; fit the outside figure below it ──
  // The title block (GENERAL PLAN / of / SHEET / designation / figure description
  // / Vide) is a single cohesive block at top-center. Inset the figure's drawing
  // area below its measured height so the figure is scaled + positioned clear of
  // every title element (deterministic — no escalation churn). calculateOptimalScale
  // and transformCoords both fit the figure into figureBounds, so insetting here
  // drives both the scale and the on-page position.
  {
    const _titleBandH = calculateTitleBlockHeight(doc, metadata, outsideFigureData, mapBounds, logger, parcels, sheetInfo);
    // The band has to clear the map furniture as well as the title, because the
    // planner seats the scale bar + north arrow immediately below the title (see
    // mapFurnitureMetrics). Reserving title-only used to leave the bar's top edge
    // 10pt ABOVE the figure's top edge — the bar printed inside the figure, and on
    // a busy plan the engine could not find it a legal slot at all and fell back to
    // a relaxed scan. Clearing the furniture too costs figure height; that is the
    // trade the user asked for, and it is the same trade the title band already
    // makes.
    const _FURNITURE_CLEARANCE = titleBandHeight(_titleBandH);
    const _band = Math.min(_FURNITURE_CLEARANCE, figureBounds.height * 0.5);
    _titleBandApplied = _band;
    // Clear paper between the figure and the left, right and bottom margins: the
    // figure's polygon and its beacons must not touch the drawing margin. (The top
    // is the title band.) Matches FIGURE_MARGIN_MM in the shared resolver, which
    // chose the scale with this inset already taken out of the area.
    _figureClearPt = FIGURE_MARGIN_MM * MM_TO_PT;
    // Same shape as the banded box (clear paper left, right and bottom, none at the top: the planner's figureTop
    // formula assumes exactly that), with a band of zero.
    _figureRoomNoBand = {
      x: figureBounds.x + _figureClearPt,
      y: figureBounds.y,
      width: figureBounds.width - 2 * _figureClearPt,
      height: figureBounds.height - _figureClearPt,
    };
    figureBounds = {
      x: figureBounds.x + _figureClearPt,
      y: figureBounds.y + _band,
      width: figureBounds.width - 2 * _figureClearPt,
      height: figureBounds.height - _band - _figureClearPt,
    };
    logger.info(`[PDFKit] 📐 Reserved ${_band.toFixed(0)}pt title band (title ${_titleBandH.toFixed(0)}pt + furniture ${mapFurnitureMetrics(1).height.toFixed(0)}pt) — figure fitted below (figureBounds.y=${figureBounds.y.toFixed(0)}, h=${figureBounds.height.toFixed(0)})`);
  }

  // The dynamic X-offset block that used to sit here is gone. It nudged the
  // figure horizontally and then clamped it inside mapBounds -- but now that
  // calculateMapBounds returns the full available area as `figure`, the clamp
  // always resolved back to mapBounds.x, so the offset was always 0 while the
  // log still announced one as applied. Horizontal placement is decided by the
  // alignX rule in the figure-box sizing block below.


  // Calculate optimal scale based on extent and adjusted figure area.
  // _forceMinDenominator forces the scale above a given denominator (used when
  // a previous render reported needsScaleUp and the caller retries with a higher scale).
  // There is no Reg 32(3) mandate any more: the old developed-township 1:500
  // area-majority rule was removed, and the shared resolver is the sole scale
  // authority (legibility + sheet fit), so nothing forces a plan to 1:500 here.
  const optimalScale = calculateOptimalScale(
    calculatedExtent,
    figureBounds,
    logger,
    scale,
    _forceMinDenominator,
    planType,
    // Only authoritative on the first pass: a block-placement retry
    // (_forceMinDenominator > 0) must be free to step past the shared answer.
    _forceMinDenominator > 0 ? 0 : (_sheetingPick?.scaleDenominator ?? 0),
    // The sheet actually being rendered, so the auto branch measures the
    // canonical available area rather than the caller's figureBounds.
    pageSize.code || null,
    // Same tightened budget the resolver just used, so this fallback branch
    // cannot hand back the room the escalation was meant to buy.
    _blockRoomFraction,
  );

  // ── Figure too tall for the room under the title band at this scale: seat the title BESIDE it ──
  // The scale is the surveyor's (or the shared resolver's) and is never stepped up for this. When the figure at
  // that scale is taller than the room below the title band but fits the drawing margin without the band, the
  // band is dropped and the figure takes the whole height; the title block then has no slot above the figure (it
  // would overlap it) and _findTitleSlot seats it on the free paper beside the figure. Measured on the Nil General
  // Plan: figure 1,887 pt tall, room under the band 1,830 pt, room without it 1,928 pt.
  let _titleBeside = false;
  if (_figureRoomNoBand && _titleBandApplied > 0) {
    const _figHpt = (calculatedExtent.maxX - calculatedExtent.minX) / optimalScale.value * 1000 * MM_TO_PT;
    if (_figHpt > figureBounds.height + 0.5 && _figHpt <= _figureRoomNoBand.height + 0.5) {
      logger.info(`[PDFKit] 📐 Figure is ${_figHpt.toFixed(0)}pt tall at 1:${optimalScale.value}, room under the ${_titleBandApplied.toFixed(0)}pt title band is ${figureBounds.height.toFixed(0)}pt: band dropped, title seated beside the figure`);
      figureBounds = { ..._figureRoomNoBand };
      _titleBandApplied = 0;
      _titleBeside = true;
    }
  }

  // ── Size the figure box from the resolved scale ──
  // sizeFigureBox (geometry.js) holds the alignment rule that keeps the drawn
  // figure coincident with the shared planner search polygon. The alignment is
  // chosen HERE from the measured schedule width (hoisted above): centred when
  // the centred side column can hold the Schedule of Areas, left for dense
  // general plans where the schedule needs the whole right-hand column —
  // otherwise block placement fails at the surveyor's scale and the renderer
  // silently steps up (regression: 1:750 → 1:1000).
  const _scheduleWidthPt = _scheduleColumnWidthsPt?.length
    ? _scheduleColumnWidthsPt.reduce((s, w) => s + w, 0)
    : null;
  const figAlignX = chooseFigureAlignX({
    figureWidthPt:    (calculatedExtent.maxY - calculatedExtent.minY) / optimalScale.value * 1000 * MM_TO_PT,
    mapBoundsWidthPt: mapBounds.width,
    scheduleWidthPt:  _scheduleWidthPt,
  });
  {
    const fig = sizeFigureBox({
      figureBounds,
      optimalScaleValue: optimalScale.value,
      calculatedExtent,
      alignX: figAlignX,
    });
    // The shared resolver fits the figure into a drawing area less an ESTIMATED title band (55 mm); the band
    // actually reserved above is measured, and on a General Plan with a long title it is twice that. Where
    // the figure at the resolved scale is taller than the room really left, it would run past the figure's
    // clearance and out of the drawing space (Maglas at 1:500: 13 pt past the bottom edge, over the record
    // statement). The resolver cannot know the band, so step the scale up one rung here, as the block
    // overflow path does. A surveyor-declared scale is honoured (the sheet escalates instead).
    // Only on a sheet of a multi-sheet plan: its DXF is drawn from the PDF's own pages, so the two cannot
    // disagree. A single-sheet DXF resolves its scale by itself, and a PDF-only step-up would split the
    // two formats (planSheeting.parity.test.js).
    if (sheetInfo && fig.vSlack < -1 && !_scaleDeclared && _scaleUpAttempt < MAX_FIGURE_FIT_STEPS) {
      const _i = SI727_PRESCRIBED_SCALES.findIndex((s) => s.value === optimalScale.value);
      const _next = _i !== -1 ? SI727_PRESCRIBED_SCALES[_i + 1] : null;
      if (_next) {
        logger.warn(
          `[PDFKit] 📏 Figure at ${optimalScale.label} is ${(-fig.vSlack / MM_TO_PT).toFixed(1)}mm taller than the room under the title band — ` +
          `stepping up to ${_next.label}`
        );
        return await _generateGeoPDFInner({
          ...options,
          _forceMinDenominator: optimalScale.value,
          _scaleUpAttempt: _scaleUpAttempt + 1,
          _sheetSizeUpAttempt,
        }, logger);
      }
    }
    figureBounds = {
      x: fig.x,
      y: fig.y,
      width: fig.width,
      height: fig.height,
      insetFactor: 0,
      alignX: fig.alignX,
    };

    logger.info({
      msg: '[PDFKit] 📐 Figure box sized from the scale',
      scale: optimalScale.label,
      figure: `${(fig.width / MM_TO_PT).toFixed(1)}mm × ${(fig.height / MM_TO_PT).toFixed(1)}mm`,
      slack: `${(fig.hSlack / MM_TO_PT).toFixed(1)}mm × ${(fig.vSlack / MM_TO_PT).toFixed(1)}mm`,
      alignX: fig.alignX,
      scheduleWidthPt: _scheduleWidthPt,
    });
  }

  logger.info({
    msg: "[PDFKit] 📐 Layout calculated",
    pageSize: pageSize.name,
    scale: optimalScale.label,
    mainBoundary: {
      width: `${(mapBounds.width / MM_TO_PT).toFixed(1)}mm`,
      height: `${(mapBounds.height / MM_TO_PT).toFixed(1)}mm`,
    },
    figureBoundary: {
      x: `${figureBounds.x.toFixed(1)}pt`,
      width: `${(figureBounds.width / MM_TO_PT).toFixed(1)}mm`,
      height: `${(figureBounds.height / MM_TO_PT).toFixed(1)}mm`,
    },
    extentSize: {
      width: `${(calculatedExtent.maxY - calculatedExtent.minY).toFixed(2)}m`,
      height: `${(calculatedExtent.maxX - calculatedExtent.minX).toFixed(2)}m`,
    },
    filteredData: {
      parcels: filteredParcels.features.length,
      beacons: filteredBeacons.features.length,
    },
  });

  // ============================================================================
  // UNIFIED Z-ORDER COLLISION REGISTRY
  // ============================================================================
  // Tracks ALL rendered elements across Z-order layers to prevent overlaps:
  // Layer 1: Outside Figure (boundary + vertex beacons + vertex labels)
  // Layer 2: Parcel boundaries (black lines)
  // Layer 3: Beacons (circles + labels inside parcels)
  // Layer 4: Stand numbers (large labels at centroids)
  // Layer 5: Tick marks (crosses + Y/X coordinate labels)
  // Layer 6: Text overlays (Title Block, Schedule, etc.)
  // Layer 7: Map insets (detail views)

  const zOrderCollisionRegistry = {
    layer1_outsideFigure: [],
    layer2_parcelBoundaries: [],
    layer3_beacons: [],
    layer4_standNumbers: [],
    layer5_tickMarks: [],
    layer6_textOverlays: [],
    layer7_insets: [],

    // Register element with bounds
    register: function (layer, bounds, name, type = "unknown") {
      const entry = {
        name: name,
        type: type,
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height,
        layer: layer,
        timestamp: Date.now(),
      };

      const layerName = this._getLayerName(layer);
      this[`layer${layer}_${layerName}`].push(entry);
      return entry;
    },

    _getLayerName: function (layer) {
      const names = {
        1: "outsideFigure",
        2: "parcelBoundaries",
        3: "beacons",
        4: "standNumbers",
        5: "tickMarks",
        6: "textOverlays",
        7: "insets",
      };
      return names[layer] || "unknown";
    },

    // Check collision against specific layers or all previous layers
    checkCollision: function (
      testRect,
      buffer = 5,
      checkLayers = "all-previous",
      currentLayer = 7
    ) {
      let layersToCheck = [];

      if (checkLayers === "all-previous") {
        // Check all layers rendered before current layer
        layersToCheck = Array.from(
          { length: currentLayer - 1 },
          (_, i) => i + 1
        );
      } else if (checkLayers === "all") {
        layersToCheck = [1, 2, 3, 4, 5, 6, 7];
      } else if (Array.isArray(checkLayers)) {
        layersToCheck = checkLayers;
      }

      for (const layerNum of layersToCheck) {
        const layerName = this._getLayerName(layerNum);
        const items = this[`layer${layerNum}_${layerName}`];

        for (const item of items) {
          const overlap = !(
            testRect.x + testRect.width + buffer < item.x ||
            testRect.x > item.x + item.width + buffer ||
            testRect.y + testRect.height + buffer < item.y ||
            testRect.y > item.y + item.height + buffer
          );

          if (overlap) {
            return {
              collision: true,
              with: item.name,
              layer: layerNum,
              layerName: layerName,
              type: item.type,
            };
          }
        }
      }

      return { collision: false };
    },

    // Get statistics
    getStats: function () {
      return {
        layer1_outsideFigure: this.layer1_outsideFigure.length,
        layer2_parcelBoundaries: this.layer2_parcelBoundaries.length,
        layer3_beacons: this.layer3_beacons.length,
        layer4_standNumbers: this.layer4_standNumbers.length,
        layer5_tickMarks: this.layer5_tickMarks.length,
        layer6_textOverlays: this.layer6_textOverlays.length,
        layer7_insets: this.layer7_insets.length,
        total:
          this.layer1_outsideFigure.length +
          this.layer2_parcelBoundaries.length +
          this.layer3_beacons.length +
          this.layer4_standNumbers.length +
          this.layer5_tickMarks.length +
          this.layer6_textOverlays.length +
          this.layer7_insets.length,
      };
    },
  };

  logger.info(
    "[PDFKit] 🎯 Initialized unified Z-order collision registry (7 layers)"
  );

  // Initialize collision detector for intelligent label placement
  const collisionDetector = new LabelCollisionDetector();

  // Draw main map border
  doc.layer('MARGIN_GUIDES');
  drawMapBorder(doc, mapBounds);

  // Draw figure boundary (optional visual guide - can be removed for production)
  // doc.save();
  // doc.strokeColor('#CCCCCC').lineWidth(0.5).rect(figureBounds.x, figureBounds.y, figureBounds.width, figureBounds.height).stroke();
  // doc.restore();

  // Initialize InsetManager for map insets (short edges, complex details)
  const insetManager = new InsetManager(logger);

  // RENDERING ORDER (Professional Cadastral Standard):
  // 1. Outside Figure polygon (background layer - red boundary + vertex beacons + vertex labels)
  // 2. Parcel boundaries (no labels)
  // 3. Stand/Parcel numbers (large, bold, at centroids)
  // 4. Beacons with labels (inside parcels, excluding Outside Figure vertices)
  // 5. Edge labels (distance + direction, rotated, with inset support)
  // 6. Map insets (rendered in margins at end)
  // 7. Text overlays (Title Block, Schedule, etc.) - rendered LAST to stay on top

  // The vertex labeller only runs when the figure carries properties.vertices.
  // When it does not, the figure's beacons fell through to the general beacon
  // labeller, which knows nothing of the polygon and put M18/M21/M22/M25 inside
  // it. Name the vertices from the beacons that sit on them so they take the
  // outside-the-polygon path (and are excluded from the general one below).
  {
    const _ofFeat = outsideFigure?.features?.[0];
    const _ofRing = _ofFeat?.geometry?.type === "Polygon" ? _ofFeat.geometry.coordinates?.[0] : null;
    if (_ofFeat && _ofRing?.length >= 4 && !_ofFeat.properties?.vertices?.length) {
      const _ring = _ofRing.slice(0, -1);
      const _named = _ring.map((c) => {
        const b = (filteredBeacons?.features || []).find((f) => {
          const g = f.geometry?.coordinates;
          return g && f.properties?.name && ((Math.abs(g[0] - c[0]) < 0.6 && Math.abs(g[1] - c[1]) < 0.6) || (Math.abs(g[0] - c[1]) < 0.6 && Math.abs(g[1] - c[0]) < 0.6));
        });
        return b ? { name: b.properties.name } : null;
      });
      if (_named.every(Boolean)) {
        _ofFeat.properties = { ...(_ofFeat.properties || {}), vertices: _named };
      }
    }
  }

  // What the label routines placed, for the label regression gate (and for
  // anyone asking "how did the labelling do on this plan?").
  const labelMetrics = {
    vertexLabels: [],        // outside-figure vertex labels: distance from point, straddles figure
    insetLabels: [],         // "Inset N" labels: gap, size, turn, road direction, stands touched
    crampedLetters: 0,       // in-parcel letters that did not fit cleanly
    insetClusters: 0,        // ... of which went to an inset (clusters)
    insetBlocks: 0,          // inset blocks on the sheet (a block holds up to 4 clusters)
    crampedInPlace: 0,       // ... of which were drawn in place anyway (inset cap reached)
    minSuffixFont: Infinity, // smallest in-parcel letter drawn
    lettersOverLines: [],    // in-parcel letters drawn with a boundary line through the glyph
    lettersDrawn: 0,
  };
  // Road names as drawn (centre, turn, fitted lettering size): an inset label is
  // lettered at the size of the nearest one, so it reads as part of that road.
  const roadNameLabels = [];

  // Step 1: Render Outside Figure boundary FIRST (as background layer)
  // This includes: red boundary line, beacon circles at vertices, and vertex labels outside polygon
  doc.layer('OUTSIDE_FIGURE');
  renderOutsideFigureBoundary(
    doc,
    outsideFigure,
    calculatedExtent,
    figureBounds,
    logger,
    optimalScale,
    labelMetrics
  );

  // Extract Outside Figure vertex names to exclude from beacon rendering (they're already labeled by vertex labels)
  const outsideFigureVertexNames = new Set();
  if (
    outsideFigure &&
    outsideFigure.features &&
    outsideFigure.features.length > 0
  ) {
    const feature = outsideFigure.features[0];
    if (feature.properties && feature.properties.vertices) {
      feature.properties.vertices.forEach((v) => {
        if (v.name && v.name !== "Unknown") {
          outsideFigureVertexNames.add(v.name);
        }
      });
      logger.info(
        `[PDFKit] 🚫 Excluding ${
          outsideFigureVertexNames.size
        } Outside Figure vertices from beacon rendering: ${Array.from(
          outsideFigureVertexNames
        ).join(", ")}`
      );
    }
  }

  // NOTE: Tick marks are rendered later (after block positions calculated) to avoid title block collision

  // Step 2: Render parcel boundaries with labels (registers short edges for insets)
  if (
    filteredParcels &&
    filteredParcels.features &&
    filteredParcels.features.length > 0
  ) {
    // eslint-disable-next-line no-var
  doc.layer('PARCELS');
    var parcelRenderResult = renderParcels(
      doc,
      filteredParcels,
      calculatedExtent,
      figureBounds,
      collisionDetector,
      optimalScale,
      logger,
      insetManager,
      outsideFigureBoundary,
      metadata?.planType || 'general-undeveloped'
    );
  }

  // Stand-number rectangles actually drawn, so coordinate crosses can avoid
  // them the way dxfGenerator.js avoids its own. Empty when parcels were not
  // rendered, which simply means nothing to dodge.
  const _standLabelRects = parcelRenderResult?.standLabelRects ?? [];

  // Step 2b: Adjoining features (roads / servitudes / contiguous neighbours) from
  // the per-subject side annotations. Drawn AFTER the parcel & outside-figure
  // boundaries but BEFORE beacons, so the beacon circles knock out any strip/stub
  // lines underneath — the same z-order the diagram uses. Roads are LABEL-ONLY on
  // general plans (no burnt-sienna fill); servitudes keep the blue defined-width
  // strip and contiguous neighbours the dashed outward stubs. Each subject carries
  // its own ring, so no parcel-id matching is needed.
  const _adjoiningSubjects = Array.isArray(metadata?.adjoiningSubjects)
    ? metadata.adjoiningSubjects
    : [];
  if (_adjoiningSubjects.length > 0) {
    const _ptPerGroundM = (72 / 25.4) * 1000 / (optimalScale?.value || 1000);
    let _drawn = 0;
    // Every boundary line on the sheet (PDF points), so a road name can find its
    // far line and keep clear of all of them.
    const _boundarySegs = [];
    for (const feat of (filteredParcels ?? parcels)?.features || []) {
      let ring0 = feat?.geometry?.coordinates?.[0];
      if (Array.isArray(ring0) && ring0.length === 1 && Array.isArray(ring0[0]) && Array.isArray(ring0[0][0])) ring0 = ring0[0];
      if (!Array.isArray(ring0) || ring0.length < 2) continue;
      const pts = ring0.map((c) => {
        const cc = Array.isArray(c) ? c : [c.y ?? c[1], c.x ?? c[0]];
        const q = transformCoords(cc[0], cc[1], calculatedExtent, figureBounds);
        return [q.x, q.y];
      });
      for (let i = 0; i + 1 < pts.length; i++) _boundarySegs.push([pts[i], pts[i + 1]]);
    }
    for (const subj of _adjoiningSubjects) {
      const ring = Array.isArray(subj?.ring) ? subj.ring : null;
      const anns = Array.isArray(subj?.annotations) ? subj.annotations : null;
      if (!ring || ring.length < 3 || !anns || anns.length === 0) continue;
      // Drop a trailing closing-duplicate vertex, then transform each Cape Lo
      // [Y, X] to PDF points against the SAME extent/bounds as the boundaries.
      let r = ring;
      const f = r[0], l = r[r.length - 1];
      if (f && l && f[0] === l[0] && f[1] === l[1]) r = r.slice(0, -1);
      if (r.length < 3) continue;
      const ptRing = r.map(([yy, xx]) =>
        transformCoords(yy, xx, calculatedExtent, figureBounds)
      );
      const _nameRects = drawSubjectAdjoiningFeatures(
        doc,
        { ptRing, annotations: anns, ptPerGroundM: _ptPerGroundM, segments: _boundarySegs },
        logger
      );
      // Road, servitude and neighbour names are labels like any other: register
      // them so nothing placed later (an inset's tag) is drawn across them.
      for (const r of _nameRects || []) {
        collisionDetector.addRegion(r.x, r.y, r.width, r.height);
        if (r.role === 'road') roadNameLabels.push(r);
      }
      _drawn++;
    }
    logger.info(`[PDFKit] 🛣️  Rendered adjoining features for ${_drawn} subject(s)`);
  }

  // Step 2c: Parcels of the surveyor's cadastral base (another survey's stands) that share a side with a stand
  // on this sheet, as dashed outlines with their numbers. Before the beacons, so beacon circles knock them out.
  if (Array.isArray(options.baseParcels) && options.baseParcels.length && (filteredParcels ?? parcels)?.features?.length) {
    doc.layer('ADJOINING');
    const _base = drawAbuttingBaseParcels(doc, {
      baseParcels: options.baseParcels,
      parcels: filteredParcels ?? parcels,
      figure: _figureOutline,
      offshootM: options.baseOffshootM ?? null,
      scaleDenominator: optimalScale?.value ?? null,
      toPage: (y, x) => transformCoords(y, x, calculatedExtent, figureBounds),
      collisionDetector,
      logger,
    });
    for (const r of _base.labelRects) _standLabelRects.push(r);
  }

  // Step 3: Render beacons with labels (collision detection enabled)
  // Exclude Outside Figure vertices since they're already labeled by the vertex labeling system
  console.log(
    `🔍 DEBUG: About to call renderBeacons with ${
      filteredBeacons?.features?.length || 0
    } beacons`
  );
  console.log(
    `🔍 DEBUG: beaconLabels type: ${typeof beaconLabels}, isArray: ${Array.isArray(
      beaconLabels
    )}, length: ${beaconLabels?.length || beaconLabels?.size || 0}`
  );
  console.log(
    `🔍 DEBUG: excludeBeaconNames size: ${outsideFigureVertexNames?.size || 0}`
  );
  logger.info(
    `[PDFKit] 🔍 DEBUG: About to call renderBeacons with ${
      filteredBeacons?.features?.length || 0
    } beacons`
  );
  logger.info(
    `[PDFKit] 🔍 DEBUG: beaconLabels has ${beaconLabels?.size || 0} entries`
  );
  logger.info(
    `[PDFKit] 🔍 DEBUG: excludeBeaconNames has ${
      outsideFigureVertexNames?.size || 0
    } entries`
  );
  doc.layer('BEACONS');
  await renderBeacons(
    doc,
    filteredBeacons,
    filteredParcels,
    calculatedExtent,
    figureBounds,
    collisionDetector,
    optimalScale,
    beaconLabels,
    logger,
    outsideFigureVertexNames,
    insetManager,
    // Every boundary as drawn -- stands and the figure's outline -- so an inset's
    // tag on the plan is kept off the lines as well as the labels.
    (() => {
      const segs = [];
      const addRing = (ring) => {
        if (Array.isArray(ring) && ring.length === 1 && Array.isArray(ring[0]) && Array.isArray(ring[0][0])) ring = ring[0];
        if (!Array.isArray(ring) || ring.length < 2) return;
        const pts = ring.map((c) => {
          const cc = Array.isArray(c) ? c : [c.y ?? c[1], c.x ?? c[0]];
          const q = transformCoords(cc[0], cc[1], calculatedExtent, figureBounds);
          return q;
        });
        for (let i = 0; i + 1 < pts.length; i++) segs.push({ x1: pts[i].x, y1: pts[i].y, x2: pts[i + 1].x, y2: pts[i + 1].y });
      };
      for (const f of filteredParcels?.features || []) addRing(f?.geometry?.coordinates?.[0]);
      for (const f of outsideFigure?.features || []) addRing(f?.geometry?.coordinates?.[0]);
      return segs;
    })(),
    labelMetrics,
    roadNameLabels,
    options.signal
  );

  // Edge labels are rendered in renderParcels() with topology-aware split labeling

  // Step 4: Render stand numbers with PROFESSIONAL ENHANCED labeling system
  const renderStandNumbers = false;
  if (renderStandNumbers) {
    logger.info(
      "[PDFKit] 🏷️ Rendering stand numbers with professional collision detection..."
    );

    let standLabelsRendered = 0;
    const labelRegistry = new Map();
    const labelPriorityQueue = [];

    const labelCandidates = [];

    filteredParcels.features.forEach((parcel, index) => {
      try {
        const standValue = parcel.properties.stand;
        const designation = parcel.properties.designation;
        const description = parcel.properties.description;

        const isOutsideFigure =
          (standValue &&
            typeof standValue === "string" &&
            standValue.toLowerCase().includes("outside figure")) ||
          (designation &&
            typeof designation === "string" &&
            designation.toLowerCase().includes("outside figure")) ||
          (description &&
            typeof description === "string" &&
            description.toLowerCase().includes("outside figure")) ||
          parcel.properties.metadata?.isOutsideFigure === true;

        if (isOutsideFigure) return;

        let coords = parcel.geometry.coordinates[0];
        if (Array.isArray(coords) && coords.length === 1 && Array.isArray(coords[0]) && Array.isArray(coords[0][0])) coords = coords[0];
        const stand =
          parcel.properties.stand || parcel.properties.parcel_id || "";

        if (!stand) return;

        const parcelArea = calculateParcelArea(coords);
        const optimalFontSize = calculateOptimalFontSize(
          parcelArea,
          optimalScale
        );

        let sumY = 0,
          sumX = 0;
        const n = coords.length - 1;
        for (let i = 0; i < n; i++) {
          sumY += coords[i][0];
          sumX += coords[i][1];
        }
        const centroidY = sumY / n;
        const centroidX = sumX / n;

        const easting = -centroidY;
        const northing = -centroidX;
        const xRatio =
          (easting - calculatedExtent.minY) /
          (calculatedExtent.maxY - calculatedExtent.minY);
        const yRatio =
          (northing - calculatedExtent.minX) /
          (calculatedExtent.maxX - calculatedExtent.minX);
        const labelX = figureBounds.x + xRatio * figureBounds.width;
        const labelY =
          figureBounds.y + figureBounds.height - yRatio * figureBounds.height;

        const parcelPdfPolygon = coords
          .map((c) => {
            const p = transformCoords(
              c[0],
              c[1],
              calculatedExtent,
              figureBounds
            );
            return [p.x, p.y];
          })
          .filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));

        const labelText = String(stand);
        const labelWidth = labelText.length * optimalFontSize * 0.6;
        const labelHeight = optimalFontSize + 2;

        const labelPadding = Math.max(2, optimalFontSize * 0.3);

        const candidate = {
          id: `stand-${stand}`,
          stand: stand,
          parcelIndex: index,
          parcelArea: parcelArea,
          priority:
            parcelArea > 1000 ? "high" : parcelArea > 500 ? "medium" : "low",
          fontSize: optimalFontSize,
          centroid: { x: labelX, y: labelY },
          polygon: parcelPdfPolygon,
          padding: labelPadding,
          originalBounds: {
            x: labelX - labelWidth / 2 - labelPadding,
            y: labelY - labelHeight / 2 - labelPadding,
            width: labelWidth + labelPadding * 2,
            height: labelHeight + labelPadding * 2,
          },
          alternatives: [],
        };

        const minSpacing = Math.max(2, optimalFontSize * 0.5);

        const offsets = [
          { dx: 0, dy: -minSpacing * 2, name: "above" },
          { dx: minSpacing * 2, dy: 0, name: "right" },
          { dx: 0, dy: minSpacing * 2, name: "below" },
          { dx: -minSpacing * 2, dy: 0, name: "left" },
          { dx: minSpacing, dy: -minSpacing, name: "top-right" },
          { dx: -minSpacing, dy: -minSpacing, name: "top-left" },
          { dx: minSpacing, dy: minSpacing, name: "bottom-right" },
          { dx: -minSpacing, dy: minSpacing, name: "bottom-left" },
        ];

        offsets.forEach((offset) => {
          candidate.alternatives.push({
            x: candidate.originalBounds.x + offset.dx,
            y: candidate.originalBounds.y + offset.dy,
            width: candidate.originalBounds.width,
            height: candidate.originalBounds.height,
            name: offset.name,
          });
        });

        labelCandidates.push(candidate);
      } catch (err) {
        console.error("Error calculating label candidate:", err.message);
      }
    });

    labelCandidates.sort((a, b) => {
      const priorityOrder = { high: 3, medium: 2, low: 1 };
      return priorityOrder[b.priority] - priorityOrder[a.priority];
    });

    labelCandidates.forEach((candidate) => {
      let placed = false;
      let finalBounds = candidate.originalBounds;

      const isRectFullyInsideParcel = (rect) => {
        const polygon = candidate.polygon;
        if (!polygon || polygon.length < 3) return true;
        const corners = [
          [rect.x, rect.y],
          [rect.x + rect.width, rect.y],
          [rect.x + rect.width, rect.y + rect.height],
          [rect.x, rect.y + rect.height],
        ];
        return corners.every((corner) =>
          isPointInPolygonSimple(corner, polygon)
        );
      };

      const hasAnyCollision = (rect) => {
        if (!isRectFullyInsideParcel(rect)) return true;
        if (
          hasCollisionWithRegistry(
            rect,
            labelRegistry,
            candidate.fontSize * 0.5
          )
        ) {
          return true;
        }
        if (
          collisionDetector.hasCollision(
            rect.x,
            rect.y,
            rect.width,
            rect.height,
            2
          )
        ) {
          return true;
        }
        return false;
      };

      if (!hasAnyCollision(finalBounds)) {
        placed = true;
        finalBounds = finalBounds;
      } else {
        for (const alt of candidate.alternatives) {
          if (!hasAnyCollision(alt)) {
            placed = true;
            finalBounds = alt;
            break;
          }
        }
      }

      if (!placed) {
        const polygon = candidate.polygon;
        if (polygon && polygon.length >= 3) {
          const polyBounds = polygon.reduce(
            (acc, p) => {
              acc.minX = Math.min(acc.minX, p[0]);
              acc.maxX = Math.max(acc.maxX, p[0]);
              acc.minY = Math.min(acc.minY, p[1]);
              acc.maxY = Math.max(acc.maxY, p[1]);
              return acc;
            },
            {
              minX: Infinity,
              maxX: -Infinity,
              minY: Infinity,
              maxY: -Infinity,
            }
          );

          const step = Math.max(
            4,
            Math.min(
              18,
              Math.round(
                Math.min(finalBounds.width, finalBounds.height) / 2
              )
            )
          );

          let bestCandidate = null;
          let bestDist2 = Infinity;

          for (let y = polyBounds.minY; y <= polyBounds.maxY; y += step) {
            for (let x = polyBounds.minX; x <= polyBounds.maxX; x += step) {
              if (!isPointInPolygonSimple([x, y], polygon)) continue;

              const rect = {
                x: x - finalBounds.width / 2,
                y: y - finalBounds.height / 2,
                width: finalBounds.width,
                height: finalBounds.height,
              };

              if (hasAnyCollision(rect)) continue;

              const dx = x - candidate.centroid.x;
              const dy = y - candidate.centroid.y;
              const dist2 = dx * dx + dy * dy;
              if (dist2 < bestDist2) {
                bestDist2 = dist2;
                bestCandidate = rect;
              }
            }
          }

          if (bestCandidate) {
            placed = true;
            finalBounds = bestCandidate;
          }
        }
      }

      if (placed) {
        doc.save();
        doc
          .fontSize(candidate.fontSize)
          .fillColor("#000000")
          .font("Helvetica-Bold")
          .text(
            candidate.stand,
            finalBounds.x + candidate.padding,
            finalBounds.y + candidate.padding,
            {
              lineBreak: false,
            }
          );
        doc.restore();

        labelRegistry.set(candidate.id, finalBounds);

        collisionDetector.addRegion(
          finalBounds.x,
          finalBounds.y,
          finalBounds.width,
          finalBounds.height,
          1
        );

        zOrderCollisionRegistry.register(
          4,
          finalBounds,
          candidate.id,
          "stand-number"
        );

        standLabelsRendered++;

        logger.info(
          `[PDFKit] 🏷️ Rendered stand "${candidate.stand}" (${
            candidate.priority
          } priority) - font: ${candidate.fontSize.toFixed(
            1
          )}mm - pos: ${finalBounds.x.toFixed(1)},${finalBounds.y.toFixed(1)}`
        );
      } else {
        logger.info(
          `[PDFKit] ⚠️ Skipped stand "${candidate.stand}" - no collision-free position available`
        );
      }
    });

    logger.info(
      `[PDFKit] 🏷️ Professional labeling: ${standLabelsRendered}/${labelCandidates.length} stand labels rendered`
    );
  }

  // Helper function to calculate parcel area
  function calculateParcelArea(coords) {
    let area = 0;
    const n = coords.length - 1;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      area += coords[i][0] * coords[j][1];
      area -= coords[j][0] * coords[i][1];
    }
    return Math.abs(area / 2);
  }

  // Helper function to calculate optimal font size based on parcel area
  function calculateOptimalFontSize(parcelArea, mapScale) {
    // Validate inputs
    if (!parcelArea || parcelArea <= 0 || !mapScale || isNaN(mapScale)) {
      console.error("[PDFKit] ❌ calculateOptimalFontSize: Invalid inputs", {
        parcelArea,
        mapScale,
      });
      return 2.5; // Reduced default font size
    }

    // Handle both scale object and numeric value
    const scaleValue = typeof mapScale === "object" ? mapScale.value : mapScale;

    if (!scaleValue || isNaN(scaleValue)) {
      console.error(
        "[PDFKit] ❌ calculateOptimalFontSize: Invalid scaleValue",
        { mapScale }
      );
      return 2.5; // Reduced default font size
    }

    // Professional font size calculation based on SI 727 standards (FURTHER REDUCED SIZES)
    let baseSize;
    if (parcelArea > 1000) {
      baseSize = Math.min(3, Math.sqrt(parcelArea) * 0.06); // Large parcels: reduced from 4 to 3
    } else if (parcelArea > 500) {
      baseSize = Math.min(2.5, Math.sqrt(parcelArea) * 0.08); // Medium parcels: reduced from 3 to 2.5
    } else if (parcelArea > 200) {
      baseSize = Math.min(2, Math.sqrt(parcelArea) * 0.1); // Small parcels: reduced from 2.5 to 2
    } else {
      baseSize = Math.min(1.5, Math.sqrt(parcelArea) * 0.12); // Very small parcels: reduced from 2 to 1.5
    }

    // Scale adjustment for map zoom level (reduced factor)
    const scaleAdjusted = baseSize * (mapScale / 1500); // Reduced from 1000 to 1500

    // Ensure minimum and maximum sizes per SI 727 (tighter range)
    return Math.max(1.2, Math.min(5, scaleAdjusted)); // Reduced range: 1.2-5mm
  }

  // Helper function to check collision with existing labels
  function hasCollisionWithRegistry(testBounds, registry, minSpacing) {
    for (const [id, existingBounds] of registry) {
      if (checkLabelCollision(testBounds, existingBounds, minSpacing)) {
        return true;
      }
    }
    return false;
  }

  // Helper function to check label collision
  function checkLabelCollision(bounds1, bounds2, minSpacing) {
    return !(
      bounds1.x - minSpacing > bounds2.x + bounds2.width ||
      bounds2.x - minSpacing > bounds1.x + bounds1.width ||
      bounds1.y - minSpacing > bounds2.y + bounds2.height ||
      bounds2.y - minSpacing > bounds1.y + bounds1.height
    );
  }

  // =========================================================================
  // TOPOLOGY-AWARE BLOCK PLACEMENT
  // Build parcel line segments in PDF coords from all parcel polygon rings.
  // These segments represent the actual drawn lines — blocks placed in map
  // corners that are clear of ALL segments are guaranteed to not overlap any
  // drawn feature. Segments are passed to the engine/stacker for scoring;
  // the polygon hard-reject is NOT used (polygon covers too much of the map).
  // =========================================================================

  const _parcelSegments = []; // [{x1,y1,x2,y2}] in PDF coords

  const _addRingSegments = (ring) => {
    for (let i = 0; i < ring.length - 1; i++) {
      const c0 = ring[i],   c1 = ring[i + 1];
      const r0y = Array.isArray(c0) ? c0[0] : c0.y ?? c0[1];
      const r0x = Array.isArray(c0) ? c0[1] : c0.x ?? c0[0];
      const r1y = Array.isArray(c1) ? c1[0] : c1.y ?? c1[1];
      const r1x = Array.isArray(c1) ? c1[1] : c1.x ?? c1[0];
      if (!Number.isFinite(r0y) || !Number.isFinite(r0x) ||
          !Number.isFinite(r1y) || !Number.isFinite(r1x)) continue;
      const p0 = transformCoords(r0y, r0x, calculatedExtent, figureBounds);
      const p1 = transformCoords(r1y, r1x, calculatedExtent, figureBounds);
      _parcelSegments.push({ x1: p0.x, y1: p0.y, x2: p1.x, y2: p1.y });
    }
  };

  // Add all parcel ring segments
  for (const parcel of filteredParcels.features) {
    if (parcel.geometry?.type === 'Polygon' && parcel.geometry.coordinates?.[0]) {
      let ring = parcel.geometry.coordinates[0];
      if (Array.isArray(ring) && ring.length === 1 && Array.isArray(ring[0]) && Array.isArray(ring[0][0])) ring = ring[0];
      _addRingSegments(ring);
    }
  }

  // Add outside figure boundary segments
  if (outsideFigure?.features?.length > 0) {
    for (const feat of outsideFigure.features) {
      if (feat.geometry?.type === 'Polygon' && feat.geometry.coordinates?.[0]) {
        let ring = feat.geometry.coordinates[0];
        if (Array.isArray(ring) && ring.length === 1 && Array.isArray(ring[0]) && Array.isArray(ring[0][0])) ring = ring[0];
        _addRingSegments(ring);
      }
    }
  }

  // Compute segment bbox for mapFeatureBounds envelope (used by engine scoring, not hard-reject)
  let _segMinX = Infinity, _segMinY = Infinity, _segMaxX = -Infinity, _segMaxY = -Infinity;
  for (const s of _parcelSegments) {
    _segMinX = Math.min(_segMinX, s.x1, s.x2);
    _segMinY = Math.min(_segMinY, s.y1, s.y2);
    _segMaxX = Math.max(_segMaxX, s.x1, s.x2);
    _segMaxY = Math.max(_segMaxY, s.y1, s.y2);
  }

  // _topoPolyPts: extent-fitted polygon vertices used by tick-mark and label
  // collision avoidance below. Matches where the OF is actually drawn on the
  // PDF page, which depends on calculatedExtent (potentially larger than the
  // OF itself if outlier parcels exist). Do NOT reuse this for the planner —
  // see _polyForPlanner below.
  const _topoPolyPts = [];
  if (outsideFigure?.features?.length > 0) {
    const _ofFeat = outsideFigure.features[0];
    if (_ofFeat?.geometry?.type === 'Polygon' && _ofFeat.geometry.coordinates?.[0]) {
      let _ring = _ofFeat.geometry.coordinates[0];
      if (Array.isArray(_ring) && _ring.length === 1 && Array.isArray(_ring[0]) && Array.isArray(_ring[0][0])) _ring = _ring[0];
      for (const v of _ring) {
        const vy = Array.isArray(v) ? v[0] : (v.y ?? v[1]);
        const vx = Array.isArray(v) ? v[1] : (v.x ?? v[0]);
        if (Number.isFinite(vy) && Number.isFinite(vx)) {
          const pt = transformCoords(vy, vx, calculatedExtent, figureBounds);
          _topoPolyPts.push({ x: pt.x, y: pt.y });
        }
      }
    }
  }
  // mapFeatureBounds: pdfPoints = outside figure polygon vertices for hard-reject.
  // parcelSegments kept for topology scoring bonus.
  // Always build mapFeatureBounds with pdfPoints so polygon hard-reject fires
  // regardless of whether parcel segments exist.
  const _mfbBase = _parcelSegments.length > 0
    ? { x: _segMinX, y: _segMinY, width: _segMaxX - _segMinX, height: _segMaxY - _segMinY, right: _segMaxX, bottom: _segMaxY }
    : calculateMapFeatureBounds(outsideFigureBoundary, calculatedExtent, figureBounds);
  const mapFeatureBounds = {
    ..._mfbBase,
    pdfPoints:      _topoPolyPts.length > 0 ? _topoPolyPts : (_mfbBase.pdfPoints ?? []),
    parcelSegments: _parcelSegments,
  };

  logger.info({
    msg:            '[PDFKit] 🗺️  Topology-aware: parcel segments built',
    segmentCount:   _parcelSegments.length,
    segBbox:        `(${_segMinX.toFixed(0)},${_segMinY.toFixed(0)}) → (${_segMaxX.toFixed(0)},${_segMaxY.toFixed(0)})`,
    figureBounds:   `(${figureBounds.x.toFixed(0)},${figureBounds.y.toFixed(0)}) ${figureBounds.width.toFixed(0)}×${figureBounds.height.toFixed(0)}`,
    mapBounds:      `(${mapBounds.x.toFixed(0)},${mapBounds.y.toFixed(0)}) ${mapBounds.width.toFixed(0)}×${mapBounds.height.toFixed(0)}`,
  });

  // Step 5a: TWO-PASS TICK MARK SYSTEM
  // Pass 1: Calculate initial tick mark bounds (without title block) to reserve space
  // Use mapBounds (drawing margins) instead of figureBounds to allow ticks in margins
  const initialTickMarkBounds = calculateTickMarkBounds(
    outsideFigure,
    calculatedExtent,
    mapBounds,  // clearance area
    logger,
    null,
    optimalScale.value,
    _parcelSegments,
    [],
    figureBounds,  // transform box — must match the renderer's
  );
  logger.info(
    `[PDFKit] 📐 Pass 1: Calculated ${initialTickMarkBounds.length} initial tick mark reserved regions`
  );

  // =========================================================================
  // LABEL CROWDING ESCALATION
  // When edge labels can't find collision-free positions, escalate:
  //   1. FIRST try the next larger paper size (the same smallest→largest SI 727
  //      sheet-size sequence) at the SAME scale.
  //   2. ONLY if already at the largest sheet size, try the next smaller scale
  //      denominator (e.g. 1:2500→1:2000) so edges become longer on paper,
  //      giving more room for label text.
  // =========================================================================
  const MAX_LABEL_ESCALATION = 2;
  const labelCollisions = parcelRenderResult?.labelCollisions || 0;
  if (labelCollisions > 0 && _labelEscalationAttempt < MAX_LABEL_ESCALATION) {
    // The sheet actually rendered, not the one requested — same fix as the
    // block-placement path. On the auto path `sheetSize` is undefined and the
    // resolver named the sheet, so reading the option made a plan rendering on
    // SI727_1000x800 look like SI727_500x400: the retry then asked for
    // SI727_800x500 and DOWNGRADED the paper, with the step-down branch
    // unreachable. Harmless while this only moved a caption; it moves
    // millimetres now that the figure is drawn at its true size.
    const currentSheet = pageSize.code || sheetSize || 'SI727_500x400';
    const sheetIdx = SHEET_ORDER.indexOf(currentSheet);
    const canGoBiggerPaper = sheetIdx >= 0 && sheetIdx < SHEET_ORDER.length - 1;

    if (canGoBiggerPaper) {
      // ── PAPER-SIZE ESCALATION for labels ──
      const nextSheet = SHEET_ORDER[sheetIdx + 1];
      logger.warn(
        `[PDFKit] 🏷️ Label crowding detected (${labelCollisions} collisions) on ${currentSheet} at ${optimalScale.label} — ` +
        `escalating paper to ${nextSheet} (attempt ${_labelEscalationAttempt + 1}/${MAX_LABEL_ESCALATION})`
      );
      try {
        return await _generateGeoPDFInner({
          ...options,
          sheetSize: nextSheet,
          _sheetSizeUpAttempt: _sheetSizeUpAttempt + 1,
          _labelEscalationAttempt: _labelEscalationAttempt + 1,
        }, logger);
      } catch (retryErr) {
        logger.warn(`[PDFKit] ⚠️ Label paper escalation failed — continuing with ${labelCollisions} label collisions`);
      }
    } else if (_scaleDeclared) {
      // A surveyor-declared scale is honoured even under label crowding: the
      // sheet has nowhere left to climb, so accept the overlaps rather than
      // silently redraw at a different scale. The DXF does the same
      // (dxfGenerator.js:2234).
      logger.warn(
        `[PDFKit] 🏷️ Label crowding (${labelCollisions} collisions) at the surveyor-declared ` +
        `${optimalScale.label} on the largest sheet — honouring the declared scale and accepting label overlaps`
      );
    } else {
      // ── SCALE STEP-DOWN for labels (smaller denominator = longer edges on paper) ──
      const curIdx = SI727_PRESCRIBED_SCALES.findIndex(s => s.value === optimalScale.value);
      const prevIdx = curIdx > 0 ? curIdx - 1 : -1;
      const _prev = prevIdx >= 0 ? SI727_PRESCRIBED_SCALES[prevIdx] : null;
      // A developed township may not step finer than 1:500 for label room.
      const prevScale = _prev && floorDevelopedDenominator(planType, _prev.value) === _prev.value ? _prev : null;
      if (prevScale) {
        logger.warn(
          `[PDFKit] 🏷️ Label crowding detected (${labelCollisions} collisions) at largest paper — ` +
          `stepping scale DOWN from ${optimalScale.label} to ${prevScale.label} for more label room`
        );
        try {
          return await _generateGeoPDFInner({
            ...options,
            scale: prevScale.label,
            _labelEscalationAttempt: _labelEscalationAttempt + 1,
          }, logger);
        } catch (retryErr) {
          logger.warn(`[PDFKit] ⚠️ Label scale step-down failed — continuing with ${labelCollisions} label collisions`);
        }
      } else {
        logger.warn(`[PDFKit] ⚠️ Label crowding (${labelCollisions} collisions) but already at smallest scale — accepting overlaps`);
      }
    }
  }

  // Pass 2: Calculate block positions via the shared sheet-layout planner.
  // Both PDF and DXF call planSheetLayout to guarantee identical block arrangement.
  // PDF passes its real PDFKit doc through measureText so the planner uses
  // PDFKit's widthOfString for text measurement (DXF passes its own 0.55 heuristic).
  const pdfKitMeasureText = (str, { family, size }) =>
    doc.font(family).fontSize(size).widthOfString(str);

  // 3-v7: Compute dynamic schedule column widths once and pass to the planner.
  // The schedule renderers will consume the same widths in Task 6.
  // 3-v8: polygon-for-planner from the shared helper. DXF builds the same
  // polygon via the same helper, so planSheetLayout receives identical
  // polygon shape + mapBounds-relative position on both sides. Block
  // placements now agree across formats. _topoPolyPts is still used below
  // for tick-mark/label collision avoidance, which needs the extent-fitted
  // polygon matching the actually-drawn OF.
  // 3-v8 follow-up: build polygon AND parcel segments via the shared helper so
  // PDF and DXF feed the engine identical obstacle sets. Previously PDF built
  // parcelSegments via transformCoords (fit-to-extent) and DXF passed none,
  // which made the engine score placements differently and pinned the
  // schedule to opposite corners on the two formats.
  const { polyPts: _polyForPlanner, parcelSegments: _parcelSegmentsForPlanner } = buildPlannerObstacles({
    outsideFigure,
    parcels:    filteredParcels,
    scaleDenom: optimalScale?.value,
    mapBounds,
    closeRing:  false,
    alignX:     figAlignX,   // must match the drawn figure's alignment (see sizeFigureBox)
    // sizeFigureBox centres the figure in the area BELOW the title band, so its
    // top is band + half the slack there -- not the centre of the whole area.
    figureTop:  (polyH) => _titleBandApplied + (mapBounds.height - _titleBandApplied - _figureClearPt - polyH) / 2,
    insetLeftPt: _figureClearPt,   // 'left' alignment sits that far in from the margin
  });
  // mapFeatureBounds.pdfPoints feeds the planner's polygon obstacle list, so
  // it must use the planner polygon (not _topoPolyPts). parcelSegments
  // overrides the format-specific build above so both formats agree.
  const mapFeatureBoundsForPlanner = {
    ...mapFeatureBounds,
    pdfPoints:      _polyForPlanner.length > 0 ? _polyForPlanner : mapFeatureBounds.pdfPoints,
    parcelSegments: _parcelSegmentsForPlanner,
  };

  // ── 3-v7 diagnostic: log the planner inputs so PDF↔DXF discrepancies can be
  // traced from the same request.  Remove once polygon-handoff is verified.
  const _diagPolyBbox = (_polyForPlanner && _polyForPlanner.length)
    ? {
        minX: Math.min(..._polyForPlanner.map(p => p.x)),
        maxX: Math.max(..._polyForPlanner.map(p => p.x)),
        minY: Math.min(..._polyForPlanner.map(p => p.y)),
        maxY: Math.max(..._polyForPlanner.map(p => p.y)),
      }
    : null;
  logger.info({
    msg: '[PLANNER-INPUT] PDF → planSheetLayout',
    mapBounds: { x: mapBounds.x, y: mapBounds.y, width: mapBounds.width, height: mapBounds.height },
    polyVerts: _polyForPlanner?.length ?? 0,
    polyBbox: _diagPolyBbox,
    polyFirst3: _polyForPlanner?.slice(0, 3).map(p => ({ x: +p.x.toFixed(1), y: +p.y.toFixed(1) })),
    scheduleColumnWidthsPt: _scheduleColumnWidthsPt,
  });

  // Reserve the four geodetic corner tick crosses (the "+" plus its Y=/X= axis
  // labels) as planner obstacles so the schedule — and every other block — is
  // placed CLEAR of the ticks from the outset. This mirrors the DXF, which
  // passes its equivalent `_crossBoundsForPlanner` into planSheetLayout
  // (dxfGenerator.js). PDF previously passed [] here and relied on a
  // post-planner relocation pass, but that pass treats scheduleOfAreas as a
  // FIXED obstacle (it never moves it), so a schedule anchored in a figure
  // corner could land on a tick and cover its axis values. Passing [] also
  // silently DIVERGED from DXF once DXF began reserving its crosses — both
  // sides now reserve the crosses, restoring parity. titleBlockBounds is
  // omitted (null) because the planner hasn't run yet; the corner crosses sit
  // at fixed sheet corners and don't depend on it.
  const _plannerTickBounds = calculateTickMarkBounds(
    outsideFigure,
    calculatedExtent,
    mapBounds,  // clearance area
    logger,
    null,
    optimalScale.value,
    _parcelSegments,
    [],
    figureBounds,  // transform box — must match the renderer's
  );
  logger.info(
    `[PDFKit] 📐 Reserving ${_plannerTickBounds.length} corner tick crosses as planner obstacles (parity with DXF)`
  );

  const blockPositions = planSheetLayout({
    metadata,
    parcels: scheduleParcels,
    outsideFigureData,
    beacons: filteredBeacons,
    mapBounds,
    mapFeatureBounds: mapFeatureBoundsForPlanner,
    logger,
    scale: optimalScale,
    extent: calculatedExtent,
    tickMarkBounds: _plannerTickBounds,
    zOrderCollisionRegistry,
    // 3-v8 follow-up: omit figureBounds so PDF's scale bar gets sized off
    // mapBounds.width — same calc DXF already uses. Previously PDF's scale
    // bar was 202pt and DXF's was 188pt, and that 14pt obstacle-size delta
    // (combined with surveyStatement's 8pt drift) tipped the relaxed-scan
    // stacker into picking a different anchor for scheduleOfAreas.
    // figureBounds: figureBounds,
    polyPts: _polyForPlanner,
    accurateFigurePolygon: mapFeatureBounds.pdfPoints,   // NEW — the accurate
                                                          // outer variable
                                                          // (built ~12000-12027),
                                                          // NOT mapFeatureBoundsForPlanner.
    measureText: pdfKitMeasureText,
    scheduleColumnWidthsPt: _scheduleColumnWidthsPt,
  });

  // 3-v7 diagnostic: log returned block positions so the PDF↔DXF placement
  // divergence can be diagnosed from a single request.
  logger.info({
    msg: '[PLANNER-OUTPUT] PDF received block positions',
    titleBlock:        blockPositions.titleBlock        ? { x: +blockPositions.titleBlock.x.toFixed(1),        y: +blockPositions.titleBlock.y.toFixed(1) }        : null,
    scheduleOfAreas:   blockPositions.scheduleOfAreas   ? { x: +blockPositions.scheduleOfAreas.x.toFixed(1),   y: +blockPositions.scheduleOfAreas.y.toFixed(1) }   : null,
    outsideFigureData: blockPositions.outsideFigureData ? { x: +blockPositions.outsideFigureData.x.toFixed(1), y: +blockPositions.outsideFigureData.y.toFixed(1) } : null,
    surveyStatement:   blockPositions.surveyStatement   ? { x: +blockPositions.surveyStatement.x.toFixed(1),   y: +blockPositions.surveyStatement.y.toFixed(1) }   : null,
    sgSignature:       blockPositions.sgSignature       ? { x: +blockPositions.sgSignature.x.toFixed(1),       y: +blockPositions.sgSignature.y.toFixed(1) }       : null,
  });

  // =========================================================================
  // PAPER-SIZE ESCALATION (preferred) then SCALE STEP-UP (last resort)
  //
  // When mandatory blocks can't be placed without polygon overlap:
  //   1. FIRST try the next larger paper size (the same smallest→largest SI 727
  //      sheet-size sequence) at the SAME scale. This preserves legibility per
  //      SI 727 §32(2).
  //   2. ONLY if already at the largest sheet size, try the next higher scale
  //      denominator.
  // =========================================================================
  const MAX_SCALE_UP_ATTEMPTS = 2;
  let suggestedScale = null;

  if (blockPositions.needsScaleUp) {
    // The sheet actually rendered, not the one requested: on the auto path
    // `sheetSize` is undefined and the resolver named the sheet, so defaulting
    // to the smallest here would escalate from the wrong rung.
    const currentSheetName = pageSize.code || sheetSize || 'SI727_500x400';
    const canEscalateSheet = nextSheetUp(currentSheetName) !== null
      && _sheetSizeUpAttempt < MAX_SHEET_UP_ATTEMPTS;

    if (canEscalateSheet) {
      // ── PAPER-SIZE ESCALATION ──
      const nextSheet = nextSheetUp(currentSheetName);
      logger.warn(
        `[PDFKit] 📄 Blocks unplaceable on ${currentSheetName} at ${optimalScale.label} — ` +
        `escalating paper size to ${nextSheet} (attempt ${_sheetSizeUpAttempt + 1}/${MAX_SHEET_UP_ATTEMPTS})`
      );
      try {
        return await _generateGeoPDFInner({
          ...options,
          sheetSize: nextSheet,
          // Tighten the block-room budget instead of pinning the scale.
          //
          // Escalating the sheet exists to BUY whitespace for the blocks.
          // Re-resolving the bigger sheet at the SAME 0.75 budget takes the
          // resolver's finest fitting candidate, so the figure grows to eat
          // exactly the room just gained and the blocks are no better off
          // (measured: 1:1500 on 500x400 → 1:1000 on 800x500 → 1:500 on
          // 1000x800, failing placement every time). Pinning the scale stops
          // the runaway but strands a small figure on a big sheet (measured:
          // Maglas 1:2500 on 1000x800, 0.26 fill — the postage-stamp defect
          // this work exists to remove).
          //
          // So the retry keeps the resolver authoritative and simply demands
          // MORE room: the next rung of BLOCK_ROOM_BUDGETS. The DXF escalation
          // sites apply the identical rule, so the two use the same budget at a
          // given attempt number -- not necessarily the same number of attempts.
          _blockRoomAttempt: _blockRoomAttempt + 1,
          _sheetSizeUpAttempt: _sheetSizeUpAttempt + 1,
          _scaleUpAttempt: 0, // reset scale attempts for the new sheet
        }, logger);
      } catch (retryErr) {
        const errMsg = `SHEET-SIZE-RETRY-ERROR attempt=${_sheetSizeUpAttempt + 1} nextSheet=${nextSheet} err=${retryErr?.message} stack=${retryErr?.stack?.slice(0, 500)}`;
        console.error(errMsg);
        logger.warn(`[PDFKit] ⚠️ Paper-size escalation failed — continuing at ${currentSheetName} with stacker fallback`);
      }
    } else if (_scaleDeclared) {
      // A surveyor-declared scale is never stepped. The spec rule is that an
      // explicit scale is honoured and the SHEET escalates instead; at the
      // largest sheet there is nowhere left to climb, so accept the residual
      // overlap (stacker fallback) rather than silently redrawing at a coarser
      // scale. Regression this guards: a declared 1:750 returned '1:1000'
      // because this branch stepped up. Mirrors the DXF, whose block path has
      // no scale step-up at all (dxfGenerator.js:2264-2293).
      logger.warn(
        `[PDFKit] 📏 Blocks unplaceable at the surveyor-declared ${optimalScale.label} on ` +
        `${currentSheetName} (largest sheet) — honouring the declared scale and accepting ` +
        `residual block overlaps`
      );
    } else if (_scaleUpAttempt < MAX_SCALE_UP_ATTEMPTS && _blockRoomAttempt === 0) {
      // ── SCALE STEP-UP (only when at largest sheet or sheet escalation exhausted) ──
      //
      // Gated on _blockRoomAttempt === 0. This branch predates BLOCK_ROOM_BUDGETS
      // and does the same job by a different route — shrink the figure to buy the
      // blocks room — except that it walks one rung past whatever the resolver
      // would allow, and the DXF has no counterpart, so every time it fires the
      // two formats render the same survey at different scales.
      //
      // Once the block-room ladder has already been walked it is also measurably
      // useless. Measured on sampleMaglasPlan, whose 240-row Schedule of Areas
      // needs more column height than SI727_1000x800 can give at any scale:
      // placement fails at 1:1250 AND at the stepped-up 1:1500, so the step-up
      // bought nothing and cost 0.087 of fill (0.521 → 0.434, under the 0.5
      // postage-stamp floor) plus parity with the DXF's 1:1250. Both formats now
      // render the same figure and accept the same residual stacker overlap.
      //
      // A plan handed the largest sheet up front never enters the sheet ladder,
      // so _blockRoomAttempt stays 0 and this remains its only escape.
      const _curIdx = SI727_PRESCRIBED_SCALES.findIndex(s => s.value === optimalScale.value);
      const _nextIdx = _curIdx !== -1 ? _curIdx + 1 : -1;
      const nextScale = _nextIdx !== -1 && _nextIdx < SI727_PRESCRIBED_SCALES.length
        ? SI727_PRESCRIBED_SCALES[_nextIdx]
        : null;
      if (nextScale) {
        logger.warn(
          `[PDFKit] 📏 Already at largest sheet (${currentSheetName}) — ` +
          `stepping up scale from ${optimalScale.label} to ${nextScale.label}`
        );
        try {
          return await _generateGeoPDFInner({
            ...options,
            _forceMinDenominator: optimalScale.value,
            _scaleUpAttempt: _scaleUpAttempt + 1,
            _sheetSizeUpAttempt, // preserve sheet escalation count
          }, logger);
        } catch (retryErr) {
          const errMsg = `SCALE-RETRY-ERROR attempt=${_scaleUpAttempt + 1} nextScale=${nextScale.label} err=${retryErr?.message} stack=${retryErr?.stack?.slice(0, 500)}`;
          console.error(errMsg);
          logger.warn(`[PDFKit] ⚠️ Scale retry failed — continuing at ${optimalScale.label} with stacker fallback`);
        }
        suggestedScale = nextScale.label;
      }
    } else {
      logger.warn(`[PDFKit] ⚠️ Both paper-size escalation and scale step-up exhausted — using stacker fallback`);
    }
    // 3-v7: emit identical structured warning as DXF on escalation exhaustion.
    warnings.scheduleEscalationExhausted = {
      atSheetSize: sheetSize || 'SI727_500x400',
      attempts: _sheetSizeUpAttempt,
      hint: 'Plan too dense for largest available paper size; some blocks may overlap the figure.',
    };
  }

  // Pass 3: Recalculate tick mark bounds with title block position for final adjustment
  // Use mapBounds (drawing margins) instead of figureBounds to allow ticks in margins
  const finalTickMarkBounds = calculateTickMarkBounds(
    outsideFigure,
    calculatedExtent,
    mapBounds,  // clearance area
    logger,
    blockPositions.titleBlock,
    optimalScale.value,
    _parcelSegments,
    _standLabelRects,
    figureBounds,  // transform box — must match the renderer's
  );
  logger.info(
    `[PDFKit] 📐 Pass 2: Recalculated ${finalTickMarkBounds.length} final tick mark positions (avoiding title block)`
  );

  // Register tick marks in Layer 5 collision registry
  finalTickMarkBounds.forEach((tick) => {
    zOrderCollisionRegistry.register(5, tick, tick.name, "tick-mark");
  });
  logger.info(
    `[PDFKit] 📐 Registered ${finalTickMarkBounds.length} tick marks in Layer 5 collision registry`
  );

  // ── Tick-mark avoidance for bottom-zone blocks (PDF port of DXF's _placeClear) ──
  // planSheetLayout now runs WITH the corner tick crosses reserved (see
  // _plannerTickBounds above), so the schedule and all blocks are already placed
  // clear of the ticks. This pass is a refinement/defense-in-depth using the
  // title-aware finalTickMarkBounds (which can shift a Y/X label to dodge the
  // title block, producing a slightly different rect than the planner saw). Any
  // relocatable block whose final slot still overlaps a tick region is moved
  // into clear whitespace via the shared placer (findBlockPosition — the same scanner
  // DXF uses), avoiding the figure, the fixed blocks, the ticks, and the other
  // relocatable blocks. Blocks already clear of every tick keep their planner slot,
  // so PDF↔DXF parity is preserved everywhere the ticks aren't in the way.
  const _tickRects = finalTickMarkBounds.map((t) => ({
    x: t.x, y: t.y, width: t.width, height: t.height,
  }));
  const _accurateFigurePoly =
    mapFeatureBounds?.pdfPoints?.length >= 3 ? mapFeatureBounds.pdfPoints : null;
  if (_tickRects.length > 0 || _accurateFigurePoly) {
    const _asRect = (p) =>
      p && p.width > 0 && p.height > 0
        ? { x: p.x, y: p.y, width: p.width, height: p.height }
        : null;
    // Fixed blocks (do NOT relocate) seed the obstacle set so relocations avoid them.
    // A General Plan's record-number statement is printed along the bottom of the drawing space; nothing may sit on it.
    const _isGeneralPlan = metadata?.planType === 'general-developed' || metadata?.planType === 'general-undeveloped';
    const _recordStatementRect = _isGeneralPlan
      ? { x: mapBounds.x, y: mapBounds.y + mapBounds.height - 9 - 4 - 2, width: mapBounds.width, height: 9 + 4 + 2 }
      : null;
    const _fixedObstacles = [
      blockPositions.titleBlock,
      blockPositions.scheduleOfAreas,
      blockPositions.endorsement,
    ].map(_asRect).filter(Boolean);
    if (_recordStatementRect) _fixedObstacles.push(_recordStatementRect);
    const _occupied = [..._fixedObstacles, ..._tickRects];
    const _overlapsAnyTick = (r) => _tickRects.some((t) => rectanglesOverlap(r, t, 0));
    // The same 6pt the finder below demands of a block it places. Checking a block
    // that already sits at 0pt but only seating a relocated one at 6pt let a block
    // stay 2-4pt off the figure -- close enough that a beacon symbol or a vertex
    // letter drawn there touches it.
    const _FIGURE_CLEARANCE = 6;
    const _overlapsFigure = (r) =>
      _accurateFigurePoly ? rectangleOverlapsPolygon(r, _accurateFigurePoly, _FIGURE_CLEARANCE) : false;
    const _needsRelocation = (r) => _overlapsAnyTick(r) || _overlapsFigure(r)
      || (_recordStatementRect ? rectanglesOverlap(r, _recordStatementRect, 0) : false);
    // Widest-first (matches DXF task ordering) so the hardest-to-fit blocks claim
    // whitespace before the smaller ones do.
    const _relocatable = ['outsideFigureData', 'beaconDescription', 'surveyStatement', 'servitudeStatement', 'sgSignature', 'scaleBar', 'northArrow']
      .map((name) => ({ name, rect: _asRect(blockPositions[name]) }))
      .filter((t) => t.rect)
      .sort((a, b) => b.rect.width - a.rect.width);
    // Every block that is already clear keeps its planner slot, and those slots are obstacles from the
    // start: seeding them only when the loop reached each block let a wider block that had to move be
    // seated on a narrower one that had not yet been visited (Outside Figure Data over the party-wall
    // table on sheet 2).
    const _staying = new Set();
    for (const t of _relocatable) {
      if (!_needsRelocation(t.rect)) { _occupied.push(t.rect); _staying.add(t.name); }
    }
    for (const t of _relocatable) {
      if (_staying.has(t.name)) continue;
      const found = findBlockPosition({
        block: { width: t.rect.width, height: t.rect.height },
        mapBounds,
        polygon: _accurateFigurePoly,
        placedBlocks: _occupied,
        buffer: 6,
        blockSpacing: 8,
        scanStep: 10,
        tableMinWidth: t.rect.width,
        logger,
      });
      if (found) {
        blockPositions[t.name].x = found.x;
        blockPositions[t.name].y = found.y;
        _occupied.push({ x: found.x, y: found.y, width: t.rect.width, height: t.rect.height });
        logger.info(
          `[PDFKit] 📐 Relocated ${t.name} clear of ticks/figure → (${found.x.toFixed(1)}, ${found.y.toFixed(1)})`
        );
      } else if (t.name === 'servitudeStatement' && Array.isArray(metadata?.servitudeStatement?.rows)) {
        // No clear slot for the whole table: split it, and seat each piece in whitespace of its own.
        const pieces = planServitudePieces({
          doc,
          rows: metadata.servitudeStatement.rows,
          place: (w, h, trial) => findBlockPosition({
            block: { width: w, height: h }, mapBounds, polygon: _accurateFigurePoly,
            placedBlocks: [..._occupied, ...trial], buffer: 6, blockSpacing: 8, scanStep: 10, tableMinWidth: w, logger,
          }),
        });
        if (pieces) {
          // The statement is now several tables: its first sets x, y, width, height (so nothing sees the old
          // one-box rect), and `placedTables` carries them all (drawing, tick avoidance and overlap checks read it).
          blockPositions.servitudeStatement = { ...pieces[0], placedTables: pieces };
          _occupied.push(...pieces.map((p) => ({ x: p.x, y: p.y, width: p.width, height: p.height })));
          logger.info(`[PDFKit] 📐 servitudeStatement split into ${pieces.length} tables to find clear paper (${metadata.servitudeStatement.rows.length} rows)`);
        } else {
          _occupied.push(t.rect);
          logger.warn('[PDFKit] ⚠️ servitudeStatement overlaps the figure or a tick, and no split found clear paper — keeping planner slot');
        }
      } else {
        _occupied.push(t.rect); // no clear slot — keep planner slot (tick renderer still deflects its labels)
        logger.warn(
          `[PDFKit] ⚠️ ${t.name} overlaps a tick mark or the figure but no clear slot was found — keeping planner slot`
        );
      }
    }
  }

  // Step 5b: Draw all data blocks BEFORE tick marks so that blockPositions reflects
  // the actual rendered positions when tick mark label collision checks run.
  // This prevents tick mark X/Y labels from landing on tables.
  logger.info(
    "[PDFKit] ℹ️ Step 5b: Drawing all data blocks (before tick marks)"
  );
  logger.info("[PDFKit] 🔧 BuildTag: stand-whitespace-v2");

  doc.layer('TITLE_BLOCK');
  drawTitleBlock(
    doc,
    metadata,
    mapBounds,
    outsideFigureData,
    blockPositions.titleBlock,
    logger,
    filteredParcels,
    sheetInfo  // SI 727 Seventh Schedule (b) multi-sheet info
  );
  doc.layer('TITLE_BLOCK');
  drawScheduleOfAreas(
    doc,
    scheduleParcels,
    mapBounds,
    blockPositions.scheduleOfAreas,
    logger,
    blockPositions,
    mapFeatureBounds,
    finalTickMarkBounds,
    {
      needsSplit:  blockPositions._schedNeedsSplit  ?? false,
      numCols:     blockPositions._schedNumCols     ?? 1,
      rowsPerCol:  blockPositions._schedRowsPerCol  ?? (scheduleParcels?.features?.length ?? 0),
    },
    optimalScale.value,
    _scheduleColumnWidthsPt,   // 3-v7: caller-provided widths from planner
  );
  doc.layer('TITLE_BLOCK');
  drawOutsideFigureData(
    doc,
    outsideFigureData,
    mapBounds,
    blockPositions.outsideFigureData,
    filteredBeacons,
    logger
  );
  doc.layer('TITLE_BLOCK');
  drawBeaconDescription(
    doc,
    filteredBeacons,
    mapBounds,
    blockPositions.beaconDescription
  );
  doc.layer('SCALE_BAR');
  drawScaleBar(
    doc,
    calculatedExtent,
    mapBounds,
    optimalScale,
    blockPositions.scaleBar,
    figureBounds
  );
  doc.layer('TITLE_BLOCK');
  drawSurveyStatement(doc, metadata, mapBounds, blockPositions.surveyStatement);
  // General Plans with party-wall servitudes: the servitude statement table,
  // placed by the same collision-free planner as every other block.
  if (Array.isArray(metadata?.servitudeStatement?.rows) && blockPositions.servitudeStatement) {
    drawServitudeStatement(doc, metadata, mapBounds, blockPositions.servitudeStatement);
  }
  doc.layer('NORTH_ARROW');
  drawNorthArrow(doc, mapBounds, blockPositions.northArrow);
  doc.layer('TITLE_BLOCK');
  drawSurveyorGeneralSignature(doc, mapBounds, blockPositions.sgSignature);

  doc.layer('TITLE_BLOCK');
  drawEndorsementBlock(doc, blockPositions.endorsement);

  // General-plan footer: the SI 727 survey-record-number statement, centred near
  // the bottom margin within the drawing space. mapBounds excludes the right
  // endorsement margin, so centring on mapBounds reads as centred in the drawing
  // area. General plans only — diagrams / working plans don't carry it.
  {
    const _pt = metadata?.planType;
    if (_pt === 'general-developed' || _pt === 'general-undeveloped') {
      const _fs = 9;
      doc.save().font('Helvetica').fontSize(_fs).fillColor('#000000');
      const _y = mapBounds.y + mapBounds.height - _fs - 4; // just above the bottom margin
      doc.text(GENERAL_PLAN_RECORD_STATEMENT, mapBounds.x, _y, {
        width: mapBounds.width, align: 'center', lineBreak: false,
      });
      // Bottom-margin footer line, BELOW the drawing-space bottom edge: three
      // fill-in fields spread left / centre / right across the drawing width.
      const _fy = mapBounds.y + mapBounds.height + 8;
      // The Surveyor-General's numbers, once entered: BCT / BCG / BDG by this sheet's paper size.
      const _foot = generalPlanMarginFooter({
        sheetName: pageSize.code,
        gpSheetNo: gpSheetNoFor(metadata, sheetInfo?.sheetNumber),
        srNo: metadata?.srNo,
        compilation: metadata?.compilation,
      });
      doc.text(_foot.left,   mapBounds.x, _fy, { width: mapBounds.width, align: 'left',   lineBreak: false });
      doc.text(_foot.center, mapBounds.x, _fy, { width: mapBounds.width, align: 'center', lineBreak: false });
      doc.text(_foot.right,  mapBounds.x, _fy, { width: mapBounds.width, align: 'right',  lineBreak: false });
      doc.restore();
      logger.info('[PDFKit] 🧾 General-plan survey-record-number statement + margin footer rendered');
    }
  }

  // 3-v7: structured warnings for each surrounding block that overlaps the polygon.
  // Mirrors DXF's per-block OverlapsPolygon warnings (same category names).
  const _pdfPoly = mapFeatureBounds?.pdfPoints ?? [];
  function _pdfWarnIfOverlap(name, pos) {
    if (!_pdfPoly || _pdfPoly.length < 3) return;
    if (!pos) return;
    // A schedule seated in BOTH side strips has a composite bbox that spans the
    // figure between its columns, so the bbox is useless as an overlap test —
    // it always "overlaps". Test the tables that are actually drawn.
    const rects = Array.isArray(pos.placedTables) && pos.placedTables.length > 0
      ? pos.placedTables.map((t) => ({ x: t.x, y: t.y, width: t.width, height: t.height }))
      : [{ x: pos.x, y: pos.y, width: pos.width, height: pos.height }];
    const hit = rects.find((r) => rectangleOverlapsPolygon(r, _pdfPoly, 0));
    if (hit) {
      warnings[`${name}OverlapsPolygon`] = {
        position: hit,
        hint: `${name} block rendered over the parcel figure.`,
      };
    }
  }

  _pdfWarnIfOverlap('outsideFigureData', blockPositions.outsideFigureData);
  _pdfWarnIfOverlap('scheduleOfAreas',   blockPositions.scheduleOfAreas);
  _pdfWarnIfOverlap('beaconDescription', blockPositions.beaconDescription);
  _pdfWarnIfOverlap('surveyStatement',   blockPositions.surveyStatement);
  _pdfWarnIfOverlap('servitudeStatement', blockPositions.servitudeStatement);
  _pdfWarnIfOverlap('sgSignature',       blockPositions.sgSignature);

  // Step 5c: Render tick marks AFTER all blocks are drawn.
  // blockPositions now contains the actual rendered bounds for all blocks,
  // so tick mark label collision checks correctly avoid every table.
  doc.layer('GRID');
  const tickMarks = renderOutsideFigureTickMarks(
    doc,
    outsideFigure,
    calculatedExtent,
    mapBounds,  // clearance area the crosses may occupy
    collisionDetector,
    logger,
    blockPositions.titleBlock,
    blockPositions,
    _topoPolyPts,  // Polygon PDF points for label collision avoidance
    optimalScale.value,
    _parcelSegments,  // parcel boundaries, so no cross lands over a stand
    _standLabelRects,  // and stand numbers, matching the DXF side
    // Place the crosses on the FIGURE's grid: they are the plan's coordinate
    // reference, so they must come from the same transform that draws the
    // figure, or the stated ground coordinates do not correspond to the
    // drawing. Masked while both boxes were fitted to the extent (each produced
    // its own proportional frame); now that the figure box carries the true
    // scale the two disagree, and the figure is the one that is right.
    figureBounds,
  );

  // A coordinate cross drawn across a table is a plan defect -- the SI 727 blocks are
  // the authoritative record and a cross through them obscures it. Ticks are rendered
  // last, so this compares what was actually drawn against where the blocks actually
  // landed, rather than against the reserved bounds computed before placement.
  const _tickBlockRects = tickAvoidRects(blockPositions);
  const _tickHits = [];
  for (const tick of tickMarks ?? []) {
    const r = tick?.bounds;
    if (!r) continue;
    for (const b of _tickBlockRects) {
      if (r.x < b.x + b.width && b.x < r.x + r.width &&
          r.y < b.y + b.height && b.y < r.y + r.height) {
        _tickHits.push({ tick: tick.name, block: b.name });
      }
    }
  }
  if (_tickHits.length > 0) {
    warnings.tickMarksOverlapBlocks = {
      count: _tickHits.length,
      hits: _tickHits.slice(0, 12),
      hint: 'Coordinate tick marks drawn over a plan block (e.g. Schedule of Areas).',
    };
    logger.warn(`[PDFKit] ⚠️ ${_tickHits.length} tick mark(s) drawn over a block: `
      + _tickHits.slice(0, 6).map(h => `${h.tick}->${h.block}`).join(', '));
  }

  // Step 6: (blocks already drawn above in Step 5b)
  logger.info(
    "[PDFKit] ℹ️ Step 6: All text overlays rendered (blocks drawn in Step 5b, tick marks in Step 5c)"
  );

  logger.info({
    msg: "[PDFKit] 🎨 Professional elements added",
    scheduleOfAreas: scheduleParcels.features.length > 0,
    outsideFigureData: !!outsideFigureData,
    beaconDescription: filteredBeacons.features.length > 0,
    surveyStatement: true,
    endorsementBlock: true,
  });

  // Step 7: Position and render map insets within map boundary (with collision detection)
  // Create a copy of placedBlocks to avoid mutation issues
  const placedBlocksCopy = blockPositions.placedBlocks
    ? [...blockPositions.placedBlocks]
    : [];

  const _unplacedInsets = [];
  const insetPositions = calculateInsetPositions(
    insetManager,
    mapBounds,
    blockPositions.mapFeatureBounds,
    placedBlocksCopy,
    logger,
    {
      // The crosses are drawn before the insets are seated, so they have to be
      // named here; the labels likewise. The footer text sits in the bottom band.
      obstacles: (tickMarks ?? []).map((t) => t?.bounds).filter(Boolean),
      collisionDetector,
      footerReserve: 22,
      // Every boundary as drawn (stands and the figure's own outline).
      segments: [
        ..._parcelSegments,
        ..._topoPolyPts.map((p, i) => {
          const q = _topoPolyPts[(i + 1) % _topoPolyPts.length];
          return { x1: p.x, y1: p.y, x2: q.x, y2: q.y };
        }),
      ],
      figureRing: _topoPolyPts,
      unplaced: _unplacedInsets,
    }
  );
  if (_unplacedInsets.length > 0) {
    const names = _unplacedInsets.map((n) => `${n}`);
    warnings.insetsNotPlaced = {
      count: _unplacedInsets.length,
      insets: names,
      hint: `${names.length} inset${names.length === 1 ? '' : 's'} (${names.slice(0, 6).join(', ')}${names.length > 6 ? ', ...' : ''}) did not fit on the sheet and ${names.length === 1 ? 'is' : 'are'} not drawn. A coarser scale, or fewer cramped stands, would make room.`,
    };
  }

  doc.layer('INSETS');
  insetManager.renderInsetsAtPositions(
    doc,
    insetPositions,
    calculatedExtent,
    mapBounds
  );

  // Log final Z-order collision registry statistics
  const zOrderStats = zOrderCollisionRegistry.getStats();
  logger.info({
    msg: "[PDFKit] 🎯 Z-Order Collision Registry Final Statistics",
    layer1_outsideFigure: zOrderStats.layer1_outsideFigure,
    layer2_parcelBoundaries: zOrderStats.layer2_parcelBoundaries,
    layer3_beacons: zOrderStats.layer3_beacons,
    layer4_standNumbers: zOrderStats.layer4_standNumbers,
    layer5_tickMarks: zOrderStats.layer5_tickMarks,
    layer6_textOverlays: zOrderStats.layer6_textOverlays,
    layer7_insets: zOrderStats.layer7_insets,
    totalElements: zOrderStats.total,
  });

  // ACTIVATE TRUE VECTOR GEOPDF CAPABILITIES
  if (trueGeoPDFGenerator && layerManager && adaptiveRenderer) {
    logger.info("[PDFKit] 🚀 Activating True Vector GeoPDF capabilities...");

    // Add ISO 32000-2 georeferencing
    trueGeoPDFGenerator.addGeoreferencingViewport();

    // Add interactive JavaScript for PDF viewer
    trueGeoPDFGenerator.addInteractiveJavaScript();

    // Render enhanced layers with interactive features
    trueGeoPDFGenerator.renderLayers();

    logger.info("[PDFKit] ✅ True Vector GeoPDF capabilities activated");
  }

  const chunks = [];

  // Collect PDF data in chunks
  doc.on("data", (chunk) => chunks.push(chunk));
  doc.on("end", () => {
    // All data collected
  });

  // End the document to trigger data collection
  doc.end();

  // Wait for all chunks to be collected
  await new Promise((resolve, reject) => {
    doc.on("end", resolve);
    doc.on("error", reject);
  });

  const pdfBuffer = Buffer.concat(chunks);

  // If outputPath provided, write buffer to file
  if (outputPath) {
    try {
      await writeFile(outputPath, pdfBuffer);
      logger.info({
        msg: "[PDFKit] GeoPDF generated successfully",
        outputPath,
        size: pdfBuffer.length,
      });
    } catch (error) {
      logger.error({
        msg: "[PDFKit] Failed to write PDF to file",
        outputPath,
        error: error.message,
      });
      throw error;
    }
  }

  // Build tileGrid summary when SI 727 Reg 32(3) ceiling requires multi-sheet tiling
  let tileGrid = null;
  if (optimalScale.needsTiling) {
    const extW = calculatedExtent.maxY - calculatedExtent.minY;
    const extH = calculatedExtent.maxX - calculatedExtent.minX;
    const mapWmm = mapBounds.width  / MM_TO_PT;
    const mapHmm = mapBounds.height / MM_TO_PT;
    const cols = Math.ceil(extW * 1000 / (optimalScale.value * mapWmm));
    const rows = Math.ceil(extH * 1000 / (optimalScale.value * mapHmm));
    tileGrid = {
      scaleDenominator: optimalScale.value,
      scaleLabel: optimalScale.label,
      sheetSize: pageSize.code || null,
      cols,
      rows,
      totalSheets: cols * rows,
      extentMinY: calculatedExtent.minY,
      extentMinX: calculatedExtent.minX,
      extentMaxY: calculatedExtent.maxY,
      extentMaxX: calculatedExtent.maxX,
      tileWidthM:  (extW / cols),
      tileHeightM: (extH / rows),
    };
    logger.warn({
      msg: '[PDFKit] 🗺️ tileGrid summary built',
      totalSheets: tileGrid.totalSheets,
      cols,
      rows,
      scale: optimalScale.label,
    });
  }

  // sheetSize returned as the canonical name (e.g. 'SI727_1000x800') for
  // round-trip consistency: intelligentPreview / PAPER_SIZES / DXF
  // generator all key by this form. pageSize.name is the display string
  // ('1000mm × 800mm') — don't use that here.
  const _returnedSheetSize = pageSize.code || null;
  // Orientation the PDF laid out at (width >= height ⇒ landscape). Shared with the
  // DXF so PDF↔DXF stay in lockstep on scale + sheet size + orientation.
  // NOTE: pageSize carries `size: [wPt, hPt]` (no .width/.height fields).
  const _returnedOrientation = pageSize.size?.[0] >= pageSize.size?.[1] ? 'landscape' : 'portrait';
  let ground;
  if (_recorder) {
    const a = transformCoords(calculatedExtent.minY, calculatedExtent.minX, calculatedExtent, figureBounds);
    const b = transformCoords(calculatedExtent.maxY, calculatedExtent.maxX, calculatedExtent, figureBounds);
    ground = { a, b, extent: calculatedExtent, page: { width: pageWidth, height: pageHeight }, denom: optimalScale.denominator ?? null };
  }
  return { pdfBuffer, suggestedScale, scale: optimalScale.label, sheetSize: _returnedSheetSize, orientation: _returnedOrientation, tileGrid, warnings, labelMetrics, ...(_recorder ? { ops: _recorder.ops, ground } : {}) };
}

async function _mergePDFBuffers(buffers, logger) {
  // Attempt pdf-lib merge (optional dependency)
  try {
    const { PDFDocument: PdfLibDoc } = await import('pdf-lib');
    const merged = await PdfLibDoc.create();
    for (const buf of buffers) {
      const src = await PdfLibDoc.load(buf);
      const pages = await merged.copyPages(src, src.getPageIndices());
      pages.forEach(p => merged.addPage(p));
    }
    const bytes = await merged.save();
    logger.info(`[TiledPDF] pdf-lib merge complete — ${buffers.length} pages`);
    return Buffer.from(bytes);
  } catch (_e) {
    // pdf-lib not installed — concatenate buffers and return; the route will ZIP them
    logger.warn('[TiledPDF] pdf-lib not available, returning concatenated raw buffers (install pdf-lib for true multi-page merge)');
    return Buffer.concat(buffers);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Sutherland-Hodgman polygon clipping against an axis-aligned rectangle.
// All coordinates are Cape Lo metres [Y, X] matching the tile extent convention.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Clip a 2-D polygon ring against a single half-plane edge of the clip rectangle.
 * @param {Array<[number,number]>} poly  Input ring as [[y,x], …]
 * @param {'minY'|'maxY'|'minX'|'maxX'} edge  Which clip edge
 * @param {number} limit  The edge coordinate value
 * @returns {Array<[number,number]>}
 */
const _silentLogger = { info: () => {}, warn: () => {}, error: () => {} };

// The payload -> GeoJSON translation lives in sheetPayloadGeometry.js, shared
// with the DXF renderer: "which parcels are on this sheet" is one rule, and two
// renderers each answering it in their own words is how the PDF and the DXF end
// up stating different things about the same survey.
const _closeLoRing = closeLoRing;

/**
 * Key plan (Sheet 0) for a polyline-cut multi-sheet plan: each sheet's own
 * `ring` polygon (an arbitrary shape, not a rectangle) is scaled to fit one
 * shared drawing area and labelled "SHEET N". It superseded the old tiled key
 * plan, which drew a uniform rectangular grid over ONE shared master figure —
 * retired with the grid-tiling path it indexed.
 */
async function _generateKeyPlanSheetFromRings(sheets, metadata, logger) {
  const KP_W = 297 * MM_TO_PT;
  const KP_H = 210 * MM_TO_PT;
  const MARGIN = 15 * MM_TO_PT;
  const TITLE_H = 32 * MM_TO_PT;
  const FOOTER_H = 12 * MM_TO_PT;

  const doc = blackInk(new PDFDocument({ size: [KP_W, KP_H], margin: 0 }));
  const chunks = [];
  doc.on('data', (c) => chunks.push(c));

  const township = placeCase(metadata?.surveyOf || metadata?.township || metadata?.title || 'Township');
  const district = placeCase(metadata?.district);
  const totalSheets = sheets.length;

  // ── Outer border ──
  doc.rect(MARGIN, MARGIN, KP_W - 2 * MARGIN, KP_H - 2 * MARGIN)
    .lineWidth(2).stroke('#000000');

  // ── Title block (top) — same styling as the tiled key plan it replaced ──
  const titleX = MARGIN;
  const titleY = MARGIN;
  const titleW = KP_W - 2 * MARGIN;
  doc.rect(titleX, titleY, titleW, TITLE_H).lineWidth(0.5).stroke('#000000');

  doc.fillColor('#000000').fontSize(16).font('Helvetica-Bold')
    .text('GENERAL PLAN', titleX, titleY + 4 * MM_TO_PT, { width: titleW, align: 'center' });
  doc.fontSize(9).font('Helvetica-Oblique')
    .text('of', titleX, titleY + 12 * MM_TO_PT, { width: titleW, align: 'center' });
  doc.fontSize(11).font('Helvetica-Bold')
    .text(`${township}${district ? ', ' + district + ' District' : ''}`, titleX, titleY + 17 * MM_TO_PT, { width: titleW, align: 'center' });
  doc.fontSize(10).font('Helvetica-Bold')
    .text('KEY PLAN', titleX, titleY + 24 * MM_TO_PT, { width: titleW, align: 'center' });

  // ── Drawing area for the sheet ring shapes ──
  const naGutter = 20 * MM_TO_PT; // room for the north arrow at right
  const drawX = MARGIN + 4 * MM_TO_PT;
  const drawY = MARGIN + TITLE_H + 6 * MM_TO_PT;
  const drawW = KP_W - 2 * MARGIN - 8 * MM_TO_PT - naGutter;
  const drawH = KP_H - 2 * MARGIN - TITLE_H - 6 * MM_TO_PT - FOOTER_H - 4 * MM_TO_PT;

  // Overall bounding box across every sheet's ring (Lo Y/X metres).
  let minY = Infinity, maxY = -Infinity, minX = Infinity, maxX = -Infinity;
  for (const sheet of sheets) {
    for (const p of sheet.ring || []) {
      if (!Number.isFinite(p?.y) || !Number.isFinite(p?.x)) continue;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
    }
  }
  const hasExtent = Number.isFinite(minY) && Number.isFinite(maxY) && Number.isFinite(minX) && Number.isFinite(maxX) && maxY > minY && maxX > minX;
  const spanY = hasExtent ? (maxY - minY) : 1;
  const spanX = hasExtent ? (maxX - minX) : 1;
  const fitScale = Math.min(drawW / spanY, drawH / spanX);
  const offX = drawX + (drawW - spanY * fitScale) / 2;
  const offY = drawY + (drawH - spanX * fitScale) / 2;

  // Lo Y (Westing/easting) -> horizontal; Lo X (Southing) -> vertical (down).
  const project = (p) => ({
    px: offX + (p.y - minY) * fitScale,
    py: offY + (p.x - minX) * fitScale,
  });

  const palette = ['#eef5fb', '#fbeeee', '#eefbee', '#fbf7ee', '#f0eefb', '#eefbf7'];
  for (let i = 0; i < sheets.length; i++) {
    const sheet = sheets[i];
    const ring = _closeLoRing(sheet.ring);
    const pts = ring.map(project);
    if (pts.length < 3) {
      logger.warn(`[SheetedKeyPlan] Sheet ${sheet.sheetNumber} ring has < 3 points — skipping cell`);
      continue;
    }
    doc.save();
    doc.moveTo(pts[0].px, pts[0].py);
    for (const pt of pts.slice(1)) doc.lineTo(pt.px, pt.py);
    doc.closePath();
    doc.lineWidth(1).fillAndStroke(palette[i % palette.length], '#1a3a5c');
    doc.restore();

    // Centroid of the ring's own vertices (excluding the closing repeat) for the label.
    const uniquePts = pts.slice(0, pts.length - 1);
    const cx = uniquePts.reduce((s, p) => s + p.px, 0) / uniquePts.length;
    const cy = uniquePts.reduce((s, p) => s + p.py, 0) / uniquePts.length;
    doc.fillColor('#1a3a5c').fontSize(12).font('Helvetica-Bold')
      .text(`SHEET ${sheet.sheetNumber}`, cx - 30, cy - 6, { width: 60, align: 'center', lineBreak: false });
  }

  // ── Drawing area outer border (drawn on top of the sheet cells) ──
  doc.rect(drawX, drawY, drawW, drawH).lineWidth(1.5).stroke('#000000');

  // ── North arrow (right of the drawing area, its own gutter) ──
  const naX = drawX + drawW + 6 * MM_TO_PT;
  const naY = drawY + 5 * MM_TO_PT;
  const naSize = 12 * MM_TO_PT;
  doc.moveTo(naX + naSize / 2, naY + naSize)
    .lineTo(naX + naSize / 2, naY)
    .lineWidth(1).stroke('#000000');
  doc.moveTo(naX + naSize / 2 - 4, naY + 6)
    .lineTo(naX + naSize / 2, naY)
    .lineTo(naX + naSize / 2 + 4, naY + 6)
    .stroke('#000000');
  doc.fillColor('#000000').fontSize(10).font('Helvetica-Bold')
    .text('N', naX + naSize / 2 - 5, naY + naSize + 2);

  // ── Scale/sheet info block, below the north arrow ──
  const infoX = naX;
  const infoY = naY + naSize + 14 * MM_TO_PT;
  doc.fillColor('#000').fontSize(7).font('Helvetica-Bold')
    .text('Sheet division', infoX, infoY, { width: 18 * MM_TO_PT });
  doc.font('Helvetica')
    .text(`Total sheets: ${totalSheets}`, infoX, infoY + 8, { width: 18 * MM_TO_PT });

  // ── Footer ──
  const footerY = KP_H - MARGIN - FOOTER_H;
  doc.moveTo(MARGIN, footerY).lineTo(KP_W - MARGIN, footerY).lineWidth(0.5).stroke('#000000');
  doc.fillColor('#333').fontSize(6.5).font('Helvetica')
    .text(
      `SI 727 of 1979, Seventh Schedule (b) — General Plan comprising more than one sheet. ` +
      `This key plan accompanies ${totalSheets} survey sheets, divided by a surveyor's cut through road space. ` +
      `Printed: ${new Date().toISOString().slice(0, 10)}`,
      MARGIN + 2, footerY + 2, { width: KP_W - 2 * MARGIN - 4 }
    );

  doc.end();
  await new Promise((resolve, reject) => { doc.on('end', resolve); doc.on('error', reject); });
  return Buffer.concat(chunks);
}

/**
 * Render a multi-sheet SI 727 General Plan directly from pre-derived
 * SheetPayload objects (app-frontend/src/utils/sheetPayloads.ts), one PDF
 * page per sheet, preceded by a key plan when there is more than one sheet.
 *
 * Each sheet's own figure, stands, parcels, outside-figure table and servitude
 * rows come straight off its SheetPayload — there is nothing to filter or clip,
 * because each part already IS its own figure. The payload -> GeoJSON reshaping
 * is in sheetPayloadGeometry.js, shared with the DXF renderer.
 *
 * @param {Object} options
 * @param {Array}  options.sheets   SheetPayload[], any order (re-sorted by sheetNumber).
 * @param {Object} [options.metadata]  Whole-plan metadata (surveyOf/district/…), shared by every sheet.
 * @param {Object} [options.beacons]   Whole-plan beacons GeoJSON FeatureCollection (optional).
 * @param {string} [options.projection]
 * @param {string} [options.scale]
 * @param {string} [options.sheetSize]
 * @param {string} [options.planType]
 * @param {string} [options.outputPath]  When set, the merged PDF is also written to disk.
 * @param {boolean} [options.returnPages]  When true, also return `pages`: the
 *   raw per-page PDF buffers (key plan first when present), for tests that
 *   need to verify one sheet's content in isolation from another's.
 * @returns {Promise<{ pdf: Buffer, pageCount: number, pages?: Buffer[] }>}
 */
export async function generateSheetedGeoPDF(options, logger) {
  const log = logger || _silentLogger;
  const {
    sheets,
    metadata = {},
    beacons = null,
    // The WHOLE-PLAN collection the single-sheet pass renders, already carrying
    // computed areas, edges, closure data and metadata. Each sheet selects its
    // own features from it rather than rebuilding parcels from the payload, so
    // a sheet differs from the single-sheet plan ONLY in which stands are on it.
    parcels: planParcels = null,
    // Passed through untouched, for the same reason. The single-sheet pass gets
    // the UI's collision-free beacon labels and its side annotations; handing a
    // sheet neither is not a simpler sheet, it is a different plan.
    beaconLabels = null,
    annotations = null,
    // undefined, never null: doc.info.GeoPDF_Projection = null crashes
    // PDFKit's own doc.end() (new PDFReference(doc, id, null) skips its
    // `data = {}` default because the arg is null, not undefined, so
    // `this.data.Filter` throws). undefined leaves the default param intact.
    projection = undefined,
    scale = undefined,
    sheetSize = undefined,
    planType = undefined,
    outputPath = null,
    returnPages = false,
    recordOps = false, // Also return each sheet's drawing as page-space operations (for the DXF)
    baseParcels = [], // Cadastral base features; those abutting a sheet's stands are drawn dashed
    baseOffshootM = null, // The whole plan's offshoot bound (generalPlanBaseParcels.planOffshootBound), the same on every sheet
    sheetScales = null, // The surveyor's own scale for a sheet, by sheet number ({ 2: '1:750' }): that sheet is drawn at it
  } = options || {};

  if (!Array.isArray(sheets) || sheets.length === 0) {
    throw new Error('generateSheetedGeoPDF: options.sheets must be a non-empty array');
  }

  const orderedSheets = [...sheets].sort((a, b) => a.sheetNumber - b.sheetNumber);
  const totalSheets = orderedSheets[0].totalSheets;

  const beaconsFC = (beacons && Array.isArray(beacons.features))
    ? beacons
    : { type: 'FeatureCollection', features: [] };
  const emptyFC = () => ({ type: 'FeatureCollection', features: [] });
  const annotationsFC = (annotations && Array.isArray(annotations.features))
    ? annotations
    : emptyFC();

  const pageBuffers = [];
  // What each sheet was actually rendered at, after its own paper/scale
  // escalation. The DXF export of the same plan is handed these so every sheet
  // is drawn on the same paper at the same scale as its PDF page.
  const layouts = [];

  // ── Key plan (Sheet 0) — skipped entirely for a single-sheet plan: SI 727
  // Seventh Schedule (b) key plans exist to index MULTIPLE sheets. ──
  if (totalSheets > 1) {
    const keyPlanBuf = await _generateKeyPlanSheetFromRings(orderedSheets, metadata, log);
    pageBuffers.push(keyPlanBuf);
    log.info(`[SheetedPDF] Key plan generated from ${orderedSheets.length} sheet rings`);
  }

  // `only` (a Set of positions in orderedSheets) limits a pass to those sheets; the rest keep what `previous`
  // rendered. A sheet already drawn at the scale the set is being unified to is not drawn again: the same
  // request, the same page, and on a plan of a few hundred stands a whole render (tens of seconds) for nothing.
  // A sheet the surveyor gave its own scale to (a small part of the figure drawn larger so it fills its sheet)
  // is drawn at that scale and is left out of the unifying below.
  const pinnedScale = (sheet) => {
    const s = sheet?.scale ?? sheetScales?.[sheet?.sheetNumber] ?? sheetScales?.[String(sheet?.sheetNumber)]
    return typeof s === 'string' && /^1:\d+$/.test(s.trim()) ? s.trim() : null
  }
  const renderSheets = async (scaleArg, only = null, previous = null) => {
    const pages = [];
    const sheetLayouts = [];
    // What each sheet's render warned about, so the caller can tell the surveyor.
    const sheetWarnings = [];
    const warningsBySheet = [];
    const records = [];
    for (const [position, sheet] of orderedSheets.entries()) {
    if (only && !only.has(position) && previous) {
      pages.push(previous.pages[position]);
      sheetLayouts.push(previous.sheetLayouts[position]);
      warningsBySheet[position] = previous.warningsBySheet?.[position] ?? [];
      sheetWarnings.push(...warningsBySheet[position]);
      if (recordOps && previous.records[position]) records.push(previous.records[position]);
      continue;
    }
    const outsideFigure = sheetOutsideFigure(sheet);
    // The plan's own features for this sheet's stands, when the whole-plan
    // collection was supplied -- so the sheet keeps the computed areas, edges
    // and metadata the single-sheet pass renders. Falls back to the payload's
    // own parcels when it was not.
    const parcels = selectSheetFeatures(planParcels, sheet);
    const outsideFigureData = sheetOutsideFigureData(sheet);
    // This sheet's servitude rows where it has them, the plan's where it does
    // not, on a copy -- never mutating the shared `metadata` between sheets.
    const perSheetMetadata = sheetMetadata(metadata, sheet, orderedSheets);

    const result = await _generateGeoPDFInner({
      signal: options?.signal,
      parcels,
      // Not the beacons of stands on the other sheets that happen to lie just past this sheet's figure.
      beacons: sheetBeacons(beaconsFC, sheet, orderedSheets, planParcels),
      annotations: annotationsFC,
      outsideFigure,
      projection,
      metadata: perSheetMetadata,
      outsideFigureData,
      beaconLabels,
      scale: pinnedScale(sheet) ?? scaleArg,
      sheetSize,
      planType,
      // No fullFigureLabel: unlike a rectangular tile (a slice of ONE shared
      // master figure), each sheet here has its OWN distinct outside figure,
      // so the title block's beacon sequence must come from THIS sheet's own
      // vertices, which is what omitting fullFigureLabel already falls back to.
      sheetInfo: sheetSheetInfo(sheet, orderedSheets),
      recordOps,
      baseParcels,
      baseOffshootM,
    }, log);

    pages.push(result.pdfBuffer);
    if (recordOps) records.push({ sheetNumber: sheet.sheetNumber, totalSheets: sheet.totalSheets, ops: result.ops, ground: result.ground, scale: result.scale, sheetSize: result.sheetSize });
    sheetLayouts.push({ sheetNumber: sheet.sheetNumber, scale: result.scale, sheetSize: result.sheetSize });
    const hints = warningHints(result.warnings, `Sheet ${sheet.sheetNumber}: `);
    sheetWarnings.push(...hints);
    warningsBySheet[position] = hints;
    log.info(`[SheetedPDF] Sheet ${sheet.sheetNumber}/${sheet.totalSheets} generated (${result.pdfBuffer.length} bytes)`);
  }
    return { pages, sheetLayouts, warnings: sheetWarnings, warningsBySheet, records };
  };

  // Every sheet of ONE plan is drawn at ONE scale. A sheet that needed a coarser
  // scale to keep its blocks clear of each other (a long servitude table, say)
  // pulls the others with it: re-render all sheets at the coarsest scale any of
  // them needed, so the sheets read as a set and the DXF -- which is handed
  // these layouts -- matches the PDF sheet for sheet.
  // A sheet at its own (pinned) scale neither sets nor follows the scale the others are unified to.
  let rendered = await renderSheets(scale);
  const free = orderedSheets.map((s) => pinnedScale(s) === null);
  for (let pass = 0; pass < 3; pass++) {
    const denoms = rendered.sheetLayouts.map((l, i) => (free[i] ? parseInt(String(l.scale).split(':')[1], 10) : NaN)).filter(Number.isFinite);
    const coarsest = Math.max(...denoms);
    if (denoms.length < 2 || denoms.every((d) => d === coarsest)) break;
    // Only the sheets NOT already at the coarsest scale: those at it would come out identical.
    const redo = new Set();
    rendered.sheetLayouts.forEach((l, i) => { if (free[i] && parseInt(String(l.scale).split(':')[1], 10) !== coarsest) redo.add(i); });
    log.info(`[SheetedPDF] Sheets resolved to different scales (${rendered.sheetLayouts.map((l) => l.scale).join(', ')}) — re-rendering ${redo.size === orderedSheets.length ? 'every sheet' : 'the ' + redo.size + ' not at it'} at 1:${coarsest}`);
    rendered = await renderSheets(`1:${coarsest}`, redo, rendered);
  }
  pageBuffers.push(...rendered.pages);
  layouts.push(...rendered.sheetLayouts);

  const pdf = await _mergePDFBuffers(pageBuffers, log);

  if (outputPath) {
    await writeFile(outputPath, pdf);
  }

  const out = { pdf, pageCount: pageBuffers.length, layouts, warnings: rendered.warnings };
  if (recordOps) out.records = rendered.records;
  if (returnPages) out.pages = pageBuffers;
  return out;
}
