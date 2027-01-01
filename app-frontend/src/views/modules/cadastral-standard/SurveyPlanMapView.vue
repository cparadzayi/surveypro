<template>
  <div ref="planRoot" class="survey-plan-map-container" :class="{ 'panel-collapsed': isPanelCollapsed }" :style="planHeight ? { '--plan-h': planHeight } : undefined">
    <!-- Map Canvas (now first in DOM = left column) -->
    <div ref="mapCanvasContainer" class="map-canvas-container">
      <!-- Expand Panel Button (shown when collapsed) -->
      <button v-if="isPanelCollapsed" @click="isPanelCollapsed = false" class="expand-btn" title="Show configuration panel">
        ▶ Config
      </button>
      
      <div ref="mapContainer" class="map-canvas"></div>

      <!-- Connecting data: the tie from this beacon to a parent beacon of the
           survey being subdivided. Distance and bearing are COMPUTED from the
           two coordinates, never typed, so they cannot disagree with the
           coordinate list. -->
      <div v-if="activeConnectionEditor" v-dialog="{ label: 'Edit connection', onClose: () => (activeConnectionEditor = null) }" class="side-modal-backdrop" @click.self="activeConnectionEditor = null">
        <div class="side-modal">
          <div class="side-modal-title">
            Connection from {{ activeConnectionEditor.letter }} ({{ activeConnectionEditor.fromBeacon }})
          </div>
          <label>Parent beacon
            <select v-model="activeConnectionEditor.toBeacon">
              <option value="">— none —</option>
              <option v-for="n in connectionTargets" :key="n" :value="n">{{ n }}</option>
            </select>
          </label>
          <div v-if="activeConnectionMeasure" class="conn-measure">
            <div><span>Distance</span><strong>{{ activeConnectionMeasure.distanceM.toFixed(2).replace('.', ',') }} m</strong></div>
            <div><span>Direction</span><strong>{{ formatBearingDMS(activeConnectionMeasure.bearingDeg) }}</strong></div>
          </div>
          <p v-else-if="activeConnectionEditor.toBeacon" class="conn-warn">
            That beacon sits on this one — there is no direction to point.
          </p>
          <p v-else class="conn-hint">
            Pick the parent beacon this corner was connected to. The diagram draws a
            ray toward it, an arrowhead at the far end, and letters the distance.
          </p>
          <div class="side-modal-actions">
            <button type="button" class="btn-primary" :disabled="!activeConnectionMeasure" @click="saveConnectionEditor">Save</button>
            <button type="button" @click="clearConnectionEditor">Clear</button>
            <button type="button" @click="activeConnectionEditor = null">Cancel</button>
          </div>
        </div>
      </div>







      <!-- Map Controls -->
      <div class="map-controls">
        <button @click="fitBounds" class="control-btn" title="Fit to extent">🔍</button>
      </div>
      
    </div>

    <!-- Configuration Panel (now on the right) -->
    <div v-if="!isPanelCollapsed" class="config-panel">
      <div class="config-header">
        <h3 class="config-title">Plan Configuration</h3>
        <button @click="isPanelCollapsed = true" class="collapse-btn" title="Hide panel to maximize map">
          ▶
        </button>
      </div>

      <!-- Tabs: each holds one screenful, so nothing needs hunting for by scrolling. -->
      <div class="config-tabs" role="tablist" aria-label="Plan configuration sections" @keydown="onConfigTabKeydown">
        <button
          v-for="t in configTabs"
          :id="`cfg-tab-${t.id}`"
          :key="t.id"
          type="button"
          role="tab"
          class="config-tab"
          :class="{ 'config-tab-active': configTab === t.id }"
          :aria-selected="configTab === t.id"
          :aria-controls="`cfg-panel-${t.id}`"
          :tabindex="configTab === t.id ? 0 : -1"
          @click="configTab = t.id"
        >
          <span aria-hidden="true">{{ t.icon }}</span>
          <span>{{ t.label }}</span>
        </button>
      </div>

      <div class="config-content">
        <div id="cfg-panel-plan" v-show="configTab === 'plan'" role="tabpanel" aria-labelledby="cfg-tab-plan">
        <!-- Plan Type -->
        <div class="config-group">
          <label class="config-label" for="plan-type">Plan Type</label>
          <select id="plan-type" v-model="config.planType" class="config-input">
            <option
              v-for="opt in planTypeOptions"
              :key="opt.value"
              :value="opt.value"
              :disabled="!opt.enabled"
            >
              {{ opt.label }}{{ opt.enabled ? '' : ' (not in this record)' }}
            </option>
          </select>
          <p v-if="planTypeOptions.some(o => !o.enabled)" class="plan-type-gated-note">
            This record is configured as {{ compositionLabel }}.
          </p>
        </div>
        <!-- Diagram only: the diagram's subject is a plan choice. Tagging lives in Boundaries & Abutters. -->
        <div v-if="isDiagramMode" class="config-group diagram-subject-hint" role="group" aria-labelledby="cfg-subject-label">
          <span class="config-label" id="cfg-subject-label">Diagram subject</span>
          <ParcelSelect
            :options="diagramSubjectOptions"
            v-model="selectedDiagramParcelId"
            placeholder="Search stand or designation, or click the map…"
            @select="onDiagramSubjectPicked"
          />
          <p v-if="!selectedDiagramParcelId" class="mt-1 text-xs text-amber-600">
            👆 Or click the parcel on the map to choose the diagram subject.
          </p>
          <p v-else class="mt-1 text-xs text-green-700">
            ✓ Diagram subject: <strong>{{ selectedSubjectName }}</strong>
          </p>
          <div v-if="selectedDiagramParcelId" class="mt-2 text-xs">
            <label class="config-label" for="subject-label-rotation">Map label rotation: {{ subjectLabelRotation }}°</label>
            <input id="subject-label-rotation" type="range" min="0" max="359" step="1" v-model.number="subjectLabelRotation" class="w-full" />
            <div class="flex gap-2 mt-1">
              <button type="button" class="config-input" @click="subjectLabelRotation = subjectLabelRotation - 15">⟲ 15°</button>
              <button type="button" class="config-input" @click="subjectLabelRotation = subjectLabelRotation + 15">⟳ 15°</button>
              <button type="button" class="config-input" @click="resetSubjectLabel">Reset</button>
            </div>
            <p class="mt-1 text-gray-500">Drag the label on the map to move it; click it to select.</p>
          </div>
        </div>

        <!-- Boundaries & Abutters, read-only: the tags this plan prints. -->
        <div v-if="isSideAnnotationMode" class="config-group boundaries-summary" role="group" aria-labelledby="cfg-boundaries-label">
          <span class="config-label" id="cfg-boundaries-label">Boundaries: {{ boundarySummary.tagged }} of {{ boundarySummary.total }} subjects tagged</span>
          <ul v-if="boundarySummary.rows.some(r => r.total > 0)" class="boundaries-list">
            <li v-for="r in boundarySummary.rows.filter(r => r.total > 0)" :key="r.id">
              <strong>{{ r.label }}</strong>:
              <span v-if="r.roads">{{ r.roads }} road{{ r.roads > 1 ? 's' : '' }}</span><span v-if="r.roads && (r.servitudes || r.neighbours)">, </span>
              <span v-if="r.servitudes">{{ r.servitudes }} servitude{{ r.servitudes > 1 ? 's' : '' }}</span><span v-if="r.servitudes && r.neighbours">, </span>
              <span v-if="r.neighbours">{{ r.neighbours }} neighbour{{ r.neighbours > 1 ? 's' : '' }}</span>
            </li>
          </ul>
          <p v-else class="text-xs text-amber-600 mt-1">No roads, servitudes or neighbours are tagged yet.</p>
          <button type="button" class="config-input mt-1" @click="editInBoundaries">Edit in Boundaries &amp; Abutters</button>
        </div>

        <!-- Scale (SI 727 Section 32(2) Prescribed) -->
        <div class="config-group">
          <label class="config-label" for="plan-scale">Scale (SI 727 §32(2))</label>
          <select id="plan-scale" v-model="config.scale" @change="updateScale" class="config-input">
            <option value="auto">Auto (Recommended)</option>
            <!-- In numeric order: 1:100 to 1:750, then 1:1000 to 1:7500, then 1:10000 up. -->
            <optgroup label="Detailed (÷10)">
              <option value="1:100">1:100</option>
              <option value="1:125">1:125</option>
              <option value="1:150">1:150</option>
              <option value="1:200">1:200</option>
              <option value="1:250">1:250</option>
              <option value="1:300">1:300</option>
              <option value="1:400">1:400</option>
              <option value="1:500">1:500</option>
              <option value="1:600">1:600</option>
              <option value="1:750">1:750</option>
            </optgroup>
            <optgroup label="Base Scales (×1)">
              <option value="1:1000">1:1000</option>
              <option value="1:1250">1:1250</option>
              <option value="1:1500">1:1500</option>
              <option value="1:2000">1:2000</option>
              <option value="1:2500">1:2500</option>
              <option value="1:3000">1:3000</option>
              <option value="1:4000">1:4000</option>
              <option value="1:5000">1:5000</option>
              <option value="1:6000">1:6000</option>
              <option value="1:7500">1:7500</option>
            </optgroup>
            <optgroup label="Regional (×10)">
              <option value="1:10000">1:10000</option>
              <option value="1:12500">1:12500</option>
              <option value="1:15000">1:15000</option>
              <option value="1:20000">1:20000</option>
              <option value="1:25000">1:25000</option>
              <option value="1:30000">1:30000</option>
              <option value="1:40000">1:40000</option>
              <option value="1:50000">1:50000</option>
              <option value="1:60000">1:60000</option>
              <option value="1:75000">1:75000</option>
            </optgroup>
          </select>
          <div v-if="intelligentPreview && config.scale === 'auto'" class="mt-1 text-xs text-indigo-600 font-medium">
            ✓ Recommended: {{ intelligentPreview.scale.label }}
          </div>
          <div v-else-if="previewError" class="mt-1 text-xs text-amber-600">
            ⚠ Preview unavailable ({{ previewError }}) — the plan will still generate;
            scale and sheet are chosen by the server.
          </div>
        </div>

        <!-- A working plan is always A4: the only choice is which way up -->
        <div v-if="config.planType === 'working-plan'" class="config-group" role="group" aria-labelledby="cfg-wp-sheet-label">
          <span class="config-label" id="cfg-wp-sheet-label">Sheet (A4)</span>
          <select v-model="config.orientation" class="config-input" aria-label="Sheet orientation">
            <option value="landscape">Landscape (297 × 210 mm)</option>
            <option value="portrait">Portrait (210 × 297 mm)</option>
          </select>
          <p class="text-xs text-gray-500 mt-1">The scale moves, not the paper, when the figure will not fit.</p>
        </div>

        <!-- Sheet Size (SI 727 Compliant) -->
        <div v-else class="config-group" role="group" aria-labelledby="cfg-sheet-label">
          <span class="config-label" id="cfg-sheet-label">Sheet Size (SI 727)</span>
          <div class="paper-size-display">
            <span class="font-semibold text-indigo-600">{{ recommendedSheetSize }}</span>
            <span class="text-gray-600 ml-2" v-if="intelligentPreview">
              ({{ intelligentPreview.layout.sheet.width }}×{{ intelligentPreview.layout.sheet.height }}mm)
            </span>
            <button @click="showPaperSizeOptions = !showPaperSizeOptions" class="ml-2 text-sm text-indigo-600 hover:text-indigo-800">
              Change
            </button>
          </div>
          <div v-if="showPaperSizeOptions" class="mt-2">
            <select v-model="config.sheetSize" @change="onSheetSizeChange" class="config-input" aria-label="Sheet size">
              <option
                v-for="opt in paperSizeOptionsFor(config.planType)"
                :key="opt.value"
                :value="opt.value"
              >{{ opt.label }}</option>
            </select>
          </div>
        </div>

        </div>

        <div id="cfg-panel-title" v-show="configTab === 'title'" role="tabpanel" aria-labelledby="cfg-tab-title">
        <!-- Surveyor Info -->
        <div class="config-group">
          <label class="config-label" for="plan-surveyor-name">Surveyor Name</label>
          <input id="plan-surveyor-name" v-model="config.surveyorName" type="text" class="config-input" readonly />
        </div>

        <div class="config-group">
          <label class="config-label" for="plan-license-number">Licence Number</label>
          <input id="plan-license-number" v-model="config.licenseNumber" type="text" class="config-input" readonly />
        </div>

        <div class="config-group">
          <label class="config-label" for="plan-survey-date">Survey Date</label>
          <DateInputDDMMYYYY id="plan-survey-date" v-model="config.surveyDate" class="config-input" disabled />
          <p class="text-xs text-gray-500 mt-1">Surveyor and survey date come from your profile and Project Setup, so they are entered once.
            <button type="button" class="underline text-blue-700" @click="editInSetup">Edit in Project Setup</button></p>
        </div>

        <!-- Numbers the Surveyor-General gives after preliminary examination -->
        <div class="config-group" role="group" aria-labelledby="cfg-sg-numbers-label">
          <span class="config-label" id="cfg-sg-numbers-label">Surveyor-General numbers</span>
          <p class="text-xs text-gray-500 mb-1">Enter these once the office has examined the survey. They print on the diagrams (and are saved with the project).</p>
          <div v-for="f in OFFICE_NUMBER_FIELDS" :key="f.key" class="mb-1">
            <label class="text-xs" :for="`plan-sg-${f.key}`">{{ f.label }}</label>
            <input :id="`plan-sg-${f.key}`" v-model="officeNumbers[f.key]" type="text" class="config-input"
              :placeholder="f.placeholder" @change="saveOfficeNumbers" />
          </div>
          <!-- General Plan: the office gives each SHEET its own number, after the code for its paper size. -->
          <template v-if="isGeneralPlanMode">
            <div v-for="r in gpSheetRows" :key="r.n" class="mb-1">
              <label class="text-xs" :for="`plan-sg-gp-sheet-${r.n}`">
                {{ gpSheetRows.length > 1 ? `${r.label} — S.G. number` : 'General Plan S.G. number' }}
              </label>
              <input :id="`plan-sg-gp-sheet-${r.n}`" :value="gpSheetNumbers[String(r.n)] ?? ''" type="text" class="config-input"
                placeholder="e.g. 123/2026" @input="setGpSheetNumber(r.n, ($event.target as HTMLInputElement).value)" />
            </div>
            <p class="text-xs text-gray-500">Only the number: the plan prints it after BCT, BCG or BDG, chosen from the sheet size it ends up on.</p>
          </template>
          <div v-if="isDiagramMode" class="mb-1">
            <label class="text-xs" for="plan-sg-diagram-no">Diagram S.G. No. <span v-if="selectedDiagramParcelId">({{ selectedSubjectName }})</span></label>
            <input id="plan-sg-diagram-no" v-model="currentDiagramSgNo" type="text" class="config-input"
              :disabled="!selectedDiagramParcelId" :placeholder="selectedDiagramParcelId ? 'e.g. 466/2026' : 'Pick the diagram subject first'" />
          </div>
        </div>

        <!-- The client signs for the beacons on a screen of its own -->
        <router-link :to="{ path: '/modules/cadastral-standard/beacon-receipt', query: { project: String(projectId) } }" class="config-group text-sm text-blue-700 underline">Beacon receipt for the client to sign →</router-link>
        <router-link :to="{ path: '/modules/cadastral-standard/record-checklist', query: { project: String(projectId) } }" class="config-group text-sm text-blue-700 underline">Check the record against the checklist →</router-link>

        <!-- Properties at a beacon that the working plan does not draw (the examiners ask for them on the WP and its insets) -->
        <div class="config-group" role="group" aria-labelledby="cfg-wp-abutters-label">
          <label class="config-label" id="cfg-wp-abutters-label" for="plan-wp-abutters">Working plan: abutting properties at beacons</label>
          <p class="text-xs text-gray-500 mb-1">One beacon per line, names separated by ';'. Start a name with N, NE, E, SE, S, SW, W or NW to put it on that side. Parcels drawn on the plan are named already.</p>
          <textarea id="plan-wp-abutters" v-model="beaconAbuttersText" rows="4" class="config-input font-mono text-xs"
            placeholder="DB: S Sebanga Park Township&#10;SLE: SE Road; E Shurugwi Township" @change="persistSideAnnotations" />
        </div>

        <!-- SI 727 16(5): new beacons the surveyor states are corners (the boundary bends there), not beacons on a line -->
        <div class="config-group" role="group" aria-labelledby="cfg-align-corners-label">
          <label class="config-label" id="cfg-align-corners-label" for="plan-align-corners">Corners, not beacons on a line (SI 727, Section 16(5))</label>
          <p class="text-xs text-gray-500 mb-1">New beacons within a metre of the line between two found beacons are held to that line. Name here any that are corners where the boundary bends, separated by commas or spaces.</p>
          <input id="plan-align-corners" v-model="alignmentCornersText" class="config-input font-mono text-xs"
            placeholder="2289A" @change="persistSideAnnotations" />
        </div>

        </div>

        <div id="cfg-panel-layers" v-show="configTab === 'layers'" role="tabpanel" aria-labelledby="cfg-tab-layers">
        <!-- Map Layers -->
        <div class="config-group" role="group" aria-labelledby="cfg-layers-label">
          <span class="config-label" id="cfg-layers-label">Map Layers</span>
          <div class="layer-controls-sidebar">
            <label class="layer-sidebar-item">
              <input type="checkbox" v-model="showParcels" @change="toggleParcelsVisibility">
              <span>Land Parcels ({{ parcels.length }})</span>
            </label>
            <label class="layer-sidebar-item">
              <input type="checkbox" v-model="showPoints" @change="togglePointsVisibility">
              <span>Survey Points ({{ coordinatePoints.length }})</span>
            </label>
            <label class="layer-sidebar-item" v-if="intelligentPreview">
              <input type="checkbox" v-model="showTopology" @change="toggleTopologyVisibility">
              <span>Beacons ({{ intelligentPreview.topology.beacons.length }})</span>
            </label>
            <label class="layer-sidebar-item" v-if="intelligentPreview">
              <input type="checkbox" v-model="showAdaptiveLabels" @change="toggleLabelsVisibility">
              <span>Parcel Labels</span>
            </label>
            <label class="layer-sidebar-item" v-if="intelligentPreview">
              <input type="checkbox" v-model="showLayoutGuides" @change="toggleLayoutGuidesVisibility">
              <span>SI 727 Layout Guides</span>
            </label>
            <label class="layer-sidebar-item">
              <input type="checkbox" v-model="config.showSchedule">
              <span>Schedule of Areas</span>
            </label>
            <label class="layer-sidebar-item">
              <input type="checkbox" v-model="config.showOutsideFigure">
              <span>Outside Figure</span>
            </label>
          </div>
        </div>

        <!-- Outside Figure Data Panel -->
        <div class="config-group" v-if="outsideFigureData" role="group" aria-labelledby="cfg-ofd-label">
          <span class="config-label" id="cfg-ofd-label">Outside Figure Data</span>


          <!-- Coordinate system label -->
          <div class="ofd-coord-system">
            System: Lo {{ config.centralMeridian }}° &nbsp;|&nbsp;
            {{ outsideFigureData.edges.length }} sides
          </div>

          <!-- Constants row -->
          <div v-if="outsideFigureData.constants" class="ofd-constants-row">
            <span class="ofd-label">Constants ({{ outsideFigureData.constants.pointId }}):</span>
            Y {{ formatCoordinateWithSign(outsideFigureData.constants.y) }},
            X {{ formatCoordinateWithSign(outsideFigureData.constants.x) }}
          </div>

          <!-- Edge table -->
          <div class="ofd-table-wrapper">
            <table class="ofd-sidebar-table">
              <thead>
                <tr>
                  <th>SIDES</th>
                  <th>m</th>
                  <th>DIR °′″</th>
                  <th>Pt</th>
                  <th>Y</th>
                  <th>X</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(edge, idx) in outsideFigureData.edges" :key="idx">
                  <td>{{ edge.side }}</td>
                  <td>{{ edge.distance.toFixed(2) }}</td>
                  <td class="nowrap">{{ edge.direction }}</td>
                  <td>{{ edge.pointId }}</td>
                  <td>{{ formatCoordinateWithSign(edge.y) }}</td>
                  <td>{{ formatCoordinateWithSign(edge.x) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
        <div class="config-group" v-else-if="config.showOutsideFigure" role="group" aria-labelledby="cfg-ofd-empty-label">
          <span class="config-label" id="cfg-ofd-empty-label">Outside Figure Data</span>
          <p class="ofd-no-data">No outside figure parcel found. Designate a parcel as "Outside Figure" and run Compute Area &amp; Consistency.</p>
        </div>

        </div>
      </div>

      <!-- Pinned footer: the commands that finish the job never scroll out of reach. -->
      <div class="config-footer" role="group" aria-label="Export documents">
        <div class="format-toggles">
          <span class="format-caption">Export</span>
          <label><input type="checkbox" v-model="exportFormats.pdf" /> PDF</label>
          <label><input type="checkbox" v-model="exportFormats.dxf" /> DXF</label>
          <label><input type="checkbox" v-model="exportFormats.gpkg" /> GPKG</label>
        </div>
        <button @click="generatePlanDocuments" :disabled="isExporting" :title="`Generate ${planTypeLabel}`"
                class="btn-export btn-geopdf footer-primary">
          <span v-if="!isExporting">📋 Generate Plan</span>
          <span v-else>⏳ {{ exportStatus || 'Generating…' }} <span v-if="elapsedLabel" data-testid="generation-elapsed">({{ elapsedLabel }})</span></span>
        </button>
        <button v-if="generationAbort" type="button" @click="cancelGeneration" data-testid="cancel-generation" :disabled="savingStarted"
                class="btn-export footer-secondary">{{ savingStarted ? 'Saving — almost done' : '✕ Cancel generation' }}</button>
        <button @click="generateComprehensivePDF" :disabled="isExporting"
                class="btn-export btn-professional footer-secondary">
          <span v-if="!isExporting">📚 Complete Survey Record</span>
          <span v-else>⏳ Generating… <span v-if="elapsedLabel">({{ elapsedLabel }})</span></span>
        </button>
        <div v-if="geoPDFStatus" class="footer-status" :class="geoPDFStatus.available ? 'text-green-600' : 'text-amber-600'">
          {{ geoPDFStatus.message }}
        </div>
      </div>
    </div>

    <!-- Status Bar -->
    <div class="status-bar">
      <div class="status-item">
        <span class="status-label">Parcels:</span>
        <span class="status-value">{{ parcels.length }}</span>
      </div>
      <div class="status-item">
        <span class="status-label">Points:</span>
        <span class="status-value">{{ coordinatePoints.length }}</span>
      </div>
      <div class="status-item">
        <span class="status-label">Total Area:</span>
        <span class="status-value">{{ formatArea(totalArea) }}</span>
      </div>
      <div class="status-item">
        <span class="status-label">Extent:</span>
        <span class="status-value">{{ extentInfo }}</span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { surveyorInfoSource } from '../../../utils/surveyorInfoSource'
import { ref, computed, onMounted, onUnmounted, watch, nextTick, reactive } from 'vue'
import { SI727_GENERAL_PLAN_SHEET_SIZES } from '../../../../../app-shared/si727SheetSizes.js'
import { splitBeaconName, labelParts } from '../../../../../app-shared/beaconName.js'

defineOptions({ name: 'SurveyPlanMapView' })
import maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { toDateInputFormat, formatDateDDMMYYYY } from '@/utils/dateFormat'
import DateInputDDMMYYYY from '@/components/DateInputDDMMYYYY.vue'
import { jsPDF } from 'jspdf'
import html2canvas from 'html2canvas'
import { capeLoToWGS84, capeLoArrayToWGS84, geoJsonToCapeLoPoint, type CapeLoPoint } from '@/utils/coordinateTransform'
import { mapFitTarget } from '@/utils/mapExtent'
import { getCoordinatePointsForProject } from '@/utils/parcelMetadataComputer'
import { snapOuterRingToRegistry, computeRegistryAreaM2, computeParcelRegistryArea } from '@/utils/registryGeometry'
import { asBaseMapParcel, loadBaseMapParcels, parcelFromBaseRecord, digitizedPoints, snapshotEdgesStale, type SurveyParcel } from '@/utils/surveyParcels'
import { getSurveyPlanPreview, type PreviewData } from '@/services/surveyPlanPreview'
import { 
  optimizeLayout, 
  SI727_BLOCK_CONFIG, 
  calculateBoundingBox,
  type OverlayBlock, 
  type MapBounds, 
  type BoundingBox 
} from '@/utils/surveyPlanLayoutOptimizer'
import { formatArea, formatAreaCompact } from '@/utils/areaFormatting'
// Removed: CollisionDetector - using backend as single source of truth
import {
  type ExportOptions
} from '@/utils/professionalSurveyPlanExporter'
import {
  checkGeoPDFAvailability,
  generateGeoPDF,
  generateVectorGeoPDF,
  generateDXF,
  captureMapCanvas, 
  downloadBlob 
} from '@/services/geopdf'
import { generatePlanStatisticsPDF } from '@/utils/surveyPlanSummaryReport'
import {
  normalizeGeoJSONFeatureCollection,
  calculateNormalizedExtent,
  type CapeLoExtent
} from '@/utils/capeLoNormalization'
import { generateSurveyPlanSummaryPDF, type SurveyPlanSummaryData } from '@/utils/surveyPlanSummaryGenerator'
import { CalculationsPart1Generator, type SurveyPoint } from '@/utils/calculations-part1'
import { ComprehensiveDocumentGenerator, type ComprehensiveDocumentData } from '@/utils/comprehensive-document'
import { siteCalibrationFrom, localControlFrom, localControlToRegistryRows } from '@/utils/siteCalibration'
import type { SheetPayload } from '@/utils/sheetPayloads'
import { generateCalibrationReportPDF } from '@/utils/calibration-pdf'
import type { CoverPageInfo } from '@/utils/cover-page'
import { loadCoverLetterhead } from '@/utils/letterheadInfo'
import { listCoordinatePoints, updateLandParcel, loadSurveyStandNames } from '@/services/spatial'
import { composeCertificateSurveyOf } from '@/data/dsgCertificatePatterns'
import { isLinePoint, pointStatusOrDefault } from '@/utils/beaconStatus'
import { recordFreshness } from '@/utils/recordFreshness'
import { buildDSGCertificateBlob } from '@/composables/useDSGCertificate'
import { certificateBeforeRename, documentsChangeOf, landChangeOf, markTried, otherOutdatedPlans, outdatedRecords, outdatedWorkingPlans, recordIsDue, sameLand, triedAlready, unmarkTried, type LandChange } from './landRename'
import { bringReportUpToPermit, permitRecordWarnings } from '@/services/permitCheck'
import { registryNames, keepRegistered } from '@/utils/pointReconcile'
import { listAdoptedBeacons, listOwnSrNumbers, calibrationSourceSr } from '@/services/adoptedBeacons'
import { adoptedPointRef } from '@/utils/adoptedBasis'
import { withAdoptedPoints } from '@/utils/adoptedPoints'
import { saveDocument, getOutputManifest, supersedeDocument } from '@/services/documentStorage'
import { coordinatesChangedAt, outdatedDiagrams, DIAGRAM_DIR, type DiagramFormat } from './diagramFreshness'
import { generateWorkingPlanDXF, generateWorkingPlanPDF } from '@/services/workingPlan'
import { buildWorkingPlanSpec, parseBeaconAbutters, workingPlanEmptyReason, controlPointsForInset, selectedControlPointIds, ringNames, baseAbutterRequest, withBaseSides } from './workingPlanSpec'
import type { WorkingPlanSpecContext } from './workingPlanSpec'
import { beaconAbuttersFromBase } from '@/services/cadastralBase'
import { useComprehensivePDF } from '@/composables/useComprehensivePDF'
import { dispensationFromWorkflow } from '@/composables/useDispensationCertificate'
import { dsgCertificateFromWorkflow } from '@/composables/useDSGCertificate'
import api from '@/services/api'
import { bankersRound as sharedBankersRound } from '@/utils/dms'
import { clearCoordinatePointsCache } from '@/services/coordinatePointCache'
import { buildWorkflowExcel } from '@/utils/workflowExcelExporter'
import { autoSaveStepProducts } from '@/services/workflowProductStorage'
import { planTypeOutputSubdir } from '@/utils/project-directory'
import { saveWithOverwritePrompt } from '@/services/workflowProductStorage'
import { getPlanTypeMeta } from './planTypes'
import {
  buildPlanPayload, composePlanBaseName, composeScaleTag, resolveSubjectDesignation, validateGenerateRequest, validateOutputLocation,
  resolveScaleAndSheet,
  type PlanPayloadContext, type PlanDocumentSet,
} from './planPayload'
import { describeDxfWarnings, describeGenerationOutcome, formatElapsed, isCancelled, outputFolderPath } from './planOutcome'
import { confirmDialog, notify, notifyError, notifySuccess, notifyWarning } from '@/composables/useNotifications'
import { describeError } from '@/utils/errorMessage'
import { diagramReferenceMetadata } from './diagramReferenceMetadata'
import { upsertSubjectSidesLayer, resolveSubjectClick } from './subjectMapLayers'
import { summariseBoundaries } from './boundaryTagging'
import {
  OFFICE_NUMBER_FIELDS, officeNumbersFrom, changedOfficeNumbers, hydrateDiagramSgNumbers,
  withDiagramSgNumber, officeNumbersMetadata, printedGpCodes, reconcileSheetCodes, reloadOfficeNumbers, type OfficeNumbers,
} from './sgNumbers'
import { useSurveyors } from '@/composables/useSurveyors'
import { gpOfficeCode } from '../../../../../app-shared/si727SheetSizes.js'
import { useCadastralWorkflow } from '@/composables/useCadastralWorkflow'
import { isCalculatedPoint } from '@/utils/calculatedPoint'
import { deriveStoredSheets as deriveStoredSheetsFor, findOutsideFigureParcel, outsideFigureCapeLoRing } from './storedSheets'
import { readCuts } from '@/utils/cutStorage'
import { edgesAsListed, orderEdgesNorthClockwise, orderVerticesNorthClockwise } from '@/utils/outsideFigureOrder'
import { buildSheetSubjects, adjoiningSubjectsFor, type SheetSubject } from './sheetSubjects'
import { paperSizeOptionsFor } from './paperSizeOptions'
import { planTypeOptionsFor, normalizePlanTypeSelection } from './planTypeOptions'
import { useRecordComposition } from '@/composables/useRecordComposition'
import { describeComposition } from '@/utils/recordComposition'
import { subjectSides, annotationsForSubject, hydrateAnnotationsMap, type SideAnnotation } from './sideAnnotations'
import { hydrateServitudes, buildPartyWallStatementRows, type PartyWallStatementRow } from './servitudes'
import type { PartyWallRow } from '@/utils/fieldBookPagination'
import { makeConnection, upsertConnection, dismissConnection, autoConnections, mergeConnections, parentBoundaryRuns, adoptedConnectionWarnings, sideKey, type BoundaryRun, connectingDataRows, distanceBetween, bearingSouthBetween, formatBearingDMS, toLoPoint, vertexBeaconNames, type Connection, type StoredConnection, type LoPoint, type ConnectingDataRow } from './connections'
import { isRemainderParcel, isRoadParcel } from '@/utils/designationParcels'
import { beaconAlignment, describeAlignment, type AlignmentResult } from '../../../../../app-shared/beaconAlignment'
import { withStandWord } from '../../../../../app-shared/standSubject'
import { comparisonMethodAnnexurePDF } from '@/utils/beaconComparisonSection'
import { issuedSrNumber, srFileStem, withIssuedSrNumber } from '@/utils/srNumber'
import { sampleDataProblem, foundBeaconRows } from '@/utils/sampleBeacons'
import ParcelSelect from '@/components/inputs/ParcelSelect.vue'
import { buildParcelOptions } from '@/components/inputs/parcelSelect'
import { buildPlanDesignation, composeSurveySource } from '@/utils/planDesignation';
import { designationStandNames } from '@/utils/designationParcels';
import { checkLodgementDocuments } from '@/composables/useLodgementCheck';
import { withRecordPlans } from '@/utils/lodgementDocuments';
import { collectEnclosures, enclosureWarnings } from '@/services/recordEnclosures'
import { withEnclosures } from '@/utils/recordEnclosures'
import { buildLodgementWarnings } from '@/utils/lodgementDocuments';
import { saveSurveyRecordSections } from '@/composables/useSurveyRecordOutputs';
import { buildReportDataFromWorkflow } from '@/utils/reportDataFromWorkflow';
import { resolveSurveyDesignation } from '@/utils/surveyDesignation';
import { surveyDateForPrint, surveyMonthsText, undatedPointDate } from '@/utils/surveyDate';

// Props
const props = defineProps<{
  projectId: number
  workflowState?: any
  projectInfo: {
    designation?: string
    township?: string
    district?: string
    surveyType?: string
    surveyDate?: string
    surveyOf?: string
    surveyorName?: string
    licenseNumber?: string
    firm?: string
    address?: string
    isStateLand?: boolean
    centralMeridian?: number
    wholePortion?: string
    parentProperty?: string
    workingDirectory?: string
    name?: string
    deedOfTransferNo?: string
    parentDiagramNo?: string
    parentDiagramAnnexedTo?: string
    originalTitleDiagramNo?: string
    originalTitleAnnexedTo?: string
    originalTitleDeedNo?: string
    srNo?: string
    fileNo?: string
    gpNo?: string
    compilation?: string
  }
}>()

// Emit
const emit = defineEmits<{
  (e: 'export-complete', data: { format: string; filename: string }): void
}>()

// Refs
const mapContainer = ref<HTMLDivElement | null>(null)
const mapCanvasContainer = ref<HTMLDivElement | null>(null)
const map = ref<maplibregl.Map | null>(null)
const parcels = ref<any[]>([])
const coordinatePoints = ref<any[]>([])
/** The national control this project was tied to, for the working plan's locality inset. */
const projectControlPoints = ref<Array<{ name: string; X: number; Y: number; monuName: string; type?: string }>>([])
const isExporting = ref(false)
const exportStatus = ref('')
// Plan generation can take minutes: show how long it has been going and let the user stop it.
const generationAbort = ref<AbortController | null>(null)
// True once a Complete Survey Record run has begun writing: from then on it is finished, not stopped.
const savingStarted = ref(false)
const elapsedLabel = ref('')
let elapsedTimer: ReturnType<typeof setInterval> | null = null
function startElapsed() {
  const t0 = Date.now()
  elapsedLabel.value = formatElapsed(0)
  elapsedTimer = setInterval(() => { elapsedLabel.value = formatElapsed(Date.now() - t0) }, 1000)
}
function stopElapsed() {
  if (elapsedTimer) clearInterval(elapsedTimer)
  elapsedTimer = null
  elapsedLabel.value = ''
}
function cancelGeneration() {
  if (savingStarted.value) return
  generationAbort.value?.abort()
}
const pdfFinalScale = ref<string | null>(null)
const showPaperSizeOptions = ref(false)
const isPanelCollapsed = ref(false)

// Side-panel tabs. The tab shows what the user is configuring; export lives in the pinned footer.
type ConfigTab = 'plan' | 'title' | 'layers'
const configTabs: { id: ConfigTab; label: string; icon: string }[] = [
  { id: 'plan', label: 'Plan', icon: '📐' },
  { id: 'title', label: 'Title Block', icon: '🖋️' },
  { id: 'layers', label: 'Layers', icon: '🗺️' },
]
const configTab = ref<ConfigTab>('plan')
function onConfigTabKeydown(e: KeyboardEvent) {
  if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return
  e.preventDefault()
  const ids = configTabs.map(t => t.id)
  const at = ids.indexOf(configTab.value)
  const next = e.key === 'Home' ? 0
    : e.key === 'End' ? ids.length - 1
    : e.key === 'ArrowRight' ? (at + 1) % ids.length
    : (at - 1 + ids.length) % ids.length
  configTab.value = ids[next]
  nextTick(() => document.getElementById(`cfg-tab-${ids[next]}`)?.focus())
}
// GeoPDF status
const geoPDFAvailable = ref(false)
const geoPDFStatus = ref<{ available: boolean; message: string } | null>(null)

// Professional export options
const exportOptions = ref<ExportOptions>({
  sheetSize: 'auto',
  orientation: 'landscape',
  resolution: 'print',
  includeGrid: false,
  includeMarginGuides: false
})

// Configuration
const config = ref({
  planType: (props.projectInfo as any)?.planType || 'general-undeveloped',  // Accept from parent component
  scale: 'auto', // Auto-select optimal SI 727 scale
  sheetSize: 'auto' as 'auto' | 'SI727_500x400' | 'SI727_800x500' | 'SI727_1000x800' | 'A4' | 'A3',
  // A working plan's A4 sheet: usually landscape, portrait for a tall figure. Other plans take their
  // orientation from the sheet they are laid out on.
  orientation: 'landscape' as 'landscape' | 'portrait',
  surveyorName: props.projectInfo.surveyorName || '',
  licenseNumber: props.projectInfo.licenseNumber || '',
  surveyDate: toDateInputFormat(props.projectInfo.surveyDate) || toDateInputFormat(new Date()),
  showSchedule: true,
  showOutsideFigure: true,  // ⭐ NEW: Toggle for Outside Figure Data
  centralMeridian: (props.projectInfo as any).centralMeridian || 31,  // ⭐ Lo value for coordinate system
  areaType: 'urban' as 'urban' | 'peri-urban' | 'rural'
})

// Layer visibility
const showParcels = ref(true)
const showPoints = ref(true)
const parcelMarkers = ref<any[]>([])
const pointMarkers = ref<any[]>([])
const topologyMarkers = ref<any[]>([])

// Intelligent preview data (Phase 1-3 integration)
const intelligentPreview = ref<PreviewData | null>(null)
// Non-fatal: set when the intelligent-preview call fails. Generation still
// works (scale/sheet come from the surveyor or the backend resolver), but the
// recommendation badge and label overlays are missing, so say so.
const previewError = ref<string | null>(null)
const showTopology = ref(true)
const showAdaptiveLabels = ref(true)
const showLayoutGuides = ref(false)  // SI 727 layout overlay
const showSheetLayout = ref(true)

// Refined beacon labels (suffix-aware labeling for PDF generation)
const refinedBeaconLabels = ref<Array<{
  text: string
  coordinates: [number, number]
  parcelId: number | null
  type: 'beacon'
  beaconName: string
  isInsideParcel: boolean
  displayInParcel: number | null
  labelType: 'suffix' | 'full' | 'suppressed'
}>>([])

// Diagram subject selection
const selectedDiagramParcelId = ref<string | number | null>(null)
const sideAnnotationsBySubject = ref<Record<string, SideAnnotation[]>>({})
// Party-wall servitude statement rows for the General Plan. Loaded from the
// workflow's 'servitudes' step on each generation, so edits made in the
// Servitudes view are picked up even when this view was mounted earlier.
const servitudeStatementRows = ref<PartyWallStatementRow[]>([])
// Connecting data: the tie from a new beacon to a parent beacon of the survey
// being subdivided. Keyed by subject parcel, like the side annotations.
const connectionsBySubject = ref<Record<string, StoredConnection[]>>({})
/** What the surveyor has entered or cleared for this subject. The generated ones are not stored here. */
const storedConnections = computed<StoredConnection[]>(() => {
  const id = selectedDiagramParcelId.value
  return id == null ? [] : (connectionsBySubject.value[String(id)] ?? [])
})
/**
 * The connecting data the coordinates imply: a side of this figure that runs on, past its corner, to a beacon
 * that already stood on the remaining extent is tied to it (distance to 2 dp, banker's rounding). Generated
 * for a diagram only, and only once the subdivision has a remaining extent to connect to.
 */
/**
 * The beacons of the remaining extent a new corner may be tied to: the remainder's ring, and the ring of every
 * road the surveyor digitised as a parcel. Such a road is road reserve of the land being subdivided, not a new
 * stand (Masunungure, Subdivision C of Lot 4: PG7, the parent beacon at the road's end, is on the ROAD parcel's
 * ring, and Lot 1's side CD runs on through 1D to it).
 */
function remainingExtentNames(rem: any, list: any[]): string[] {
  const out = ringNames(rem)
  for (const p of list) if (p !== rem && p?.id !== rem?.id && isRoadParcel(p)) out.push(...ringNames(p))
  return [...new Set(out)]
}
/** A parcel that is a new stand of the subdivision: not the remainder, nor a road digitised as a parcel. */
const isNewStand = (p: any, rem: any) => p !== rem && p?.id !== rem?.id && !isRoadParcel(p)
/** Names of the beacons adopted from a previous survey (not visited), for SI 727 s.44(2) proviso (i). */
const adoptedBeaconNames = ref<Set<string>>(new Set())
/**
 * SI 727 s.44(2): what else a new corner may be connected to besides the remaining extent's beacons. A found
 * beacon (status F: found in the field, or adopted) of the parent property or of a previous subdivision of it --
 * such as one between two surveyed stands that abut the remainder -- counts where it stands on a straight run of
 * the parent property's boundary, which is the outline of the remainder, the new stands and any road parcel.
 */
function section44Context(rem: any, list: any[], points: Map<string, LoPoint>): { found: string[]; parentRuns: BoundaryRun[]; standSides: Set<string>; oldsFoundOnly: boolean } {
  const found: string[] = []
  for (const p of coordinatePoints.value as any[]) {
    const name = String(p?.name ?? '').trim()
    if (name && /^F/i.test(String(p?.status ?? ''))) found.push(name)
  }
  const rings: string[][] = []
  const standSides = new Set<string>()
  for (const p of list) {
    if (!(p === rem || p?.id === rem?.id || isRoadParcel(p) || isNewStand(p, rem))) continue
    let r = ringNames(p)
    if (r.length < 3) {
      const g = p?.geom?.coordinates?.[0]
      if (Array.isArray(g) && g.length >= 3) r = vertexBeaconNames(g as Array<[number, number]>, points)
    }
    if (r.length >= 3) rings.push(r)
    if (r.length >= 3 && isNewStand(p, rem)) for (let i = 0; i < r.length; i++) standSides.add(sideKey(r[i], r[(i + 1) % r.length]))
  }
  // A true remaining extent: tie only to its found beacons. An outside figure in its place keeps its own (s.52(4)).
  return { found, parentRuns: parentBoundaryRuns(rings, points), standSides, oldsFoundOnly: isRemainderParcel(rem) }
}
const generatedConnections = computed<Connection[]>(() => {
  if (!isDiagramMode.value || selectedDiagramParcelId.value == null) return []
  const list = Array.isArray(parcels.value) ? parcels.value : []
  const rem = list.find(p => isRemainderParcel(p)) ?? getOutsideFigureParcel()
  if (!rem) return []
  if (ringNames(rem).length < 3) return []
  const remainder = remainingExtentNames(rem, list)
  const corners = subjectVertexBeacons().map(v => v.beacon)
  const newBeacons = new Set<string>(corners.filter(Boolean))
  for (const p of list) if (isNewStand(p, rem)) for (const n of ringNames(p)) newBeacons.add(n)
  const points = loPointsByName()
  return autoConnections({ corners, remainder, newBeacons, points, ...section44Context(rem, list, points) })
})
/** What the figure shows and the diagram carries: the generated connections, with the surveyor's own over them. */
const currentConnections = computed<Connection[]>(() => mergeConnections(generatedConnections.value, storedConnections.value))
/**
 * The connecting data of EVERY stand, as the rows the Calculations print: what each diagram letters (generated
 * ties, with the surveyor's own over them), computed from the coordinates. Ties are generated only on a diagram
 * plan whose subdivision has a remaining extent; a stand's STORED connections are printed whatever the plan type,
 * and whether or not the stand is the one the screen treats as the outside figure. SR 237 has a single stand,
 * 973, which is therefore its own "outside figure", and its stored SLE -> DB was left out of the Calculations.
 */
/**
 * Whether the stands' ties are generated: on a diagram on screen, and whenever the record encloses diagrams, whatever
 * plan card is open. It used to be the screen's mode alone, so a record started from the Working Plan card printed its
 * diagrams' ties (Masunungure: 1D -> PG7 12,00 m, 2B -> A4, 3B -> PG6, ...) but no Connecting data in its Calculations.
 */
function tiesGenerated(): boolean {
  const composition = recordComposition.value
  return isDiagramMode.value || !composition || !!composition.includesDiagrams
}
function connectingDataForCalculations(): ConnectingDataRow[] {
  const list = Array.isArray(parcels.value) ? parcels.value : []
  const rem = list.find(p => isRemainderParcel(p)) ?? getOutsideFigureParcel()
  const subjects = list.filter(p => !rem || isNewStand(p, rem))
  const remainder = rem && subjects.length > 0 && ringNames(rem).length >= 3 ? remainingExtentNames(rem, list) : []
  const generate = tiesGenerated() && remainder.length >= 3
  const points = loPointsByName()
  const newBeacons = new Set<string>()
  for (const p of subjects) for (const n of ringNames(p)) newBeacons.add(n)
  const rows: ConnectingDataRow[] = []
  const s44 = generate ? section44Context(rem, list, points) : { found: [], parentRuns: [], standSides: new Set<string>(), oldsFoundOnly: false }
  for (const p of list) {
    const stored = connectionsBySubject.value[String(p.id)] ?? []
    const ring = p?.geom?.coordinates?.[0]
    const generated = generate && subjects.includes(p) && Array.isArray(ring) && ring.length >= 3
      ? autoConnections({ corners: vertexBeaconNames(ring as Array<[number, number]>, points), remainder, newBeacons, points, ...s44 })
      : []
    rows.push(...connectingDataRows(String(p.stand ?? p.designation ?? p.id), mergeConnections(generated, stored), points))
  }
  return rows
}
/**
 * Every connection of the survey, as the working plan draws them (a dashed tie from a corner to the beacon it is
 * connected to): each stand's generated ties with the surveyor's own over them, where the subdivision has a
 * remaining extent, and every stored one besides (SR 237's stand 973 has no remainder, and its SLE -> DB is stored).
 */
function workingPlanConnections(): Array<{ from: string; to: string }> {
  const out = new Map<string, { from: string; to: string }>()
  const add = (c: Connection | StoredConnection) => {
    if (!c?.fromBeacon || !c?.toBeacon || (c as StoredConnection).dismissed) return
    out.set(`${c.fromBeacon}>${c.toBeacon}`, { from: c.fromBeacon, to: c.toBeacon })
  }
  const list = Array.isArray(parcels.value) ? parcels.value : []
  const rem = list.find(p => isRemainderParcel(p)) ?? getOutsideFigureParcel()
  if (rem && ringNames(rem).length >= 3) {
    const remainder = remainingExtentNames(rem, list)
    const points = loPointsByName()
    const newBeacons = new Set<string>()
    const subjects = list.filter(p => isNewStand(p, rem))
    for (const p of subjects) for (const n of ringNames(p)) newBeacons.add(n)
    const s44 = section44Context(rem, list, points)
    for (const p of subjects) {
      const ring = p?.geom?.coordinates?.[0]
      if (!Array.isArray(ring) || ring.length < 3) continue
      const corners = vertexBeaconNames(ring as Array<[number, number]>, points)
      const generated = autoConnections({ corners, remainder, newBeacons, points, ...s44 })
      mergeConnections(generated, connectionsBySubject.value[String(p.id)] ?? []).forEach(add)
    }
  }
  for (const stored of Object.values(connectionsBySubject.value ?? {})) for (const c of stored ?? []) add(c)
  return [...out.values()]
}
/**
 * SI 727 para (5): each new beacon of the subdivision that stands on the parent property's boundary, and how far
 * off the line between the two parent beacons it is. A parent beacon is a found one (status F); the rings are every
 * parcel's, the remainder's included, so a beacon whose two parent neighbours are in different stands (SD3 of
 * Brackenhurst, between 87D of 403 and 86C of 404) is still found. Whatever the plan type.
 */
function alignmentResults(): AlignmentResult[] {
  const list = Array.isArray(parcels.value) ? parcels.value : []
  const points = loPointsByName()
  if (!list.length || !points.size) return []
  const status = new Map<string, string>()
  for (const p of coordinatePoints.value as any[]) status.set(String(p?.name ?? '').trim(), String(p?.status ?? ''))
  const rings: string[][] = []
  for (const p of list) {
    let r = ringNames(p)
    if (!r.length) {
      const g = p?.geom?.coordinates?.[0]
      if (Array.isArray(g) && g.length >= 3) r = vertexBeaconNames(g as Array<[number, number]>, points)
    }
    if (r.length >= 3) rings.push(r)
  }
  const connections = tiesGenerated() ? connectingDataForCalculations() : []
  return beaconAlignment({ rings, points, isParent: (n) => /^F/i.test(status.get(n) ?? ''), connections, corners: alignmentCorners() })
}
const activeConnectionEditor = ref<{ fromBeacon: string; letter: string; toBeacon: string } | null>(null)
const currentSideAnnotations = computed(() => annotationsForSubject(sideAnnotationsBySubject.value, selectedDiagramParcelId.value))
const selectedDiagramStand = computed(() => {
  const p = parcels.value.find((x: any) => String(x.id) === String(selectedDiagramParcelId.value))
  return p?.stand ?? null
})
// "Outside Figure" or "Outside Figure Sheet 2" when the selected subject is one sheet's figure.
const selectedSubjectName = computed(() => {
  if (selectedDiagramStand.value) return withStandWord(selectedDiagramStand.value)
  return sheetSubjects.value.find(s => s.id === String(selectedDiagramParcelId.value))?.label ?? 'Outside Figure'
})

// The diagram's subject is a single stand, so the Outside Figure is excluded. (General plans
// have no subject here: roads, servitudes and neighbours are tagged in Boundaries & Abutters.)
const diagramSubjectOptions = computed(() =>
  // Nor is a road digitised as a parcel: it is road reserve, and has no diagram (isRoadParcel).
  buildParcelOptions(parcels.value.filter((p: any) => !isRoadParcel(p)), {
    excludeId: isDiagramMode.value ? (getOutsideFigureParcel()?.id ?? null) : null,
  }))

// Read-only view of the tags, over every subject Boundaries & Abutters offers.
const cadastralWorkflow = useCadastralWorkflow()
const boundarySummary = computed(() => {
  const of = getOutsideFigureParcel()
  const split = sheetSubjects.value.length > 0
  const subjects: Array<{ id: string | number; label: string }> = parcels.value
    .filter((p: any) => !(split && of && p.id === of.id))
    .map((p: any) => ({ id: p.id, label: p.id === of?.id ? 'Outside Figure' : (p.stand ? withStandWord(p.stand) : (p.designation || `#${p.id}`)) }))
  for (const s of sheetSubjects.value) subjects.push({ id: s.id, label: s.label })
  return summariseBoundaries(sideAnnotationsBySubject.value, subjects)
})
// ---- Surveyor-General numbers ------------------------------------------------
const { updateSurveyProject } = useSurveyors()
const officeNumbers = ref<OfficeNumbers>(officeNumbersFrom(null))
let savedOfficeNumbers: OfficeNumbers = officeNumbersFrom(null)
const diagramSgNumbers = ref<Record<string, string>>({})
// The working plan's abutting properties at beacons, as the surveyor typed them (parseBeaconAbutters reads it).
const beaconAbuttersText = ref('')
/** The typed beacon notes with a compass point, at their beacons' co-ordinates (y westing, x southing). */
function cornerNeighboursFromNotes(): Array<{ y: number; x: number; label: string; toward: string }> {
  const at = new Map(coordinatePoints.value.map((p: any) => [String(p.name ?? '').trim(), p]))
  return Object.entries(parseBeaconAbutters(beaconAbuttersText.value)).flatMap(([name, list]) => {
    const p: any = at.get(name.trim())
    if (!p || !Number.isFinite(Number(p.y)) || !Number.isFinite(Number(p.x))) return []
    return list.filter(e => e.toward).map(e => ({ y: Number(p.y), x: Number(p.x), label: e.label, toward: String(e.toward) }))
  })
}
// Beacons the surveyor states are corners, which the SI 727 16(5) check then leaves alone (saved as a list).
const alignmentCornersText = ref('')
const alignmentCorners = (): string[] => alignmentCornersText.value.split(/[\s,;]+/).map(s => s.trim()).filter(Boolean)
// General Plan: the number the office gave each sheet, by sheet number.
const gpSheetNumbers = ref<Record<string, string>>({})
const gpSheetRows = computed(() =>
  sheetSubjects.value.length > 0
    ? sheetSubjects.value.map(s => ({ n: s.sheetNumber, label: s.label }))
    : [{ n: 1, label: 'General Plan' }])
// The series (BCT small, BCG medium, BDG large) each number was first printed under, by sheet number.
const gpSheetCodes = ref<Record<string, string>>({})
function setGpSheetNumber(n: number, v: string) {
  gpSheetNumbers.value = withDiagramSgNumber(gpSheetNumbers.value, n, v)
  // A new number is a new issue: forget the series the old one was printed under.
  { const { [String(n)]: _gone, ...rest } = gpSheetCodes.value; gpSheetCodes.value = rest }
  saveDiagramNumbersSoon()
}

function loadOfficeNumbers() {
  // The project record (props.projectInfo) is the source; the workflow copy only fills a blank.
  const fromRecord = officeNumbersFrom(props.projectInfo as any)
  const fromWorkflow = officeNumbersFrom(cadastralWorkflow.workflowState?.projectInfo as any)
  const incoming = {} as OfficeNumbers
  for (const f of OFFICE_NUMBER_FIELDS) incoming[f.key] = fromRecord[f.key] || fromWorkflow[f.key]
  const r = reloadOfficeNumbers(officeNumbers.value, savedOfficeNumbers, incoming)
  officeNumbers.value = r.local
  savedOfficeNumbers = r.saved
}
watch(() => props.projectInfo, loadOfficeNumbers, { immediate: true, deep: true })

// The Lo zone follows the project. config is built once at mount, and the project record can arrive
// AFTER that (the list loads asynchronously), which left the zone at its fallback of 31: a Lo 29 job
// then went out with a Lo 31 projection (a wrong .prj beside the DXF, and a mis-placed map).
watch(() => (props.projectInfo as any)?.centralMeridian, (cm) => {
  const n = Number(cm)
  if (Number.isFinite(n) && n > 0 && config.value.centralMeridian !== n) config.value.centralMeridian = n as any
}, { immediate: true })

async function saveOfficeNumbers() {
  const changed = changedOfficeNumbers(savedOfficeNumbers, officeNumbers.value)
  if (Object.keys(changed).length === 0) return
  try {
    const ok = await updateSurveyProject(props.projectId, changed)
    if (!ok) throw new Error('The project record was not updated')
    Object.assign(cadastralWorkflow.workflowState.projectInfo as any, changed)
    savedOfficeNumbers = { ...savedOfficeNumbers, ...changed }
    notifySuccess('Surveyor-General numbers saved.')
  } catch (e: any) {
    notifyWarning(e?.message ?? 'Could not save the numbers; they will still print on this plan.', { title: 'Not saved' })
  }
}

/** This diagram's S.G. number (saved per diagram, in the survey-plan step). */
const currentDiagramSgNo = computed<string>({
  get: () => (selectedDiagramParcelId.value == null ? '' : (diagramSgNumbers.value[String(selectedDiagramParcelId.value)] ?? '')),
  set: (v) => {
    if (selectedDiagramParcelId.value == null) return
    diagramSgNumbers.value = withDiagramSgNumber(diagramSgNumbers.value, selectedDiagramParcelId.value, v)
    saveDiagramNumbersSoon()
  },
})
let diagramNumbersTimer: ReturnType<typeof setTimeout> | null = null
function saveDiagramNumbersSoon() {
  if (diagramNumbersTimer) clearTimeout(diagramNumbersTimer)
  diagramNumbersTimer = setTimeout(() => { void persistSideAnnotations() }, 600)
}

// The workspace takes exactly the screen that is left below whatever sits above it (the ribbon, the
// plan bar), whatever that is -- a fixed "100vh minus 11rem" guessed at it and pushed the map below the fold.
const planRoot = ref<HTMLElement | null>(null)
const planHeight = ref('')
function fitPlanHeight() {
  const el = planRoot.value
  if (!el) return
  const top = el.getBoundingClientRect().top + window.scrollY
  planHeight.value = `${Math.max(480, Math.round(window.innerHeight - top - 12))}px`
  nextTick(() => map.value?.resize())
}
let planHeightObserver: ResizeObserver | null = null
onMounted(() => {
  nextTick(fitPlanHeight)
  window.addEventListener('resize', fitPlanHeight)
  // The ribbon collapsing / expanding changes the page above the workspace.
  if (typeof ResizeObserver !== 'undefined') {
    planHeightObserver = new ResizeObserver(() => fitPlanHeight())
    planHeightObserver.observe(document.body)
  }
})
onUnmounted(() => {
  window.removeEventListener('resize', fitPlanHeight)
  planHeightObserver?.disconnect()
})

function editInSetup() {
  cadastralWorkflow.workflowState.currentStep = 'project-setup'
}

function editInBoundaries() {
  cadastralWorkflow.workflowState.currentStep = 'servitudes'
}

function onDiagramSubjectPicked(option: { id: string | number }) {
  applyDiagramHighlight(option.id)
  zoomToParcel(option.id)
}

function zoomToParcel(id: string | number) {
  if (!map.value) return
  const parcel = findSubjectParcel(id)
  if (!parcel?.geom) return
  const feature = transformParcelGeometry(parcel.geom)
  const ring = feature?.geometry?.coordinates?.[0] as [number, number][] | undefined
  if (!ring || ring.length === 0) return
  const bounds = new maplibregl.LngLatBounds(ring[0], ring[0])
  for (const c of ring) bounds.extend(c as [number, number])
  map.value.fitBounds(bounds, { padding: 60, maxZoom: 19 })
}

const { compositionFor, loadComposition } = useRecordComposition()
// Computed, not a snapshot ref: the confirm banner lives in the PARENT
// (SurveyPlanViewNew.vue) OUTSIDE the v-if that renders this child, so a surveyor can
// change the composition while this view stays mounted. compositionFor reads a
// module-scope ref cache that confirmComposition writes through, so a computed tracks
// the change; a plain ref went stale and kept offering a now-disallowed plan type.
const recordComposition = computed(() => (props.projectId ? compositionFor(props.projectId) : null))

const planTypeOptions = computed(() => planTypeOptionsFor(recordComposition.value))
const compositionLabel = computed(() => describeComposition(recordComposition.value).label)

// A different project has its own composition: warm the cache for it (onMounted only did the first).
watch(() => props.projectId, (id, previous) => {
  if (id && id !== previous) void loadComposition(id, props.workflowState)
})

// Follow the composition: a selection that has just become illegal must move off the
// disabled option immediately, not at the next mount.
watch(recordComposition, (composition) => {
  config.value.planType = normalizePlanTypeSelection(config.value.planType, composition)
})

const isDiagramMode = computed(() => getPlanTypeMeta(config.value.planType).subjectMode === 'single-parcel')
const isGeneralPlanMode = computed(() =>
  config.value.planType === 'general-undeveloped' || config.value.planType === 'general-developed')
// The side-annotation UI (subject picker + click-a-side classifier) is shared by
// the Diagram and the General Plans. On general plans the tagged sides drive the
// same road/servitude/contiguous rendering (roads label-only, no burnt-sienna).
const isSideAnnotationMode = computed(() => isDiagramMode.value || isGeneralPlanMode.value)

// When a stored cut splits the outside figure, each sheet's part is its own annotation
// subject (see sheetSubjects.ts). Empty on a single-sheet plan, so nothing changes there.
const sheetSubjects = computed<SheetSubject[]>(() => {
  if (!isGeneralPlanMode.value) return []
  const sheets = deriveStoredSheets()
  return buildSheetSubjects(getOutsideFigureParcel()?.id ?? null, sheets)
})
/** A parcel, or a sheet's figure shaped like one (id + geom), by subject id. */
function findSubjectParcel(id: string | number | null | undefined): any | null {
  if (id == null) return null
  const sheet = sheetSubjects.value.find(s => s.id === String(id))
  if (sheet) return { id: sheet.id, geom: { type: 'Polygon', coordinates: [sheet.ring] }, stand: null, designation: sheet.label, isSheetFigure: true }
  return parcels.value.find((p: any) => String(p.id) === String(id)) ?? null
}
const exportFormats = reactive({ pdf: true, dxf: true, gpkg: true })

const planTypeLabel = computed(() => getPlanTypeMeta(config.value.planType).label)

function normalizeCapeLoYX(y: number, x: number): [number, number] {
  if (!Number.isFinite(y) || !Number.isFinite(x)) return [y, x]
  const ay = Math.abs(y)
  const ax = Math.abs(x)
  if ((ay > 1000000 && ax < 1000000) || ay > ax * 2) return [x, y]
  return [y, x]
}

// Computed
const surveyedParcels = computed(() => {
  return parcels.value.filter(p => {
    const stand = String(p?.stand ?? '').toLowerCase()
    const designation = String(p?.designation ?? '').toLowerCase()
    return !stand.includes('outside figure') && !designation.includes('outside figure')
  })
})

// Registry-derived area per parcel (post-import coordinates), keyed by parcel
// id. Populated in loadData once parcels and coordinate points are loaded so
// the map total, summaries and satellite documents can all show the same
// figures the Area & Consistency sheets show.
const registryAreas = ref<Record<string | number, number>>({})

async function refreshRegistryAreas() {
  const map: Record<string | number, number> = {}
  for (const p of parcels.value) {
    map[p.id] = await computeParcelRegistryArea(p, coordinatePoints.value)
  }
  registryAreas.value = map
}

const totalArea = computed(() => {
  return surveyedParcels.value.reduce((sum, p) => {
    const area = Number(registryAreas.value[p.id] ?? p?.area_m2)
    return sum + (Number.isFinite(area) ? area : 0)
  }, 0)
})


const extent = computed(() => {
  if (coordinatePoints.value.length === 0) {
    return { minX: 0, maxX: 0, minY: 0, maxY: 0 }
  }
  
  const xs = coordinatePoints.value.map(p => p.x)
  const ys = coordinatePoints.value.map(p => p.y)
  
  return {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: Math.min(...ys),
    maxY: Math.max(...ys)
  }
})

const extentInfo = computed(() => {
  const width = extent.value.maxX - extent.value.minX
  const height = extent.value.maxY - extent.value.minY
  return `${width.toFixed(0)}m × ${height.toFixed(0)}m`
})

// Computed beacon description groups to prevent infinite loop
const beaconDescriptionGroups = computed(() => {
  return formatBeaconDescriptionGroups(beaconDescriptionPoints())
})

/**
 * The points the beacon descriptions classify: the project's coordinate points, plus the points a stored
 * cut creates that are not already named points (a cut point that landed on CP1 is CP1, described as
 * CP1). Those are positions with nothing in the ground, so they are described as not beaconed.
 */
function beaconDescriptionPoints(): any[] {
  const cutPoints = cutPointsOfStoredCut()
  const cutNames = new Set(cutPoints.map(p => p.name))
  // A point the cut landed on keeps its own row, now flagged; the cut's other points are normally in the
  // coordinate points already (kept there as calculated points) and are added when they are not.
  const have = new Set(coordinatePoints.value.map((p: any) => String(p?.name ?? '')))
  return [
    ...coordinatePoints.value.map((p: any) => (cutNames.has(String(p?.name)) ? { ...p, notBeaconed: true } : p)),
    ...cutPoints.filter(p => !have.has(p.name)).map(p => ({ ...p, notBeaconed: true })),
  ]
}

/** Every point the stored cut creates, snapped to an existing name or not. */
function cutPointsOfStoredCut(): Array<{ name: string; y: number; x: number }> {
  return (deriveStoredSheets()?.[0]?.newPoints ?? []).map(p => ({ name: p.name, y: p.y, x: p.x }))
}

// SI 727 recommended sheet size
const recommendedSheetSize = computed(() => {
  if (config.value.sheetSize !== 'auto') {
    return config.value.sheetSize
  }
  
  if (intelligentPreview.value) {
    return intelligentPreview.value.sheetSize
  }
  
  // Fallback to Medium if no intelligent preview yet
  return 'Medium'
})

// ⭐ PHASE 1: SINGLE SOURCE OF TRUTH FOR ALL LABELS
// This computed property is the ONLY source for map labels
// Every label is validated to belong to an actual parcel/beacon/edge
const validatedLabels = computed(() => {
  const labels = {
    stands: [] as Array<{
      text: string
      coordinates: [number, number]
      parcelId: number
      type: 'stand'
      parcelStand: string
    }>,
    beacons: [] as Array<{
      text: string
      coordinates: [number, number]
      parcelId: number | null
      type: 'beacon'
      beaconName: string
      isInsideParcel: boolean
    }>,
    edges: [] as Array<{
      distance: string
      bearing: string
      coordinates: [number, number]
      parcelId: number
      type: 'edge'
      edgeIndex: number
    }>
  }
  
  // Skip if no data loaded
  if (parcels.value.length === 0 || coordinatePoints.value.length === 0) {
    return labels
  }
  
  const outsideFigureId = getOutsideFigureParcel()?.id
  
  // Get Outside Figure polygon for spatial filtering
  const outsideFigurePolygon = getOutsideFigurePolygonWgs84()
  const outsideFigureRing = outsideFigurePolygon?.coordinates?.[0] || null
  const outsideFigureCapeLoRing = getOutsideFigureCapeLoRing()
  const outsideFigureBufferMeters = 2.0
  
  // Helper: Check if point is inside Outside Figure
  const isInOutsideFigure = (lng: number, lat: number, capeLoPoint?: { x: number; y: number }): boolean => {
    if (!outsideFigureRing) return true // No filter if no Outside Figure
    if (isPointInRing([lng, lat], outsideFigureRing)) return true
    if (capeLoPoint && outsideFigureCapeLoRing) {
      return isPointNearRing(capeLoPoint, outsideFigureCapeLoRing, outsideFigureBufferMeters)
    }
    return false
  }
  
  // Helper: Check if point is inside a specific parcel polygon (WGS84 coordinates)
  const isPointInParcel = (lng: number, lat: number, parcel: any): boolean => {
    if (!parcel.geom?.coordinates?.[0]) return false
    
    // Transform parcel coordinates from Cape Lo to WGS84 (batch)
    const capeLoCoords = parcel.geom.coordinates[0]
    const capeLoPoints: CapeLoPoint[] = capeLoCoords.map((coord: number[], i: number) => ({
      id: `pip${i}`,
      x: coord[0], // Southing (X coordinate)
      y: coord[1]  // Westing (Y coordinate)
    }))
    const wgs84Points = capeLoArrayToWGS84(capeLoPoints, config.value.centralMeridian)
    const wgs84Ring: [number, number][] = wgs84Points.map(p => [p.lng, p.lat])
    
    return isPointInRing([lng, lat], wgs84Ring)
  }
  
  // Helper: Check if point is near a line segment (for edge label validation)
  const isPointNearEdge = (
    pointY: number, 
    pointX: number, 
    edge1Y: number, 
    edge1X: number, 
    edge2Y: number, 
    edge2X: number, 
    tolerance: number = 2.0 // meters
  ): boolean => {
    // Calculate distance from point to line segment
    const dx = edge2X - edge1X
    const dy = edge2Y - edge1Y
    const lengthSquared = dx * dx + dy * dy
    
    if (lengthSquared === 0) {
      // Edge is a point, check distance to that point
      const dist = Math.sqrt(Math.pow(pointX - edge1X, 2) + Math.pow(pointY - edge1Y, 2))
      return dist <= tolerance
    }
    
    // Calculate projection of point onto line segment
    const t = Math.max(0, Math.min(1, ((pointX - edge1X) * dx + (pointY - edge1Y) * dy) / lengthSquared))
    const projX = edge1X + t * dx
    const projY = edge1Y + t * dy
    
    // Calculate distance from point to projection
    const dist = Math.sqrt(Math.pow(pointX - projX, 2) + Math.pow(pointY - projY, 2))
    return dist <= tolerance
  }
  
  // Helper: Calculate polygon centroid
  const calculateCentroid = (coords: number[][]): [number, number] => {
    let sumX = 0, sumY = 0
    const validCoords = coords.slice(0, -1) // Remove duplicate last point
    validCoords.forEach(coord => {
      sumX += coord[0]
      sumY += coord[1]
    })
    return [sumX / validCoords.length, sumY / validCoords.length]
  }
  
  // Helper: Find beacon name by coordinates
  const findBeaconName = (y: number, x: number): string | null => {
    const tolerance = 1.0 // meters
    const [targetY, targetX] = normalizeCapeLoYX(y, x)
    
    if (coordinatePoints.value.length === 0) return null
    
    for (const cp of coordinatePoints.value) {
      const [cpY, cpX] = normalizeCapeLoYX(cp.y, cp.x)
      const dist = Math.sqrt(Math.pow(cpY - targetY, 2) + Math.pow(cpX - targetX, 2))
      if (dist < tolerance) return cp.name
    }
    return null
  }
  
  // 1. STAND LABELS - One per parcel (except Outside Figure)
  parcels.value.forEach(parcel => {
    if (parcel.id === outsideFigureId) return // Skip Outside Figure
    if (!parcel.stand || !parcel.geom) return
    
    const coords = parcel.geom.coordinates[0]
    if (!coords || coords.length < 3) return
    
    // Calculate centroid in Cape Lo
    // centroidCape returns [avgX, avgY] = [avgSouthing, avgWesting] since coords are [X, Y]
    const centroidCape = calculateCentroid(coords)
    
    // Transform to WGS84 (single point - use direct call)
    const centroidWgs84 = capeLoToWGS84({
      id: `centroid-${parcel.stand}`,
      x: centroidCape[0], // Southing (X coordinate from centroid)
      y: centroidCape[1]  // Westing (Y coordinate from centroid)
    } as CapeLoPoint, config.value.centralMeridian)
    
    const lng = centroidWgs84.lng
    const lat = centroidWgs84.lat
    
    // Validate: centroid must be inside Outside Figure
    if (!isInOutsideFigure(lng, lat, { x: centroidCape[0], y: centroidCape[1] })) {
      console.warn(`[SurveyPlanMap] ⚠️ Stand ${parcel.stand} centroid outside Outside Figure - skipped`)
      return
    }
    
    // Validate: centroid must be inside its own parcel (topological relationship)
    if (!isPointInParcel(lng, lat, parcel)) {
      console.warn(`[SurveyPlanMap] ⚠️ Stand ${parcel.stand} centroid NOT inside its own parcel - skipped`)
      return
    }
    
    labels.stands.push({
      text: parcel.stand,
      coordinates: [lng, lat],
      parcelId: parcel.id,
      type: 'stand',
      parcelStand: parcel.stand
    })
  })
  
  // 2. BEACON LABELS - Only for parcel vertices
  const beaconMap = new Map<string, {
    name: string
    coordinates: [number, number]
    parcels: Set<number>
  }>()
  
  parcels.value.forEach(parcel => {
    if (parcel.id === outsideFigureId) return // Skip Outside Figure
    if (!parcel.geom) return

    // Digitized map = single source of truth: label the beacon names from
    // metadata.cape_lo_points (validated against the live coordinate registry,
    // which rejects snapshots left stale by a re-import), falling back to
    // registry spatial matching for non-digitized / stale records.
    const digitized = digitizedPoints(parcel, coordinatePoints.value)
    if (digitized.length) {
      digitized.forEach(pt => {
        const beaconName = pt.id
        if (!beaconName) return

        const [normY, normX] = normalizeCapeLoYX(pt.y, pt.x)

        const wgs84 = capeLoToWGS84({ id: beaconName, y: normY, x: normX } as CapeLoPoint, config.value.centralMeridian)
        const lng = wgs84.lng
        const lat = wgs84.lat

        // Validate: beacon must be inside Outside Figure
        if (!isInOutsideFigure(lng, lat, { x: normX, y: normY })) return

        if (!beaconMap.has(beaconName)) {
          beaconMap.set(beaconName, {
            name: beaconName,
            coordinates: [lng, lat],
            parcels: new Set()
          })
        }
        beaconMap.get(beaconName)!.parcels.add(parcel.id)
      })
      return
    }

    const coords = parcel.geom.coordinates[0]
    if (!coords || coords.length < 3) return
    
    // Process each vertex
    // GeoJSON from PostGIS stores [Southing, Westing] i.e. [coord[0]≈2246xxx, coord[1]≈97xxx].
    // Always normalise before use — normalizeCapeLoYX detects and swaps if needed.
    coords.slice(0, -1).forEach(coord => {
      const [normY, normX] = normalizeCapeLoYX(coord[0], coord[1])

      // Find beacon name using normalised Cape Lo Y (Westing) / X (Southing)
      const beaconName = findBeaconName(normY, normX)
      if (!beaconName) return

      // Transform to WGS84 with correctly ordered Cape Lo coordinates
      const wgs84 = capeLoToWGS84({ id: beaconName, y: normY, x: normX } as CapeLoPoint, config.value.centralMeridian)
      const lng = wgs84.lng
      const lat = wgs84.lat

      // Validate: beacon must be inside Outside Figure
      if (!isInOutsideFigure(lng, lat, { x: normX, y: normY })) return
      
      // Track which parcels this beacon belongs to
      if (!beaconMap.has(beaconName)) {
        beaconMap.set(beaconName, {
          name: beaconName,
          coordinates: [lng, lat],
          parcels: new Set()
        })
      }
      beaconMap.get(beaconName)!.parcels.add(parcel.id)
    })
  })
  
  // Add beacon labels (all beacons that are parcel vertices)
  // CADASTRAL STANDARD: Refined beacon labeling logic with international best practices
  // 1. Primary match: Prefix matches parcel → show suffix inside that parcel
  // 2. Shared beacon: Show suffix only in prefix-matching parcel
  // 3. Non-matching: Show full name outside parcel
  // 4. Control beacons (M5, ZE, etc.): Always show full name
  console.log(`[SurveyPlanMap] 🔍 Processing ${beaconMap.size} beacons with refined labeling logic...`)
  
  let primaryMatchCount = 0
  let sharedMatchCount = 0
  let nonMatchCount = 0
  let controlBeaconCount = 0
  let suppressedCount = 0
  
  // Track which beacons should be labeled in which parcels
  const beaconLabels: Array<{
    text: string
    coordinates: [number, number]
    parcelId: number | null
    type: 'beacon'
    beaconName: string
    isInsideParcel: boolean
    displayInParcel: number | null  // Which parcel should display this label
    labelType: 'suffix' | 'full' | 'suppressed'
  }> = []
  
  beaconMap.forEach(beacon => {
    // Extract numeric prefix via the shared rule (Part 4 site #1)
    const beaconParts = splitBeaconName(beacon.name)
    
    // Control/reference beacons (no numeric prefix) - always show full name
    if (!beaconParts) {
      controlBeaconCount++
      console.log(`[SurveyPlanMap] 🎯 Control beacon "${beacon.name}": showing full name`)
      beaconLabels.push({
        text: beacon.name,
        coordinates: beacon.coordinates,
        parcelId: null,
        type: 'beacon',
        beaconName: beacon.name,
        isInsideParcel: false,
        displayInParcel: null,
        labelType: 'full'
      })
      return
    }
    
    const beaconPrefix = beaconParts.prefix
    const beaconSuffix = labelParts(beacon.name).suffix
    
    // Find parcel(s) that match the beacon prefix
    const matchingParcelIds = Array.from(beacon.parcels).filter(parcelId => {
      const parcel = parcels.value.find(p => p.id === parcelId)
      return parcel?.stand?.toString() === beaconPrefix
    })
    
    // Diagnostic logging for beacons 2474C and 2475C
    if (beacon.name === '2474C' || beacon.name === '2475C') {
      console.log(`[SurveyPlanMap] 🔍 DIAGNOSTIC for ${beacon.name}:`)
      console.log(`  - Beacon prefix: "${beaconPrefix}"`)
      console.log(`  - Beacon parcels:`, Array.from(beacon.parcels))
      console.log(`  - Matching parcel IDs:`, matchingParcelIds)
      Array.from(beacon.parcels).forEach(parcelId => {
        const p = parcels.value.find(parcel => parcel.id === parcelId)
        console.log(`    Parcel ID ${parcelId}: stand="${p?.stand}", matches="${p?.stand?.toString() === beaconPrefix}"`)
      })
    }
    
    if (matchingParcelIds.length > 0) {
      // Case 1 & 2: Prefix matches at least one parcel
      const displayParcelId = matchingParcelIds[0]  // Use first matching parcel
      const displayParcel = parcels.value.find(p => p.id === displayParcelId)
      
      if (beacon.parcels.size === 1) {
        // Case 1: Primary match - single parcel, prefix matches
        primaryMatchCount++
        console.log(`[SurveyPlanMap] ✂️ Primary match: "${beacon.name}" on stand ${displayParcel?.stand}: showing suffix "${beaconSuffix}"`)
      } else {
        // Case 2: Shared beacon - show suffix only in prefix-matching parcel
        sharedMatchCount++
        suppressedCount += beacon.parcels.size - 1
        const parcelStands = Array.from(beacon.parcels).map(id => {
          const p = parcels.value.find(parcel => parcel.id === id)
          return p?.stand || `ID:${id}`
        })
        console.log(`[SurveyPlanMap] 🔗 Shared beacon: "${beacon.name}" on stands [${parcelStands.join(', ')}]: showing suffix "${beaconSuffix}" in stand ${displayParcel?.stand} only`)
      }
      
      beaconLabels.push({
        text: beaconSuffix,
        coordinates: beacon.coordinates,
        parcelId: displayParcelId,
        type: 'beacon',
        beaconName: beacon.name,
        isInsideParcel: true,
        displayInParcel: displayParcelId,
        labelType: 'suffix'
      })
    } else {
      // Case 3: Non-matching - prefix doesn't match any parcel it belongs to
      nonMatchCount++
      const parcelStands = Array.from(beacon.parcels).map(id => {
        const p = parcels.value.find(parcel => parcel.id === id)
        return p?.stand || `ID:${id}`
      })
      console.log(`[SurveyPlanMap] ⚠️ Non-matching: "${beacon.name}" on stands [${parcelStands.join(', ')}]: showing full name outside parcel`)
      
      beaconLabels.push({
        text: beacon.name,
        coordinates: beacon.coordinates,
        parcelId: null,
        type: 'beacon',
        beaconName: beacon.name,
        isInsideParcel: false,
        displayInParcel: null,
        labelType: 'full'
      })
    }
  })
  
  // Add all beacon labels to the main labels array
  labels.beacons.push(...beaconLabels)
  
  // Summary of refined labeling results
  console.log(`[SurveyPlanMap] 📊 Refined beacon labeling summary:`)
  console.log(`  ✂️ Primary match (suffix only): ${primaryMatchCount}`)
  console.log(`  🔗 Shared match (suffix in prefix parcel): ${sharedMatchCount}`)
  console.log(`  ⚠️ Non-matching (full name outside): ${nonMatchCount}`)
  console.log(`  🎯 Control beacons (full name): ${controlBeaconCount}`)
  console.log(`  🚫 Labels suppressed (shared, non-matching parcel): ${suppressedCount}`)
  console.log(`  📝 Total beacons processed: ${beaconMap.size}`)
  console.log(`  🏷️ Total labels created: ${beaconLabels.length}`)
  
  // Store refined beacon labels for PDF generation
  refinedBeaconLabels.value = beaconLabels
  console.log(`[SurveyPlanMap] 💾 Stored ${refinedBeaconLabels.value.length} refined beacon labels for PDF export`)
  
  // 3. EDGE LABELS - For parcel edges (with or without stored metadata)
  let totalEdges = 0
  let shortEdgesFiltered = 0
  
  parcels.value.forEach(parcel => {
    if (parcel.id === outsideFigureId) return // Skip Outside Figure
    
    const coords = parcel.geom?.coordinates?.[0]
    if (!coords || coords.length < 3) return
    
    // Try to use stored edges first, otherwise compute from geometry
    const storedEdges = parcel.metadata?.residuals?.edges || []
    const hasStoredEdges = storedEdges.length > 0
    
    // Process each edge
    const edgeCount = coords.length - 1 // Exclude duplicate last point
    for (let index = 0; index < edgeCount; index++) {
      totalEdges++
      let distance: number | string = ''
      let direction: string = ''
      
      if (hasStoredEdges && storedEdges[index]) {
        // Use stored metadata
        const edge = storedEdges[index]
        distance = edge.distanceRounded ?? edge.distance
        direction = edge.directionDMS || ''
      } else {
        // Compute from geometry as fallback
        const p1 = coords[index]
        const p2 = coords[index + 1] || coords[0]
        
        const dy = p2[1] - p1[1]
        const dx = p2[0] - p1[0]
        const dist = Math.sqrt(dx * dx + dy * dy)
        
        // Simple bearing calculation (Cape Lo coordinates)
        let bearing = Math.atan2(dy, dx) * (180 / Math.PI)
        if (bearing < 0) bearing += 360
        
        distance = dist.toFixed(2)
        direction = `${Math.floor(bearing)}°` // Simplified
      }
      
      if (!distance || !direction) continue
      
      // Filter: Skip edges ≤7.5m (will be shown via insets later)
      const distanceValue: number = typeof distance === 'number' ? distance : parseFloat(String(distance))
      if (distanceValue <= 7.5) {
        shortEdgesFiltered++
        continue
      }
      
      // Calculate edge midpoint
      const p1 = coords[index]
      const p2 = coords[index + 1] || coords[0]
      
      // GeoJSON coords are [Southing, Westing] (coord[0]=Southing, coord[1]=Westing)
      // Cape Lo convention: y=Westing, x=Southing
      const midX = (p1[0] + p2[0]) / 2  // coord[0] = Southing → x
      const midY = (p1[1] + p2[1]) / 2  // coord[1] = Westing  → y

      // Validate: midpoint must be near the actual edge (topological relationship)
      if (!isPointNearEdge(midY, midX, p1[1], p1[0], p2[1], p2[0], 2.0)) {
        continue
      }

      // Transform to WGS84 (single point - no log for single transforms)
      const midWgs84 = capeLoToWGS84({ id: `mid${index}`, y: midY, x: midX } as CapeLoPoint, config.value.centralMeridian)
      const lng = midWgs84.lng
      const lat = midWgs84.lat
      
      // Validate: midpoint must be inside Outside Figure
      if (!isInOutsideFigure(lng, lat, { x: midX, y: midY })) {
        continue
      }
      
      const distanceText = Number.isFinite(distanceValue) ? distanceValue.toFixed(2) : String(distance)

      labels.edges.push({
        distance: distanceText,
        bearing: direction,
        coordinates: [lng, lat],
        parcelId: parcel.id,
        type: 'edge',
        edgeIndex: index
      })
    }
  })
  
  // Debug logging
  console.log('[SurveyPlanMap] 🏷️ VALIDATED LABELS (Single Source of Truth):', {
    stands: labels.stands.length,
    beacons: labels.beacons.length,
    edges: labels.edges.length,
    total: labels.stands.length + labels.beacons.length + labels.edges.length
  })
  
  console.log('[SurveyPlanMap] 📏 EDGE FILTERING:', {
    totalEdges,
    shortEdgesFiltered,
    edgesShown: labels.edges.length,
    filterThreshold: '≤7.5m'
  })
  
  return labels
})

// ⭐ SINGLE SOURCE OF TRUTH: Backend Premium Quality System
// All scale and paper size recommendations come from the backend
// intelligentPreview.scaleValidation contains:
// - isValid: boolean
// - narrowestParcel: string
// - narrowestWidth: number
// - recommendedScale: number
// - currentScale: number
// - reason: string
//
// Backend considers:
// - Outside Figure extent (200m × 300m)
// - Parcel count (9 parcels)
// - Beacon density (300 beacons = 5 beacons/1000m²)
// - Premium Quality defaults (1:500 for urban, A0 for high density)

// Functions
function parseScale(scaleStr: string): number | undefined {
  if (scaleStr === 'auto') {
    return undefined // Let backend determine optimal scale
  }
  const parts = scaleStr.split(':')
  return parseInt(parts[1])
}

function calculateOptimalPaperSize(ext: any, scale: number) {
  const widthMeters = ext.maxX - ext.minX
  const heightMeters = ext.maxY - ext.minY
  
  // Calculate required paper dimensions at scale (in mm)
  const widthMM = (widthMeters / scale) * 1000
  const heightMM = (heightMeters / scale) * 1000
  
  // Paper sizes (width x height in mm)
  const sizes = [
    { name: 'A4', width: 210, height: 297 },
    { name: 'A3', width: 297, height: 420 },
    { name: 'A2', width: 420, height: 594 },
    { name: 'A1', width: 594, height: 841 },
    { name: 'A0', width: 841, height: 1189 }
  ]
  
  const margin = 40 // mm (for title block, legend, etc.)
  
  // Try portrait first
  for (const size of sizes) {
    if (widthMM <= size.width - margin && heightMM <= size.height - margin) {
      return { size: size.name, orientation: 'portrait' as const }
    }
  }
  
  // Try landscape
  for (const size of sizes) {
    if (widthMM <= size.height - margin && heightMM <= size.width - margin) {
      return { size: size.name, orientation: 'landscape' as const }
    }
  }
  
  return { size: 'A0', orientation: 'landscape' as const }
}

/**
 * The control points chosen for this project, as saved with it (GET /survey-projects/:id returns them from
 * project_control_points), else whatever the live workflow state carries. One source for the record, the
 * field book's E1, the Co-ordinate List and the working plan.
 */
async function savedControlPointIds(): Promise<number[]> {
  if (props.projectId) {
    try {
      const project = (await api.get(`/survey-projects/${props.projectId}`)).data?.project
      const ids = (project?.control_point_ids ?? []).map((id: unknown) => Number(id)).filter((id: number) => Number.isInteger(id) && id > 0)
      if (ids.length) return ids
    } catch (e: any) {
      console.warn('[SurveyPlanMap] could not read the saved control points:', e?.message)
    }
  }
  return selectedControlPointIds(props.workflowState)
}

async function loadData() {
  try {
    console.log('[SurveyPlanMap] 🔄 Loading data for project:', props.projectId)
    console.log('[SurveyPlanMap] 📋 Project Info:', props.projectInfo)

    // Load parcels via authenticated axios service (avoids localStorage token drift)
    const parcelData = await loadBaseMapParcels(props.projectId)

    console.log('[SurveyPlanMap] 📦 Parsed parcel data:', parcelData)
    console.log('[SurveyPlanMap] 📦 Is array?', Array.isArray(parcelData))
    
    // Log first parcel geometry structure
    if (parcelData.length > 0) {
      console.log('[SurveyPlanMap] 📦 First parcel structure:', parcelData[0])
      console.log('[SurveyPlanMap] 📦 First parcel geom:', parcelData[0].geom)
      console.log('[SurveyPlanMap] 📦 Geom type:', typeof parcelData[0].geom)
    }
    
    // Assign colors to parcels
    const colors = ['#FF6B6B', '#4ECDC4', '#45B7D1', '#FFA07A', '#98D8C8', '#F7DC6F']
    parcels.value = parcelData.map((p: any, i: number) => ({
      ...p,
      geom: p?.geom ?? p?.geometry ?? null,
      area_m2: Number.isFinite(Number(p?.area_m2)) ? Number(p.area_m2) : 0,
      designation: p?.designation ?? p?.stand ?? null,
      description: p?.description ?? p?.notes ?? null,
      color: colors[i % colors.length]
    }))

    // Repair null geom on coordinate points (happens when batch-inserted without geometry)
    try {
      const repairResp = await api.post('/coordinate-points/repair-geom', { project_id: props.projectId })
      clearCoordinatePointsCache()
      if (repairResp.data?.repaired > 0) {
        console.log(`[SurveyPlanMap] 🔧 Repaired ${repairResp.data.repaired} coordinate point geometries`)
      }
    } catch (repairErr: any) {
      console.warn('[SurveyPlanMap] ⚠️ Geom repair skipped:', repairErr?.response?.data?.error || repairErr.message)
    }

    // Load coordinate points via authenticated axios service
    const ownPoints = await listCoordinatePoints(props.projectId)
    // With the beacons adopted from a previous survey: they can be corners of a stand or the end of a
    // connection (SR 237's 973 takes 97Z, REMA, 1345A and SLE from SR 236, and connects SLE -> DB), and
    // everything on this screen finds its beacons in this list. Nothing adopted if they cannot be read.
    let adopted: any[] = []
    try {
      adopted = props.projectId ? await listAdoptedBeacons(props.projectId) : []
    } catch (e: any) {
      console.warn('[SurveyPlanMap] adopted beacons not read:', e?.message)
    }
    const allPoints = withAdoptedPoints(ownPoints, adopted)
    // A survey point of the same name wins over an adopted one (withAdoptedPoints), and is then not adopted.
    const own = new Set((ownPoints as any[]).map((p: any) => String(p?.name ?? '').trim()))
    adoptedBeaconNames.value = new Set(adopted.map((a: any) => String(a?.point_name ?? '').trim()).filter((n: string) => n && !own.has(n)))

    // Use all project coordinate points — backend handles spatial filtering
    coordinatePoints.value = allPoints
    console.log(`[SurveyPlanMap] 📍 Loaded ${allPoints.length} coordinate points (no frontend spatial filter)`)

    // Derive per-parcel areas from the live registry (post-import co-ordinates)
    // so every map total and document matches the Area & Consistency sheets.
    await refreshRegistryAreas()
    
    // The national control this survey was tied to. Fetched here rather than at
    // generate time so the working plan's spec can be built synchronously, the
    // way the fail-fast check below needs it.
    const controlIds = await savedControlPointIds()
    const carried = localControlToRegistryRows(localControlFrom(props.workflowState), props.workflowState?.projectInfo?.centralMeridian)
    if (controlIds.length > 0 || carried.length > 0) {
      try {
        const rows = await Promise.all(
          controlIds.map(id => api.get(`/control-points/${id}`).then(r => r.data))
        )
        // plus the control the calibration report names that the registry does not hold
        projectControlPoints.value = controlPointsForInset([...rows, ...carried])
        console.log(`[SurveyPlanMap] 📐 Loaded ${projectControlPoints.value.length} of ${controlIds.length} control point(s)`)
      } catch (err: any) {
        // A locality inset is worth having and not worth failing the sheet for.
        console.warn('[SurveyPlanMap] ⚠️ Could not load control points:', err?.message ?? err)
        projectControlPoints.value = []
      }
    }

    console.log(`[SurveyPlanMap] 📊 Loaded ${parcels.value.length} parcels and ${coordinatePoints.value.length} points`)
    console.log(`[SurveyPlanMap] 👤 Surveyor: ${config.value.surveyorName}`)
    console.log(`[SurveyPlanMap] 📍 Location: ${props.projectInfo.designation}, ${props.projectInfo.township}, ${props.projectInfo.district}`)
    
    // Log extent calculation
    if (coordinatePoints.value.length > 0) {
      console.log('[SurveyPlanMap] 📏 Sample coordinates:', {
        first: coordinatePoints.value[0],
        last: coordinatePoints.value[coordinatePoints.value.length - 1]
      })
      console.log('[SurveyPlanMap] 📐 Extent:', extent.value)
      console.log('[SurveyPlanMap] 📐 Extent Info:', extentInfo.value)
    } else {
      console.warn('[SurveyPlanMap] ⚠️ No coordinate points loaded!')
    }
    
    // Log schedule of areas data
    console.log('[SurveyPlanMap] 📋 Schedule of Areas (registry co-ordinates):')
    parcels.value.forEach((p, i) => {
      const areaM2 = Number.isFinite(Number(registryAreas.value[p.id] ?? p?.area_m2)) ? (registryAreas.value[p.id] ?? p?.area_m2) : 0
      console.log(`  ${i + 1}. ${p.stand || `Parcel ${p.id}`}: ${Number(areaM2).toFixed(2)} m² (${(Number(areaM2) / 10000).toFixed(4)} ha)`)
    })
    console.log(`  Total: ${totalArea.value.toFixed(2)} m² (${(totalArea.value / 10000).toFixed(4)} ha)`)
    
    // Load intelligent preview data (Phase 1-3 integration)
    await loadIntelligentPreview()
    
  } catch (error) {
    console.error('[SurveyPlanMap] ❌ Error loading data:', error)
  } finally {
    // The map is built regardless of whether the data arrived.
    //
    // This used to be the last statement inside the try above, so ANY failure
    // while loading -- a parcel request, a coordinate request, the intelligent
    // preview, or a property read on a projectInfo that turned out undefined --
    // left the user staring at an empty panel with no map at all, and therefore
    // no way to select a parcel and generate its diagram. One transient data
    // error took out the whole screen.
    //
    // Nothing about map construction needs the data: the centre and zoom are
    // fixed, and the layers are drawn from reactive refs once it loads. So the
    // map comes up either way, and a data failure stays a data failure -- still
    // logged above -- instead of presenting as a missing map.
    initializeMap()
  }
}

// Load intelligent preview with topology, labels, and SI 727 layout
async function loadIntelligentPreview() {
  try {
    console.log('[SurveyPlanMap] 🧠 Loading intelligent preview...')
    console.log('[SurveyPlanMap] 🔍 Request params:', {
      projectId: props.projectId,
      scale: parseScale(config.value.scale),
      sheetSize: config.value.sheetSize !== 'auto' ? config.value.sheetSize : undefined,
      areaType: config.value.areaType
    })
    
    const preview = await getSurveyPlanPreview(props.projectId, {
      scale: parseScale(config.value.scale),
      sheetSize: config.value.sheetSize !== 'auto' ? config.value.sheetSize : undefined,
      areaType: config.value.areaType,
      planType: config.value.planType as any  // no SI 727 scale ceiling — Reg 32(3) mandate removed
    })
    
    intelligentPreview.value = preview
    previewError.value = null
    
    console.log('[SurveyPlanMap] ✅ Intelligent preview loaded:', {
      scale: preview.scale.label,
      sheetSize: preview.sheetSize,
      sharedBeacons: preview.metadata.sharedBeacons,
      labelCollisions: preview.metadata.labelCollisions,
      topology: preview.topology.summary,
      beaconLabels: preview.beaconLabels?.length || 0
    })
    
    // Log beacon labels for debugging
    if (preview.beaconLabels && preview.beaconLabels.length > 0) {
      console.log('[SurveyPlanMap] 🏷️ Beacon labels from preview:', {
        total: preview.beaconLabels.length,
        sample: preview.beaconLabels.slice(0, 3)
      })
    } else {
      console.warn('[SurveyPlanMap] ⚠️ No beacon labels in preview response!')
    }
    
    // The old SI 727 Reg 32(3) developed-township 1:500 ceiling was removed
    // server-side, so scale validation now happens at the actually-selected
    // scale (auto-fitted or user-declared) and any warning is real — no
    // ceiling-based suppression applies.
    if (preview.scaleValidation) {
      if (!preview.scaleValidation.isValid) {
        console.error('[SurveyPlanMap] ❌ Scale validation failed:', {
          currentScale: preview.scaleValidation.currentScale,
          recommendedScale: preview.scaleValidation.recommendedScale,
          narrowestParcel: preview.scaleValidation.narrowestParcel,
          narrowestWidth: preview.scaleValidation.narrowestWidth,
          reason: preview.scaleValidation.reason
        })
        console.warn(`⚠️ SCALE WARNING: ${preview.scaleValidation.reason} Consider using 1:${preview.scaleValidation.recommendedScale} instead.`)
      } else {
        console.log('[SurveyPlanMap] ✅ Scale validation passed:', {
          narrowestParcel: preview.scaleValidation.narrowestParcel,
          narrowestWidth: preview.scaleValidation.narrowestWidth
        })
      }
    }

    // Report the effective export scale — the preview recommendation, or 'auto'
    const effectiveScale = preview.scale?.label ?? 'auto'
    console.log('[SurveyPlanMap] 📐 Effective export scale:', effectiveScale)

    if (preview.sheetSize) {
      console.log('[SurveyPlanMap] 💡 Recommended sheet:', preview.sheetSize)
    }
    
  } catch (error) {
    console.error('[SurveyPlanMap] ⚠️ Failed to load intelligent preview:', error)
    console.error('[SurveyPlanMap] Error details:', {
      message: error.message,
      response: error.response?.data,
      status: error.response?.status
    })
    // Generation no longer depends on this call — scale and sheet come from
    // the surveyor's choice or the backend resolver — so a failure is not
    // fatal. It IS still worth surfacing: the recommendation badge and the
    // label/topology overlays silently disappear without it.
    previewError.value = error?.response?.data?.error || error?.message || 'Preview unavailable'
  }
}

// The map refuses a layer or a source until its style has loaded ("Style is not done loading"). Thrown from a watcher,
// that stopped a redraw half way and left the screen at "Generating…" on a slow map.
let mapLoaded = false
let mapLoadedWaiters: Array<() => void> = []

/** Resolves once the map has loaded, or after `ms`: a plan is drawn from the survey, so a map that never comes does not stop it. */
function whenMapLoaded(ms = 20000): Promise<void> {
  if (mapLoaded) return Promise.resolve()
  return new Promise((resolve) => { mapLoadedWaiters.push(resolve); setTimeout(resolve, ms) })
}

function initializeMap() {
  mapLoaded = false
  if (!mapContainer.value) return
  
  console.log('[SurveyPlanMap] 🗺️ Initializing map with satellite imagery...')
  
  map.value = new maplibregl.Map({
    container: mapContainer.value,
    preserveDrawingBuffer: true,
    // ... (rest of the code remains the same)
    style: {
      version: 8,
      sources: {
        // OpenStreetMap raster tiles (free basemap)
        'osm-raster': {
          type: 'raster',
          tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
          tileSize: 256,
          attribution: '© OpenStreetMap contributors'
        },
        // Satellite imagery (Esri World Imagery - free tier)
        'satellite': {
          type: 'raster',
          tiles: [
            'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
          ],
          tileSize: 256,
          maxzoom: 19,
          attribution: '© Esri',
          scheme: 'xyz',
          volatile: false
        }
      },
      layers: [
        // Fallback background color
        {
          id: 'background',
          type: 'background',
          paint: {
            'background-color': '#f0f0f0'
          }
        },
        {
          id: 'satellite-layer',
          type: 'raster',
          source: 'satellite',
          layout: {
            visibility: 'visible'
          }
        },
        {
          id: 'osm-layer',
          type: 'raster',
          source: 'osm-raster',
          layout: {
            visibility: 'none'
          }
        }
      ]
    },
    center: [29.8, -19.4], // Gweru, Zimbabwe (was [30.0, -20.0] - Indian Ocean!)
    zoom: 16,
    minZoom: 12,
    maxZoom: 19,
    pitch: 0,
    bearing: 0
  } as any)
  
  // Add navigation controls
  map.value.addControl(new maplibregl.NavigationControl(), 'top-right')
  map.value.addControl(new maplibregl.ScaleControl(), 'bottom-left')
  
  console.log('[SurveyPlanMap] ⏳ Waiting for map to load...')
  
  map.value.on('load', () => {
    console.log('[SurveyPlanMap] ✅ Map loaded successfully')
    mapLoaded = true
    console.log('[SurveyPlanMap] 📊 Data ready:', {
      parcels: parcels.value.length,
      points: coordinatePoints.value.length
    })
    
    if (parcels.value.length > 0) {
      addParcelsToMap()
    } else {
      console.warn('[SurveyPlanMap] ⚠️ No parcels to display')
    }
    
    if (coordinatePoints.value.length > 0) {
      addPointsToMap()
    } else {
      console.warn('[SurveyPlanMap] ⚠️ No coordinate points to display')
    }
    
    // Fit unconditionally, not inside the points branch: with no points the
    // parcels are still on screen and the default camera is nowhere near them.
    fitBounds()
    
    // Add topology layer if intelligent preview is available
    if (intelligentPreview.value) {
      addTopologyToMap()
      addLabelsToMap()
      addLayoutGuidesToMap()
    }

    // What was asked for before the map was ready.
    applyDiagramHighlight(selectedDiagramParcelId.value)
    updateSubjectSidesLayer()
    updateSubjectVerticesLayer()
    mapLoadedWaiters.forEach((done) => done())
    mapLoadedWaiters = []
  })
  
  // Log map errors
  map.value.on('error', (e: any) => {
    console.error('[SurveyPlanMap] ⚠️ Map error:', e.error)
  })
  
  // ⭐ Add zoom event listener to update geocoded layout dynamically
  let zoomDebounceTimer: any
  console.log('[SurveyPlanMap] 🎯 Registering zoom event listener...')
  map.value.on('zoom', () => {
    if (!intelligentPreview.value) return
    
    // Debounce to avoid excessive updates during zoom animation
    clearTimeout(zoomDebounceTimer)
    zoomDebounceTimer = setTimeout(() => {
      // Update geocoded layout to match new view scale
      if (showLayoutGuides.value) {
        addLayoutGuidesToMap()
      }
    }, 100)
  })
}

function addParcelsToMap() {
  if (!map.value) return
  
  console.log('[SurveyPlanMap] 🗺️ Adding parcels to map...')
  console.log('[SurveyPlanMap] Total parcels:', parcels.value.length)

  const outsideFigurePolygon = getOutsideFigurePolygonWgs84()
  const outsideFigureRing = outsideFigurePolygon?.coordinates?.[0] || null
  const outsideFigureParcelId = getOutsideFigureParcel()?.id

  // Create deduplicated parcels array to avoid duplicate source IDs
  const allParcels = parcels.value || []
  const uniqueParcels = allParcels.filter((parcel, index, self) => 
    allParcels.findIndex(p => p.id === parcel.id) === index
  )
  
  const parcelsToRender = outsideFigureRing
    ? uniqueParcels.filter(p => {
        if (p.id === outsideFigureParcelId) return true
        const transformed = transformParcelGeometry(p.geom)
        if (!transformed) {
          return false
        }

        const c = calculateCentroid(transformed)
        return isPointInRing([c.lng, c.lat], outsideFigureRing)
      })
    : uniqueParcels

  console.log('[SurveyPlanMap] Parcels in Outside Figure:', parcelsToRender.length)
  
  parcelsToRender.forEach((parcel, index) => {
    const sourceId = `parcel-${parcel.id}`
    const transformedGeom = transformParcelGeometry(parcel.geom)

    if (!transformedGeom) {
      console.warn(`[SurveyPlanMap] ⚠️ Skipping parcel ${parcel.stand || parcel.id}: invalid or missing geometry`)
      return
    }
    
    // Check if source already exists to avoid duplicates
    if (!map.value!.getSource(sourceId)) {
      const originalCoords = transformedGeom.geometry.coordinates?.[0]?.length || 0
      const transformedCoords = transformedGeom.geometry.coordinates?.[0]?.length || 0

      console.log(`[SurveyPlanMap] Parcel ${parcel.stand || parcel.id}:`, {
        originalCoords,
        transformedCoords
      })
      
      // Add source
      map.value!.addSource(sourceId, {
        type: 'geojson',
        data: transformedGeom
      })
    } else {
      console.warn(`[SurveyPlanMap] ⚠️ Source ${sourceId} already exists, skipping parcel ${parcel.stand || parcel.id}`)
    }
    
    // Add fill layer (transparent for regular parcels, semi-transparent for Outside Figure)
    map.value!.addLayer({
      id: `${sourceId}-fill`,
      type: 'fill',
      source: sourceId,
      paint: {
        'fill-color': parcel.id === outsideFigureParcelId ? '#ef4444' : parcel.color,
        'fill-opacity': parcel.id === outsideFigureParcelId ? 0.1 : 0
      }
    })
    
    // Add outline layer (red for Outside Figure, dark for regular parcels)
    map.value!.addLayer({
      id: `${sourceId}-outline`,
      type: 'line',
      source: sourceId,
      paint: {
        'line-color': parcel.id === outsideFigureParcelId ? '#ef4444' : '#0f172a',
        'line-width': parcel.id === outsideFigureParcelId ? 3 : 2
      }
    })
    
    // (Centroid markers removed: use label layers + popups on click if needed)
  })

  // Diagram subject picking (single registration; handler no-ops unless in diagram mode)
  map.value!.off('click', onMapClickSelectParcel)
  map.value!.on('click', onMapClickSelectParcel)
  applyDiagramHighlight(selectedDiagramParcelId.value)
  updateSubjectSidesLayer()
  updateSubjectVerticesLayer()

  // ⭐ PHASE 3 (SI 727): Use ALL validated labels (no overlap allowed)
  const edgeAnnotationFeatures = validatedLabels.value.edges.map(edge => ({
    type: 'Feature',
    geometry: {
      type: 'Point',
      coordinates: edge.coordinates
    },
    properties: {
      distance: edge.distance,
      bearing: edge.bearing,
      label: `${edge.distance}\n${edge.bearing}`,
      parcelId: edge.parcelId
    }
  }))
  
  if (!map.value.getSource('edge-annotations')) {
    map.value.addSource('edge-annotations', {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: edgeAnnotationFeatures
      }
    } as any)
    
    // ⭐ SI 727: Standard font sizes - paper size/scale adjusted to prevent overlap
    map.value.addLayer({
      id: 'edge-annotations-layer',
      type: 'symbol',
      source: 'edge-annotations',
      layout: {
        'text-field': ['get', 'label'],
        'text-size': [
          'interpolate',
          ['linear'],
          ['zoom'],
          12, 3.5,
          14, 4,
          16, 4.5,
          18, 5,
          20, 5.5
        ],
        'text-font': ['Open Sans Regular', 'Arial Unicode MS Regular'],
        'text-anchor': 'center',
        'text-allow-overlap': false,  // SI 727: NO overlap allowed
        'text-ignore-placement': false,
        'text-optional': false,
        'text-padding': 2,
        'text-line-height': 1.2
      },
      paint: {
        'text-color': '#0f172a',
        'text-halo-color': '#ffffff',
        'text-halo-width': 1.5,
        'text-halo-blur': 0.5
      }
    } as any)
    
    console.log('[SurveyPlanMap] ✅ VALIDATED edge labels:', edgeAnnotationFeatures.length)
  } else {
    // Update existing source with validated labels
    const source = map.value.getSource('edge-annotations') as maplibregl.GeoJSONSource
    source.setData({
      type: 'FeatureCollection',
      features: edgeAnnotationFeatures
    } as any)
  }
  
  // ⭐ PHASE 3 (SI 727): Use ALL validated labels (no overlap allowed)
  const standFeatures = validatedLabels.value.stands.map(stand => ({
    type: 'Feature',
    geometry: {
      type: 'Point',
      coordinates: stand.coordinates
    },
    properties: {
      stand: stand.text,
      parcelId: stand.parcelId
    }
  }))
  
  if (!map.value.getSource('stand-labels')) {
    map.value.addSource('stand-labels', {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: standFeatures
      }
    } as any)
    
    // ⭐ SI 727: Standard font sizes - paper size/scale adjusted to prevent overlap
    map.value.addLayer({
      id: 'stand-labels-layer',
      type: 'symbol',
      source: 'stand-labels',
      layout: {
        'text-field': ['get', 'stand'],
        'text-size': [
          'interpolate',
          ['linear'],
          ['zoom'],
          12, 5,
          14, 6,
          16, 7,
          18, 8,
          20, 9
        ],
        'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'],
        'text-variable-anchor': ['center', 'top', 'bottom', 'left', 'right'],
        'text-radial-offset': 0.2,
        'text-allow-overlap': false,  // SI 727: NO overlap allowed
        'text-ignore-placement': false,
        'text-optional': false,  // SI 727: Never hide stand labels
        'text-padding': 3
      },
      paint: {
        'text-color': '#0f172a',
        'text-halo-color': '#ffffff',
        'text-halo-width': [
          'interpolate',
          ['linear'],
          ['zoom'],
          12, 1.2,
          16, 1.8,
          20, 2.2
        ],
        'text-halo-blur': 1
      }
    } as any)
    
    console.log('[SurveyPlanMap] ✅ VALIDATED stand labels:', standFeatures.length)
  } else {
    // Update existing source with validated labels
    const source = map.value.getSource('stand-labels') as maplibregl.GeoJSONSource
    source.setData({
      type: 'FeatureCollection',
      features: standFeatures
    } as any)
  }
  
  console.log('[SurveyPlanMap] ✅ All parcels added to map')
}

function applyDiagramHighlight(selectedId: string | number | null) {
  if (!map.value || !mapLoaded) return
  parcels.value.forEach((p: any) => {
    const layerId = `parcel-${p.id}-outline`
    if (!map.value!.getLayer(layerId)) return
    const isOutsideFig = p.id === getOutsideFigureParcel()?.id
    const isSelected = selectedId != null && String(p.id) === String(selectedId)
    map.value!.setPaintProperty(
      layerId, 'line-color',
      isSelected ? '#2563eb' : isOutsideFig ? '#ef4444' : '#0f172a',
    )
    map.value!.setPaintProperty(
      layerId, 'line-width',
      isSelected ? (isOutsideFig ? 5 : 4) : isOutsideFig ? 3 : 2,
    )
  })
  updateSubjectLabelLayer(selectedId)
}

/** A visible, interactive name on the map for the selected annotation/diagram
 *  subject. A maplibre Marker (not a symbol layer) because it must be clickable,
 *  draggable and rotatable. Its moved position and rotation are remembered per
 *  subject for the session, so re-selecting the subject restores them. */
interface SubjectLabelState { lng: number; lat: number; rotation: number }
const subjectLabelStates = ref<Record<string, SubjectLabelState>>({})
const subjectLabelSelected = ref(false)
let subjectLabelMarker: maplibregl.Marker | null = null
let subjectLabelSaveTimer: ReturnType<typeof setTimeout> | null = null
/** Debounced: the rotation slider fires on every step. */
function saveSubjectLabelsSoon() {
  if (subjectLabelSaveTimer) clearTimeout(subjectLabelSaveTimer)
  subjectLabelSaveTimer = setTimeout(() => { void persistSideAnnotations() }, 600)
}
let subjectLabelEl: HTMLElement | null = null

const subjectLabelRotation = computed<number>({
  get: () => {
    const id = selectedDiagramParcelId.value
    return id == null ? 0 : (subjectLabelStates.value[String(id)]?.rotation ?? 0)
  },
  set: (deg) => {
    const id = selectedDiagramParcelId.value
    const st = id == null ? null : subjectLabelStates.value[String(id)]
    if (!st) return
    st.rotation = ((Math.round(Number(deg) || 0) % 360) + 360) % 360
    subjectLabelMarker?.setRotation(st.rotation)
    saveSubjectLabelsSoon()
  },
})

function setSubjectLabelSelected(on: boolean) {
  subjectLabelSelected.value = on
  if (subjectLabelEl) {
    subjectLabelEl.style.outline = on ? '2px dashed #1d4ed8' : 'none'
    subjectLabelEl.style.background = on ? 'rgba(219,234,254,0.9)' : 'rgba(255,255,255,0.8)'
  }
}

function resetSubjectLabel() {
  const id = selectedDiagramParcelId.value
  if (id == null) return
  delete subjectLabelStates.value[String(id)]
  updateSubjectLabelLayer(id)
  saveSubjectLabelsSoon()
}

function updateSubjectLabelLayer(selectedId: string | number | null) {
  subjectLabelMarker?.remove()
  subjectLabelMarker = null
  subjectLabelEl = null
  subjectLabelSelected.value = false
  if (!map.value || selectedId == null) return
  const subj = findSubjectParcel(selectedId)
  if (!subj?.geom) return
  const ring = transformParcelGeometry(subj.geom)?.geometry?.coordinates?.[0] as [number, number][] | undefined
  if (!ring?.length) return
  const key = String(selectedId)
  let st = subjectLabelStates.value[key]
  if (!st) {
    const closed = ring.length > 1
      && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]
    const pts = closed ? ring.slice(0, -1) : ring
    st = {
      lng: pts.reduce((t, p) => t + p[0], 0) / pts.length,
      lat: pts.reduce((t, p) => t + p[1], 0) / pts.length,
      rotation: 0,
    }
    subjectLabelStates.value[key] = st
  }
  const isOutsideFig = subj.id === getOutsideFigureParcel()?.id
  const el = document.createElement('div')
  el.textContent = subj.isSheetFigure ? subj.designation : isOutsideFig || !subj.stand ? 'Outside Figure' : withStandWord(subj.stand)
  el.title = 'Click to select · drag to move · rotate with the slider in the panel'
  Object.assign(el.style, {
    font: '700 16px/1.2 system-ui, sans-serif', color: '#1d4ed8', padding: '2px 6px',
    borderRadius: '4px', cursor: 'grab', whiteSpace: 'nowrap', userSelect: 'none',
    textShadow: '0 0 3px #fff', background: 'rgba(255,255,255,0.8)',
  })
  subjectLabelEl = el
  el.addEventListener('click', (e) => { e.stopPropagation(); setSubjectLabelSelected(!subjectLabelSelected.value) })
  const marker = new maplibregl.Marker({
    element: el, draggable: true, rotation: st.rotation,
    rotationAlignment: 'map', pitchAlignment: 'map',
  }).setLngLat([st.lng, st.lat]).addTo(map.value as any)
  marker.on('dragstart', () => { el.style.cursor = 'grabbing'; setSubjectLabelSelected(true) })
  marker.on('dragend', () => {
    el.style.cursor = 'grab'
    const ll = marker.getLngLat()
    const cur = subjectLabelStates.value[key]
    if (cur) { cur.lng = ll.lng; cur.lat = ll.lat; saveSubjectLabelsSoon() }
  })
  subjectLabelMarker = marker
}

/** Clickable vertices on the subject, for connecting data. Drawn as small
 *  circles at each corner, filled when that beacon already carries a connection.
 *  A separate layer from the sides because a connection belongs to a BEACON: its
 *  direction comes from two coordinates, not from a side's outward normal. */
function updateSubjectVerticesLayer() {
  if (!map.value || !mapLoaded) return
  const srcId = 'diagram-subject-vertices'
  const feats: any[] = []
  const subj = findSubjectParcel(selectedDiagramParcelId.value)
  if (isSideAnnotationMode.value && subj?.geom) {
    const tf = transformParcelGeometry(subj.geom)
    const ring = tf?.geometry?.coordinates?.[0] as [number, number][] | undefined
    if (ring) {
      const closed = ring.length > 1
        && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]
      const pts = closed ? ring.slice(0, -1) : ring
      const vs = subjectVertexBeacons()
      const connected = new Set(currentConnections.value.map(c => c.fromBeacon))
      pts.forEach(([lng, lat], i) => {
        const v = vs[i]
        feats.push({
          type: 'Feature',
          properties: {
            letter: v?.letter ?? '',
            beacon: v?.beacon ?? '',
            connected: v && connected.has(v.beacon) ? 1 : 0,
          },
          geometry: { type: 'Point', coordinates: [lng, lat] },
        })
      })
    }
  }
  const data = { type: 'FeatureCollection', features: feats } as any
  const existing = map.value.getSource(srcId) as any
  if (existing) { existing.setData(data); return }
  map.value.addSource(srcId, { type: 'geojson', data })
  map.value.addLayer({
    id: `${srcId}-dot`, type: 'circle', source: srcId,
    paint: {
      'circle-radius': 5,
      'circle-color': ['case', ['==', ['get', 'connected'], 1], '#B7410E', '#FFFFFF'] as any,
      'circle-stroke-color': '#000000',
      'circle-stroke-width': 1.5,
    },
  })
  map.value.addLayer({
    id: `${srcId}-hit`, type: 'circle', source: srcId,
    paint: { 'circle-radius': 12, 'circle-opacity': 0 },
  })
  map.value.on('mouseenter', `${srcId}-hit`, () => { if (map.value) map.value.getCanvas().style.cursor = 'pointer' })
  map.value.on('mouseleave', `${srcId}-hit`, () => { if (map.value) map.value.getCanvas().style.cursor = '' })
}

/** Names of tagged sides (roads, servitudes, contiguous neighbours) drawn on the
 *  map along their edge, as the diagram and general plan print them. Covers EVERY
 *  subject that has annotations, not just the one being edited, and is shown
 *  whether or not the side editor is open. A road carries its reserve width, as
 *  in the PDF ("Klein Road 20,00m"). */
function updateAnnotationLabelsLayer() {
  if (!map.value) return
  const srcId = 'side-annotation-labels'
  const feats: any[] = []
  for (const [subjectId, anns] of Object.entries(sideAnnotationsBySubject.value)) {
    if (!Array.isArray(anns)) continue
    if (sheetSubjects.value.length > 0 && String(subjectId) === String(getOutsideFigureParcel()?.id)) continue
    const labelled = anns.filter(a => a?.label && String(a.label).trim())
    if (labelled.length === 0) continue
    const subj = findSubjectParcel(subjectId)
    if (!subj?.geom) continue
    const ring = transformParcelGeometry(subj.geom)?.geometry?.coordinates?.[0] as [number, number][] | undefined
    if (!ring) continue
    const byName = new Map(labelled.map(a => [a.side, a]))
    // Metre-scaled local frame (lng/lat degrees are not isotropic) so a road can be
    // offset by half its reserve width, away from the subject.
    const lat0 = ring.reduce((t, q) => t + q[1], 0) / ring.length
    const lng0 = ring.reduce((t, q) => t + q[0], 0) / ring.length
    const mx = 111320 * Math.cos(lat0 * Math.PI / 180), my = 111320
    const toM = (q: [number, number]): [number, number] => [(q[0] - lng0) * mx, (q[1] - lat0) * my]
    const fromM = (q: [number, number]): [number, number] => [q[0] / mx + lng0, q[1] / my + lat0]
    for (const sd of subjectSides(ring)) {
      const ann = byName.get(sd.side)
      if (!ann) continue
      const text = ann.role === 'road' && ann.widthM && ann.widthM > 0
        ? `${ann.label} ${ann.widthM.toFixed(2).replace('.', ',')}m`
        : String(ann.label)
      let a = sd.a, b = sd.b
      let between = 0
      if (ann.role === 'road' && ann.widthM && ann.widthM > 0) {
        // A road's name belongs BETWEEN its two reserve lines: run the label along
        // the centreline, half the width out from this boundary.
        const A = toM(sd.a), B = toM(sd.b)
        const ex = B[0] - A[0], ey = B[1] - A[1]
        const len = Math.hypot(ex, ey) || 1
        let nx = -ey / len, ny = ex / len
        const C = toM([lng0, lat0])
        const midx = (A[0] + B[0]) / 2, midy = (A[1] + B[1]) / 2
        if (nx * (C[0] - midx) + ny * (C[1] - midy) > 0) { nx = -nx; ny = -ny }
        const h = ann.widthM / 2
        a = fromM([A[0] + nx * h, A[1] + ny * h])
        b = fromM([B[0] + nx * h, B[1] + ny * h])
        between = 1
      }
      feats.push({
        type: 'Feature',
        properties: { text, role: ann.role, between },
        geometry: { type: 'LineString', coordinates: [a, b] },
      })
    }
  }
  const data = { type: 'FeatureCollection', features: feats } as any
  const existing = map.value.getSource(srcId) as any
  if (existing) { existing.setData(data); return }
  map.value.addSource(srcId, { type: 'geojson', data })
  map.value.addLayer({
    id: `${srcId}-text`, type: 'symbol', source: srcId,
    layout: {
      'symbol-placement': 'line-center',
      'text-field': ['get', 'text'],
      'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'],
      'text-size': ['interpolate', ['linear'], ['zoom'], 12, 9, 16, 12, 20, 15],
      // Roads sit on their own centreline (between the reserve lines); the rest
      // ride just above their edge.
      'text-offset': ['case', ['==', ['get', 'between'], 1], ['literal', [0, 0]], ['literal', [0, -0.9]]] as any,
      'text-keep-upright': true,
      'text-allow-overlap': true,
      'text-ignore-placement': true,
    },
    paint: {
      'text-color': ['match', ['get', 'role'], 'road', '#8a2f08', 'servitude', '#14507f', '#111111'] as any,
      'text-halo-color': '#ffffff',
      'text-halo-width': 1.6,
    },
  })
}

function updateSubjectSidesLayer() {
  if (!map.value || !mapLoaded) return
  updateAnnotationLabelsLayer()
  const subj = findSubjectParcel(selectedDiagramParcelId.value)
  const ring = isSideAnnotationMode.value && subj?.geom
    ? (transformParcelGeometry(subj.geom)?.geometry?.coordinates?.[0] as [number, number][] | undefined) ?? null
    : null
  upsertSubjectSidesLayer(map.value as any, { srcId: 'diagram-subject-sides', servitudeColour: '#1F6FB2', interactive: false }, ring, currentSideAnnotations.value)
}

function onMapClickSelectParcel(e: maplibregl.MapMouseEvent) {
  // Only the Diagram picks a subject on this screen; tagging sides is done in Boundaries & Abutters.
  if (!map.value || !isDiagramMode.value) return
  // A vertex sits ON the ends of two sides, so it must be tested FIRST.
  const vertexLayer = 'diagram-subject-vertices-hit'
  if (map.value.getLayer(vertexLayer)) {
    const vHits = map.value.queryRenderedFeatures(e.point, { layers: [vertexLayer] })
    if (vHits.length) {
      const beacon = String(vHits[0].properties?.beacon ?? '')
      const letter = String(vHits[0].properties?.letter ?? '')
      if (!beacon) {
        notifyError(`Corner ${letter || '?'} has no coordinated beacon, so it cannot carry connecting data. Import or compute its coordinate first.`)
        return
      }
      const cur = currentConnections.value.find(c => c.fromBeacon === beacon)
      activeConnectionEditor.value = { fromBeacon: beacon, letter, toBeacon: cur?.toBeacon ?? '' }
      return
    }
  }
  const hit = resolveSubjectClick({
    map: map.value as any,
    point: e.point,
    lngLat: e.lngLat,
    sidesHitLayer: 'diagram-subject-sides-hit',
    parcels: parcels.value,
    excludeFigureId: getOutsideFigureParcel()?.id ?? null,
    sheetRings: [],
  })
  if (!hit || hit.subjectId == null) return
  // A road digitised as a parcel is no diagram subject (isRoadParcel): a click on it changes nothing.
  if (parcels.value.some((p: any) => String(p?.id) === String(hit.subjectId) && isRoadParcel(p))) return
  selectedDiagramParcelId.value = hit.subjectId
  applyDiagramHighlight(selectedDiagramParcelId.value)
}

/** The subject's Cape Lo outer ring ([Y, X] pairs), or null. Works for any
 *  parcel including the Outside Figure. Vertex order matches subjectSides() so the
 *  side letters resolve to the same edges on the backend. */
function capeLoRingForSubject(subjectId: string | number): [number, number][] | null {
  const p = findSubjectParcel(subjectId)
  const ring = p?.geom?.coordinates?.[0]
  return Array.isArray(ring) && ring.length >= 3 ? (ring as [number, number][]) : null
}

/** Every coordinated point in the project, by name -- the pool a connection's
 *  parent beacon is picked from, and the source of the vertex names. */
function loPointsByName(): Map<string, LoPoint> {
  const m = new Map<string, LoPoint>()
  for (const p of coordinatePoints.value as any[]) {
    const name = String(p?.name ?? '').trim()
    if (!name) continue
    // Canonical order, whichever way round this row arrived -- see toLoPoint.
    const q = toLoPoint(Number(p?.y), Number(p?.x))
    if (!Number.isFinite(q.Y) || !Number.isFinite(q.X)) continue
    m.set(name, q)
  }
  return m
}

/** The subject's vertices as {letter, beacon}, matched to the coordinate list the
 *  same way the backend does -- nearest point within half a metre. A vertex with
 *  no coordinated beacon cannot carry a connection, and is returned with an empty
 *  name so the caller can say so rather than silently skipping it. */
function subjectVertexBeacons(): Array<{ letter: string; beacon: string; at: LoPoint }> {
  const id = selectedDiagramParcelId.value
  if (id == null) return []
  const ring = capeLoRingForSubject(id)
  if (!ring) return []
  const closed = ring.length > 1
    && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]
  const pts = closed ? ring.slice(0, -1) : ring
  // Matching lives in connections.ts, where it is tested against the real axis
  // orders: PostGIS hands back [Southing, Westing] while a coordinate point
  // arrives y=Westing, x=Southing, and comparing them raw matches nothing.
  const names = vertexBeaconNames(ring as Array<[number, number]>, loPointsByName())
  const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
  return pts.map(([a, b], i) => ({
    letter: i < 26 ? LETTERS[i] : LETTERS[Math.floor(i / 26) - 1] + LETTERS[i % 26],
    beacon: names[i] ?? '',
    at: toLoPoint(a, b),
  }))
}

/** Candidate parents: every coordinated point that is NOT a corner of this
 *  figure. A beacon cannot be connected to itself, and connecting one corner to
 *  another states a side, which the sides table already gives. */
const connectionTargets = computed<string[]>(() => {
  const own = new Set(subjectVertexBeacons().map(v => v.beacon).filter(Boolean))
  return [...loPointsByName().keys()].filter(n => !own.has(n)).sort()
})

/** The distance and bearing the editor shows, recomputed as the target changes
 *  -- never typed, so they cannot disagree with the coordinate list. */
const activeConnectionMeasure = computed<{ distanceM: number; bearingDeg: number } | null>(() => {
  const ed = activeConnectionEditor.value
  if (!ed?.toBeacon) return null
  const pts = loPointsByName()
  const a = pts.get(ed.fromBeacon), b = pts.get(ed.toBeacon)
  if (!a || !b) return null
  const distanceM = distanceBetween(a, b)
  if (!(distanceM > 0)) return null
  return { distanceM, bearingDeg: bearingSouthBetween(a, b) }
})

function saveConnectionEditor() {
  const ed = activeConnectionEditor.value
  if (!ed || selectedDiagramParcelId.value == null) return
  const conn = makeConnection(ed.fromBeacon, ed.toBeacon, loPointsByName())
  if (!conn) return
  const key = String(selectedDiagramParcelId.value)
  connectionsBySubject.value = {
    ...connectionsBySubject.value,
    [key]: upsertConnection(storedConnections.value, conn),
  }
  activeConnectionEditor.value = null
  updateSubjectVerticesLayer()
  persistSideAnnotations()
}

function clearConnectionEditor() {
  const ed = activeConnectionEditor.value
  if (!ed || selectedDiagramParcelId.value == null) return
  const key = String(selectedDiagramParcelId.value)
  connectionsBySubject.value = {
    ...connectionsBySubject.value,
    [key]: dismissConnection(storedConnections.value, ed.fromBeacon, generatedConnections.value.some(c => c.fromBeacon === ed.fromBeacon)),
  }
  activeConnectionEditor.value = null
  updateSubjectVerticesLayer()
  persistSideAnnotations()
}

/** One entry per tagged subject: its Cape Lo ring + its side annotations. Drives
 *  the general-plan road/servitude/contiguous rendering in the PDF and DXF. */
function buildAdjoiningSubjects() {
  return adjoiningSubjectsFor(sideAnnotationsBySubject.value, capeLoRingForSubject, {
    outsideFigureId: getOutsideFigureParcel()?.id ?? null,
    sheetSubjects: sheetSubjects.value,
  })
}

async function persistSideAnnotations() {
  try {
    await api.patch(`/survey-projects/${props.projectId}/workflow`, {
      step: 'survey-plan',
      action: 'update',
      metadata: {
        // sideAnnotations are deliberately NOT written from here: Boundaries & Abutters is
        // their only writer, and this screen's copy can be stale.
        connections: connectionsBySubject.value,
        subjectLabels: subjectLabelStates.value,
        diagramSgNumbers: diagramSgNumbers.value,
        gpSheetNumbers: gpSheetNumbers.value,
        gpSheetCodes: gpSheetCodes.value,
        beaconAbutters: beaconAbuttersText.value,
        alignmentCorners: alignmentCorners(),
      },
    })
  } catch (e: any) {
    console.warn('[SurveyPlanMap] failed to persist side annotations:', e?.message)
  }
}

/** Load the Servitudes-view records so the General Plan can print the party-wall
 *  servitude statement. Reads the workflow's 'servitudes' step (the single source
 *  of truth) fresh on each generation — the mirror/annotations are not enough: a
 *  party-wall row needs the burdened stand's number and the beacon-pair boundary,
 *  which only the records carry. */
async function loadServitudeStatementData() {
  servitudeStatementRows.value = []
  try {
    const resp = await api.get(`/survey-projects/${props.projectId}/workflow`)
    const ws = resp.data?.workflow_state
    const raw = ws?.step_data?.servitudes?.servitudes
    const servitudes = hydrateServitudes(raw)
    if (servitudes.length === 0) return
    const standForParcel = new Map<string, string>()
    for (const p of parcels.value) {
      if (p?.id != null && p?.stand) standForParcel.set(String(p.id), String(p.stand))
    }
    servitudeStatementRows.value = buildPartyWallStatementRows(
      servitudes,
      (parcelId) => standForParcel.get(parcelId) ?? null,
    )
  } catch (e: any) {
    console.warn('[SurveyPlanMap] failed to load servitudes for the GP statement:', e?.message)
  }
}

/** Hydrate the per-subject annotation map from the saved survey-plan workflow step (on mount). */
async function loadSideAnnotations() {
  try {
    const resp = await api.get(`/survey-projects/${props.projectId}/workflow`)
    const ws = resp.data?.workflow_state
    sideAnnotationsBySubject.value = hydrateAnnotationsMap(ws?.step_data?.['survey-plan']?.sideAnnotations)
    // Connecting data rides in the same workflow step. Anything that is not a
    // list of connections is ignored rather than trusted: this is saved data
    // from an earlier version of the app as often as it is from this one.
    const saved = ws?.step_data?.['survey-plan']?.connections
    const conns: Record<string, Connection[]> = {}
    if (saved && typeof saved === 'object') {
      for (const [k, v] of Object.entries(saved)) {
        if (!Array.isArray(v)) continue
        conns[k] = (v as any[]).filter(c => c && typeof c.fromBeacon === 'string'
          && typeof c.toBeacon === 'string' && Number.isFinite(Number(c.distanceM)))
      }
    }
    connectionsBySubject.value = conns
    // Moved/rotated subject labels. Same trust rule as above: keep only entries
    // that are three finite numbers.
    diagramSgNumbers.value = hydrateDiagramSgNumbers(ws?.step_data?.['survey-plan']?.diagramSgNumbers)
    gpSheetNumbers.value = hydrateDiagramSgNumbers(ws?.step_data?.['survey-plan']?.gpSheetNumbers)
    gpSheetCodes.value = hydrateDiagramSgNumbers(ws?.step_data?.['survey-plan']?.gpSheetCodes)
    { const t = ws?.step_data?.['survey-plan']?.beaconAbutters; if (typeof t === 'string') beaconAbuttersText.value = t }
    { const c = ws?.step_data?.['survey-plan']?.alignmentCorners; if (Array.isArray(c)) alignmentCornersText.value = c.map(String).join(', ') }
    const savedLabels = ws?.step_data?.['survey-plan']?.subjectLabels
    const labels: Record<string, SubjectLabelState> = {}
    if (savedLabels && typeof savedLabels === 'object') {
      for (const [k, v] of Object.entries(savedLabels as Record<string, any>)) {
        if (v && [v.lng, v.lat, v.rotation].every(n => Number.isFinite(Number(n)))) {
          labels[k] = { lng: Number(v.lng), lat: Number(v.lat), rotation: Number(v.rotation) }
        }
      }
    }
    subjectLabelStates.value = labels
    updateSubjectLabelLayer(selectedDiagramParcelId.value)
    updateSubjectSidesLayer()
    updateSubjectVerticesLayer()
  } catch (e: any) {
    console.warn('[SurveyPlanMap] failed to load side annotations:', e?.message)
  }
}

function addPointsToMap() {
  if (!map.value || coordinatePoints.value.length === 0) return
  
  console.log('[SurveyPlanMap] 📍 Adding coordinate points to map...')
  console.log('[SurveyPlanMap] Total points:', coordinatePoints.value.length)
  console.log('[SurveyPlanMap] 📏 Sample Cape Lo point:', {
    name: coordinatePoints.value[0].name,
    y: coordinatePoints.value[0].y,
    x: coordinatePoints.value[0].x
  })
  
  // Transform Cape Lo coordinates to WGS84
  // Database columns are correctly named: y=Westing (~97k), x=Southing (~2247k)
  // Cape Lo format needs: y=Westing, x=Southing
  const capeLoPoints: CapeLoPoint[] = coordinatePoints.value.map(p => ({
    id: p.name,
    y: p.y,  // Database y (Westing ~97k) → Cape Lo y (Westing)
    x: p.x,  // Database x (Southing ~2247k) → Cape Lo x (Southing)
    description: p.description
  }))
  
  const wgs84Points = capeLoArrayToWGS84(capeLoPoints, config.value.centralMeridian)

  const outsideFigurePolygon = getOutsideFigurePolygonWgs84()
  const outsideFigureRing = outsideFigurePolygon?.coordinates?.[0] || null

  const allPoints = wgs84Points.map((wgsPoint, index) => ({
    wgsPoint,
    originalPoint: coordinatePoints.value[index]
  }))

  const pointsInOutsideFigure = outsideFigureRing
    ? allPoints.filter(p => isPointInRing([p.wgsPoint.lng, p.wgsPoint.lat], outsideFigureRing))
    : allPoints

  console.log('[SurveyPlanMap] Points in Outside Figure:', pointsInOutsideFigure.length)
  
  console.log('[SurveyPlanMap] ✅ Transformed points to WGS84')
  console.log('[SurveyPlanMap] 📍 Sample WGS84 point:', {
    id: wgs84Points[0].id,
    lng: wgs84Points[0].lng.toFixed(6),
    lat: wgs84Points[0].lat.toFixed(6)
  })
  console.log('[SurveyPlanMap] 📍 Expected: lng ~30.07°E, lat ~-20.32°S')
  
  // ⭐ PHASE 3 (SI 727): Use ALL validated labels (no overlap allowed)
  const beaconFeatures = validatedLabels.value.beacons.map(beacon => ({
    type: 'Feature',
    geometry: {
      type: 'Point',
      coordinates: beacon.coordinates
    },
    properties: {
      name: beacon.text,
      beaconName: beacon.beaconName,
      parcelId: beacon.parcelId,
      isInsideParcel: beacon.isInsideParcel
    }
  }))
  
  console.log('[SurveyPlanMap] 🏷️ COLLISION-FREE beacon labels:', beaconFeatures.length)
  
  // Add beacon labels layer (consolidated - no more inside/outside split)
  if (!map.value.getSource('beacon-labels')) {
    map.value.addSource('beacon-labels', {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: beaconFeatures
      }
    } as any)
    
    // ⭐ SI 727: Standard font sizes - paper size/scale adjusted to prevent overlap
    // CADASTRAL STANDARD: Intelligent label positioning for inside/outside parcels
    // - Inside labels (suffix only): prefer center/top-right to stay within parcel
    // - Outside labels (full name): use radial offset to avoid beacon circle
    map.value.addLayer({
      id: 'beacon-labels-layer',
      type: 'symbol',
      source: 'beacon-labels',
      layout: {
        'text-field': ['get', 'name'],
        'text-size': [
          'interpolate',
          ['linear'],
          ['zoom'],
          12, 5,
          14, 6,
          16, 7,
          18, 8,
          20, 9
        ],
        'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'],
        // SI 727: Position beacon suffix labels INSIDE parcels with same padding as edge labels
        // Use negative offset to pull labels inward from beacon point toward parcel center
        'text-variable-anchor': ['top-left', 'top-right', 'bottom-left', 'bottom-right', 'top', 'bottom', 'left', 'right'],
        'text-radial-offset': -0.5,  // NEGATIVE offset pulls label INSIDE parcel boundary
        'text-justify': 'center',
        'text-allow-overlap': false,  // SI 727: NO overlap allowed
        'text-ignore-placement': false,
        'text-optional': false,  // SI 727: Never hide beacon labels
        'text-padding': 2  // Reduced from 3 for better clearance detection
      },
      paint: {
        'text-color': '#1e293b',
        'text-halo-color': '#ffffff',
        'text-halo-width': [
          'interpolate',
          ['linear'],
          ['zoom'],
          12, 1.5,
          16, 2.0,
          20, 2.5
        ],
        'text-halo-blur': 0.5
      }
    } as any)
    
    console.log('[SurveyPlanMap] ✅ VALIDATED beacon labels:', beaconFeatures.length)
  } else {
    // Update existing source with validated labels
    const source = map.value.getSource('beacon-labels') as maplibregl.GeoJSONSource
    source.setData({
      type: 'FeatureCollection',
      features: beaconFeatures
    } as any)
  }
  
  // ⭐ PHASE 2: Beacon circle markers still use all coordinate points for visualization
  // (These are the actual beacon positions, not labels)
  const sharedBeaconNames = new Set(
    (intelligentPreview.value?.topology?.beacons || []).filter((b: any) => b.shared).map((b: any) => b.name)
  )

  const outsideFigureCapeLoRing = getOutsideFigureCapeLoRing()
  const boundaryToleranceMeters = 0.5

  const beaconCircleFeatures = pointsInOutsideFigure.map(p => {
    const description = p.originalPoint.description?.toLowerCase() || ''
    const isFound = description.includes('found') || description.includes('existing')
    const isShared = sharedBeaconNames.has(p.wgsPoint.id)
    const isBoundary = outsideFigureCapeLoRing
      ? isPointNearRing(
          { x: p.originalPoint.x, y: p.originalPoint.y },
          outsideFigureCapeLoRing,
          boundaryToleranceMeters
        )
      : false
    return {
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [p.wgsPoint.lng, p.wgsPoint.lat]
      },
      properties: {
        id: p.wgsPoint.id,
        isFound,
        isShared,
        isBoundary
      }
    }
  })

  if (!map.value.getSource('beacons')) {
    map.value.addSource('beacons', {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: beaconCircleFeatures
      }
    } as any)
  }

  // Progressive disclosure:
  // - zoom < 16: show shared beacons only
  // - zoom >= 16: show all beacons

  if (!map.value.getLayer('beacons-circle-shared')) {
    map.value.addLayer({
      id: 'beacons-circle-shared',
      type: 'circle',
      source: 'beacons',
      maxzoom: 16,
      filter: ['any', ['==', ['get', 'isShared'], true], ['==', ['get', 'isBoundary'], true]],
      paint: {
        'circle-color': '#ffffff',
        'circle-stroke-color': '#0f172a',
        'circle-stroke-width': [
          'interpolate',
          ['linear'],
          ['zoom'],
          12, 1.2,
          16, 1.8,
          20, 2.2
        ],
        'circle-radius': [
          'interpolate',
          ['linear'],
          ['zoom'],
          12, 4,
          16, 6,
          20, 8
        ]
      }
    } as any)
  }

  if (!map.value.getLayer('beacons-dot-found-shared')) {
    map.value.addLayer({
      id: 'beacons-dot-found-shared',
      type: 'circle',
      source: 'beacons',
      maxzoom: 16,
      filter: [
        'all',
        ['any', ['==', ['get', 'isShared'], true], ['==', ['get', 'isBoundary'], true]],
        ['==', ['get', 'isFound'], true]
      ],
      paint: {
        'circle-color': '#0f172a',
        'circle-radius': [
          'interpolate',
          ['linear'],
          ['zoom'],
          12, 1.4,
          16, 2.2,
          20, 3.0
        ]
      }
    } as any)
  }

  if (!map.value.getLayer('beacons-circle-all')) {
    map.value.addLayer({
      id: 'beacons-circle-all',
      type: 'circle',
      source: 'beacons',
      minzoom: 16,
      paint: {
        'circle-color': '#ffffff',
        'circle-stroke-color': '#0f172a',
        'circle-stroke-width': [
          'interpolate',
          ['linear'],
          ['zoom'],
          12, 1,
          16, 1.5,
          20, 2
        ],
        'circle-radius': [
          'interpolate',
          ['linear'],
          ['zoom'],
          12, 3,
          16, 5,
          20, 7
        ]
      }
    } as any)
  }

  if (!map.value.getLayer('beacons-dot-found-all')) {
    map.value.addLayer({
      id: 'beacons-dot-found-all',
      type: 'circle',
      source: 'beacons',
      minzoom: 16,
      filter: ['==', ['get', 'isFound'], true],
      paint: {
        'circle-color': '#0f172a',
        'circle-radius': [
          'interpolate',
          ['linear'],
          ['zoom'],
          12, 1.2,
          16, 2,
          20, 2.8
        ]
      }
    } as any)
  }

  console.log(`[SurveyPlanMap] ✅ Added ${beaconFeatures.length} beacons as scalable circle layers`)
}

// Cached Outside Figure parcel lookup (avoids repeated full-list logging)
let _outsideFigureCache: { parcelsLen: number; result: any | null } | null = null

function getOutsideFigureParcel(): any | null {
  // Return cached result if parcels haven't changed
  if (_outsideFigureCache && _outsideFigureCache.parcelsLen === parcels.value.length) {
    return _outsideFigureCache.result
  }
  
  const outsideFigureParcel = findOutsideFigureParcel(parcels.value)
  
  const result = outsideFigureParcel || null
  _outsideFigureCache = { parcelsLen: parcels.value.length, result }
  
  if (result) {
    console.log('[SurveyPlanMap] ✅ Outside Figure parcel:', result.stand || result.designation)
  } else {
    console.warn('[SurveyPlanMap] ⚠️ No Outside Figure parcel found among', parcels.value.length, 'parcels')
  }
  
  return result
}

function getOutsideFigurePolygonWgs84(): any | null {
  const outsideFigureParcel = getOutsideFigureParcel()
  if (!outsideFigureParcel) return null
  const transformed = transformParcelGeometry(outsideFigureParcel.geom)
  if (!transformed) {
    return null
  }
  return transformed.geometry
}

// Helper function: Point-in-polygon test using ray casting
// Proven implementation from backend pdfkitGeoPDF.js
// CRITICAL: Both point and polygon must use same coordinate order [y, x]
const isPointInPolygon = (point: [number, number], polygon: [number, number][]): boolean => {
  const [y, x] = point // Cape Lo: [Y, X]
  let inside = false
  
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [yi, xi] = polygon[i]
    const [yj, xj] = polygon[j]
    
    const intersect = ((xi > x) !== (xj > x)) &&
      (y < (yj - yi) * (x - xi) / (xj - xi) + yi)
    
    if (intersect) inside = !inside
  }
  
  return inside
}

// Helper function: Point-in-polygon test for WGS84 coordinates [lng, lat]
// Generic implementation that works with any coordinate system
const isPointInRing = (point: [number, number], ring: [number, number][]): boolean => {
  const [p0, p1] = point
  let inside = false
  
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [r0_i, r1_i] = ring[i]
    const [r0_j, r1_j] = ring[j]
    
    const intersect = ((r1_i > p1) !== (r1_j > p1)) &&
      (p0 < (r0_j - r0_i) * (p1 - r1_i) / (r1_j - r1_i) + r0_i)
    
    if (intersect) inside = !inside
  }
  
  return inside
}

function getOutsideFigureCapeLoRing(): Array<{ x: number; y: number; id?: string }> | null {
  return outsideFigureCapeLoRing(getOutsideFigureParcel())
}

function isPointNearRing(
  point: { x: number; y: number },
  ring: Array<{ x: number; y: number }>,
  toleranceMeters: number
): boolean {
  if (!ring || ring.length < 2) return false
  const tol2 = toleranceMeters * toleranceMeters
  for (let i = 0; i < ring.length - 1; i++) {
    const a = ring[i]
    const b = ring[i + 1]
    const d2 = pointToSegmentDistanceSquared(point, a, b)
    if (d2 <= tol2) return true
  }
  return false
}

function pointToSegmentDistanceSquared(
  p: { x: number; y: number },
  a: { x: number; y: number },
  b: { x: number; y: number }
): number {
  const vx = b.x - a.x
  const vy = b.y - a.y
  const wx = p.x - a.x
  const wy = p.y - a.y

  const c1 = wx * vx + wy * vy
  if (c1 <= 0) {
    const dx = p.x - a.x
    const dy = p.y - a.y
    return dx * dx + dy * dy
  }

  const c2 = vx * vx + vy * vy
  if (c2 <= c1) {
    const dx = p.x - b.x
    const dy = p.y - b.y
    return dx * dx + dy * dy
  }

  const t = c1 / c2
  const projX = a.x + t * vx
  const projY = a.y + t * vy
  const dx = p.x - projX
  const dy = p.y - projY
  return dx * dx + dy * dy
}

// Add topology layer (beacons with shared/unique visualization)
function addTopologyToMap() {
  if (!map.value || !intelligentPreview.value) return

  // Topology is already represented by the scalable beacon layers (shared vs unique styling)
  // Avoid adding DOM markers here because they bypass collision handling and add clutter.
  // Early return - no need to add additional topology markers
  
  // The following code is disabled but kept for reference:
  /*
  console.log('[SurveyPlanMap] 🔗 Adding topology layer...')
  console.log('[SurveyPlanMap] Total beacons:', intelligentPreview.value.topology.beacons.length)
  console.log('[SurveyPlanMap] Shared beacons:', intelligentPreview.value.metadata.sharedBeacons)
  
  const beacons = intelligentPreview.value.topology.beacons
  
  // Transform Cape Lo coordinates to WGS84
  const capeLoBeacons: CapeLoPoint[] = beacons.map(b => ({
    id: b.name,
    x: b.y,  // Swap: y → x (Southing)
    y: b.x,  // Swap: x → y (Westing)
    description: b.shared ? `Shared by: ${b.parcels.join(', ')}` : `Parcel: ${b.parcels[0]}`
  }))
  
  const wgs84Beacons = capeLoArrayToWGS84(capeLoBeacons, config.value.centralMeridian)
  
  beacons.forEach((beacon, index) => {
    const wgsPoint = wgs84Beacons[index]
    
    // Create custom marker element
    const el = document.createElement('div')
    el.className = 'beacon-marker'
    el.innerHTML = beacon.name
    
    // Color based on shared status
    const color = beacon.shared ? '#ef4444' : '#22c55e' // Red for shared, green for unique
    const borderWidth = beacon.shared ? '3px' : '2px'
    
    el.style.cssText = `
      background: ${color};
      border: ${borderWidth} solid white;
      border-radius: 50%;
      width: ${beacon.shared ? '32px' : '28px'};
      height: ${beacon.shared ? '32px' : '28px'};
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 10px;
      font-weight: bold;
      color: white;
      cursor: pointer;
      box-shadow: 0 2px 4px rgba(0,0,0,0.3);
    `
    
    const marker = new maplibregl.Marker({ element: el })
      .setLngLat([wgsPoint.lng, wgsPoint.lat])
      .setPopup(new maplibregl.Popup().setHTML(`
        <div style="min-width: 150px;">
          <strong style="font-size: 14px;">${beacon.name}</strong>
          <div style="margin-top: 8px;">
            <span style="display: inline-block; width: 10px; height: 10px; background: ${color}; border-radius: 50%; margin-right: 5px;"></span>
            <strong>${beacon.shared ? 'SHARED' : 'Unique'}</strong>
          </div>
          <div style="margin-top: 8px; font-size: 12px; color: #666;">
            <strong>Parcels:</strong><br>
            ${beacon.parcels.join('<br>')}
          </div>
          <div style="margin-top: 8px; font-size: 11px; color: #999;">
            Y: ${beacon.y.toFixed(3)}<br>
            X: ${beacon.x.toFixed(3)}
          </div>
        </div>
      `))
      .addTo(map.value!)
    
    // Store marker reference (we'll need this for toggling)
    topologyMarkers.value.push(marker)
  })
  
  console.log(`[SurveyPlanMap] ✅ Added ${beacons.length} beacon markers`)
  console.log(`[SurveyPlanMap] 🔴 Shared: ${beacons.filter(b => b.shared).length}`)
  console.log(`[SurveyPlanMap] 🟢 Unique: ${beacons.filter(b => !b.shared).length}`)
  */
}

// Add adaptive label layer (parcel labels with collision detection)
function addLabelsToMap() {
  if (!map.value || !intelligentPreview.value) return
  
  console.log('[SurveyPlanMap] 🏷️ Adding adaptive label layer...')
  console.log('[SurveyPlanMap] Total labels:', intelligentPreview.value.labels.length)
  console.log('[SurveyPlanMap] Label collisions:', intelligentPreview.value.metadata.labelCollisions)
  
  const labels = intelligentPreview.value.labels
  
  // Create GeoJSON source for labels
  // label.x = Southing, label.y = Westing — must transform to WGS84 before use in MapLibre
  const labelFeatures = labels
    .map(label => {
      try {
        const wgs84 = capeLoToWGS84(
          { id: `lbl-${label.parcel || label.text}`, x: label.x, y: label.y } as CapeLoPoint,
          config.value.centralMeridian
        )
        return {
          type: 'Feature',
          geometry: {
            type: 'Point',
            coordinates: [wgs84.lng, wgs84.lat]
          },
          properties: {
            stand: label.parcel || label.text,
            fontSize: label.fontSize,
            hasCollision: label.hasCollision,
            area: label.area
          }
        }
      } catch {
        return null
      }
    })
    .filter(Boolean)
  
  const labelSource = {
    type: 'geojson',
    data: {
      type: 'FeatureCollection',
      features: labelFeatures
    }
  }
  
  // Add source
  if (!map.value.getSource('parcel-labels')) {
    map.value.addSource('parcel-labels', labelSource as any)
  }
  
  // Add label layer with adaptive styling
  if (!map.value.getLayer('parcel-labels-layer')) {
    map.value.addLayer({
      id: 'parcel-labels-layer',
      type: 'symbol',
      source: 'parcel-labels',
      layout: {
        'text-field': ['get', 'stand'],
        'text-size': [
          'interpolate',
          ['linear'],
          ['get', 'fontSize'],
          2.0, 10,
          3.0, 14,
          4.0, 18
        ],
        'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'],
        'text-anchor': 'center',
        'text-allow-overlap': false,
        'text-ignore-placement': false
      },
      paint: {
        'text-color': [
          'case',
          ['get', 'hasCollision'],
          '#f59e0b', // Amber for collisions
          '#1e40af'  // Blue for normal
        ],
        'text-halo-color': '#ffffff',
        'text-halo-width': 2,
        'text-halo-blur': 1
      }
    } as any)
  }
  
  console.log(`[SurveyPlanMap] ✅ Added ${labels.length} adaptive labels`)
  console.log(`[SurveyPlanMap] 🔵 Normal: ${labels.filter(l => !l.hasCollision).length}`)
  console.log(`[SurveyPlanMap] 🟡 Collisions: ${labels.filter(l => l.hasCollision).length}`)
}

// ⭐ GEOCODED LAYOUT: Position sheet and data blocks at actual geographic coordinates
function addLayoutGuidesToMap() {
  if (!map.value || !intelligentPreview.value || !intelligentPreview.value.layout) return
  
  console.log('[SurveyPlanMap] 🗺️ Adding GEOCODED SI 727 layout...')
  
  const layout = intelligentPreview.value.layout
  // Priority order:
  //  1. intelligentPreview.scale.denominator — backend recommendation
  //  2. Manually selected scale
  //  3. Fallback 2000
  const scale =
    intelligentPreview.value.scale?.denominator
    ?? parseScale(config.value.scale)
    ?? 2000
  
  // Get outside figure for geographic positioning
  const outsideFigurePolygon = getOutsideFigurePolygonWgs84()
  if (!outsideFigurePolygon?.coordinates?.[0]) {
    console.warn('[SurveyPlanMap] ⚠️ No outside figure - falling back to viewport center')
    addLayoutGuidesToMapViewportCenter() // Fallback
    return
  }
  
  // Calculate outside figure bounding box
  const coords = outsideFigurePolygon.coordinates[0] as [number, number][]
  let minLng = Infinity, maxLng = -Infinity, minLat = Infinity, maxLat = -Infinity
  coords.forEach(([lng, lat]) => {
    minLng = Math.min(minLng, lng)
    maxLng = Math.max(maxLng, lng)
    minLat = Math.min(minLat, lat)
    maxLat = Math.max(maxLat, lat)
  })
  
  const ofCenterLng = (minLng + maxLng) / 2
  const ofCenterLat = (minLat + maxLat) / 2
  const ofWidthMeters = calculateDistanceMeters(minLng, minLat, maxLng, minLat)
  const ofHeightMeters = calculateDistanceMeters(minLng, minLat, minLng, maxLat)
  
  console.log('[SurveyPlanMap] 📍 Outside Figure bounds:', {
    center: [ofCenterLng.toFixed(6), ofCenterLat.toFixed(6)],
    width: `${ofWidthMeters.toFixed(1)}m`,
    height: `${ofHeightMeters.toFixed(1)}m`
  })
  
  // Convert mm to meters on the ground using the scale
  // At 1:2000, 1mm on paper = 2000mm on ground = 2 meters
  const mmToGroundMeters = (mm: number) => (mm / 1000) * scale
  
  // Sheet dimensions in meters on the ground (true ground scale)
  // Paper mm × print scale = actual ground meters for collision detection
  const sheetWidthM = mmToGroundMeters(layout.sheet.width)
  const sheetHeightM = mmToGroundMeters(layout.sheet.height)
  const marginLeftM = mmToGroundMeters(layout.margins.left)
  const marginRightM = mmToGroundMeters(layout.margins.right)
  const marginTopM = mmToGroundMeters(layout.margins.top)
  const marginBottomM = mmToGroundMeters(layout.margins.bottom)
  
  // Drawing area dimensions in meters
  const drawingWidthM = mmToGroundMeters(layout.drawingArea.width)
  const drawingHeightM = mmToGroundMeters(layout.drawingArea.height)
  const drawingOffsetXM = mmToGroundMeters(layout.drawingArea.x)
  const drawingOffsetYM = mmToGroundMeters(layout.drawingArea.y)
  
  // ⭐ Position sheet so outside figure is centered in the drawing area
  // The drawing area should contain the outside figure with some padding
  
  // Debug the input values
  console.log('[SurveyPlanMap] 🔍 DEBUG coordinate conversion:', {
    ofCenterLng,
    ofCenterLat,
    sheetWidthM,
    sheetHeightM,
    drawingWidthM,
    drawingHeightM,
    marginLeftM,
    marginBottomM,
    scale
  })
  
  // Convert meters to degrees
  // At equator: 1° ≈ 111.32km longitude, 110.54km latitude
  // At latitude φ: 1° longitude = 111.32km * cos(φ)
  const latRad = ofCenterLat * Math.PI / 180
  const metersPerDegreeLng = 111320 * Math.cos(latRad)
  const metersPerDegreeLat = 110540
  
  console.log('[SurveyPlanMap] 🔍 DEBUG meters per degree:', {
    metersPerDegreeLng,
    metersPerDegreeLat,
    latRad,
    cosLat: Math.cos(latRad)
  })
  
  // Calculate dimensions in degrees
  const sheetWidthDegrees = sheetWidthM / metersPerDegreeLng
  const sheetHeightDegrees = sheetHeightM / metersPerDegreeLat
  const drawingWidthDegrees = drawingWidthM / metersPerDegreeLng
  const drawingHeightDegrees = drawingHeightM / metersPerDegreeLat
  const marginLeftDegrees = marginLeftM / metersPerDegreeLng
  const marginBottomDegrees = marginBottomM / metersPerDegreeLat
  
  console.log('[SurveyPlanMap] 🔍 DEBUG dimensions in degrees:', {
    sheetWidthDegrees,
    sheetHeightDegrees,
    drawingWidthDegrees,
    drawingHeightDegrees,
    marginLeftDegrees,
    marginBottomDegrees
  })
  
  // Center the drawing area on the outside figure
  const sheetOriginLng = ofCenterLng - (drawingWidthDegrees / 2) - marginLeftDegrees
  const sheetOriginLat = ofCenterLat - (drawingHeightDegrees / 2) - marginBottomDegrees
  
  console.log('[SurveyPlanMap] 🔍 DEBUG sheet origin:', {
    sheetOriginLng,
    sheetOriginLat,
    expectedLng: ofCenterLng,
    offsetLng: (drawingWidthDegrees / 2) + marginLeftDegrees
  })
  
  // Calculate sheet corners in geographic coordinates
  const sheetCorners = [
    [sheetOriginLng, sheetOriginLat], // Bottom-left
    [sheetOriginLng + sheetWidthDegrees, sheetOriginLat], // Bottom-right
    [sheetOriginLng + sheetWidthDegrees, sheetOriginLat + sheetHeightDegrees], // Top-right
    [sheetOriginLng, sheetOriginLat + sheetHeightDegrees], // Top-left
    [sheetOriginLng, sheetOriginLat] // Close
  ]
  
  // Drawing area corners (inside margins)
  const drawingOriginLng = sheetOriginLng + marginLeftDegrees
  const drawingOriginLat = sheetOriginLat + marginBottomDegrees
  const drawingCorners = [
    [drawingOriginLng, drawingOriginLat],
    [drawingOriginLng + drawingWidthDegrees, drawingOriginLat],
    [drawingOriginLng + drawingWidthDegrees, drawingOriginLat + drawingHeightDegrees],
    [drawingOriginLng, drawingOriginLat + drawingHeightDegrees],
    [drawingOriginLng, drawingOriginLat]
  ]
  
  // Create geocoded features
  const layoutFeatures: any[] = []
  
  // 1. ⭐ Sheet boundary polygon (geocoded)
  layoutFeatures.push({
    type: 'Feature',
    geometry: {
      type: 'Polygon',
      coordinates: [sheetCorners]
    },
    properties: { 
      type: 'sheet-boundary', 
      label: `${layout.sheet.name} (${layout.sheet.width}×${layout.sheet.height}mm @ 1:${scale})`,
      sheetSize: `${layout.sheet.width}×${layout.sheet.height}mm`,
      scale: `1:${scale}`
    }
  })
  
  // 2. ⭐ Drawing area polygon (geocoded)
  layoutFeatures.push({
    type: 'Feature',
    geometry: {
      type: 'Polygon',
      coordinates: [drawingCorners]
    },
    properties: { 
      type: 'drawing-area', 
      label: 'Drawing Area'
    }
  })
  
  // 3. ⭐ Data blocks positioned at geographic coordinates
  // Title block: top-left corner of sheet
  const titleBlockX = marginLeftM
  const titleBlockY = sheetHeightM - marginTopM - 40 // 40mm title block height
  layoutFeatures.push(createGeocodedBlock(
    'title-block', 'Title Block',
    sheetOriginLng, sheetOriginLat, sheetWidthM, sheetHeightM,
    titleBlockX, titleBlockY, 180, 40, // 180mm × 40mm
    metersPerDegreeLng, metersPerDegreeLat
  ))
  
  // Schedule of Areas: bottom-left
  const scheduleX = marginLeftM
  const scheduleY = marginBottomM + 20
  layoutFeatures.push(createGeocodedBlock(
    'schedule-areas', 'Schedule of Areas',
    sheetOriginLng, sheetOriginLat, sheetWidthM, sheetHeightM,
    scheduleX, scheduleY, 100, 80,
    metersPerDegreeLng, metersPerDegreeLat
  ))
  
  // Outside Figure Data: left side, middle
  const ofdX = marginLeftM
  const ofdY = sheetHeightM / 2
  layoutFeatures.push(createGeocodedBlock(
    'outside-figure-data', 'Outside Figure Data',
    sheetOriginLng, sheetOriginLat, sheetWidthM, sheetHeightM,
    ofdX, ofdY, 120, 100,
    metersPerDegreeLng, metersPerDegreeLat
  ))
  
  // North Arrow: top-right of drawing area
  const northArrowX = marginLeftM + drawingWidthM - 30
  const northArrowY = sheetHeightM - marginTopM - 30
  layoutFeatures.push(createGeocodedBlock(
    'north-arrow', 'North Arrow',
    sheetOriginLng, sheetOriginLat, sheetWidthM, sheetHeightM,
    northArrowX, northArrowY, 25, 25,
    metersPerDegreeLng, metersPerDegreeLat
  ))
  
  // Scale Bar: bottom-center of drawing area
  const scaleBarX = marginLeftM + drawingWidthM / 2 - 40
  const scaleBarY = marginBottomM + 10
  layoutFeatures.push(createGeocodedBlock(
    'scale-bar', 'Scale Bar',
    sheetOriginLng, sheetOriginLat, sheetWidthM, sheetHeightM,
    scaleBarX, scaleBarY, 80, 15,
    metersPerDegreeLng, metersPerDegreeLat
  ))
  
  // Add sources and layers
  const sourceId = 'geocoded-layout'
  if (map.value.getSource(sourceId)) {
    (map.value.getSource(sourceId) as any).setData({
      type: 'FeatureCollection',
      features: layoutFeatures
    })
  } else {
    map.value.addSource(sourceId, {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: layoutFeatures
      }
    } as any)
  }
  
  // Sheet boundary layer (thick purple line)
  if (!map.value.getLayer('geocoded-sheet-boundary')) {
    map.value.addLayer({
      id: 'geocoded-sheet-boundary',
      type: 'line',
      source: sourceId,
      filter: ['==', ['get', 'type'], 'sheet-boundary'],
      paint: {
        'line-color': '#8b5cf6',
        'line-width': 3,
        'line-dasharray': [2, 2]
      },
      layout: {
        'visibility': 'visible'
      }
    } as any)
  }
  
  // Drawing area layer (light purple fill)
  if (!map.value.getLayer('geocoded-drawing-area')) {
    map.value.addLayer({
      id: 'geocoded-drawing-area',
      type: 'fill',
      source: sourceId,
      filter: ['==', ['get', 'type'], 'drawing-area'],
      paint: {
        'fill-color': '#8b5cf6',
        'fill-opacity': 0.1
      },
      layout: {
        'visibility': 'visible'
      }
    } as any)
  }
  
  // Data blocks layer (outlines with labels)
  if (!map.value.getLayer('geocoded-data-blocks')) {
    map.value.addLayer({
      id: 'geocoded-data-blocks',
      type: 'line',
      source: sourceId,
      filter: ['in', ['get', 'type'], ['literal', ['title-block', 'schedule-areas', 'outside-figure-data', 'north-arrow', 'scale-bar']]],
      paint: {
        'line-color': '#f59e0b',
        'line-width': 2,
        'line-dasharray': [3, 3]
      },
      layout: {
        'visibility': 'visible'
      }
    } as any)
  }
  
  // Data block labels
  if (!map.value.getLayer('geocoded-block-labels')) {
    map.value.addLayer({
      id: 'geocoded-block-labels',
      type: 'symbol',
      source: sourceId,
      filter: ['has', 'label'],
      layout: {
        'text-field': ['get', 'label'],
        'text-size': 12,
        'text-anchor': 'center',
        'text-offset': [0, 0],
        'text-max-width': 0, // ⭐ Prevent text wrapping
        'visibility': 'visible'
      },
      paint: {
        'text-color': '#f59e0b',
        'text-halo-color': '#ffffff',
        'text-halo-width': 2
      }
    } as any)
  }
  
  console.log('[SurveyPlanMap] ✅ GEOCODED layout added:')
  console.log(`  📄 Sheet: ${layout.sheet.name} (${layout.sheet.width}×${layout.sheet.height}mm)`)
  console.log(`  📐 Drawing area: ${layout.drawingArea.width}×${layout.drawingArea.height}mm`)
  console.log(`  📍 Scale: 1:${scale}`)
  console.log(`  🗺️  Sheet corners:`, sheetCorners.map(c => `[${c[0].toFixed(6)}, ${c[1].toFixed(6)}]`))
  
  // ⭐ FORCE visibility on all geocoded layers (override any toggle state)
  const geocodedLayerIds = [
    'geocoded-sheet-boundary',
    'geocoded-drawing-area', 
    'geocoded-data-blocks',
    'geocoded-block-labels'
  ]
  geocodedLayerIds.forEach(layerId => {
    if (map.value!.getLayer(layerId)) {
      map.value!.setLayoutProperty(layerId, 'visibility', 'visible')
      console.log(`[SurveyPlanMap] 👁️  Layer ${layerId} visibility: FORCED VISIBLE`)
    }
  })
  
  // ⭐ ALSO force all parcel layers to be visible (especially outside figure)
  parcels.value.forEach(parcel => {
    const fillLayerId = `parcel-${parcel.id}-fill`
    const outlineLayerId = `parcel-${parcel.id}-outline`
    
    if (map.value!.getLayer(fillLayerId)) {
      map.value!.setLayoutProperty(fillLayerId, 'visibility', 'visible')
    }
    if (map.value!.getLayer(outlineLayerId)) {
      map.value!.setLayoutProperty(outlineLayerId, 'visibility', 'visible')
      // Bring outside figure outline to front so it's visible above geocoded layers
      map.value!.moveLayer(outlineLayerId)
    }
  })
  console.log('[SurveyPlanMap] 👁️  All parcel layers forced VISIBLE and brought to front')
}

// Helper function to create a geocoded data block feature
function createGeocodedBlock(
  type: string,
  label: string,
  sheetOriginLng: number,
  sheetOriginLat: number,
  sheetWidthM: number,
  sheetHeightM: number,
  offsetXM: number,
  offsetYM: number,
  widthMM: number,
  heightMM: number,
  metersPerDegreeLng: number,
  metersPerDegreeLat: number
): any {
  const scale = intelligentPreview.value?.scale?.denominator || 2000
  const widthM = (widthMM / 1000) * scale
  const heightM = (heightMM / 1000) * scale
  
  // PDF coordinates: origin at bottom-left, Y increases upward
  // Geographic: origin at bottom-left, Lat increases upward
  const blockOriginLng = sheetOriginLng + (offsetXM / metersPerDegreeLng)
  const blockOriginLat = sheetOriginLat + (offsetYM / metersPerDegreeLat)
  
  const corners = [
    [blockOriginLng, blockOriginLat],
    [blockOriginLng + (widthM / metersPerDegreeLng), blockOriginLat],
    [blockOriginLng + (widthM / metersPerDegreeLng), blockOriginLat + (heightM / metersPerDegreeLat)],
    [blockOriginLng, blockOriginLat + (heightM / metersPerDegreeLat)],
    [blockOriginLng, blockOriginLat]
  ]
  
  return {
    type: 'Feature',
    geometry: {
      type: 'Polygon',
      coordinates: [corners]
    },
    properties: {
      type,
      label,
      widthMM,
      heightMM,
      offsetXM,
      offsetYM,
      widthM,
      heightM
    }
  }
}



// Fallback function - original viewport-centered layout
function addLayoutGuidesToMapViewportCenter() {
  if (!map.value || !intelligentPreview.value || !intelligentPreview.value.layout) return
  
  const layout = intelligentPreview.value.layout
  const mmToMeters = (mm: number) => mm / 1000 * (intelligentPreview.value?.scale?.denominator || 2000)
  
  const bounds = map.value.getBounds()
  const center = bounds.getCenter()
  
  const layoutFeatures: any[] = []
  
  // Sheet boundary
  const sheetWidth = mmToMeters(layout.sheet.width)
  const sheetHeight = mmToMeters(layout.sheet.height)
  
  layoutFeatures.push({
    type: 'Feature',
    geometry: {
      type: 'LineString',
      coordinates: [
        [center.lng - sheetWidth/2, center.lat - sheetHeight/2],
        [center.lng + sheetWidth/2, center.lat - sheetHeight/2],
        [center.lng + sheetWidth/2, center.lat + sheetHeight/2],
        [center.lng - sheetWidth/2, center.lat + sheetHeight/2],
        [center.lng - sheetWidth/2, center.lat - sheetHeight/2]
      ]
    },
    properties: { type: 'sheet-boundary', label: `${layout.sheet.name} (${layout.sheet.width}×${layout.sheet.height}mm)` }
  })
  
  // Drawing area
  const drawingOffsetX = mmToMeters(layout.drawingArea.x)
  const drawingOffsetY = mmToMeters(layout.drawingArea.y)
  const drawingWidth = mmToMeters(layout.drawingArea.width)
  const drawingHeight = mmToMeters(layout.drawingArea.height)
  
  layoutFeatures.push({
    type: 'Feature',
    geometry: {
      type: 'Polygon',
      coordinates: [[
        [center.lng - sheetWidth/2 + drawingOffsetX, center.lat + sheetHeight/2 - drawingOffsetY],
        [center.lng - sheetWidth/2 + drawingOffsetX + drawingWidth, center.lat + sheetHeight/2 - drawingOffsetY],
        [center.lng - sheetWidth/2 + drawingOffsetX + drawingWidth, center.lat + sheetHeight/2 - drawingOffsetY - drawingHeight],
        [center.lng - sheetWidth/2 + drawingOffsetX, center.lat + sheetHeight/2 - drawingOffsetY - drawingHeight],
        [center.lng - sheetWidth/2 + drawingOffsetX, center.lat + sheetHeight/2 - drawingOffsetY]
      ]]
    },
    properties: { type: 'drawing-area', label: 'Drawing Area' }
  })
  
  // Add sources and layers (original implementation)
  if (!map.value.getSource('layout-guides')) {
    map.value.addSource('layout-guides', {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: layoutFeatures
      }
    } as any)
  }
  
  if (!map.value.getLayer('layout-sheet-boundary')) {
    map.value.addLayer({
      id: 'layout-sheet-boundary',
      type: 'line',
      source: 'layout-guides',
      filter: ['==', ['get', 'type'], 'sheet-boundary'],
      paint: {
        'line-color': '#8b5cf6',
        'line-width': 3,
        'line-dasharray': [2, 2]
      },
      layout: {
        'visibility': 'visible'
      }
    } as any)
  }
  
  if (!map.value.getLayer('layout-drawing-area')) {
    map.value.addLayer({
      id: 'layout-drawing-area',
      type: 'fill',
      source: 'layout-guides',
      filter: ['==', ['get', 'type'], 'drawing-area'],
      paint: {
        'fill-color': '#8b5cf6',
        'fill-opacity': 0.1
      },
      layout: {
        'visibility': 'visible'
      }
    } as any)
  }
  
  console.log('[SurveyPlanMap] ✅ Viewport-centered layout guides added (fallback)')
}

// Helper: Calculate distance in meters between two WGS84 points
function calculateDistanceMeters(lng1: number, lat1: number, lng2: number, lat2: number): number {
  const R = 6371000 // Earth's radius in meters
  const dLat = (lat2 - lat1) * Math.PI / 180
  const dLng = (lng2 - lng1) * Math.PI / 180
  const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
            Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
            Math.sin(dLng/2) * Math.sin(dLng/2)
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a))
  return R * c
}

function transformParcelGeometry(geom: any) {
  // Parse geometry if it's a string (from database)
  let geometry = geom
  if (!geometry) {
    return null
  }

  if (typeof geometry === 'string') {
    try {
      geometry = JSON.parse(geometry)
    } catch (e) {
      console.error('[SurveyPlanMap] ❌ Failed to parse geometry:', e)
      return null
    }
  }

  // Accept GeoJSON Feature wrappers
  if (geometry?.type === 'Feature' && geometry?.geometry) {
    geometry = geometry.geometry
  }
  
  // ⭐ CHECK CRS: Skip transformation if already WGS84
  const crs = geometry?.crs
  const crsName = crs?.properties?.name || crs?.name || ''
  const isAlreadyWGS84 = crsName.includes('EPSG:4326') || crsName.includes('WGS84')
  
  if (isAlreadyWGS84) {
    console.log('[SurveyPlanMap] ✅ Geometry already WGS84, skipping transformation:', crsName)
    delete geometry.crs // Remove CRS for MapLibre
    return {
      type: 'Feature' as const,
      geometry: {
        type: geometry.type as const,
        coordinates: geometry.coordinates
      },
      properties: {}
    }
  }
  
  // Remove CRS from geometry (MapLibre doesn't support it)
  if (geometry && geometry.crs) {
    delete geometry.crs
  }
  
  // Transform Cape Lo coordinates to WGS84 for MapLibre
  if (geometry && geometry.type === 'Polygon' && Array.isArray(geometry.coordinates)) {
    const loZone = config.value.centralMeridian
    
    const transformedCoords = geometry.coordinates.map((ring: number[][]) => {
      // Batch transform entire ring at once (not one vertex at a time)
      const capeLoPoints: CapeLoPoint[] = ring.map((coord: number[], i: number) => ({
        id: `v${i}`,
        x: coord[0],  // Southing
        y: coord[1]   // Westing
      }))
      const wgs84Points = capeLoArrayToWGS84(capeLoPoints, loZone)
      return wgs84Points.map(p => [p.lng, p.lat])
    })
    
    return {
      type: 'Feature' as const,
      geometry: {
        type: 'Polygon' as const,
        coordinates: transformedCoords
      },
      properties: {}
    }
  }

  // Accept MultiPolygon by taking the first polygon as fallback
  if (geometry && geometry.type === 'MultiPolygon' && Array.isArray(geometry.coordinates?.[0])) {
    return transformParcelGeometry({
      type: 'Polygon',
      coordinates: geometry.coordinates[0]
    })
  }
  
  console.warn('[SurveyPlanMap] ⚠️ Unknown geometry format (skipping):', geometry)
  return null
}

function calculateCentroid(geom: any) {
  const coords = geom.coordinates ? geom.coordinates[0] : geom.geometry.coordinates[0]
  const sum = coords.reduce((acc: any, coord: any) => ({
    lng: acc.lng + coord[0],
    lat: acc.lat + coord[1]
  }), { lng: 0, lat: 0 })
  
  return {
    lng: sum.lng / coords.length,
    lat: sum.lat / coords.length
  }
}

function fitBounds() {
  if (!map.value) return
  
  console.log('[SurveyPlanMap] 🎯 Fitting bounds to data...')
  
  // Transform points to WGS84 for bounds calculation
  // CRITICAL: Database columns are SWAPPED from their names!
  // Database column 'y' actually contains Southing (~2247k)
  // Database columns are correctly named: y=Westing (~97k), x=Southing (~2247k)
  const capeLoPoints: CapeLoPoint[] = coordinatePoints.value.map(p => ({
    id: p.name,
    y: p.y,  // Database y (Westing ~97k) → Cape Lo y (Westing)
    x: p.x   // Database x (Southing ~2247k) → Cape Lo x (Southing)
  }))
  
  const wgs84Points = capeLoArrayToWGS84(capeLoPoints, config.value.centralMeridian)
  
  // Frame the points when there are any, and the parcels when there are not.
  //
  // Gating this on the points was why a project whose CSV had been re-imported
  // opened on an empty map: four parcels were loaded and drawn, but the fit
  // bailed at `coordinatePoints.length === 0` and the camera stayed on the
  // hardcoded Gweru default, miles from the geometry. The parcel layer is the
  // one that survives a failed import, so it is what to fall back to.
  const parcelFeatures = parcels.value
    .map(p => transformParcelGeometry(p.geom))
    .filter(Boolean)

  const target = mapFitTarget({ wgs84Points, wgs84Features: parcelFeatures })
  if (!target) {
    console.log('[SurveyPlanMap] ⚠️ Nothing to fit: no coordinate points and no parcel geometry')
    return
  }
  
  const { extent, source } = target
  
  console.log('[SurveyPlanMap] 📍 Bounds:', extent, `(${source})`)
  console.log(`[SurveyPlanMap] 📍 Using Lo zone: ${config.value.centralMeridian}`)
  
  const bounds = new maplibregl.LngLatBounds(
    [extent.minLng, extent.minLat],
    [extent.maxLng, extent.maxLat]
  )
  
  map.value.fitBounds(bounds, { 
    padding: 50,
    maxZoom: 17 // Don't zoom in too much
  })
  
  console.log('[SurveyPlanMap] ✅ Map fitted to bounds')
  console.log('[SurveyPlanMap] 📍 Final center:', map.value.getCenter())
  console.log('[SurveyPlanMap] 📍 Final zoom:', map.value.getZoom())
}

function updateScale() {
  // Reload intelligent preview with new scale
  loadIntelligentPreview()
}

function onSheetSizeChange() {
  // Reload intelligent preview with new sheet size
  loadIntelligentPreview()
}


function toggleParcelsVisibility() {
  if (!map.value) return
  
  console.log('[SurveyPlanMap] 🎨 Toggle parcels:', showParcels.value)
  
  // Toggle all parcel layers
  parcels.value.forEach(parcel => {
    const fillLayerId = `parcel-${parcel.id}-fill`
    const outlineLayerId = `parcel-${parcel.id}-outline`
    
    if (map.value!.getLayer(fillLayerId)) {
      map.value!.setLayoutProperty(
        fillLayerId,
        'visibility',
        showParcels.value ? 'visible' : 'none'
      )
    }
    
    if (map.value!.getLayer(outlineLayerId)) {
      map.value!.setLayoutProperty(
        outlineLayerId,
        'visibility',
        showParcels.value ? 'visible' : 'none'
      )
    }
  })
  
  // Toggle parcel centroid markers
  parcelMarkers.value.forEach(marker => {
    const element = marker.getElement()
    if (element) {
      element.style.display = showParcels.value ? 'block' : 'none'
    }
  })
}

function togglePointsVisibility() {
  if (!map.value) return
  
  console.log('[SurveyPlanMap] 📍 Toggle points:', showPoints.value)
  
  // Toggle all point markers
  pointMarkers.value.forEach(marker => {
    const element = marker.getElement()
    if (element) {
      element.style.display = showPoints.value ? 'block' : 'none'
    }
  })
}

function toggleTopologyVisibility() {
  if (!map.value) return
  
  console.log('[SurveyPlanMap] 🔗 Toggle topology:', showTopology.value)
  
  // Toggle all topology markers
  topologyMarkers.value.forEach(marker => {
    const element = marker.getElement()
    if (element) {
      element.style.display = showTopology.value ? 'block' : 'none'
    }
  })
}

function toggleLabelsVisibility() {
  if (!map.value) return
  
  console.log('[SurveyPlanMap] 🏷️ Toggle labels:', showAdaptiveLabels.value)
  
  // Toggle label layer visibility
  if (map.value.getLayer('parcel-labels-layer')) {
    map.value.setLayoutProperty(
      'parcel-labels-layer',
      'visibility',
      showAdaptiveLabels.value ? 'visible' : 'none'
    )
  }
}

function toggleLayoutGuidesVisibility() {
  if (!map.value) return
  
  console.log('[SurveyPlanMap] 📐 Toggle layout guides:', showLayoutGuides.value)
  
  // Toggle all layout guide layers (legacy + geocoded)
  const layoutLayers = [
    // Legacy layers
    'layout-sheet-boundary',
    'layout-margins',
    'layout-title-block',
    'layout-drawing-area',
    'layout-components',
    // ⭐ New geocoded layers
    'geocoded-sheet-boundary',
    'geocoded-drawing-area',
    'geocoded-data-blocks',
    'geocoded-block-labels'
  ]
  
  layoutLayers.forEach(layerId => {
    if (map.value!.getLayer(layerId)) {
      map.value!.setLayoutProperty(
        layerId,
        'visibility',
        showLayoutGuides.value ? 'visible' : 'none'
      )
    }
  })
}


// GeoJSON Export Functions for Vector GeoPDF
async function exportParcelsAsGeoJSON(): Promise<GeoJSON.FeatureCollection> {
  console.log('[SurveyPlanMap] 📦 Exporting parcels as GeoJSON...')
  
  const features: GeoJSON.Feature[] = []
  const outsideFigureParcelId = getOutsideFigureParcel()?.id
  
  // Include ALL parcels (including Outside Figure) - backend will suppress Outside Figure labels
  const parcelsToExport = parcels.value
  
  console.log(`[SurveyPlanMap] 📦 Total parcels: ${parcels.value.length}, Exporting: ${parcelsToExport.length} (including Outside Figure)`)
  
  for (const parcel of parcelsToExport) {
    // Use the original Cape Lo geometry from database
    if (parcel.geom && parcel.geom.coordinates && parcel.geom.coordinates.length > 0) {
      const originalOuterRing = parcel.geom.coordinates[0] // First ring (outer boundary)

      // A CSV re-import can leave the digitized geometry (and its metadata snapshots)
      // at pre-import positions while the areas & consistency sheets draw from the
      // live coordinate registry. Snap every outer-ring vertex to its registry beacon
      // (post-import coordinates) BEFORE building edges and geometry — otherwise the
      // diagram/plan figure disagrees with the Area & Consistency sheets. Vertices
      // with no registry beacon within tolerance keep their geometry position, and an
      // empty registry leaves the ring untouched. This is the same rematch the map and
      // the Consistency PDFs already perform (single source of truth).
      let coords = originalOuterRing
      const snap = await snapOuterRingToRegistry(parcel, coordinatePoints.value)
      if (snap) {
        coords = snap.ring
        console.log(`[SurveyPlanMap] 🔄 Registry ring for parcel ${parcel.stand} (post-import coordinates)`)
      }
      
      // USE PRE-CALCULATED EDGE DATA: Prefer area consistency data (single source of truth)
      let edges = []
      
      if (parcel.metadata?.residuals?.edges && Array.isArray(parcel.metadata.residuals.edges)
        && !snapshotEdgesStale(parcel.metadata.residuals.edges, coordinatePoints.value)) {
        // Use pre-calculated edges from area consistency data
        edges = parcel.metadata.residuals.edges.map(edge => ({
          distance: edge.distance,
          bearing: edge.bearingDeg || edge.bearing,
          from: edge.from,  // Preserve from coordinate {y, x}
          to: edge.to        // Preserve to coordinate {y, x}
        }))
        console.log(`[SurveyPlanMap] ✅ Using ${edges.length} pre-calculated edges for parcel ${parcel.stand}`)
      } else {
        // Fallback: Calculate edge data if no area consistency data available
        console.log(`[SurveyPlanMap] ⚠️ No area consistency data for parcel ${parcel.stand}, calculating edges`)
        for (let i = 0; i < coords.length - 1; i++) {
          const p1 = coords[i]
          const p2 = coords[i + 1]
          
          // Calculate distance (Pythagorean theorem)
          const dy = p2[0] - p1[0] // Y difference (Westing)
          const dx = p2[1] - p1[1] // X difference (Southing)
          const distance = Math.sqrt(dy * dy + dx * dx)
          
          // Calculate bearing (azimuth from north)
          // Cape Lo: Y=Westing (increases west), X=Southing (increases south)
          // For north-oriented bearing: atan2(-dx, -dy) converts to north-based azimuth
          let bearing = Math.atan2(-dy, -dx) * (180 / Math.PI)
          
          // Normalize to 0-360 range
          if (bearing < 0) bearing += 360
          
          edges.push({
            distance: distance,
            bearing: bearing,
            from: { y: p1[0], x: p1[1] },  // Store actual coordinates
            to: { y: p2[0], x: p2[1] }      // Store actual coordinates
          })
        }
      }
      
      // Mark Outside Figure parcel for label suppression in backend
      const isOutsideFigure = parcel.id === outsideFigureParcelId
      
      // Sub in the registry-snapped outer ring (preserving any inner rings).
      const geometryCoords = parcel.geom.coordinates.map((ring, ringIndex) =>
        ringIndex === 0 ? coords : ring
      )

      features.push({
        type: 'Feature',
        geometry: {
          type: 'Polygon',
          coordinates: geometryCoords // Cape Lo coordinates
        },
        properties: {
          stand: parcel.stand,
          area_m2: parcel.area_m2,
          area_ha: (parcel.area_m2 / 10000).toFixed(4),
          description: parcel.description || '',
          id: parcel.id,
          edges: edges, // Edge data for oriented boundary labels
          isOutsideFigure: isOutsideFigure // Flag for backend to suppress labels
        }
      })
    } else {
      console.warn(`[SurveyPlanMap] ⚠️ Parcel ${parcel.stand} has no geometry`)
    }
  }
  
  console.log(`[SurveyPlanMap] ✅ Exported ${features.length} parcel features`)
  
  return {
    type: 'FeatureCollection',
    features
  }
}

/**
 * Parcels for the Working Plan (PDF + DXF), re-sourced from the live registry.
 * A re-import can leave the stored geometry, its cape_lo_points names and its
 * area_m2 at pre-import positions; the working plan must draw the same
 * boundary, same beacon names and same areas as every other sheet. Each parcel
 * becomes a clone whose outer ring, named points and area are registry-derived,
 * with the stored versions kept as the fallback for anything unmatchable.
 */
async function workingPlanParcels(): Promise<SurveyParcel[]> {
  if (!Array.isArray(parcels.value)) return []
  if (coordinatePoints.value.length === 0) return parcels.value
  const out: SurveyParcel[] = []
  for (const p of parcels.value) {
    const snap = await snapOuterRingToRegistry(p, coordinatePoints.value)
    if (!snap) { out.push(p); continue }
    const geomCoords: any = Array.isArray(p?.geom?.coordinates)
      ? p.geom.coordinates.map((r: any) => (Array.isArray(r) ? r.map((c: any) => [...c]) : r))
      : [snap.ring]
    geomCoords[0] = snap.ring
    out.push({
      ...p,
      area_m2: computeRegistryAreaM2(snap.ring),
      geom: { ...(p.geom || {}), coordinates: geomCoords },
      metadata: { ...(p.metadata || {}), cape_lo_points: snap.points },
    })
  }
  return out
}

function exportBeaconsAsGeoJSON(): GeoJSON.FeatureCollection {
  console.log('[SurveyPlanMap] 📍 Exporting beacons as GeoJSON...')
  console.log('[SurveyPlanMap] 📊 Input data:', {
    totalPoints: coordinatePoints.value.length,
    parcels: parcels.value.length,
    hasOutsideFigure: !!outsideFigureData.value
  })
  
  // Export all coordinate points — backend filterBeaconsInBoundary handles spatial filtering.
  // The previous parcel-vertex string-match (toFixed(3)) silently dropped all beacons due to
  // floating-point precision mismatches between polygon storage and coordinate_points storage.
  const features: GeoJSON.Feature[] = []
  const seenNames = new Set<string>()
  const duplicates: string[] = []
  
  coordinatePoints.value.forEach(point => {
    // Skip points with null/undefined coordinates (geom not yet repaired in DB)
    if (point.y == null || point.x == null || !Number.isFinite(Number(point.y)) || !Number.isFinite(Number(point.x))) {
      return
    }

    // Check for duplicate beacon names
    if (seenNames.has(point.name)) {
      duplicates.push(point.name)
    }
    seenNames.add(point.name)
    
    // CRITICAL: Database stores as (y, x) but we need to verify the actual values
    // Cape Lo format is [Y=Westing, X=Southing]
    // If Y value is > 1,000,000, the database has them swapped
    const isSwapped = Number(point.y) > 1000000
    const actualY = isSwapped ? Number(point.x) : Number(point.y)
    const actualX = isSwapped ? Number(point.y) : Number(point.x)
    
    features.push({
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [actualY, actualX] // GeoJSON: [longitude, latitude] = [Y, X] in Cape Lo
      },
      properties: {
        name: point.name,
        type: point.type || 'beacon',
        description: point.description || '',
        // CSV status code (F/P/TRIG/RM/WS). The working plan reads this to
        // pick the beacon symbol instead of guessing from the description.
        status: point.status || '',
        y: actualY,
        x: actualX
      }
    })
  })
  
  // The points a stored cut creates, snapped to existing names or not, are positions with nothing in the
  // ground: flag them so the beacon description lists them as not beaconed, and carry any the project
  // does not hold yet (a cut stored before its points were kept as calculated points).
  for (const cp of cutPointsOfStoredCut()) {
    const have = features.find(f => f.properties?.name === cp.name)
    if (have) {
      have.properties!.notBeaconed = true
    } else {
      features.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [cp.y, cp.x] },
        properties: { name: cp.name, type: 'beacon', description: 'Not Beaconed', status: 'C', notBeaconed: true, y: cp.y, x: cp.x },
      })
    }
  }

  console.log(`[SurveyPlanMap] ✅ Exported ${features.length} land parcel beacon features`)
  console.log(`[SurveyPlanMap] 🎯 Matched ${seenNames.size} unique beacon names to parcel vertices`)
  if (duplicates.length > 0) {
    console.warn(`[SurveyPlanMap] ⚠️ DUPLICATE BEACONS DETECTED:`, duplicates)
  }
  
  return {
    type: 'FeatureCollection',
    features
  }
}

function exportEdgeAnnotationsAsGeoJSON(): GeoJSON.FeatureCollection {
  console.log('[SurveyPlanMap] 📏 Exporting SPLIT LABELING edge annotations...')
  
  const features: GeoJSON.Feature[] = []
  const outsideFigureParcelId = getOutsideFigureParcel()?.id
  
  // SPLIT LABELING: Track which labels have been placed for each edge
  // Map key: edge key, Value: { distance: boolean, bearing: boolean }
  const labeledEdges = new Map<string, { distance: boolean; bearing: boolean }>()
  
  // Helper: Create unique edge key (order-independent)
  const createEdgeKey = (p1: number[], p2: number[]): string => {
    const [y1, x1] = p1
    const [y2, x2] = p2
    const key1 = `${y1.toFixed(6)},${x1.toFixed(6)}`
    const key2 = `${y2.toFixed(6)},${x2.toFixed(6)}`
    return key1 < key2 ? `${key1}|${key2}` : `${key2}|${key1}`
  }
  
  // Helper: Calculate parcel centroid
  const calculateCentroid = (coords: number[][]): { y: number; x: number } => {
    let sumY = 0, sumX = 0
    const count = coords.length - 1 // Exclude closing point
    for (let i = 0; i < count; i++) {
      sumY += coords[i][0]
      sumX += coords[i][1]
    }
    return { y: sumY / count, x: sumX / count }
  }
  
  // Helper: Calculate perpendicular offset for inside placement
  const calculateInsideOffset = (start: number[], end: number[], centroid: { y: number; x: number }, offsetDist: number): { dy: number; dx: number } => {
    // Edge vector
    const edgeY = end[0] - start[0]
    const edgeX = end[1] - start[1]
    const edgeLen = Math.sqrt(edgeY * edgeY + edgeX * edgeX)
    
    // Perpendicular vector (rotate 90° left)
    const perpY = -edgeX / edgeLen
    const perpX = edgeY / edgeLen
    
    // Midpoint of edge
    const midY = (start[0] + end[0]) / 2
    const midX = (start[1] + end[1]) / 2
    
    // Vector from midpoint to centroid
    const toCentroidY = centroid.y - midY
    const toCentroidX = centroid.x - midX
    
    // Determine which side of edge the centroid is on
    const dotProduct = perpY * toCentroidY + perpX * toCentroidX
    const direction = dotProduct > 0 ? 1 : -1
    
    return {
      dy: perpY * direction * offsetDist,
      dx: perpX * direction * offsetDist
    }
  }
  
  parcels.value.forEach(parcel => {
    if (parcel.id === outsideFigureParcelId) return // Skip Outside Figure
    if (!parcel.geom || !parcel.geom.coordinates || !parcel.geom.coordinates[0]) return
    
    const coords = parcel.geom.coordinates[0]
    const centroid = calculateCentroid(coords)
    
    // Create line annotations for each edge
    for (let i = 0; i < coords.length - 1; i++) {
      const start = coords[i]
      const end = coords[i + 1]
      
      // SPLIT LABELING: Check if this edge has been labeled before
      const edgeKey = createEdgeKey(start, end)
      const edgeInfo = labeledEdges.get(edgeKey)
      const isCommonBoundary = edgeInfo !== undefined
      
      // Determine what to label based on split labeling logic
      let shouldLabelDistance = true
      let shouldLabelBearing = true
      
      if (isCommonBoundary) {
        // Common boundary detected - implement split labeling
        if (edgeInfo.distance && edgeInfo.bearing) {
          // Both already labeled - skip this edge entirely
          console.log(`[Split Label] ${parcel.stand} edge ${i + 1}: Both labels present, skipping`)
          continue
        } else if (edgeInfo.distance && !edgeInfo.bearing) {
          // Distance already labeled, only label bearing
          shouldLabelDistance = false
          shouldLabelBearing = true
          console.log(`[Split Label] ${parcel.stand} edge ${i + 1}: Bearing only (distance already placed)`)
        } else if (!edgeInfo.distance && edgeInfo.bearing) {
          // Bearing already labeled, only label distance (rare case)
          shouldLabelDistance = true
          shouldLabelBearing = false
          console.log(`[Split Label] ${parcel.stand} edge ${i + 1}: Distance only (bearing already placed)`)
        }
      } else {
        // First parcel to encounter this edge - label distance only
        shouldLabelDistance = true
        shouldLabelBearing = false
        console.log(`[Split Label] ${parcel.stand} edge ${i + 1}: First encounter - distance only`)
        
        // Track this edge
        labeledEdges.set(edgeKey, { distance: false, bearing: false })
      }
      
      // Calculate midpoint for label placement
      const midY = (start[0] + end[0]) / 2
      const midX = (start[1] + end[1]) / 2
      
      // Calculate bearing and distance using SI 727 standards
      // GeoJSON coords: [0] = Southing (Cape Lo X), [1] = Westing (Cape Lo Y)
      const dY = end[1] - start[1]  // Westing difference (Cape Lo Y)
      const dX = end[0] - start[0]  // Southing difference (Cape Lo X)
      const rawDistance = Math.sqrt(dY * dY + dX * dX)
      
      // Apply banker's rounding to distance (2 decimal places)
      const multiplier = 100
      const shifted = rawDistance * multiplier
      const floor = Math.floor(shifted)
      const decimal = shifted - floor
      let distance
      if (decimal === 0.5) {
        distance = (floor % 2 === 0 ? floor : floor + 1) / multiplier
      } else {
        distance = Math.round(shifted) / multiplier
      }
      
      // Bearing calculation (south-oriented)
      let bearingDeg = Math.atan2(dY, dX) * (180 / Math.PI)
      if (bearingDeg < 0) bearingDeg += 360
      
      // Format bearing with SI 727 rounding rules
      const degrees = Math.floor(bearingDeg)
      const minutesDecimal = (bearingDeg - degrees) * 60
      const minutes = Math.floor(minutesDecimal)
      const secondsDecimal = (minutesDecimal - minutes) * 60
      
      let seconds
      if (distance < 6000) {
        seconds = Math.round(secondsDecimal / 10) * 10
      } else {
        seconds = Math.round(secondsDecimal)
      }
      
      // Handle carry-over
      let finalDegrees = degrees
      let finalMinutes = minutes
      let finalSeconds = seconds
      
      if (finalSeconds >= 60) {
        finalSeconds = 0
        finalMinutes++
      }
      if (finalMinutes >= 60) {
        finalMinutes = 0
        finalDegrees++
      }
      if (finalDegrees >= 360) {
        finalDegrees = finalDegrees % 360
      }
      
      const bearingDMS = `${finalDegrees}°${finalMinutes.toString().padStart(2, '0')}'${finalSeconds.toString().padStart(2, '0')}"`
      
      // Calculate offset for direction label (inside parcel)
      // Offset distance in map units (adjust based on scale)
      const insideOffset = calculateInsideOffset(start, end, centroid, 2.5)
      
      // SPLIT LABELING: Only include the labels that should be rendered
      const annotationProperties: any = {
        parcel: parcel.stand,
        edge: i + 1,
        midY: midY,
        midX: midX,
        directionOffsetY: insideOffset.dy,
        directionOffsetX: insideOffset.dx,
        type: 'edge_annotation'
      }
      
      // Add distance if it should be labeled
      if (shouldLabelDistance) {
        annotationProperties.distance = distance
      }
      
      // Add bearing if it should be labeled
      if (shouldLabelBearing) {
        annotationProperties.bearing = bearingDMS
        annotationProperties.bearingDeg = bearingDeg
      }
      
      features.push({
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: [start, end]
        },
        properties: annotationProperties
      })
      
      // Update tracking: mark which labels were placed
      const currentEdgeInfo = labeledEdges.get(edgeKey)
      if (currentEdgeInfo) {
        if (shouldLabelDistance) currentEdgeInfo.distance = true
        if (shouldLabelBearing) currentEdgeInfo.bearing = true
      } else {
        labeledEdges.set(edgeKey, {
          distance: shouldLabelDistance,
          bearing: shouldLabelBearing
        })
      }
    }
  })
  
  console.log(`[SurveyPlanMap] ✅ Exported ${features.length} SPLIT LABELED edge annotations`)
  console.log(`[SurveyPlanMap] 📊 Split labeling summary: ${labeledEdges.size} unique edges processed`)
  
  return {
    type: 'FeatureCollection',
    features
  }
}

// Generate beacon labels for PDF export
function generateBeaconLabelsForPDF() {
  console.log('[SurveyPlanMap] 🏷️ Generating beacon labels for PDF export...')
  console.log('[SurveyPlanMap] 📊 Data check:', {
    parcels: parcels.value.length,
    coordinatePoints: coordinatePoints.value.length
  })
  
  // CRITICAL: Validate data exists
  if (!coordinatePoints.value || coordinatePoints.value.length === 0) {
    console.error('[SurveyPlanMap] ❌ No coordinate points available for beacon label generation!')
    return []
  }
  
  if (!parcels.value || parcels.value.length === 0) {
    console.error('[SurveyPlanMap] ❌ No parcels available for beacon label generation!')
    return []
  }
  
  // Get Outside Figure parcel ID
  const outsideFigureParcel = parcels.value.find(p => 
    p.stand?.toLowerCase().includes('outside figure')
  )
  const outsideFigureId = outsideFigureParcel?.id
  
  // Helper: Find beacon name by coordinates
  const findBeaconName = (y: number, x: number): string | null => {
    const tolerance = 1.0 // meters
    const [targetY, targetX] = normalizeCapeLoYX(y, x)
    
    for (const cp of coordinatePoints.value) {
      const [cpY, cpX] = normalizeCapeLoYX(cp.y, cp.x)
      const dist = Math.sqrt(Math.pow(cpY - targetY, 2) + Math.pow(cpX - targetX, 2))
      if (dist < tolerance) {
        return cp.name
      }
    }
    return null
  }
  
  // Build beacon map from parcels
  const beaconMap = new Map<string, {
    name: string
    coordinates: [number, number]
    parcels: Set<number>
  }>()
  
  parcels.value.forEach(parcel => {
    if (parcel.id === outsideFigureId) return // Skip Outside Figure
    if (!parcel.geom) return
    
    const coords = parcel.geom.coordinates[0]
    if (!coords || coords.length < 3) return
    
    // Process each vertex
    coords.slice(0, -1).forEach(coord => {
      const [y, x] = normalizeCapeLoYX(coord[0], coord[1])
      
      // Find beacon name
      const beaconName = findBeaconName(y, x)
      if (!beaconName) return
      
      // Transform to WGS84 (single point - use direct call to avoid log spam)
      const wgs84 = capeLoToWGS84({ id: beaconName, y, x } as CapeLoPoint, config.value.centralMeridian)
      const lng = wgs84.lng
      const lat = wgs84.lat
      
      // Track which parcels this beacon belongs to
      if (!beaconMap.has(beaconName)) {
        beaconMap.set(beaconName, {
          name: beaconName,
          coordinates: [lng, lat],
          parcels: new Set()
        })
      }
      beaconMap.get(beaconName)!.parcels.add(parcel.id)
    })
  })
  
  console.log(`[SurveyPlanMap] 🔍 Processing ${beaconMap.size} beacons with refined labeling logic...`)
  
  const beaconLabels: Array<{
    text: string
    coordinates: [number, number]
    parcelId: number | null
    type: 'beacon'
    beaconName: string
    isInsideParcel: boolean
    displayInParcel: number | null
    labelType: 'suffix' | 'full' | 'suppressed'
  }> = []
  
  beaconMap.forEach(beacon => {
    // Extract numeric prefix via the shared rule (Part 4 site #2)
    const beaconParts = splitBeaconName(beacon.name)
    
    // Control/reference beacons - always show full name
    if (!beaconParts) {
      beaconLabels.push({
        text: beacon.name,
        coordinates: beacon.coordinates,
        parcelId: null,
        type: 'beacon',
        beaconName: beacon.name,
        isInsideParcel: false,
        displayInParcel: null,
        labelType: 'full'
      })
      return
    }
    
    const beaconPrefix = beaconParts.prefix
    const beaconSuffix = labelParts(beacon.name).suffix
    
    // Find parcel(s) that match the beacon prefix
    const matchingParcelIds = Array.from(beacon.parcels).filter(parcelId => {
      const parcel = parcels.value.find(p => p.id === parcelId)
      return parcel?.stand?.toString() === beaconPrefix
    })
    
    if (matchingParcelIds.length > 0) {
      // Prefix matches - show suffix inside matching parcel
      const displayParcelId = matchingParcelIds[0]
      beaconLabels.push({
        text: beaconSuffix,
        coordinates: beacon.coordinates,
        parcelId: displayParcelId,
        type: 'beacon',
        beaconName: beacon.name,
        isInsideParcel: true,
        displayInParcel: displayParcelId,
        labelType: 'suffix'
      })
    } else {
      // Non-matching - show full name outside parcel
      beaconLabels.push({
        text: beacon.name,
        coordinates: beacon.coordinates,
        parcelId: null,
        type: 'beacon',
        beaconName: beacon.name,
        isInsideParcel: false,
        displayInParcel: null,
        labelType: 'full'
      })
    }
  })
  
  console.log(`[SurveyPlanMap] ✅ Generated ${beaconLabels.length} beacon labels for PDF`)
  return beaconLabels
}

// ---- Plan-type-driven generation orchestrator (Task 7) ----

/** The sheets a stored cut divides the outside figure into (undefined: one sheet).
*  Shared by plan generation and the annotation-subject picker so both see the same parts. */
function deriveStoredSheets(): SheetPayload[] | undefined {
  const isOutsideFigurePlan = config.value.planType === 'general-undeveloped' || config.value.planType === 'general-developed'
  if (!isOutsideFigurePlan) return undefined
  return deriveStoredSheetsFor({
    outsideFigureParcel: getOutsideFigureParcel(),
    outsideFigureRing: getOutsideFigureCapeLoRing(),
    parcels: parcels.value,
    // The servitude rows this plan already states, so each sheet can state the ones
    // for the stands ON it. Omitting these blanked the servitude statement per sheet.
    servitudeRows: servitudeStatementRows.value,
    // The plan's existing point names, so a generated cut point (C1, C2, ...) cannot
    // collide with a beacon that already holds that name.
    takenNames: coordinatePoints.value.map((p: { name?: string }) => p?.name).filter(Boolean) as string[],
    // A cut point that landed on an existing point is that point and takes its name.
    coordinatePoints: coordinatePoints.value,
  })
}

/**
 * The sheets of a multi-sheet General Plan for the WORKING PLAN: the same derivation the plans use, whatever the
 * plan type being made (deriveStoredSheets above answers only for a general plan). Undefined for one sheet.
 */
function workingPlanSheets(): SheetPayload[] | undefined {
  return deriveStoredSheetsFor({
    outsideFigureParcel: getOutsideFigureParcel(),
    outsideFigureRing: getOutsideFigureCapeLoRing(),
    parcels: parcels.value,
    servitudeRows: servitudeStatementRows.value,
    takenNames: coordinatePoints.value.map((p: { name?: string }) => p?.name).filter(Boolean) as string[],
    coordinatePoints: coordinatePoints.value,
  })
}

async function gatherPlanContext(): Promise<PlanPayloadContext> {
  const parcelsGeoJSON = await exportParcelsAsGeoJSON()
  const beaconsGeoJSON = exportBeaconsAsGeoJSON()

  let minY = Infinity, maxY = -Infinity, minX = Infinity, maxX = -Infinity
  parcelsGeoJSON.features.forEach((feature: any) => {
    if (feature.geometry.type === 'Polygon') {
      feature.geometry.coordinates[0].forEach((coord: number[]) => {
        minY = Math.min(minY, coord[0]); maxY = Math.max(maxY, coord[0])
        minX = Math.min(minX, coord[1]); maxX = Math.max(maxX, coord[1])
      })
    }
  })
  beaconsGeoJSON.features.forEach((feature: any) => {
    if (feature.geometry.type === 'Point') {
      minY = Math.min(minY, feature.geometry.coordinates[0]); maxY = Math.max(maxY, feature.geometry.coordinates[0])
      minX = Math.min(minX, feature.geometry.coordinates[1]); maxX = Math.max(maxX, feature.geometry.coordinates[1])
    }
  })
  const extent = { minY, maxY, minX, maxX }

  const metadata = {
    title: `${getPlanTypeMeta(config.value.planType).label} - ${props.projectInfo.designation || 'Survey Plan'}`,
    planType: config.value.planType,
    surveyor: config.value.surveyorName,
    date: config.value.surveyDate,
    surveyedIn: surveyedInText() || undefined,
    designation: props.projectInfo.designation,
    surveyOf:
      composeSurveySource(props.projectInfo.township, props.projectInfo.parentProperty)
      || props.projectInfo.surveyOf
      || '',
    district: props.projectInfo.district,
    township: props.projectInfo.township,
    firm: config.value.firm,
    licenseNumber: config.value.licenseNumber,
    parentProperty: props.projectInfo.parentProperty || '',
    wholePortion: props.projectInfo.wholePortion || 'the whole',
    priorDiagrams: props.projectInfo.priorDiagrams || [],
    ...diagramReferenceMetadata(props.projectInfo as any),
    // What the SG's office gave after examination, as entered on this screen (these win over
    // the project-setup copies, which are the same fields saved a moment ago).
    ...officeNumbersMetadata(officeNumbers.value, diagramSgNumbers.value, selectedDiagramParcelId.value),
    gpSheetNumbers: gpSheetNumbers.value,
    sideAnnotations: currentSideAnnotations.value,
    // Land meeting a figure at a corner only, as named at the beacon with a compass point in the working plan's
    // "properties at a beacon" notes ("97Z: NE State Land"): the diagram sets the name in that angle.
    cornerNeighbours: cornerNeighboursFromNotes(),
    // Connecting data for the subject on THIS sheet only: a connection belongs
    // to one figure's beacon, and a sister diagram has its own.
    connections: currentConnections.value,
    // General plans render road/servitude/contiguous annotations for EVERY tagged
    // subject (the Outside Figure perimeter and/or individual stands), so send the
    // whole per-subject set, each entry carrying its own Cape Lo ring (no backend
    // id-matching needed). Empty for the diagram, which renders its single subject
    // from `sideAnnotations` via its own renderer.
    adjoiningSubjects: isDiagramMode.value ? [] : buildAdjoiningSubjects(),
    // General plans only: the party-wall servitude statement table, built from the
    // Servitudes-view records (loaded fresh in generatePlanDocuments). Diagrams /
    // working plans omit it entirely.
    ...(isGeneralPlanMode.value && servitudeStatementRows.value.length > 0
      ? { servitudeStatement: { rows: servitudeStatementRows.value } }
      : {}),
  }

  let beaconLabels = generateBeaconLabelsForPDF()
  if (beaconLabels.length === 0 && validatedLabels.value.beacons.length > 0) {
    beaconLabels = validatedLabels.value.beacons.map((label: any) => ({
      text: label.text, coordinates: label.coordinates, parcelId: label.parcelId,
      type: 'beacon' as const, beaconName: label.beaconName, isInsideParcel: label.isInsideParcel,
      displayInParcel: label.displayInParcel ?? null,
      labelType: label.labelType ?? (label.isInsideParcel ? 'suffix' : 'full'),
    }))
  }

  const epsgCode = `EPSG:${22260 + parseInt(config.value.centralMeridian || '31')}`
  // Diagram: use the surveyor's explicit scale if chosen, otherwise leave it
  // undefined so the diagram renderer auto-picks an SI 727 scale responsive to
  // the subject parcel (not the whole-site intelligentPreview scale).
  // The surveyor's explicit choice goes straight to the backend; 'auto' sends
  // undefined and the shared resolver (app-shared/planSheeting.js) decides,
  // reporting back through X-Used-Scale / X-Used-Sheet-Size. Deliberately NOT
  // routed through intelligentPreview any more: that made a failed preview call
  // lose the manual selection as well as the automatic one, and its recommended
  // scale came from a drawing-area model that collapses as stand count rises.
  const { scale: resolvedScale, sheetSize: resolvedSheetSize } =
    resolveScaleAndSheet(config.value.planType, config.value)
  const _sheet = intelligentPreview.value?.layout?.sheet
  const orientation: 'landscape' | 'portrait' =
    _sheet ? (_sheet.width > _sheet.height ? 'landscape' : 'portrait') : 'landscape'

  const sheets = deriveStoredSheets()

  return {
    planType: config.value.planType as any,
    subjectParcelId: selectedDiagramParcelId.value,
    parcels: parcelsGeoJSON,
    beacons: beaconsGeoJSON,
    beaconLabels,
    projection: epsgCode,
    projectId: props.projectId,
    metadata,
    extent,
    scale: resolvedScale,
    sheetSize: resolvedSheetSize,
    orientation,
    outsideFigureData: outsideFigureData.value,
    beaconGroups: props.projectInfo.beaconGroups || [],
    annotations: { type: 'FeatureCollection', features: [] },
    renderEngine: 'pdfkit',
    sheets,
  }
}

/** Copies text to the clipboard and says so; says what to do instead when the browser will not allow it. */
function openPdfPreview(blob: Blob) {
  const url = URL.createObjectURL(blob)
  const tab = window.open(url, '_blank', 'noopener')
  if (!tab) notifyWarning('Allow pop-ups for this site to preview the PDF, or open the saved file from the project folder.', { title: 'Preview blocked' })
  // The tab has loaded it long before this; release the memory afterwards.
  setTimeout(() => URL.revokeObjectURL(url), 5 * 60 * 1000)
}

async function copyText(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text)
    notifySuccess(`${what} copied.`, { details: [text] })
  } catch {
    notifyWarning('Your browser did not allow copying. Select the text below and copy it yourself.', { details: [text] })
  }
}

/**
 * The plans the Complete Survey Record carries: a Diagram of every stand of the subdivision (when the record
 * encloses diagrams) and the Working Plan, each generated afresh from the project as it stands -- never a file
 * saved earlier, which is how stale figures reached the Surveyor-General. The diagrams are made exactly as the
 * Diagram button makes them: the view is put into diagram mode on each stand in turn (its side tags,
 * connections and S.G. number follow the selection), and its plan settings are put back afterwards.
 * Diagrams and the working plan are drawn at the scale the renderers choose, not the dropdown's, which
 * belongs to whichever plan type the surveyor last set it for.
 */
/** The stands the record draws a Diagram of (none when it encloses no diagrams). */
function recordDiagramSubjects(): any[] {
  const composition = recordComposition.value
  if (composition && !composition.includesDiagrams) return []
  const list = Array.isArray(parcels.value) ? parcels.value : []
  const outsideId = getOutsideFigureParcel()?.id
  // A road digitised as a parcel is road reserve, not a stand: it has no diagram of its own (Masunungure).
  return list.filter((p: any) => p?.id !== outsideId && !isRemainderParcel(p) && !isRoadParcel(p))
}

async function recordPlans(signal: AbortSignal): Promise<{ plans: { label: string; blob: Blob }[]; warnings: string[] }> {
  const plans: { label: string; blob: Blob }[] = []
  const warnings: string[] = []
  const composition = recordComposition.value
  const wantDiagrams = !composition || composition.includesDiagrams
  const subjects = recordDiagramSubjects()

  const saved = {
    planType: config.value.planType, scale: config.value.scale, sheetSize: config.value.sheetSize,
    subject: selectedDiagramParcelId.value,
  }
  try {
    if (wantDiagrams && subjects.length) {
      await loadSideAnnotations()
      for (const p of subjects) {
        if (signal.aborted) throw new DOMException('cancelled', 'AbortError')
        const stand = String(p.stand ?? p.designation ?? p.id)
        exportStatus.value = `Drawing the diagram of stand ${stand}…`
        config.value.planType = 'diagram'
        config.value.scale = 'auto'
        config.value.sheetSize = 'A4'
        selectedDiagramParcelId.value = p.id
        await nextTick()
        const payload = buildPlanPayload(await gatherPlanContext())
        let result = await generateVectorGeoPDF(payload, { signal })
        if (result.suggestedScale) result = await generateVectorGeoPDF({ ...payload, scale: result.suggestedScale }, { signal })
        plans.push({ label: `Diagram of stand ${stand}`, blob: result.blob })
        for (const w of result.warnings ?? []) warnings.push(`${withStandWord(stand)}: ${w}`)
      }
    }

    exportStatus.value = 'Drawing the Working Plan…'
    config.value.planType = 'working-plan'
    config.value.scale = 'auto'
    await nextTick()
    const built = await buildWorkingPlanSpecNow({ ...config.value, scale: 'auto' })
    if (built.spec.parcels.length === 0) {
      warnings.push(`Working Plan not included: ${workingPlanEmptyReason(built)}`)
    } else {
      const wp = await generateWorkingPlanPDF(built.spec)
      plans.push({ label: 'Working Plan', blob: wp.blob })
      if (wp.escalation) warnings.push(wp.escalation)
    }
  } finally {
    config.value.planType = saved.planType
    await nextTick()
    config.value.scale = saved.scale
    config.value.sheetSize = saved.sheetSize
    selectedDiagramParcelId.value = saved.subject
  }
  return { plans, warnings }
}

/** The file name a diagram of this parcel is saved under, before its scale tag and extension. */
function diagramBaseName(p: any): string {
  return composePlanBaseName('diagram', resolveSubjectDesignation(p?.designation, p?.stand, props.projectInfo.designation), props.projectId)
}

/**
 * Redraw every saved diagram that is older than the survey's coordinates (a re-import moved beacons after it
 * was drawn), so output/diagrams never holds a diagram that disagrees with the Co-ordinate List. Runs when the
 * screen opens. Each diagram is drawn as the Diagram button draws it, at the scale the old one was drawn at
 * (the renderer may still move it if the figure no longer fits), in each format that was saved (PDF, DXF,
 * GeoPackage). The new file replaces the old; when its name differs (a new scale), the old one is moved to
 * output/diagrams/superseded rather than left beside it. A diagram that fails stays out of date and is tried
 * again next time.
 */
/** `landChangedAt`: when the land was renamed (landRename.ts); a diagram older than that names it as before. False when cancelled. */
async function redrawOutdatedDiagrams(landChangedAt: number | null = null): Promise<boolean | void> {
  if (isExporting.value || !props.projectId) return
  const location = validateOutputLocation((props.projectInfo as any).workingDirectory)
  if (!location.ok) return
  const workingDirectory = location.workingDirectory
  // A road digitised as a parcel has no diagram, so none is redrawn for it (an old one is left where it is).
  const list = (Array.isArray(parcels.value) ? parcels.value : []).filter((p: any) => !isRoadParcel(p))
  if (!list.length) return

  let outdated
  try {
    const workflow = (await api.get(`/survey-projects/${props.projectId}/workflow`)).data?.workflow_state
    const changedAt = Math.max(coordinatesChangedAt(workflow?.step_data, list) ?? 0, landChangedAt ?? 0)
    if (!changedAt) return
    const { files } = await getOutputManifest(workingDirectory)
    outdated = outdatedDiagrams({ files, subjects: list.map((p: any) => ({ id: p.id, baseName: diagramBaseName(p) })), changedAt })
  } catch (e: any) {
    console.warn('[DiagramRedraw] could not check the saved diagrams:', e?.message)
    return
  }
  if (!outdated.length) return

  isExporting.value = true
  const abort = new AbortController()
  generationAbort.value = abort
  startElapsed()
  const saved = {
    planType: config.value.planType, scale: config.value.scale, sheetSize: config.value.sheetSize,
    subject: selectedDiagramParcelId.value,
  }
  // A diagram is A4 or A3; the file name does not say which, so keep A3 only when it is the diagram paper chosen.
  const paper = saved.planType === 'diagram' && saved.sheetSize === 'A3' ? 'A3' : 'A4'
  const redrawn: string[] = []
  const moved: string[] = []
  const failed: string[] = []
  const warnings: string[] = []
  try {
    await loadSideAnnotations()
    for (const o of outdated) {
      if (abort.signal.aborted) break
      const p = list.find((x: any) => String(x.id) === String(o.parcelId))
      const stand = String(p?.stand ?? p?.designation ?? o.parcelId)
      try {
        exportStatus.value = `Redrawing the diagram of stand ${stand} (out of date)…`
        config.value.planType = 'diagram'
        await nextTick()
        config.value.scale = o.scale ?? 'auto'
        config.value.sheetSize = paper
        selectedDiagramParcelId.value = p.id
        await nextTick()
        const payload = buildPlanPayload(await gatherPlanContext())
        const formats = new Set<DiagramFormat>(o.files.map((f) => f.format))
        let usedScale: string | undefined
        let usedSheetSize: string | undefined
        const blobs: Partial<Record<DiagramFormat, Blob>> = {}
        if (formats.has('pdf')) {
          let result = await generateVectorGeoPDF(payload, { signal: abort.signal })
          if (result.suggestedScale) result = await generateVectorGeoPDF({ ...payload, scale: result.suggestedScale }, { signal: abort.signal })
          blobs.pdf = result.blob
          usedScale = result.usedScale || undefined
          usedSheetSize = result.usedSheetSize || undefined
          for (const w of result.warnings ?? []) warnings.push(`${withStandWord(stand)}: ${w}`)
        }
        const dxfPayload = { ...payload, scale: usedScale || payload.scale, sheetSize: usedSheetSize || payload.sheetSize }
        if (formats.has('dxf')) blobs.dxf = (await generateDXF(dxfPayload, { includeGpkg: false, signal: abort.signal })).blob
        if (formats.has('gpkg')) blobs.gpkg = (await generateDXF(dxfPayload, { gpkgOnly: true, signal: abort.signal })).blob

        const scaleTag = composeScaleTag([usedScale ?? payload.scale])
        for (const old of o.files) {
          const blob = blobs[old.format]
          if (!(blob instanceof Blob)) continue
          const fileName = `${diagramBaseName(p)}${scaleTag}.${old.format === 'dxf' ? 'zip' : old.format}`
          const res = await saveWithOverwritePrompt({ workingDirectory, subdir: 'diagrams', fileName, blob }, async () => true)
          if (!res.success) throw new Error(res.error || `Failed to save ${fileName}`)
          redrawn.push(fileName)
          if (fileName !== old.name) {
            const mv = await supersedeDocument(workingDirectory, DIAGRAM_DIR, old.name)
            if (mv.ok) moved.push(old.name)
            else warnings.push(`${old.name} was redrawn as ${fileName}, but the old file could not be moved to superseded: ${mv.error}`)
          }
        }
      } catch (e: any) {
        if (isCancelled(e)) break
        failed.push(`${withStandWord(stand)}: ${describeError(e, 'the diagram could not be drawn').message}`)
      }
    }
  } finally {
    config.value.planType = saved.planType
    await nextTick()
    config.value.scale = saved.scale
    config.value.sheetSize = saved.sheetSize
    selectedDiagramParcelId.value = saved.subject
    stopElapsed()
    generationAbort.value = null
    isExporting.value = false
    exportStatus.value = ''
  }

  const details = [
    ...redrawn.map((n) => `Saved ${n}`),
    ...moved.map((n) => `Moved the old ${n} to output/diagrams/superseded`),
    ...failed, ...warnings,
  ]
  if (abort.signal.aborted) {
    notifyWarning('The remaining diagrams are still out of date; they will be redrawn the next time this step is opened.', { title: 'Diagram redraw cancelled', details })
    return false
  } else if (failed.length) {
    notifyWarning(`${failed.length} diagram(s) could not be redrawn and still show the old details. Do not print them.`, { title: 'Diagrams out of date', details, sticky: true })
  } else {
    notifySuccess(`${outdated.length} saved diagram(s) were drawn before the survey's details last changed, and have been redrawn.`, { title: 'Diagrams brought up to date', details })
  }
}

/** The land was renamed in Project Setup, or details corrected on the record checklist, and the record is older than that. */
async function pendingLandChange(): Promise<LandChange | null> {
  const workingDirectory = (props.projectInfo as any).workingDirectory
  if (!props.projectId || !workingDirectory) return null
  try {
    const steps = (await api.get(`/survey-projects/${props.projectId}/workflow`)).data?.workflow_state?.step_data
    const change = documentsChangeOf(steps)
    if (!change || triedAlready(props.projectId, change)) return null
    const { files } = await getOutputManifest(workingDirectory)
    if (!recordIsDue(files, change)) return null
    // Never made from a project list that has not caught up with a new name.
    if (recordIsDue(files, landChangeOf(steps)) && !sameLand((props.projectInfo as any).designation, change.land)) return null
    return change
  } catch (e: any) {
    console.warn('[LandRename] could not check the saved record:', e?.message)
    return null
  }
}

/**
 * Make the Complete Survey Record again under the land's new name, and the saved working plan with it; the old
 * copies, whose file names carry the old name, go to `superseded` beside them. The record brings the DSG Certificate
 * up to date itself. Nothing old is moved until its replacement is saved.
 */
/**
 * The documents are being made again by the app, in place of ones already made: it does not stop to ask. A saved working
 * plan of the same name is moved aside, and what "Generate anyway?" would have asked about is listed when it is done.
 */
let remaking = false
let leftOpen: string[] = []

async function remakeForNewLandName(change: LandChange) {
  const workingDirectory = (props.projectInfo as any).workingDirectory
  markTried(props.projectId, change)
  notify({ kind: 'info', title: 'Bringing the documents up to date', message: change.corrected ? 'The Complete Survey Record is being made again with the details you saved.' : `The land is now "${change.land}". The Complete Survey Record is being made again under that name.` })
  await loadSideAnnotations()
  let made: true | void
  leftOpen = []
  remaking = true
  try { made = await generateComprehensivePDF() } finally { remaking = false }
  if (made !== true) {
    if (viewGone) unmarkTried(props.projectId, change)
    else notifyWarning(change.corrected ? 'The saved Complete Survey Record does not have the details you saved. Generate it again before lodging.' : 'The saved Complete Survey Record still names the land as before. Generate it again before lodging.', { title: 'Record not made again', sticky: true })
    return
  }
  const details: string[] = []
  const moveAside = async (files: Array<{ relDir: string; name: string }>) => {
    for (const f of files) {
      const mv = await supersedeDocument(workingDirectory, f.relDir, f.name)
      details.push(mv.ok ? `Moved the old ${f.name} to ${f.relDir}/superseded` : `The old ${f.name} could not be moved: ${mv.error}`)
    }
  }
  const { files } = await getOutputManifest(workingDirectory)
  await moveAside(outdatedRecords(files, change.at))

  const old = outdatedWorkingPlans(files, change.at)
  if (old.files.length && !viewGone) {
    const saved = { planType: config.value.planType, scale: config.value.scale, formats: { ...exportFormats } }
    try {
      config.value.planType = 'working-plan'
      await nextTick()
      config.value.scale = old.scale ?? 'auto'
      Object.assign(exportFormats, old.formats)
      remaking = true
      await generatePlanDocuments()
    } finally {
      remaking = false
      config.value.planType = saved.planType
      await nextTick()
      config.value.scale = saved.scale
      Object.assign(exportFormats, saved.formats)
    }
    // One of the same name was moved as the new one was saved; the others are moved now that it is there.
    const now = (await getOutputManifest(workingDirectory)).files
    const isNew = now.some((f) => f.relDir === old.files[0].relDir && (f.mtimeMs ?? 0) >= change.at)
    if (isNew) await moveAside(outdatedWorkingPlans(now, change.at).files)
    else details.push('The working plan was not made again: the saved one is out of date.')
  }
  const others = otherOutdatedPlans(files, change.at)
  if (others.length) details.push(`Generate again before lodging, made before the change: ${others.join(', ')}`)
  details.unshift(...leftOpen)
  const toDo = leftOpen.length ? ' See to the points listed here before lodging.' : ''
  notifySuccess((change.corrected ? 'The Complete Survey Record now has the details you saved. The record checklist shows what is left.' : `The documents now name the land "${change.land}".`) + toDo, { title: 'Documents brought up to date', details, sticky: true })
}

async function generatePlanDocuments() {
  // Tags are edited in Boundaries & Abutters: take the saved ones, not what was loaded at mount.
  await loadSideAnnotations()
  const meta = getPlanTypeMeta(config.value.planType)
  const v = validateGenerateRequest(meta, selectedDiagramParcelId.value, parcels.value.length, exportFormats)
  if (!v.ok) { notifyWarning(v.error ?? 'Check the plan settings and try again.', { title: "Can't generate yet" }); return }

  // The plans are saved into the working directory: check it HERE, before any
  // generation work, not once the finished documents are waiting to be saved.
  const outputLocation = validateOutputLocation((props.projectInfo as any).workingDirectory)
  if (!outputLocation.ok) { notifyWarning(outputLocation.error, { title: "Can't generate yet" }); return }
  const workingDirectory = outputLocation.workingDirectory

  // General Plans are built around the Outside Figure (the remainder-of-parent
  // figure). Diagram and Working Plan legitimately don't need one. Fail fast
  // with a clear message for the general-plan types, mirroring the old export.
  const requiresOutsideFigure =
    config.value.planType === 'general-undeveloped' ||
    config.value.planType === 'general-developed'
  if (requiresOutsideFigure && !outsideFigureData.value) {
    notifyWarning(outsideFigureMissingReason(), { title: "Can't generate yet: Outside Figure data required" })
    return
  }

  // The Working Plan draws only parcels with a named ring. Check -- and build
  // the spec -- before any generation work starts, not after the PDF block
  // below has already run: a project with no named rings used to throw only
  // once the save loop was reached, so a surveyor with QGIS-imported parcels
  // got nothing at all instead of at least the PDF they'd otherwise have
  // earned. Computed once here and reused below, so the fail-fast check and
  // the sheet that actually gets drawn can never disagree.
  let workingPlanSpec: ReturnType<typeof buildWorkingPlanSpec>['spec'] | null = null
  let workingPlanSkipped: string[] = []
  if ((exportFormats.dxf || exportFormats.pdf) && config.value.planType === 'working-plan') {
    const built = await buildWorkingPlanSpecNow()
    if (built.spec.parcels.length === 0) {
      // Say which of the three things actually went wrong. The fixed message
      // this replaces sent a surveyor to recompute areas that were already
      // correct, when the real cause was a coordinate list cleared by an
      // import reset and never re-imported.
      notifyWarning(workingPlanEmptyReason(built), { title: "Can't draw the Working Plan" })
      return
    }
    workingPlanSpec = built.spec
    workingPlanSkipped = built.skippedParcels
  }
  await generatePlanDocumentsWith(meta, workingDirectory, workingPlanSpec, workingPlanSkipped)
}

/**
 * The Working Plan's spec from the project as it stands. Shared by the Plan button and the Complete Survey
 * Record, so the sheet in the record is the sheet the button makes. `planConfig` is the plan settings to draw
 * with (the record passes its own scale).
 */
async function buildWorkingPlanSpecNow(planConfig: any = config.value) {
  {
    // Which working plan: a record that encloses General Plans gets the General Plan's (the outside figure,
    // one label naming its stands, and the party-wall servitude table); a record of diagrams only keeps the
    // original sheet that draws each stand. A record with both is a General Plan record.
    const generalWorkingPlan = recordComposition.value?.includesGeneralPlans === true
    // The party-wall rows come from the Servitudes step, so fetch them before the spec is built.
    if (generalWorkingPlan) await loadServitudeStatementData()
    const specContext: WorkingPlanSpecContext = {
      kind: generalWorkingPlan ? 'general' : 'diagrams',
      partyWalls: generalWorkingPlan ? servitudeStatementRows.value : undefined,
      // A General Plan of several sheets: each sheet's stands and number, and the cut that divides them.
      ...(generalWorkingPlan ? (() => {
        const sheets = workingPlanSheets()
        if (!sheets || sheets.length < 2) return {}
        return {
          sheets: sheets.map(sh => ({ sheetNumber: sh.sheetNumber, stands: sh.stands, ring: sh.ring })),
          cuts: readCuts(getOutsideFigureParcel()?.metadata).map(c => c.vertices),
        }
      })() : {}),
      beacons: exportBeaconsAsGeoJSON(),
      parcels: await workingPlanParcels(),
      projectInfo: props.projectInfo,
      config: { ...planConfig, surveyedIn: surveyedInText() },
      outsideFigureId: getOutsideFigureParcel()?.id,
      // The control the survey was tied to, for the locality inset. Accepts
      // either workflowState shape -- see siteCalibrationFrom.
      calibration: siteCalibrationFrom(props.workflowState),
      // The control chosen in Control Point Selection. A project tied by
      // traverse, or one whose calibration report was never imported, states
      // its control only here -- without it the inset had nothing to draw and
      // the locality diagram disappeared from the sheet.
      controlPoints: projectControlPoints.value,
      // Beacons adopted from a previous approved survey (an adopted working station such as 177/2024 ST1).
      adoptedBeacons: await adoptedBeaconsForPlan(),
      // Sides tagged `contiguous` name the neighbouring properties, which the
      // working plan letters just outside the boundary they abut.
      sideAnnotations: sideAnnotationsBySubject.value,
      // Properties the surveyor names at a beacon that the sheet does not draw (examiners: "add abutting property
      // south of beacon DB on the WP inset").
      beaconAbutters: parseBeaconAbutters(beaconAbuttersText.value),
      // the dashed ties from a corner to the beacon it is connected to (SLE -> DB of SR 237)
      connections: workingPlanConnections(),
    }
    let built = buildWorkingPlanSpec(specContext)
    // What the cadastral base says about land the sheet does not draw (another survey's stands round this one),
    // shown the diagram's way: the neighbour named off the middle of each side it abuts, on a side the surveyor
    // left untagged (the spec is rebuilt with those tags), its offshoot stubs along its own boundary where that
    // leaves the corner, and names at a beacon off the drawn rings. Never the neighbour's whole outline. A
    // beacon or side the surveyor tagged keeps the surveyor's names. Without a base (or if it cannot be read)
    // the sheet is drawn as before.
    if (built.spec.beacons.length && built.spec.parcels.length) {
      try {
        const { abutters: found, sides, offshoots, pieces, divisions } = await beaconAbuttersFromBase(
          baseAbutterRequest(built.spec, props.projectInfo?.township, built.sideSubjects))
        if (Object.keys(sides).length) {
          built = buildWorkingPlanSpec({ ...specContext, sideAnnotations: withBaseSides(specContext.sideAnnotations, sides) })
        }
        if (Object.keys(offshoots).length) {
          built.spec.baseOffshoots = Object.fromEntries(Object.entries(offshoots)
            .map(([name, list]) => [name, list.map(t => ({ X: t.x, Y: t.y }))]))
        }
        // A side several base neighbours share (SR 236's stand 1694: 1312-1315 along one side): each is named
        // off its own stretch, unless the surveyor tagged that side, and the points where they divide get stubs.
        const tagged = specContext.sideAnnotations ?? {}
        // A stand the sheet already names on a tagged side meeting this stretch at a beacon (1315 on stand 1343's
        // side 102C-102B, beside its stretch of 1694 at 102B) is named once, by the surveyor's tag.
        const beaconAt = new Map(built.spec.beacons.map(b => [b.name, b]))
        const meets = (q: { a: { y: number; x: number }; b: { y: number; x: number } }, name: string) => {
          const b = beaconAt.get(name)
          return !!b && [q.a, q.b].some(e => Math.hypot(e.y - b.Y, e.x - b.X) < 0.05)
        }
        const namedBeside = (q: { label: string; a: { y: number; x: number }; b: { y: number; x: number } }) =>
          (built.spec.notes ?? []).some(n => n.text === q.label && n.side && (meets(q, n.side.from) || meets(q, n.side.to)))
        const pieceNotes = pieces
          .filter(p => !(tagged[p.key] ?? []).some(a => String(a?.side ?? '').toUpperCase() === p.side.toUpperCase() && String(a?.label ?? '').trim()))
          .flatMap(p => p.pieces.filter(q => q.kind !== 'road' && !namedBeside(q)).map(q => ({
            text: q.label,
            X: (q.a.x + q.b.x) / 2, Y: (q.a.y + q.b.y) / 2,
            piece: { a: { X: q.a.x, Y: q.a.y }, b: { X: q.b.x, Y: q.b.y } },
          })))
        if (pieceNotes.length) built.spec.notes = [...(built.spec.notes ?? []), ...pieceNotes]
        if (divisions.length) {
          built.spec.baseDivisions = divisions.map(dv => ({ X: dv.x, Y: dv.y, dirs: dv.dirs.map(t => ({ X: t.x, Y: t.y })) }))
        }
        if (Object.keys(found).length) {
          built.spec.baseAbutters = Object.fromEntries(Object.entries(found)
            .map(([name, list]) => [name, list.map(a => ({ label: a.label, bearing: a.bearing, distanceM: a.distanceM }))]))
        }
      } catch (e: any) {
        console.warn('[SurveyPlanMap] cadastral base not read for the working plan:', e?.message)
      }
    }
    return built
  }
}

async function generatePlanDocumentsWith(
  meta: ReturnType<typeof getPlanTypeMeta>,
  workingDirectory: string,
  workingPlanSpec: ReturnType<typeof buildWorkingPlanSpec>['spec'] | null,
  workingPlanSkipped: string[],
) {
  isExporting.value = true
  exportStatus.value = 'Loading project data…'
  const abort = new AbortController()
  generationAbort.value = abort
  startElapsed()
  try {
    await loadData()
    // Party-wall servitude statement data rides the workflow's 'servitudes'
    // step, so fetch it fresh (the Servitudes view is a sibling step).
    await loadServitudeStatementData()
    const ctx = await gatherPlanContext()
    const payload = buildPlanPayload(ctx)
    const docs: PlanDocumentSet = {}
    // Plain sentences from the PDF and DXF generators, shown with the result.
    const generationWarnings: string[] = []
    // SI 727 para (5): a new beacon off the parent boundary is stated with the plan (the Complete Survey Record
    // refuses one that must be corrected).
    try {
      for (const r of alignmentResults()) if (r.band !== 'on-line') generationWarnings.push(`SI 727, Section 16(5): ${describeAlignment(r)}`)
      generationWarnings.push(...adoptedConnectionWarnings(connectingDataForCalculations(), adoptedBeaconNames.value, loPointsByName()))
    } catch (e: any) {
      console.warn('[PlanDocs] beacon alignment check did not run:', e?.message)
    }
    let usedScale: string | undefined
    // The sheet the PDF actually rendered on, after any paper-size escalation.
    let usedSheetSize: string | undefined
    // Per-sheet scale/paper of a multi-sheet PDF; the DXF sheets follow them.
    let sheetLayouts: { sheetNumber: number; scale: string; sheetSize: string }[] | undefined
    // The Working Plan's own renderer reports its scale as a denominator.
    let workingPlanScale: number | undefined
    // Survey-plan DXF exports are now georeferenced ZIPs (DXF + .prj sidecar);
    // the Working Plan's DXF stays a single .dxf from its own A4 renderer.
    let dxfExt: 'zip' | 'dxf' = 'dxf'

    if (exportFormats.pdf && config.value.planType !== 'working-plan') {
      exportStatus.value = 'Computing areas & rendering PDF…'
      let result = await generateVectorGeoPDF(payload, { signal: abort.signal })
      if (result.suggestedScale) {
        exportStatus.value = `Re-rendering PDF at suggested scale ${result.suggestedScale}…`
        result = await generateVectorGeoPDF({ ...payload, scale: result.suggestedScale }, { signal: abort.signal })
      }
      docs.pdf = result.blob
      generationWarnings.push(...(result.warnings ?? []))
      usedScale = result.usedScale || undefined
      usedSheetSize = result.usedSheetSize || undefined
      sheetLayouts = result.sheetLayouts || undefined
      if (result.usedScale) pdfFinalScale.value = result.usedScale

      if (meta.includesSummary) {
        try {
          docs.summary = generatePlanStatisticsPDF({
            projectInfo: {
              designation: props.projectInfo.designation || '',
              surveyOf: props.projectInfo.surveyOf || '',
              district: props.projectInfo.district,
              township: props.projectInfo.township,
              surveyDate: props.projectInfo.surveyDate || new Date().toISOString(),
              surveyorName: props.projectInfo.surveyorName || config.value.surveyorName,
              licenseNumber: props.projectInfo.licenseNumber || config.value.licenseNumber,
              firm: props.projectInfo.firm,
            },
            parcels: parcels.value.map((p: any) => ({
              id: p.id, stand: p.stand, area_m2: registryAreas.value[p.id] ?? (p.area_m2 || 0), description: p.description,
            })),
            outsideFigureData: outsideFigureData.value || undefined,
            beaconGroups: formatBeaconDescriptionGroups(beaconDescriptionPoints()),
            scale: usedScale || intelligentPreview.value?.scale?.label || config.value.scale || '1:1000',
            sheetSize: result.usedSheetSize || intelligentPreview.value?.sheetSize || 'SI727_1000x800',
            orientation: 'landscape',
            centralMeridian: parseInt(config.value.centralMeridian || '31'),
            generatedAt: new Date(),
          })
        } catch (summaryErr: any) {
          console.warn('[PlanDocs] Summary PDF failed (plan still generated):', summaryErr?.message)
        }
      }
    }

    if (exportFormats.pdf && config.value.planType === 'working-plan' && workingPlanSpec) {
      // The Working Plan's PDF is the backend's A4 drawing of the same sheet the DXF holds, not the
      // General Plan renderer's SI 727 layout.
      exportStatus.value = 'Rendering Working Plan PDF…'
      const { blob, scale, escalation } = await generateWorkingPlanPDF(workingPlanSpec)
      docs.pdf = blob
      workingPlanScale = scale || undefined
      if (escalation && !generationWarnings.includes(escalation)) generationWarnings.push(escalation)
    }

    if (exportFormats.dxf && config.value.planType === 'working-plan' && workingPlanSpec) {
      // The Working Plan is an A4 sheet from its own renderer, not an SI 727
      // plan. Built (above, before any generation work) from the final
      // coordinate list and each parcel's named ring, so no proximity matching
      // is involved.
      const { blob, scale, gridInterval, escalation } = await generateWorkingPlanDXF(workingPlanSpec)
      docs.dxf = blob
      dxfExt = 'dxf'
      workingPlanScale = scale || undefined
      if (escalation && !generationWarnings.includes(escalation)) generationWarnings.push(escalation)
      if (scale) console.log(`[PlanDocs] Working plan drawn at 1:${scale}`)
      if (gridInterval) {
        console.log(`[PlanDocs] Working plan grid: ${gridInterval.ticks} cross${gridInterval.ticks === 1 ? '' : 'es'} at ${gridInterval.e} m interval`)
      }
      if (workingPlanSkipped.length) {
        console.warn('[PlanDocs] Working plan omitted parcels with no named ring:', workingPlanSkipped.join(', '))
      }
      const unletteredControl = [
        ...workingPlanSpec.beacons.filter((b) => (b.symbol === 'trig' || b.symbol === 'ocp') && !b.cpName),
        ...(workingPlanSpec.inset?.beacons ?? []).filter((b) => b.symbol === 'trig' && !b.cpName),
      ]
      if (unletteredControl.length) {
        console.warn(
          `[PlanDocs] Working plan ${unletteredControl.length} control point${unletteredControl.length === 1 ? '' : 's'} without a monument name:`,
          unletteredControl.map((b) => b.name).join(', '),
        )
      }
    }

    // Warning summary shared by every georeferenced export mode below.
    const reportDxfWarnings = (warningCount: number, warningsSummary: Record<string, number | boolean> | null) => {
      if (warningCount > 0 && warningsSummary) {
        const parts: string[] = []
        if (warningsSummary.beacons) parts.push(`${warningsSummary.beacons} beacon(s) skipped`)
        if (warningsSummary.parcels) parts.push(`${warningsSummary.parcels} parcel(s) skipped`)
        if (warningsSummary.beaconDescTruncated) parts.push(`${warningsSummary.beaconDescTruncated} beacon description(s) truncated`)
        if (warningsSummary.priorDiagramsTruncated) parts.push(`${warningsSummary.priorDiagramsTruncated} prior diagram(s) truncated`)
        if (warningsSummary.scaleFallback) parts.push('scale fell back to 1:500')
        if (parts.length) console.warn('[PlanDocs] DXF warnings:', parts.join(', '))
        // ...and tell the surveyor, not only the console.
        generationWarnings.push(...describeDxfWarnings(warningsSummary))
      }
    }

    if (config.value.planType === 'working-plan') {
      // The Working Plan itself is an A4 sheet (drawn above from its own A4
      // renderer); the GPKG toggle still exports the same cadastral geometry as
      // a standalone georeferenced .gpkg for QGIS use.
      if (exportFormats.gpkg) {
        exportStatus.value = 'Building georeferenced GeoPackage (.gpkg)…'
        const dxfPayload = { ...payload, scale: usedScale || payload.scale, sheetSize: usedSheetSize || payload.sheetSize || 'SI727_500x400', sheetLayouts }
        const { blob, warningCount, warningsSummary } = await generateDXF(dxfPayload, { gpkgOnly: true, signal: abort.signal })
        docs.gpkg = blob
        reportDxfWarnings(warningCount, warningsSummary)
      }
    } else if (exportFormats.dxf || exportFormats.gpkg) {
      // The PDF decides scale AND sheet; forward both so the DXF is drawn on the
      // same paper at the same scale rather than re-deriving its own escalation.
      const dxfPayload = { ...payload, scale: usedScale || payload.scale, sheetSize: usedSheetSize || payload.sheetSize || 'SI727_500x400', sheetLayouts }
      if (exportFormats.dxf && exportFormats.gpkg) {
        exportStatus.value = 'Building georeferenced DXF (DXF + .prj + .gpkg)…'
        const { blob, warningCount, warningsSummary } = await generateDXF(dxfPayload, { includeGpkg: true, signal: abort.signal })
        docs.dxf = blob
        dxfExt = 'zip'
        reportDxfWarnings(warningCount, warningsSummary)
      } else if (exportFormats.dxf) {
        exportStatus.value = 'Building georeferenced DXF (DXF + .prj)…'
        const { blob, warningCount, warningsSummary } = await generateDXF(dxfPayload, { includeGpkg: false, signal: abort.signal })
        docs.dxf = blob
        dxfExt = 'zip'
        reportDxfWarnings(warningCount, warningsSummary)
      } else if (exportFormats.gpkg) {
        exportStatus.value = 'Building georeferenced GeoPackage (.gpkg)…'
        const { blob, warningCount, warningsSummary } = await generateDXF(dxfPayload, { gpkgOnly: true, signal: abort.signal })
        docs.gpkg = blob
        reportDxfWarnings(warningCount, warningsSummary)
      }
    }

    // A diagram is for ONE subject parcel — name the file after that parcel
    // (e.g. "STAND 404 …"), not the whole-project designation, so each parcel's
    // diagram is a distinct file. Whole-set plans keep the project designation.
    const subjectParcel = parcels.value.find((x: any) => String(x.id) === String(selectedDiagramParcelId.value))
    const planDesignation = isDiagramMode.value
      ? resolveSubjectDesignation(subjectParcel?.designation, subjectParcel?.stand, props.projectInfo.designation)
      : props.projectInfo.designation
    const baseName = composePlanBaseName(config.value.planType, planDesignation, props.projectId)
    // The scale(s) the plan was actually drawn at, in the file name: a multi-sheet plan
    // names each sheet's scale (the whole-plan scale of the first pass is not drawn),
    // a single-sheet plan the scale the PDF reported, and a DXF-only export whatever
    // was requested (nothing when that is still "auto").
    const scaleTag = composeScaleTag(
      sheetLayouts?.length
        ? sheetLayouts.map((l) => l.scale)
        : [usedScale ?? workingPlanScale ?? payload.scale],
    )
    const subdir = planTypeOutputSubdir(config.value.planType)
    let overwriteAll = false
    const confirmOverwrite = async (name: string): Promise<boolean> => {
      if (overwriteAll) return true
      // It may have been edited in CAD, so it is kept in `superseded`; if it cannot be moved (open elsewhere), ask.
      if (remaking && (await supersedeDocument(workingDirectory, `output/${subdir}`, name)).ok) return true
      const ok = await confirmDialog({
        title: 'Overwrite existing plan?',
        message: `"${name}" already exists in output/${subdir}.\n\nOverwrite it, and any other existing files in this plan?`,
        confirmLabel: 'Overwrite',
        cancelLabel: 'Keep existing',
        tone: 'danger',
      })
      if (ok) overwriteAll = true
      return ok
    }
    // Cancelled while rendering: stop here, so nothing is written to the project folder.
    if (abort.signal.aborted) throw new DOMException('Generation cancelled', 'AbortError')
    const saved: string[] = []
    const skipped: string[] = []
    for (const kind of ['pdf', 'dxf', 'gpkg', 'summary'] as const) {
      const blob = (docs as PlanDocumentSet)[kind]
      if (!(blob instanceof Blob)) continue
      exportStatus.value = `Saving ${kind.toUpperCase()}…`
      const ext = kind === 'dxf' ? dxfExt : kind === 'gpkg' ? 'gpkg' : 'pdf'
      const suffix = kind === 'summary' ? '-summary' : ''
      const fileName = `${baseName}${scaleTag}${suffix}.${ext}`
      const res = await saveWithOverwritePrompt({ workingDirectory, subdir, fileName, blob }, confirmOverwrite)
      if (res.success) saved.push(fileName)
      else if (res.skipped) skipped.push(fileName)
      else throw new Error(res.error || `Failed to save ${fileName}`)
    }
    const outcome = describeGenerationOutcome({
      subdir, saved, skipped, notDrawn: workingPlanSkipped, warnings: generationWarnings,
      scale: usedScale, sheet: usedSheetSize, sheetCount: sheetLayouts?.length,
    })
    // General Plans: say which series each sheet printed under, and warn when a number was issued
    // under another (its sheet moved to a different size since).
    if (isGeneralPlanMode.value) {
      const report = reconcileSheetCodes(gpSheetNumbers.value, gpSheetCodes.value,
        printedGpCodes(sheetLayouts, usedSheetSize, gpOfficeCode))
      outcome.details = [...(outcome.details ?? []), ...report.lines]
      if (JSON.stringify(report.recorded) !== JSON.stringify(gpSheetCodes.value)) {
        gpSheetCodes.value = report.recorded
        void persistSideAnnotations()
      }
      if (report.mismatches.length) {
        notifyWarning(report.mismatches
          .map(m => `Sheet ${m.sheet}'s number was issued as ${m.was} but the plan now prints it as ${m.now}.`).join(' ')
          + " Confirm the number with the Surveyor-General's office.", { title: 'Check the General Plan number' })
      }
    }
    const previewBlob = docs.pdf instanceof Blob && saved.some((n) => n.toLowerCase().endsWith('.pdf')) ? docs.pdf : null
    notify({
      kind: outcome.kind, title: outcome.title, message: outcome.message, details: outcome.details, sticky: outcome.sticky,
      actions: saved.length ? [
        // Opens the PDF just made in the browser's own viewer, so it can be checked before it is sent anywhere.
        ...(previewBlob ? [{ label: 'Preview PDF', run: () => { openPdfPreview(previewBlob) }, keepOpen: true }] : []),
        // A browser page cannot open a folder, but it can hand over the path to paste into Explorer.
        { label: 'Copy folder path', run: () => { void copyText(outputFolderPath(workingDirectory, subdir), 'Folder path') }, keepOpen: true },
      ] : [],
    })
    emit('export-complete', { format: config.value.planType, filename: saved[0] || '' })
  } catch (error: any) {
    if (isCancelled(error)) {
      notifyWarning('Nothing was saved. Generate again when you are ready.', { title: 'Generation cancelled' })
      return
    }
    console.error('[PlanDocs] Generation failed:', error)
    const d = describeError(error, 'The plan could not be generated.')
    notifyError(d.message, { title: 'Generation failed', details: d.technical ? [d.technical] : [] })
  } finally {
    stopElapsed()
    generationAbort.value = null
    isExporting.value = false
    exportStatus.value = ''
  }
}

// The project's adopted beacons for the Working Plan; a plan is still drawn when they cannot be read.
async function adoptedBeaconsForPlan(): Promise<any[]> {
  if (!props.projectId) return []
  try {
    return await listAdoptedBeacons(props.projectId)
  } catch (e: any) {
    console.warn('[WorkingPlan] could not load the adopted beacons:', e?.message)
    return []
  }
}

/**
 * Generate Complete Survey Record (<S.R. number>_Complete_Survey_Record.pdf)
 * Includes: Field Book, Coordinate List, Calculations Part 1, and Area & Consistency
 */
async function generateComprehensivePDF(): Promise<true | void> {
  console.log('[ComprehensivePDF] 📚 Starting Complete Survey Record generation...')
  isExporting.value = true
  const abort = new AbortController()
  generationAbort.value = abort
  savingStarted.value = false
  startElapsed()
  // Stops at the next stage boundary; the stages themselves cannot be interrupted.
  const stopIfCancelled = () => { if (abort.signal.aborted) throw new DOMException('Generation cancelled', 'AbortError') }
  
  try {
    // Before the workflow is read: the record draws the report from it. If this fails, the permit check names the difference.
    await bringReportUpToPermit(Number(props.projectId)).catch((e) => console.warn('[ComprehensivePDF] report not updated from the permit:', e))

    // Load workflow state to get ALL survey points
    console.log('[ComprehensivePDF] 📥 Loading workflow state from API...')
    const workflowResponse = await api.get(`/survey-projects/${props.projectId}/workflow`)
    const workflowState = workflowResponse.data.workflow_state

    // Extract data from workflow
    const adjustedCoordsSaved = workflowState?.step_data?.['calculations-part1']?.adjusted_coordinates || []
    const observations = workflowState?.step_data?.['field-book']?.observations || []
    const duplicateAnalyses = workflowState?.step_data?.['calculations-part1']?.duplicate_analyses || []
    
    console.log('[ComprehensivePDF] 📊 Workflow state loaded:', {
      adjustedCoordinates: adjustedCoordsSaved.length,
      observations: observations.length,
      duplicateAnalyses: duplicateAnalyses.length
    })
    
    if (adjustedCoordsSaved.length === 0) {
      throw new Error('No adjusted coordinates found in workflow state. Please complete Calculations Part 1 first.')
    }

    // The registry (coordinate_points) is the authority for which points the survey has. The saved adjusted
    // coordinates are a copy, and a point deleted in the interface used to be left in it -- and so came back into
    // the Field Book and the Co-ordinate List. Read fresh (not the cached list used for parcel matching below).
    let registry = new Set<string>()
    try {
      registry = registryNames(await listCoordinatePoints(props.projectId))
    } catch (e: any) {
      console.warn('[ComprehensivePDF] could not read the registry to check the saved points:', e?.message)
    }
    const adjustedCoords = keepRegistered(
      adjustedCoordsSaved,
      (c: any) => c.id || c.point_id || c.pointId || c.name || c.label,
      registry,
    )
    if (adjustedCoords.length !== adjustedCoordsSaved.length) {
      console.log(`[ComprehensivePDF] 🧹 Left out ${adjustedCoordsSaved.length - adjustedCoords.length} saved point(s) no longer in the registry (deleted)`)
    }
    
    // Load ALL parcels from database
    console.log('[ComprehensivePDF] 📥 Loading all parcels from database...')
    const dbParcels = await loadBaseMapParcels(props.projectId)
    console.log(`[ComprehensivePDF] 📊 Loaded ${dbParcels.length} parcels from database`)
    
    // Load coordinate points for spatial matching
    console.log('[ComprehensivePDF] 📍 Loading coordinate points for spatial matching...')
    const coordinatePointsForMatching = await getCoordinatePointsForProject(props.projectId)
    console.log(`[ComprehensivePDF] 📍 Loaded ${coordinatePointsForMatching.length} coordinate points`)
    
    // Convert workflow adjusted coordinates to SurveyPoint format
    const undatedDate = undatedPointDate(adjustedCoords, workflowState?.surveyorInfo?.surveyDate || config.value.surveyDate)
    const surveyPoints: SurveyPoint[] = adjustedCoords.map((coord: any) => ({
      pointId: coord.id || coord.point_id || coord.pointId || coord.name || coord.label,
      y: parseFloat(coord.y),
      x: parseFloat(coord.x),
      status: pointStatusOrDefault(coord.id || coord.point_id || coord.pointId || coord.name || coord.label, coord.status, 'P'),
      description: coord.description || coord.desc || '',
      surveyDate: coord.surveyDate || undatedDate
    }))
    
    console.log(`[ComprehensivePDF] 📊 Converted ${surveyPoints.length} survey points for PDF generation`)
    
    // Prepare cover page info
    // Project Setup's copy of the surveyor's details (where they are edited); see utils/surveyorInfoSource.ts.
    const workflowSurveyorInfo = surveyorInfoSource(workflowState?.step_data)
    const projectSetupData = workflowState?.step_data?.['project-setup']
    const controlPointSelectionData = workflowState?.step_data?.['control-point-selection']
    
    const projectName = props.projectInfo.designation || workflowSurveyorInfo?.surveyOf || projectSetupData?.project_name || 'Survey Project'
    const surveyorName = workflowSurveyorInfo?.landSurveyor || config.value.surveyorName || props.projectInfo.surveyorName || 'Licensed Surveyor'
    const licenseNumber = workflowSurveyorInfo?.licenseNumber || config.value.licenseNumber || props.projectInfo.licenseNumber || ''
    const surveyDate = workflowSurveyorInfo?.surveyDate || config.value.surveyDate || ''
    const district = props.projectInfo.district || projectSetupData?.district || 'Unknown District'

    // Existence check for enclosed documents (ticks + optional warning), scoped to
    // what this record is configured to enclose.
    const recordWorkingDirectory = (props.projectInfo as any).workingDirectory
    const lodgementCheck = await checkLodgementDocuments(recordWorkingDirectory, recordComposition.value)
    const { verification, unknownSheetPlans } = lodgementCheck
    // The record draws its diagrams and the working plan itself, and the Report on Survey, Dispensation Certificate
    // and DSG Certificate from their saved steps, so those rows are enclosed whatever is on disk.
    const drawnSteps = {
      reportOnSurvey: !!buildReportDataFromWorkflow(workflowState, props.projectInfo?.surveyType),
      dispensation: !!dispensationFromWorkflow(workflowState?.step_data, (dbParcels as any[]).map((p: any) => ({ id: p.id, stand: p.stand, designation: p.designation ?? p.stand })), props.projectInfo as any),
      dsg: !!dsgCertificateFromWorkflow(workflowState?.step_data),
    }
    const drawnDiagrams = !recordComposition.value || recordComposition.value.includesDiagrams ? recordDiagramSubjects().length : 0
    const drawnRows = [
      'Working Plan', ...(drawnDiagrams ? ['Diagram'] : []), ...(drawnSteps.reportOnSurvey ? ['Report on Survey'] : []),
      ...(drawnSteps.dispensation ? ['Dispensation Certificate'] : []), ...(drawnSteps.dsg ? ['DSG Certificate (1/96)'] : []),
    ]
    // Every other row comes from the project's folders and goes into the record with the rest.
    const collected = await collectEnclosures({
      projectId: Number(props.projectId), workingDirectory: recordWorkingDirectory, composition: recordComposition.value, drawn: drawnRows,
      changedAt: Math.max(coordinatesChangedAt(workflowState?.step_data, dbParcels as any[]) ?? 0, documentsChangeOf(workflowState?.step_data)?.at ?? 0),
    })
    const lodgementDocs = withEnclosures(
      withRecordPlans(lodgementCheck.documents, { diagrams: recordDiagramSubjects().length, workingPlan: true, drawn: drawnSteps }),
      collected.enclosures, drawnRows)
    const missingDocs = lodgementDocs.filter((d) => !d.present).map((d) => d.label)

    if (recordWorkingDirectory) {
      // Warning wording is assembled by one tested helper so both record generators
      // say exactly the same thing. See lodgementDocuments.buildLodgementWarnings.
      const warnings = [...buildLodgementWarnings(missingDocs, verification, unknownSheetPlans), ...enclosureWarnings(collected.problems), ...await permitRecordWarnings(props.projectId)]
      if (remaking) leftOpen = warnings
      else if (warnings.length) {
        const proceed = await confirmDialog({ title: 'Generate anyway?', message: warnings.join('\n\n'), confirmLabel: 'Generate anyway' })
        if (!proceed) {
          console.log('[ComprehensivePDF] Generation cancelled by user (document check)')
          return
        }
      }
    }

    // Stand names for the subject line. Only parcels in the Area & Consistency
    // data appear — the remainder (REM/REMAINDER) and the Outside Figure
    // pseudo-parcel never do, so every designation document says the same thing.
    const recordStandNames = designationStandNames(dbParcels as any[])

    // surveyOf is the composed "SURVEY OF ..." designation from the structured
    // township + parent property fields when the workflow knows them; without it
    // the project designation supplies the township phrase, so the letter and
    // the general-plan title block name the same township.
    const surveySource =
      composeSurveySource((props.projectInfo as any)?.township, (props.projectInfo as any)?.parentProperty)
      || (props.projectInfo as any).surveyOf
      || workflowSurveyorInfo?.surveyOf
      || (props.projectInfo as any).designation
      || projectName
      || ''

    const coverPageInfo: CoverPageInfo = {
      // The firm's own letterhead (name, tagline, contact details, logo), from Settings > Firm & letterhead.
      ...(await loadCoverLetterhead()),
      date: new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }),
      projectTitle: projectName,
      surveyorName: surveyorName,
      licenseNumber: licenseNumber,
      surveyDate: surveyDate,
      district: district,
      surveyType:
        buildPlanDesignation(recordStandNames, surveySource)
        || props.projectInfo.surveyType
        || `SURVEY OF ${projectName.toUpperCase()}`,
      documents: lodgementDocs,
      pointsAnalyzed: surveyPoints.length
    }
    
    // The S.R. number the office issued, saved with the project (Survey Plan step's office numbers): every
    // document of the record prints it (utils/srNumber.ts). '' until issued: the documents print ".... / <year>".
    let recordSrNumber = issuedSrNumber(officeNumbers.value.srNo, (props.projectInfo as any)?.srNo)
    const surveyorInfo: any = {
      name: surveyorName,
      licenseNumber: licenseNumber,
      firm: workflowSurveyorInfo?.firm || coverPageInfo.firmName,
      address: workflowSurveyorInfo?.address || coverPageInfo.address || '',
      surveyDate: surveyDate,
      surveyDateEnd: workflowSurveyorInfo?.surveyDateEnd || '',
      projectTitle: projectName,
      surveyOf: surveySource,
      standNames: recordStandNames,
      district: district,
      centralMeridian: (props.projectInfo as any).centralMeridian ?? projectSetupData?.central_meridian ?? 31,
      assistedBy: workflowSurveyorInfo?.assistedBy || '',
      instruments: workflowSurveyorInfo?.instruments || '',
      instrumentDescription: workflowSurveyorInfo?.instrumentDescription || '',
      instrumentBaseSerial: workflowSurveyorInfo?.instrumentBaseSerial || '',
      instrumentRoverSerial: workflowSurveyorInfo?.instrumentRoverSerial || '',
    }
    
    // Process ALL parcels with on-the-fly metadata computation
    console.log('[ComprehensivePDF] 🔄 Processing parcels with on-the-fly metadata computation...')
    
    const computedParcels = (await Promise.all(
      dbParcels.map((dbParcel: any) => parcelFromBaseRecord(asBaseMapParcel(dbParcel), coordinatePointsForMatching, coordinatePoints.value))
    ))
      .filter((p): p is SurveyParcel => p !== null)
      .map(p => ({
        designation: p.designation,
        areaResult: p.areaResult,
        points: p.points.map(pt => ({ id: pt.id, name: pt.id, y: pt.y, x: pt.x }))
      }))
    
    console.log(`[ComprehensivePDF] ✅ Processed ${computedParcels.length} parcels`)
    
    // Prepare adjusted coordinates
    const adjustedCoordinates = adjustedCoords.map((coord: any) => ({
      pointId: coord.id || coord.point_id || coord.pointId || coord.name || coord.label,
      y: parseFloat(coord.y),
      x: parseFloat(coord.x),
      status: pointStatusOrDefault(coord.id || coord.point_id || coord.pointId || coord.name || coord.label, coord.status, 'P'),
      description: coord.description || coord.desc || '',
      surveyDate: coord.surveyDate || undatedPointDate(adjustedCoords, surveyDate),
      fieldBookPage: coord.fieldBookPage || coord.fb_reference || '',
      calculationsPage: coord.calculationsPage || coord.calcs_reference || 0,
      adjustment: coord.adjustment || {
        isDuplicate: false,
        observationCount: 1,
        method: 'gps' as const
      }
    }))
    
    // Fetch control points if project has them
    let controlPoints: any[] = []
    const centralMeridian = (props.projectInfo as any).centralMeridian ?? controlPointSelectionData?.central_meridian ?? projectSetupData?.central_meridian ?? 31
    // The selection is saved with the project (project_control_points), not in this raw workflow state, which
    // had no control-point-selection step for Brackenhurst: reading only that left the field book's E1 and the
    // Co-ordinate List's trig section empty while four points were selected.
    let controlPointIds: number[] = await savedControlPointIds()
    if (!controlPointIds.length) controlPointIds = controlPointSelectionData?.control_point_ids || projectSetupData?.control_point_ids || []
    
    const carriedControl = localControlFrom(workflowState)
    if (controlPointIds.length > 0 || carriedControl.length > 0) {
      try {
        // Raw fetch() with no Authorization header, so this only worked while
        // /api/control-points was unauthenticated. Uses the shared client now.
        // Each by id, as the working plan fetches them: a list filtered by meridian silently drops every point
        // when the meridian it is asked for is not the one the points are on.
        const rows = await Promise.all(
          controlPointIds.map((id: number) => api.get(`/control-points/${id}`).then(r => r.data).catch(() => null)),
        )
        controlPoints = [
          ...rows.filter(Boolean),
          // control the calibration report names that the registry does not hold (6091/V), with its own coordinates
          ...localControlToRegistryRows(carriedControl, centralMeridian),
        ]
        console.log(`[ComprehensivePDF] ✅ Found ${controlPoints.length} of ${controlPointIds.length + carriedControl.length} control points`)
      } catch (error) {
        console.error('[ComprehensivePDF] ❌ Failed to fetch control points:', error)
      }
    }
    
    // Generate Field Book, Coordinate List, and Calculations Part 1 using TWO-PASS
    console.log('[ComprehensivePDF] 🎯 Generating Field Book, Coordinate List, and Calculations Part 1...')
    const generator = new ComprehensiveDocumentGenerator()

    // Rebuilt from the persisted workflow state (step_data['report-on-survey']).
    // The issued S.R. number goes into the Report on Survey and the Beacon Comparison as into the Co-ordinate List
    // (a number typed into the report itself still counts when the project has none).
    const savedReport = buildReportDataFromWorkflow(workflowState, props.projectInfo?.surveyType)
    recordSrNumber = issuedSrNumber(recordSrNumber, savedReport?.srNumber)
    surveyorInfo.srNumber = recordSrNumber
    const reportData = withIssuedSrNumber(savedReport, recordSrNumber)
    // Red flag, not a silent print: the Beacon Comparison and the Report on Survey are built from these beacons,
    // and the tool's sample network once went to the Surveyor-General in their place.
    const sampleProblem = sampleDataProblem(foundBeaconRows(reportData?.beacons), 'The Report on Survey')
    if (sampleProblem) throw new Error(sampleProblem)
    // SI 727 para (5): a new beacon on the parent boundary beyond 0,06 + 0,000 5d m must be corrected before the
    // record goes in; one between the two limits need not be moved but is stated.
    const alignment = alignmentResults()
    const mustCorrect = alignment.filter((r) => r.band === 'correct')
    if (mustCorrect.length) throw new Error(`SI 727, Section 16(5): ${mustCorrect.map(describeAlignment).join(' ')} (If one of these is a corner where the boundary bends, name it under "Corners, not beacons on a line" in the plan settings.)`)
    const alignmentNotes = alignment.filter((r) => r.band === 'may-stay').map(describeAlignment)
    // The Beacon Comparison's method is set out once, as an annexure at the end of the record; the section
    // points to it. Null when the comparison is not a comparison of co-ordinates (no annexure, method inline).
    const comparisonAnnexure = await comparisonMethodAnnexurePDF(reportData, 'Annexure A')
    const reportOptions = {
      surveyorName: surveyorInfo.name || '',
      licenseNumber: surveyorInfo.licenseNumber || '',
      surveyDate: surveyDateForPrint(surveyorInfo),
      surveyOf: surveyorInfo.projectTitle || projectName || '',
    }
    // The survey designation comes from one resolver: digitized parcels' stands
    // + township phrase, the same source the standalone report uses.
    // The context is built from what this view holds. `workflowState` here is the raw object fetched from
    // /survey-projects/:id/workflow: it has no projectInfo (no project id, township or parent property) and no
    // surveyorInfo, so resolving from it composed an empty designation and the Report on Survey printed
    // "Survey of : N/A" while the standalone report, resolved from the live state, printed the stands.
    const designation = await resolveSurveyDesignation({
      projectInfo: {
        projectId: props.projectId ?? (props.projectInfo as any)?.projectId,
        township: (props.projectInfo as any)?.township,
        parentProperty: (props.projectInfo as any)?.parentProperty,
        wholePortion: (props.projectInfo as any)?.wholePortion,
        projectName,
      },
      surveyorInfo: { surveyOf: surveySource },
    })
    const narrativeOptions = {
      ...reportOptions,
      surveyOf: designation.surveyOf,
      firm: surveyorInfo.firm || '',
      address: surveyorInfo.address || '',
      district: surveyorInfo.district || '',
      assistant: surveyorInfo.assistedBy || '',
      township: designation.township,
      parentProperty: designation.parentProperty,
      wholePortion: designation.wholePortion,
      standNames: designation.standNames,
      instrumentDescription: surveyorInfo.instrumentDescription || '',
      instrumentBaseSerial: surveyorInfo.instrumentBaseSerial || '',
      instrumentRoverSerial: surveyorInfo.instrumentRoverSerial || '',
      alignment,
      loZone: config.value.centralMeridian,
      fieldPoints: surveyPoints,
    }

    // Party-wall servitude rows for the Field Book and Calculations tables: the
    // same records that drive the General Plan party-wall statement, read fresh
    // from the servitudes step (not the mirror/annotations, which lack stands +
    // boundary beacon pairs).
    let partyWalls: PartyWallRow[] = []
    try {
      const rawServitudes = workflowState?.step_data?.servitudes?.servitudes
      const servitudes = hydrateServitudes(rawServitudes)
      const standForParcel = new Map<string, string>()
      for (const p of dbParcels) {
        if (p?.id != null && p?.stand) standForParcel.set(String(p.id), String(p.stand))
      }
      partyWalls = buildPartyWallStatementRows(
        servitudes,
        (parcelId) => standForParcel.get(parcelId) ?? null,
      )
    } catch (e: any) {
      console.warn('[ComprehensivePDF] failed to build party-wall rows:', e?.message)
    }
    console.log(`[ComprehensivePDF] 🧱 ${partyWalls.length} party-wall servitude rows`)

    // Adopted beacons: carried from a previous approved survey, persisted in
    // project_adopted_beacons by the Import CSV step. They belong to the
    // Co-ordinate List only (ADOPTED BEACONS, after trig) -- without them the
    // whole ADOPTED BEACONS section silently disappears from this document.
    //
    // The project id comes from props: `workflowState` here is the raw object
    // fetched from /survey-projects/:id/workflow above, not the app's injected
    // state, and it carries no projectInfo.projectId -- reading the id from it
    // used to evaluate undefined and skip the fetch without a word of logging.
    const adoptedProjectId = props.projectId ?? workflowState?.projectInfo?.projectId;
    let adoptedBeacons: any[] = [];
    if (adoptedProjectId) {
      try {
        adoptedBeacons = await listAdoptedBeacons(adoptedProjectId);
      } catch (e: any) {
        console.warn('[ComprehensivePDF] ❌ failed to load adopted beacons:', e?.message);
      }
    }
    // What the survey adopted from earlier surveys (its calibration, stations and beacons): the Report on Survey
    // words its "Survey based on" and adopted beacons from it (utils/adoptedBasis.ts).
    ;(narrativeOptions as any).adopted = {
      calibrationFrom: calibrationSourceSr(workflowState),
      points: adoptedBeacons.map(adoptedPointRef),
      ownSrNumbers: await listOwnSrNumbers(),
    }
    console.log(
      `[ComprehensivePDF] 📌 Adopted beacons: projectId=${adoptedProjectId ?? 'NONE'}, rows=${adoptedBeacons.length}`,
    );

    // What the record copies from earlier steps (the Report on Survey's beacons, the servitudes) must
    // still be true of the survey: a stale copy stops the record (utils/recordFreshness.ts). The DSG Certificate's
    // line is composed by the app, so a stale one is composed again and saved, as opening its step would.
    let dsgUpdate: { was: string; now: string } | null = null
    {
      const info = props.projectInfo as any
      const standNames = props.projectId ? await loadSurveyStandNames(Number(props.projectId)) : []
      const dsgSaved = workflowState?.step_data?.['dsg-certificate']?.certificate_data?.surveyOf
      const fresh = recordFreshness({
        points: [
          ...surveyPoints.map((p) => ({ name: String(p.pointId), status: p.status, y: p.y, x: p.x })),
          ...adoptedBeacons.map((b: any) => ({ name: String(b.point_name), status: 'F', y: Number(b.y), x: Number(b.x) })),
        ],
        reportBeacons: reportData?.beacons ?? null,
        servitudes: workflowState?.step_data?.servitudes?.servitudes ?? null,
        parcelIds: (dbParcels as any[]).flatMap((p: any) => [p.id, p.stand].filter((v) => v != null)),
      })
      // A corner is a final beacon: one coded as a point on line would be left out of the Co-ordinate List.
      const cornerNames = new Set((dbParcels as any[]).flatMap((p: any) => ringNames(p)))
      const lineCorners = surveyPoints.filter((p) => isLinePoint(p.status) && cornerNames.has(String(p.pointId))).map((p) => p.pointId)
      if (lineCorners.length) throw new Error(`Not made: ${lineCorners.join(', ')} ${lineCorners.length === 1 ? 'is a corner of a parcel but is' : 'are corners of a parcel but are'} coded LP (point on line, not a final beacon). Correct the status in Import CSV.`)
      if (fresh.problems.length) throw new Error(`Not made: part of the record is out of date. ${fresh.problems.join(' ')}`)
      const dsgNow = dsgSaved && standNames.length
        ? composeCertificateSurveyOf({
            standNames,
            township: info?.township,
            parentProperty: info?.parentProperty,
            wholePortion: info?.wholePortion || '',
            district: info?.district || surveyorInfo.district || '',
            fallbackSurveyOf: '',
          })
        : ''
      if (dsgNow && dsgNow !== dsgSaved && (certificateBeforeRename(workflowState.step_data)
        || recordFreshness({ points: [], dsgSurveyOf: dsgSaved, dsgSurveyOfNow: dsgNow }).problems.length)) {
        const step = workflowState.step_data['dsg-certificate']
        step.certificate_data = { ...step.certificate_data, surveyOf: dsgNow, date: toDateInputFormat(new Date()) }
        await api.patch(`/survey-projects/${props.projectId}/workflow`, { step: 'dsg-certificate', action: 'update', metadata: { certificate_data: step.certificate_data } })
        dsgUpdate = { was: String(dsgSaved), now: dsgNow }
      }
    }

    stopIfCancelled()
    const result = await generator.generateWithTwoPass({
      projectInfo: coverPageInfo,
      surveyorInfo: surveyorInfo,
      fieldBookObservations: observations,
      // Optional: adds the calibration page to the field book when one was
      // imported at the CSV step; undefined leaves the document as before.
      siteCalibration: siteCalibrationFrom(workflowState),
      partyWalls,
      connectingData: connectingDataForCalculations(),
      alignment,
      loZone: config.value.centralMeridian,
      ...(comparisonAnnexure ? { comparisonMethodInAnnexure: 'Annexure A' } : {}),
      surveyPoints: surveyPoints,
      adjustedCoordinates: adjustedCoordinates,
      projectControlPoints: controlPoints,
      adoptedBeacons,
      duplicateAnalyses: duplicateAnalyses,
      parcels: computedParcels.map(p => ({
        id: p.designation,
        name: p.designation,
        coordinates: p.points.map(pt => ({ x: pt.x, y: pt.y })),
        area: (p.areaResult?.area?.display as any)?.hectares || (p.areaResult?.area?.abs_m2 ? p.areaResult.area.abs_m2 / 10000 : 0)
      })),
      beaconLabels: intelligentPreview.value?.beaconLabels || [],
      reportData,
      reportOptions
    })
    
    console.log('[ComprehensivePDF] ✅ Field Book + Coordinate List + Calculations Part 1 generated')
    
    const lastDisplayedPageNumber = result.measurements 
      ? result.measurements.calculations.endPage 
      : result.actualCalcLastPage || 132
    
    // Add Area & Consistency section
    console.log('[ComprehensivePDF] 📋 Adding Area & Consistency section...')
    const { generateComprehensiveLatestPDF: generateComprehensivePDFComposable } = useComprehensivePDF()
    
    const workingDirectory = (props.projectInfo as any).workingDirectory
    
    // Dispatch the Dispensation Certificate section from the persisted Servitudes
    // stage (servitudes + header + portion saved when the certificate was generated).
    const certParcels = (dbParcels as any[]).map((p: any) => ({
      id: p.id,
      stand: p.stand,
      designation: p.designation ?? p.stand,
      area_m2: registryAreas.value[p.id] ?? (p.area_m2 != null ? Number(p.area_m2) : undefined),
    }))
    const dispensation = dispensationFromWorkflow(workflowState?.step_data, certParcels, props.projectInfo as any)
    if (dispensation) {
      console.log(`[ComprehensivePDF] 📑 Dispensation Certificate included (${dispensation.portion}, ${dispensation.servitudes.length} servitudes)`)
    }

    // Dispatch the DSG Certificate (1/96) section from the persisted DSG
    // Certificate stage (certificate text saved when the certificate was generated).
    stopIfCancelled()
    const dsgCertificate = dsgCertificateFromWorkflow(workflowState?.step_data)
    if (dsgCertificate) {
      console.log('[ComprehensivePDF] 📄 DSG Certificate (1/96) included')
      // The step's own saved PDF is brought up to date with it.
      if (dsgUpdate && workingDirectory) {
        const res = await saveDocument({
          workingDirectory,
          documentType: 'dsg-certificate',
          fileName: `${srFileStem(reportData?.srNumber || (props.projectInfo as any).name || 'Project', 'Project')}_DSG_Certificate.pdf`,
          pdfBlob: (await buildDSGCertificateBlob(dsgCertificate)).blob,
          overwrite: true,
        })
        if (!res.success) notifyWarning(`The certificate's own PDF could not be saved: ${res.error}`, { title: 'DSG Certificate' })
      }
    }

    // The plans, generated now from the same data as the rest of the record.
    stopIfCancelled()
    const planSet = await recordPlans(abort.signal)
    if (planSet.warnings.length) console.warn('[ComprehensivePDF] Plan notes:', planSet.warnings)
    stopIfCancelled()

    const finalResult = await generateComprehensivePDFComposable({
      plans: planSet.plans,
      enclosures: collected.enclosures,
      checklist: { surveyOf: coverPageInfo.surveyType ?? projectName, district: coverPageInfo.district },
      annexures: comparisonAnnexure ? [{ label: 'Annexure A: method of the Beacon Comparison', blob: comparisonAnnexure }] : [],
      computedParcels: computedParcels as any,
      calcPart1Blob: result.pdf,
      projectName: projectName,
      projectId: props.projectId,  // Added for coordinate point fetching
      lastDisplayedPageNumber: lastDisplayedPageNumber,
      beaconLabels: intelligentPreview.value?.beaconLabels || [],
      workingDirectory: workingDirectory,
      onNewParcels: async (newParcels) => {
        console.log('[ComprehensivePDF] 📝 Marking parcels as included in PDF...')
        for (const parcel of newParcels) {
          const dbParcel = dbParcels.find((p: any) => p.stand === parcel.designation)
          if (dbParcel) {
            await updateLandParcel(dbParcel.id, {
              metadata: {
                ...dbParcel.metadata,
                included_in_pdf: true,
                pdf_generated_at: new Date().toISOString()
              }
            })
          }
        }
      },
      reportData,
      narrativeOptions,
      dispensation,
      dsg: dsgCertificate,
      shouldCancel: () => abort.signal.aborted,
      onSaveStart: () => { savingStarted.value = true }
    })

    if (finalResult.cancelled) {
      notifyWarning('Nothing was saved. Generate again when you are ready.', { title: 'Generation cancelled' })
      return
    }
    if (!finalResult.success) {
      throw new Error(finalResult.error || 'PDF generation failed')
    }
    
    // Show success message
    if (finalResult.filePath) {
      console.log('[ComprehensivePDF] ✅ Complete Survey Record saved to:', finalResult.filePath)
      const contentsLines = [
        `• Cover Letter (professional letterhead)`,
        `• CALCULATIONS PART 1 Title Page`,
        `• Electronic Field Book (${surveyPoints.length} points)`,
        `• Coordinate List`,
      ]
      if (result.sections?.beaconComparison) {
        contentsLines.push(`• Beacon Comparison Report`)
      }
      contentsLines.push(
        `• Calculations (duplicate analysis)`,
        `• Area & Consistency (${computedParcels.length} parcels)`,
      )
      if (finalResult.narrativeBlob) {
        contentsLines.push(`• Report of Survey`)
      }
      if (finalResult.dispensationBlob) {
        contentsLines.push(`• Dispensation Certificate`)
      }
      if (finalResult.dsgBlob) {
        contentsLines.push(`• DSG Certificate (1/96)`)
      }
      for (const plan of planSet.plans) contentsLines.push(`• ${plan.label}`)
      if (dsgUpdate) contentsLines.push(`• The DSG Certificate was brought up to date and dated today: "${dsgUpdate.now}" (it read "${dsgUpdate.was}")`)
      if (comparisonAnnexure) contentsLines.push('• Annexure A: method of the Beacon Comparison')
      for (const e of collected.enclosures) contentsLines.push(`• ${e.label}: ${e.name} (${e.pages} page${e.pages === 1 ? '' : 's'})`)
      contentsLines.push(...finalResult.checklistNotes ?? [])
      for (const n of collected.replaced) contentsLines.push(`• Left out, replaced by a later upload: ${n}`)
      for (const w of planSet.warnings) contentsLines.push(`• ⚠ ${w}`)
      for (const w of alignmentNotes) contentsLines.push(`• ⚠ SI 727, Section 16(5): ${w}`)
      notifySuccess(`Saved as ${finalResult.fileName ?? 'the Complete Survey Record'} in ${finalResult.filePath}`, {
        title: 'Complete survey record generated',
        details: contentsLines.map((l: string) => l.replace(/^•\s*/, '')),
        sticky: true,
      })
    } else if (finalResult.pdfBlob) {
      console.log('[ComprehensivePDF] 📥 Downloading PDF...')
      const url = URL.createObjectURL(finalResult.pdfBlob)
      const a = document.createElement('a')
      a.href = url
      a.download = finalResult.fileName ?? 'Complete_Survey_Record.pdf'
      a.click()
      URL.revokeObjectURL(url)
    }

    // Save each section of the record as its own file for independent retrieval.
    if (workingDirectory && result.sections && finalResult.areasOnlyBlob) {
      const calibration = siteCalibrationFrom(workflowState)
      let calibrationBlob: Blob | undefined
      if (calibration) {
        calibrationBlob = generateCalibrationReportPDF(calibration, {
          surveyorName: surveyorInfo?.name || undefined,
          projectTitle: props.projectInfo?.surveyDescription || undefined,
        }).blob
      }
      const split = await saveSurveyRecordSections({
        workingDirectory,
        sections: {
          fieldBook: result.sections.fieldBook,
          coordinateList: result.sections.coordinateList,
          calculations: result.sections.calculations,
          areas: finalResult.areasOnlyBlob,
          beaconComparison: result.sections.beaconComparison,
          reportOnSurvey: finalResult.narrativeBlob,
          dsgCertificate: finalResult.dsgBlob,
          calibration: calibrationBlob,
        },
      });
      if (split.failed.length) {
        console.warn('[ComprehensivePDF] ⚠️ Some record sections did not save:',
          split.failed.map(f => `${f.label}: ${f.error}`).join('; '));
      }
    }

    console.log('[ComprehensivePDF] ✅ Complete Survey Record generation complete')
    return true
    
  } catch (error: any) {
    if (isCancelled(error)) {
      notifyWarning('Nothing was saved. Generate again when you are ready.', { title: 'Generation cancelled' })
      return
    }
    console.error('[ComprehensivePDF] ❌ Complete Survey Record generation failed:', error)
    notifyError(`Complete Survey Record generation failed: ${error.message}`)
  } finally {
    stopElapsed()
    generationAbort.value = null
    savingStarted.value = false
    isExporting.value = false
  }
}

// Raster GeoPDF Export Function (DEPRECATED - kept for backward compatibility)
async function exportGeoPDF() {
  console.log('[SurveyPlanMap] 🌍 Starting Raster GeoPDF export (DEPRECATED)...')
  console.log('[SurveyPlanMap] ⚠️ Consider using generatePlanDocuments() for true vector output')
  isExporting.value = true
  
  try {
    if (!map.value) throw new Error('Map not initialized')
    if (!outsideFigureData.value) throw new Error('Outside Figure data required for georeferencing')
    
    // Overlays removed (WYSIWYG system removed)
    
    // CRITICAL: Use the EXACT same capture logic as Professional PDF Export
    console.log('[SurveyPlanMap] 📸 Capturing map using Professional PDF Export technique...')
    
    let mapImage = ''
    const rasterLayerIds = ['satellite-layer', 'osm-layer']
    const previousRasterVisibility = new Map<string, string>()
    
    // Store original label and symbol sizes for restoration
    const exportSymbolLayersToSize = [
      'stand-labels-layer',
      'parcel-labels-layer',
      'beacon-labels-inside-layer',
      'beacon-labels-outside-layer',
      'edge-annotations-layer'
    ]
    const exportPrevTextSize = new Map<string, any>()
    const exportPrevHaloWidth = new Map<string, any>()
    
    const beaconCircleLayers = ['beacons-circle-shared', 'beacons-circle-all']
    const beaconDotLayers = ['beacons-dot-found-shared', 'beacons-dot-found-all']
    const exportPrevCircleRadius = new Map<string, any>()
    const exportPrevCircleStrokeWidth = new Map<string, any>()
    const exportPrevDotRadius = new Map<string, any>()
    
    try {
      // 1. Increase label sizes for visibility (same as Professional PDF Export)
      const minLabelPx = 14 // Readable label size
      exportSymbolLayersToSize.forEach(id => {
        if (map.value!.getLayer(id)) {
          exportPrevTextSize.set(id, map.value!.getLayoutProperty(id, 'text-size'))
          exportPrevHaloWidth.set(id, map.value!.getPaintProperty(id, 'text-halo-width'))
          map.value!.setLayoutProperty(id, 'text-size', minLabelPx)
          map.value!.setPaintProperty(id, 'text-halo-width', Math.max(1.2, minLabelPx * 0.12))
        }
      })
      
      // 2. Increase beacon sizes for visibility (same as Professional PDF Export)
      const beaconRadiusPx = 6 // Visible beacon size
      beaconCircleLayers.forEach(id => {
        if (map.value!.getLayer(id)) {
          exportPrevCircleRadius.set(id, map.value!.getPaintProperty(id, 'circle-radius'))
          exportPrevCircleStrokeWidth.set(id, map.value!.getPaintProperty(id, 'circle-stroke-width'))
          map.value!.setPaintProperty(id, 'circle-radius', beaconRadiusPx)
          map.value!.setPaintProperty(id, 'circle-stroke-width', Math.max(1, beaconRadiusPx * 0.15))
        }
      })
      
      beaconDotLayers.forEach(id => {
        if (map.value!.getLayer(id)) {
          exportPrevDotRadius.set(id, map.value!.getPaintProperty(id, 'circle-radius'))
          map.value!.setPaintProperty(id, 'circle-radius', beaconRadiusPx * 0.35)
        }
      })
      
      // 3. Hide raster basemap layers
      rasterLayerIds.forEach(id => {
        if (map.value!.getLayer(id)) {
          previousRasterVisibility.set(id, map.value!.getLayoutProperty(id, 'visibility') || 'visible')
          map.value!.setLayoutProperty(id, 'visibility', 'none')
        }
      })
      
      // 4. Set white background
      if (map.value!.getLayer('background')) {
        map.value!.setPaintProperty('background', 'background-color', '#ffffff')
      }
      
      // 5. Wait until MapLibre is fully rendered
      await new Promise<void>(resolve => {
        map.value!.once('idle', () => resolve())
        map.value!.triggerRepaint()
      })
      
      // 6. Capture directly using toDataURL
      mapImage = map.value!.getCanvas().toDataURL('image/png')
      
      console.log('[SurveyPlanMap] ✅ Map captured:', {
        size: `${(mapImage.length / 1024).toFixed(2)} KB`,
        hasContent: mapImage.length > 1000
      })
      
    } finally {
      // 7. Restore label sizes
      exportSymbolLayersToSize.forEach(id => {
        if (map.value!.getLayer(id)) {
          if (exportPrevTextSize.has(id)) map.value!.setLayoutProperty(id, 'text-size', exportPrevTextSize.get(id))
          if (exportPrevHaloWidth.has(id)) map.value!.setPaintProperty(id, 'text-halo-width', exportPrevHaloWidth.get(id))
        }
      })
      
      // 8. Restore beacon sizes
      beaconCircleLayers.forEach(id => {
        if (map.value!.getLayer(id)) {
          if (exportPrevCircleRadius.has(id)) map.value!.setPaintProperty(id, 'circle-radius', exportPrevCircleRadius.get(id))
          if (exportPrevCircleStrokeWidth.has(id)) map.value!.setPaintProperty(id, 'circle-stroke-width', exportPrevCircleStrokeWidth.get(id))
        }
      })
      
      beaconDotLayers.forEach(id => {
        if (map.value!.getLayer(id)) {
          if (exportPrevDotRadius.has(id)) map.value!.setPaintProperty(id, 'circle-radius', exportPrevDotRadius.get(id))
        }
      })
      
      // 9. Restore raster layers
      rasterLayerIds.forEach(id => {
        if (map.value!.getLayer(id) && previousRasterVisibility.has(id)) {
          map.value!.setLayoutProperty(id, 'visibility', previousRasterVisibility.get(id)!)
        }
      })
      
      // 10. Restore background color
      if (map.value!.getLayer('background')) {
        map.value!.setPaintProperty('background', 'background-color', '#f0f0f0')
      }
    }
    

    
    // 2. Get extent from Outside Figure
    const extent = {
      minX: outsideFigureData.value.constants.x,
      maxX: outsideFigureData.value.constants.x,
      minY: outsideFigureData.value.constants.y,
      maxY: outsideFigureData.value.constants.y
    }
    
    // Calculate actual extent from all edges
    outsideFigureData.value.edges.forEach((edge: any) => {
      extent.minX = Math.min(extent.minX, edge.x)
      extent.maxX = Math.max(extent.maxX, edge.x)
      extent.minY = Math.min(extent.minY, edge.y)
      extent.maxY = Math.max(extent.maxY, edge.y)
    })
    
    console.log('[SurveyPlanMap] 📐 Extent:', extent)
    
    // 3. Prepare metadata
    const metadata = {
      title: `Survey Plan - ${props.projectInfo.designation || 'Project'}`,
      surveyor: config.value.surveyorName,
      date: config.value.surveyDate,
    surveyedIn: surveyedInText() || undefined,
      designation: props.projectInfo.designation,
      surveyOf:
        composeSurveySource(props.projectInfo.township, props.projectInfo.parentProperty)
        || props.projectInfo.surveyOf
        || '',
      district: props.projectInfo.district,
      township: props.projectInfo.township
    }
    
    // 4. Generate GeoPDF via backend
    console.log('[SurveyPlanMap] 🔧 Calling GeoPDF service...')
    // Cape Lo projection: EPSG:22291 for Lo 31, EPSG:22289 for Lo 29, etc.
    const epsgCode = `EPSG:${22260 + parseInt(config.value.centralMeridian || '31')}`
    console.log('[SurveyPlanMap] 📍 Projection:', epsgCode)
    
    const pdfBlob = await generateGeoPDF({
      mapImage,
      extent,
      projection: epsgCode,
      metadata
    })
    
    // 5. Download
    const filename = `geopdf-${props.projectId}-${Date.now()}.pdf`
    downloadBlob(pdfBlob, filename)
    
    console.log('[SurveyPlanMap] ✅ GeoPDF export complete')
    notifySuccess('GeoPDF generated! Open in Adobe Reader and click the map to see coordinates.')
    emit('export-complete', { format: 'geopdf', filename })
    
  } catch (error: any) {
    console.error('[SurveyPlanMap] ❌ GeoPDF export failed:', error)
    

    
    // If error response is a Blob, parse it as JSON
    let errorDetails = error?.response?.data
    if (errorDetails instanceof Blob) {
      try {
        const text = await errorDetails.text()
        errorDetails = JSON.parse(text)
        console.error('[SurveyPlanMap] Parsed error response:', errorDetails)
      } catch (e) {
        console.error('[SurveyPlanMap] Failed to parse error blob:', e)
      }
    }
    
    const errorMsg = errorDetails?.message || error?.message || 'Unknown error'
    const stderr = errorDetails?.stderr || ''
    const stdout = errorDetails?.stdout || ''
    const stack = errorDetails?.stack || ''
    
    console.error('[SurveyPlanMap] Error message:', errorMsg)
    console.error('[SurveyPlanMap] STDERR:', stderr)
    console.error('[SurveyPlanMap] STDOUT:', stdout)
    console.error('[SurveyPlanMap] Stack:', stack)
    
    notifyError(errorMsg, { title: 'Failed to generate GeoPDF' })
  } finally {
    isExporting.value = false
  }
}

// Export functions
async function exportToPDF() {
  isExporting.value = true
  
  try {
    console.log('[SurveyPlanMap] 📄 Starting PDF export...')
    
    // Capture the entire map canvas container
    if (!mapCanvasContainer.value) throw new Error('Map canvas container not found')
    
    console.log('[SurveyPlanMap] 📸 Capturing map and overlays...')
    const canvas = await html2canvas(mapCanvasContainer.value, {
      useCORS: true,
      allowTaint: true,
      backgroundColor: '#ffffff',
      scale: 2, // Higher resolution
      logging: false
    })
    
    const imgData = canvas.toDataURL('image/png')
    
    // Determine page size based on sheet size
    let pageFormat: [number, number] = [210, 297] // A4 default
    let orientation: 'portrait' | 'landscape' = 'landscape'
    
    if (intelligentPreview.value) {
      const sheet = intelligentPreview.value.layout.sheet
      pageFormat = [sheet.width, sheet.height]
      orientation = sheet.width > sheet.height ? 'landscape' : 'portrait'
    }
    
    console.log('[SurveyPlanMap] 📋 Creating PDF:', { pageFormat, orientation })
    
    // Create PDF
    const pdf = new jsPDF({
      orientation,
      unit: 'mm',
      format: pageFormat
    })
    
    const pageWidth = pdf.internal.pageSize.getWidth()
    const pageHeight = pdf.internal.pageSize.getHeight()
    
    // Add captured image
    pdf.addImage(imgData, 'PNG', 0, 0, pageWidth, pageHeight)
    
    // Save
    const filename = `survey-plan-${props.projectInfo.designation || props.projectId}-${Date.now()}.pdf`
    pdf.save(filename)
    
    console.log('[SurveyPlanMap] ✅ PDF exported:', filename)
    
    emit('export-complete', { format: 'pdf', filename })
  } catch (error) {
    console.error('[SurveyPlanMap] ❌ PDF export error:', error)
    notifyError(`Failed to export PDF: ${error.message}`)
  } finally {
    isExporting.value = false
  }
}

async function exportToPNG() {
  isExporting.value = true
  
  try {
    const canvas = map.value?.getCanvas()
    if (!canvas) throw new Error('Map canvas not found')
    
    const filename = `survey-plan-${props.projectId}-${Date.now()}.png`
    
    canvas.toBlob((blob) => {
      if (!blob) return
      
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      a.click()
      URL.revokeObjectURL(url)
      
      emit('export-complete', { format: 'png', filename })
    })
  } catch (error) {
    console.error('PNG export error:', error)
    notifyError('Failed to export PNG')
  } finally {
    isExporting.value = false
  }
}

/**
 * Export Survey Plan Summary PDF
 * Generates a reference document with survey details, printing specs, and scale verification
 */
async function exportSurveyPlanSummary() {
  console.log('[SurveyPlanMap] 📋 Generating Survey Plan Summary...')
  isExporting.value = true
  
  try {
    // Get paper dimensions based on selected sheet size (real SI 727
    // Section 62(1) sizes — single source of truth in app-shared).
    const paperDimensionsMap: Record<string, { width: number; height: number }> = Object.fromEntries(
      SI727_GENERAL_PLAN_SHEET_SIZES.map((s) => [s.name, { width: s.width, height: s.height }])
    )
    
    // Get selected sheet and scale from config
    const sheetConfig = config.value.sheetSize || 'auto'
    const scaleConfig = config.value.scale || 'auto'
    
    // Default to SI727_800x500 for auto (most common survey plan size)
    const selectedSheet = sheetConfig === 'auto' ? 'SI727_800x500' : sheetConfig
    
    // Get scale value
    const selectedScale = scaleConfig === 'auto' ? '1:2000' : scaleConfig
    const scaleValue = parseInt(selectedScale.split(':')[1]) || 2000
    const paperDims = paperDimensionsMap[selectedSheet] || { width: 500, height: 400 }
    
    // Calculate outside figure vertices string
    const outsideFigure = outsideFigureData.value
    let verticesStr = ''
    if (outsideFigure && outsideFigure.edges && outsideFigure.edges.length > 0) {
      const beaconNames = outsideFigure.edges.map((e: any) => e.pointId || e.constant || e.label).filter(Boolean)
      if (beaconNames.length > 0) {
        // Add closing beacon if not already there
        if (beaconNames[0] !== beaconNames[beaconNames.length - 1]) {
          beaconNames.push(beaconNames[0])
        }
        verticesStr = beaconNames.join(', ')
      }
    }
    
    // Prepare summary data
    const summaryData: SurveyPlanSummaryData = {
      // Survey details
      designation: props.projectInfo.designation || props.projectInfo.surveyOf || 'N/A',
      district: props.projectInfo.district || 'N/A',
      township: props.projectInfo.township,
      surveyDate: props.projectInfo.surveyDate || new Date().toISOString().split('T')[0],
      
      // Plan details
      standCount: parcels.value.filter(p => 
        !p.designation?.toLowerCase().includes('outside figure') &&
        !p.stand?.toLowerCase().includes('outside figure')
      ).length,
      totalArea: totalArea.value,
      beaconCount: coordinatePoints.value.length,
      outsideFigureVertices: verticesStr || undefined,
      
      // Printing details
      scale: selectedScale,
      scaleValue: scaleValue,
      paperSize: selectedSheet,
      paperDimensions: paperDims,
      orientation: exportOptions.value.orientation || 'landscape',
      
      // Surveyor details
      surveyorName: config.value.surveyorName || props.projectInfo.surveyorName || 'N/A',
      licenseNumber: config.value.licenseNumber || props.projectInfo.licenseNumber || 'N/A',
      firm: props.projectInfo.firm,
      address: props.projectInfo.address
    }
    
    console.log('[SurveyPlanMap] 📋 Summary data:', summaryData)
    
    // Generate PDF
    const { pdf, pageCount } = await generateSurveyPlanSummaryPDF(summaryData)
    
    // Download
    const filename = `survey-plan-summary-${props.projectId}-${Date.now()}.pdf`
    const url = URL.createObjectURL(pdf)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    a.click()
    URL.revokeObjectURL(url)
    
    console.log(`[SurveyPlanMap] ✅ Summary PDF exported: ${filename} (${pageCount} pages)`)
    emit('export-complete', { format: 'summary-pdf', filename })
    
  } catch (error: any) {
    console.error('[SurveyPlanMap] ❌ Summary PDF export failed:', error)
    notifyError(`Failed to generate summary PDF: ${error?.message || 'Unknown error'}`)
  } finally {
    isExporting.value = false
  }
}

// Utility functions
// formatAreaSquareMetres is now replaced by formatAreaCompact from areaFormatting.ts
function formatAreaSquareMetres(areaM2: number): string {
  return formatAreaCompact(areaM2)
}

// formatArea and bankersRound are now imported from areaFormatting.ts
// This ensures consistent banker's rounding across the entire application

function formatDate(dateStr: string): string {
  return formatDateDDMMYYYY(new Date(dateStr))
}

function calculateStandCount(designation: string): number {
  // Calculate the number of stands from a designation string
  // Examples:
  // "2283-2293" → 11 stands
  // "2283-2293, 2309-2315" → 18 stands
  // "2835" → 1 stand
  
  if (!designation) return 0
  
  // Extract all stand numbers and ranges
  // Match patterns like "2283-2293" or "2835"
  const rangePattern = /(\d+)(?:\s*-\s*(\d+))?/g
  let totalCount = 0
  let match
  
  while ((match = rangePattern.exec(designation)) !== null) {
    const start = parseInt(match[1])
    const end = match[2] ? parseInt(match[2]) : start
    
    // Calculate count for this range (inclusive)
    const rangeCount = end - start + 1
    totalCount += rangeCount
  }
  
  return totalCount
}

function formatDescriptionLine(projectInfo: any, parcelCount: number): string {
  // Format the description line according to SI 727
  // Example: "Widdicombe Township comprising 60 stands and public places"
  
  const township = projectInfo.township || 'Township'
  
  // Try to calculate from surveyOf or designation first
  let count = 0
  
  if (projectInfo.surveyOf) {
    count = calculateStandCount(projectInfo.surveyOf)
  } else if (projectInfo.designation) {
    count = calculateStandCount(projectInfo.designation)
  }
  
  // Fall back to parcelCount if calculation yields 0
  if (count === 0) {
    count = parcelCount || 0
  }
  
  return `${township} comprising ${count} stand${count !== 1 ? 's' : ''} and public places`
}

function formatLocationLine(projectInfo: any): string {
  // Format the location line according to SI 727
  // Example: "being the whole/the remainder/a portion* of Subdivision A"
  // "of Widdicombe, situate in the district of Salisbury."
  
  const subdivision = projectInfo.subdivision || ''
  const locationDetail = projectInfo.locationDetail || projectInfo.township || ''
  const district = projectInfo.district || 'District'
  
  let line = 'being '
  
  // Add subdivision if available
  if (subdivision) {
    line += `the whole/the remainder/a portion* of ${subdivision}`
  } else {
    line += 'the whole/the remainder/a portion*'
  }
  
  // Add location detail
  if (locationDetail && locationDetail !== subdivision) {
    line += ` of ${locationDetail}`
  }
  
  // Add district
  line += `, situate in the district of ${district}.`
  
  return line
}

/** "November and December 2026" when the field work ran into a later month, else '' (the date's own month prints). */
function surveyedInText(): string {
  return surveyMonthsText(props.projectInfo.surveyDate || config.value.surveyDate, props.workflowState?.surveyorInfo?.surveyDateEnd)
}

function formatSurveyStatement(): string {
  const months = surveyedInText()
  if (months) return `Surveyed in ${months} by me`
  // Format: "Surveyed in February 2021 by me"
  const surveyDate = props.projectInfo.surveyDate || config.value.surveyDate
  
  if (!surveyDate) {
    return 'Surveyed in [Month] [Year] by me'
  }
  
  try {
    const date = new Date(surveyDate)
    const month = date.toLocaleString('en-US', { month: 'long' })
    const year = date.getFullYear()
    
    return `Surveyed in ${month} ${year} by me`
  } catch (error) {
    console.error('[SurveyStatement] Error formatting date:', error)
    return 'Surveyed in [Month] [Year] by me'
  }
}

/**
 * Filter beacons for Beacon Description table
 * Includes: beacons inside polygon + beacons within 5m buffer + found beacons + calculated beacons
 * Uses point-in-polygon test and distance calculation for buffer zone
 */
function filterBeaconsWithinExtent(
  points: any[], 
  outsideFigureData: any | null
): any[] {
  console.log('[BeaconFilter] 🚀 FUNCTION CALLED - Version 2026-01-03-23:21-SPATIAL-FILTER')
  console.log('[BeaconFilter] 📊 Input:', {
    pointCount: points.length,
    hasOutsideFigure: !!outsideFigureData,
    hasEdges: !!outsideFigureData?.edges,
    edgeCount: outsideFigureData?.edges?.length || 0
  })
  
  if (!outsideFigureData || !outsideFigureData.edges || outsideFigureData.edges.length === 0) {
    console.log('[BeaconFilter] ⚠️ No Outside Figure data - including all beacons')
    return points
  }
  
  // Build polygon ring from Outside Figure edges
  // Cape Lo coordinates: Y=Westing, X=Southing
  // CRITICAL: Check what coordinate order the edges actually have
  console.log('[BeaconFilter] 🔍 First edge from outsideFigureData:', {
    edge: outsideFigureData.edges[0],
    y: outsideFigureData.edges[0].y,
    x: outsideFigureData.edges[0].x
  })
  
  // The isPointInRing function uses generic x,y variables but the algorithm is coordinate-system agnostic
  // We keep the original [y, x] order that was working for point-in-polygon test
  const polygonRing: Array<[number, number]> = outsideFigureData.edges.map((e: any) => [e.y, e.x])
  
  // Close the ring if not already closed
  const first = polygonRing[0]
  const last = polygonRing[polygonRing.length - 1]
  if (first[0] !== last[0] || first[1] !== last[1]) {
    polygonRing.push([first[0], first[1]])
  }
  
  console.log('[BeaconFilter] 📐 Outside Figure polygon (Cape Lo Y,X):', {
    vertices: polygonRing.length,
    firstPoint: `Y=${polygonRing[0][0].toFixed(2)}, X=${polygonRing[0][1].toFixed(2)}`,
    lastPoint: `Y=${polygonRing[polygonRing.length - 1][0].toFixed(2)}, X=${polygonRing[polygonRing.length - 1][1].toFixed(2)}`,
    bufferZone: '50 meters'
  })
  
  const BUFFER_DISTANCE = 50.0 // 50 meters buffer zone to include beacons along Outside Figure edges
  
  // Helper function to calculate distance from point to line segment
  // Proven implementation from backend pdfkitGeoPDF.js
  // CRITICAL: Both point and segments must use same coordinate order [y, x]
  const pointToLineDistance = (point: [number, number], lineStart: [number, number], lineEnd: [number, number]): number => {
    const [py, px] = point
    const [y1, x1] = lineStart
    const [y2, x2] = lineEnd
    
    // Vector from line start to end
    const dy = y2 - y1
    const dx = x2 - x1
    const lineLengthSquared = dy * dy + dx * dx
    
    if (lineLengthSquared === 0) {
      // Line segment is a point
      const distY = py - y1
      const distX = px - x1
      return Math.sqrt(distY * distY + distX * distX)
    }
    
    // Calculate projection parameter t
    const t = Math.max(0, Math.min(1, ((py - y1) * dy + (px - x1) * dx) / lineLengthSquared))
    
    // Find closest point on line segment
    const closestY = y1 + t * dy
    const closestX = x1 + t * dx
    
    // Return distance to closest point
    const distY = py - closestY
    const distX = px - closestX
    return Math.sqrt(distY * distY + distX * distX)
  }
  
  // Filter beacons: interior + within buffer + found + calculated
  const filteredPoints = points.filter((point, index) => {
    const x = point.x  // Cape Lo X (Southing)
    const y = point.y  // Cape Lo Y (Westing)
    const desc = (point.description || '').toLowerCase()
    const status = (point.status || '').toLowerCase()
    
    // Debug first 3 beacons to see coordinate values
    if (index < 3) {
      console.log(`[BeaconFilter] 🔍 Testing beacon ${point.name}:`, {
        y: y,
        x: x,
        testPoint: [y, x],
        description: point.description,
        status: point.status
      })
    }
    
    // Always include found beacons (existing reference points)
    const isFound = desc.includes('found') || status === 'f' || status.includes('found')
    
    // Always include calculated beacons (mathematical points, not physically beaconed)
    const isCalculated = status === 'c' || status === 'calc' || status.includes('calculated') || 
                        desc.includes('calculated') || desc.includes('not beaconed')
    
    if (isFound) {
      console.log(`[BeaconFilter] ✅ Including FOUND beacon ${point.name} (regardless of location)`)
      return true
    }
    
    if (isCalculated) {
      console.log(`[BeaconFilter] ✅ Including CALCULATED beacon ${point.name} (regardless of location)`)
      return true
    }
    
    // Check if inside the polygon using proven backend algorithm
    const isInside = isPointInPolygon([y, x], polygonRing)
    
    if (isInside) {
      return true
    }
    
    // Not inside - check if within buffer of polygon boundary
    let minDistance = Infinity
    for (let i = 0; i < polygonRing.length - 1; i++) {
      const dist = pointToLineDistance([y, x], polygonRing[i], polygonRing[i + 1])
      minDistance = Math.min(minDistance, dist)
    }
    
    const isWithinBuffer = minDistance <= BUFFER_DISTANCE
    
    if (isWithinBuffer) {
      console.log(`[BeaconFilter] ✅ Including ${point.name}: within ${minDistance.toFixed(2)}m buffer (outside polygon)`)
      return true
    }
    
    console.log(`[BeaconFilter] ❌ Excluded ${point.name}: ${minDistance.toFixed(2)}m from boundary (outside ${BUFFER_DISTANCE}m buffer)`)
    return false
  })
  
  console.log(`[BeaconFilter] ✅ Filtered: ${filteredPoints.length}/${points.length} beacons (interior + ${BUFFER_DISTANCE}m buffer + found + calculated)`)
  
  return filteredPoints
}

/**
 * Filter beacon labels to only include those within the Outside Figure polygon
 * Beacon labels have coordinates in Cape Lo format
 */
function filterBeaconLabelsWithinOutsideFigure(
  beaconLabels: any[],
  outsideFigureData: any | null
): any[] {
  if (!outsideFigureData || !outsideFigureData.edges || outsideFigureData.edges.length === 0) {
    console.log('[BeaconLabelFilter] ⚠️ No Outside Figure data - including all beacon labels')
    return beaconLabels
  }
  
  // Build polygon ring from Outside Figure edges (Cape Lo coordinates: Y=Westing, X=Southing)
  const polygonRing: Array<[number, number]> = outsideFigureData.edges.map((e: any) => [e.y, e.x])
  
  // Close the ring if not already closed
  const first = polygonRing[0]
  const last = polygonRing[polygonRing.length - 1]
  if (first[0] !== last[0] || first[1] !== last[1]) {
    polygonRing.push([first[0], first[1]])
  }
  
  console.log('[BeaconLabelFilter] 📐 Outside Figure polygon (Cape Lo Y,X):', {
    vertices: polygonRing.length,
    firstPoint: `Y=${polygonRing[0][0].toFixed(2)}, X=${polygonRing[0][1].toFixed(2)}`,
    lastPoint: `Y=${polygonRing[polygonRing.length - 1][0].toFixed(2)}, X=${polygonRing[polygonRing.length - 1][1].toFixed(2)}`
  })
  
  // Filter beacon labels: only those inside the polygon
  const filteredLabels = beaconLabels.filter(label => {
    // Beacon labels have coordinates property with x, y in Cape Lo
    const x = label.coordinates?.x || label.x
    const y = label.coordinates?.y || label.y
    
    if (x === undefined || y === undefined) {
      console.warn('[BeaconLabelFilter] ⚠️ Beacon label missing coordinates:', label)
      return false
    }
    
    // Check if point is inside the polygon
    const isInside = isPointInRing([x, y], polygonRing)
    
    if (!isInside) {
      console.log(`[BeaconLabelFilter] ❌ Excluded label ${label.name || label.beaconName}: (${x.toFixed(2)}, ${y.toFixed(2)}) outside polygon`)
    }
    
    return isInside
  })
  
  console.log(`[BeaconLabelFilter] ✅ Filtered: ${filteredLabels.length}/${beaconLabels.length} beacon labels (inside polygon only)`)
  
  return filteredLabels
}

function formatBeaconDescriptionGroups(points: any[]): Array<{ points: string; description: string }> {
  // Format beacon descriptions according to SI 727 template
  // Example from template:
  // M5, M6, M7, M8, M9 : Not beaconed
  // ZE, ZD             : 50mm Iron Pipe in Concrete
  // Others             : 12mm iron peg
  
  if (!points || points.length === 0) {
    return [{ points: 'All', description: '12mm iron peg' }]
  }
  
  console.log('[BeaconDescription] 📊 Analyzing beacons from database...')
  console.log(`[BeaconDescription] Total beacons: ${points.length}`)
  
  // Classify beacons by their NAME pattern to determine beacon type
  // This is a heuristic based on common cadastral naming conventions
  const beaconTypeGroups: Map<string, string[]> = new Map()
  
  points.forEach(point => {
    const name = point.name || ''
    let beaconType = ''
    
    // Classify based on naming patterns
    // M-series typically = Not beaconed (monument points)
    // Single letter + number (P2, Z1, etc.) or multi-letter codes (ZE, ZD) = Special markers
    // Numeric with letter suffix (2283A, 2284B) = Standard concrete beacons
    
    if (point.notBeaconed === true || isCalculatedPoint(point)) {
      // A point a figure cut creates: a position, not a beacon
      beaconType = 'Not beaconed'
    } else if (name.match(/^M\d+/i)) {
      // M5, M6, M7, M8, M9 = Not beaconed
      beaconType = 'Not beaconed'
    } else if (name.match(/^[A-Z]\d+$/i) || name.match(/^[A-Z]{2,}$/i)) {
      // P2, Z1, ZE, ZD = Special markers (single letter + number OR multi-letter codes)
      beaconType = '50mm Iron Pipe in Concrete'
    } else {
      // 2283A, 2283L, N1, etc. = Standard concrete beacons (default)
      beaconType = '12mm iron peg'
    }
    
    if (!beaconTypeGroups.has(beaconType)) {
      beaconTypeGroups.set(beaconType, [])
    }
    beaconTypeGroups.get(beaconType)!.push(name)
  })
  
  // Log statistics
  console.log('[BeaconDescription] 📈 Beacon type classification:')
  const sortedTypes = Array.from(beaconTypeGroups.entries())
    .sort((a, b) => b[1].length - a[1].length) // Sort by count descending
  
  sortedTypes.forEach(([type, names]) => {
    console.log(`  - "${type}": ${names.length} beacons`)
    console.log(`    Points: ${names.slice(0, 10).join(', ')}${names.length > 10 ? '...' : ''}`)
  })
  
  // Find the most common type (this becomes "Others")
  const mostCommonType = sortedTypes[0]?.[0] || '12mm iron peg'
  const mostCommonCount = sortedTypes[0]?.[1].length || 0
  
  console.log(`[BeaconDescription] 🎯 Most common type: "${mostCommonType}" (${mostCommonCount} beacons)`)
  
  // Build result array
  const result: Array<{ points: string; description: string }> = []
  
  // First, add all unique types (not the most common one)
  beaconTypeGroups.forEach((pointNames, beaconType) => {
    if (beaconType !== mostCommonType) {
      // This is a unique type - list the specific beacons
      const pointsStr = pointNames.join(', ')
      result.push({
        points: pointsStr,
        description: beaconType
      })
      console.log(`[BeaconDescription] ✅ Unique group: ${pointsStr} → "${beaconType}"`)
    }
  })
  
  // Finally, add "Others" for the most common type
  if (beaconTypeGroups.has(mostCommonType)) {
    result.push({
      points: 'Others',
      description: mostCommonType
    })
    console.log(`[BeaconDescription] ✅ Others group: ${mostCommonCount} beacons → "${mostCommonType}"`)
  }
  
  console.log(`[BeaconDescription] 📋 Final output: ${result.length} groups`)
  
  return result
}

// Watch for overlay scaling changes (removed - overlayScaling computed removed)
// watch(overlayScaling, (newScaling) => {
//   if (newScaling && intelligentPreview.value) {
//     console.log('[SurveyPlanMap] Adaptive Overlay Scaling Updated:')
//     console.log('  North Arrow:', {
//       size: newScaling.northArrow?.size,
//       fontSize: newScaling.northArrow.fontSize
//     })
//   }
// }, { deep: true })

// ⭐ Watch for intelligentPreview changes to update geocoded layout when scale changes
watch(intelligentPreview, (newPreview, oldPreview) => {
  if (!newPreview || !map.value) return
  
  // Check if scale changed
  const newScale = newPreview.scale?.denominator
  const oldScale = oldPreview?.scale?.denominator
  
  if (newScale !== oldScale) {
    console.log('[SurveyPlanMap] 📐 Scale changed:', { from: oldScale, to: newScale })
    console.log('[SurveyPlanMap] 🗺️ Recalculating geocoded layout...')
    
    // Update geocoded layout with new scale
    nextTick(() => {
      addLayoutGuidesToMap()
    })
  }
}, { deep: true })

// Helper: Banker's rounding (round half to even) - Zimbabwe SGO requirement
// MUST be defined BEFORE outsideFigureData computed property
function bankersRound(value: number, decimals: number): number {
  // Fifth frontend copy. It compared the IEEE 754 remainder with `=== 0.5`,
  // which essentially never matches, so ties silently fell through to
  // Math.round and disagreed with the backend by a centimetre. Delegates to the
  // shared rule (utils/dms.ts) that matches app-backend/src/utils/zim-geo.js.
  return sharedBankersRound(value, decimals)
}

// Helper: Convert decimal degrees to DMS format with banker's rounding
// Matches backend's roundBearingSouth logic for consistency
// @param decimal - bearing in decimal degrees
// @param distance - edge distance in meters (determines seconds resolution)
function decimalToDMS(decimal: number | undefined, distance: number = 0): string {
  if (decimal === undefined || decimal === null || isNaN(decimal)) {
    return '---'
  }
  
  // ⭐ SECONDS RESOLUTION: Same rule as backend (compute.js)
  // <6000m uses 10" resolution, >=6000m uses 1" resolution
  const secRes = distance < 6000 ? 10 : 1
  
  // Convert to total seconds
  const absolute = Math.abs(decimal)
  const totalSeconds = absolute * 3600
  
  // Round to nearest resolution using banker's rounding
  const roundedSeconds = bankersRound(totalSeconds / secRes, 0) * secRes
  
  // Convert back to DMS
  let degrees = Math.floor(roundedSeconds / 3600)
  let minutes = Math.floor((roundedSeconds - degrees * 3600) / 60)
  let seconds = roundedSeconds - degrees * 3600 - minutes * 60
  
  // Normalize
  if (seconds >= 60) { seconds -= 60; minutes += 1 }
  if (minutes >= 60) { minutes -= 60; degrees += 1 }
  if (degrees >= 360) { degrees = degrees % 360 }
  
  return `${degrees}°${minutes.toString().padStart(2, '0')}'${seconds.toString().padStart(2, '0')}"`
}

/**
 * Why there is no Outside Figure data, said precisely: the message used to be the same whether the
 * project had no Outside Figure, its parcels or coordinate points had not loaded, or the figure had not
 * been computed, and only the first is something the surveyor can fix by designating a parcel.
 */
function outsideFigureMissingReason(): string {
  const project = props.projectId ? `project ${props.projectId}` : 'no project'
  if (!props.projectId) return 'No project is open on this page. Reopen the plan from the project.'
  if (parcels.value.length === 0) {
    return `No parcels are loaded for ${project}. Reload the page; if it persists, the parcels did not load (see the console).`
  }
  if (!coordinatePoints.value || coordinatePoints.value.length === 0) {
    return `No coordinate points are loaded for ${project}. Reload the page; if it persists, the points did not load (see the console).`
  }
  const figure = parcels.value.find((p: any) =>
    p.designation?.toLowerCase().includes('outside figure') ||
    p.stand?.toLowerCase().includes('outside figure') ||
    p.metadata?.isOutsideFigure === true)
  if (!figure) {
    return `None of the ${parcels.value.length} parcels of ${project} is designated "Outside Figure". Designate one, then run Compute Area & Consistency.`
  }
  const edges = figure.metadata?.residuals?.edges?.length ?? 0
  const ring = figure.geom?.coordinates?.[0]?.length
  const verts = ring ? ring - 1 : 0
  const detail = `stored sides: ${edges}, outline vertices: ${verts}, geometry: ${figure.geom ? 'present' : 'missing'}`
  if (edges > 0 && verts > 0 && edges !== verts) {
    return `The Outside Figure of ${project} is out of date (${detail}). Run Compute Area & Consistency again, then generate the General Plan.`
  }
  return `The Outside Figure of ${project} could not be read (${detail}). Run Compute Area & Consistency, then generate the General Plan.`
}

// ⭐ Outside Figure Data - Computed property for traverse table
// ⭐ SINGLE SOURCE OF TRUTH: Uses metadata.residuals.edges from Area/Consistency computation
// This ensures Vue, PDF, and Area/Consistency all show IDENTICAL data
const outsideFigureData = computed(() => {
  console.log('[SurveyPlanMap] 🔍 Checking for Outside Figure parcel...')
  
  // ⭐ CRITICAL FIX: Return early if coordinate points aren't loaded yet
  // This prevents spam warnings during initial data loading
  if (!coordinatePoints.value || coordinatePoints.value.length === 0) {
    console.log('[SurveyPlanMap] ⏳ Coordinate points not loaded yet, skipping outside figure data computation')
    return null
  }
  
  // Find the "Outside Figure" parcel
  const outsideFigureParcel = parcels.value.find(p => 
    p.designation?.toLowerCase().includes('outside figure') ||
    p.stand?.toLowerCase().includes('outside figure') ||
    p.metadata?.isOutsideFigure === true
  )
  
  if (!outsideFigureParcel) {
    console.log('[SurveyPlanMap] ⚠️ No Outside Figure parcel found')
    return null
  }
  
  // ⭐ SINGLE SOURCE OF TRUTH: Use pre-computed edges from Area/Consistency
  // This is stored in metadata.residuals.edges after area computation
  // The data is stated from the northmost point, clockwise (app-shared/figureOrder.js), whatever order the figure was digitised in.
  const storedEdges = orderEdgesNorthClockwise(edgesAsListed(outsideFigureParcel.metadata?.residuals?.edges ?? [], coordinatePoints.value, decimalToDMS), decimalToDMS)
  
  // ⭐ STALE DETECTION: Compare geometry vertex count with stored edges
  // If they don't match, the metadata is outdated (geometry changed in QGIS)
  const parcelGeom = outsideFigureParcel.geom
  const geomVertexCount = parcelGeom?.coordinates?.[0]?.length ? parcelGeom.coordinates[0].length - 1 : 0 // -1 for closing point
  const storedEdgeCount = storedEdges?.length || 0
  const isMetadataStale = storedEdgeCount > 0 && geomVertexCount > 0 && storedEdgeCount !== geomVertexCount
  
  if (isMetadataStale) {
    console.log(`[SurveyPlanMap] ⚠️ STALE METADATA DETECTED: stored ${storedEdgeCount} edges vs geometry ${geomVertexCount} vertices`)
    console.log('[SurveyPlanMap] ⚠️ Please re-run "Compute Area & Consistency" for Outside Figure to update metadata')
  }
  
  if (storedEdges && Array.isArray(storedEdges) && storedEdges.length > 0 && !isMetadataStale) {
    console.log('[SurveyPlanMap] ✅ Using STORED edges from metadata.residuals.edges (single source of truth)')
    console.log('[SurveyPlanMap] 📊 Edge count:', storedEdges.length)
    
    // Helper to match vertex to coordinate point
    const findPointName = (vertexY: number, vertexX: number, isGenericFallback = false): string | null => {
      const tolerance = 2.0  // Increased tolerance for floating point precision issues
      let closestMatch = null
      let closestDist = Infinity
      
      // ⭐ CRITICAL FIX: If coordinate points aren't loaded, we can't match
      if (!coordinatePoints.value || coordinatePoints.value.length === 0) {
        console.warn(`[SurveyPlanMap] ⚠️ No coordinate points available for matching!`)
        return null
      }
      
      for (const cp of coordinatePoints.value) {
        // CRITICAL: Cape Lo coordinates - Y = Westing, X = Southing
        // coordinate_points table: cp.y = Westing, cp.x = Southing
        // stored edges: vertexY = Westing, vertexX = Southing
        const cpY = Number(cp.y)  // Westing
        const cpX = Number(cp.x)  // Southing
        const dist = Math.sqrt(Math.pow(cpY - vertexY, 2) + Math.pow(cpX - vertexX, 2))
        
        if (dist < closestDist) {
          closestDist = dist
          closestMatch = cp.name
        }
        
        if (dist < tolerance) {
          console.log(`[SurveyPlanMap] ✅ Matched vertex (${vertexY.toFixed(2)}, ${vertexX.toFixed(2)}) to ${cp.name} (dist: ${dist.toFixed(3)}m)`)
          return cp.name
        }
      }
      
      // ⭐ CRITICAL FIX: If we're trying to fix a generic fallback name, try with a larger tolerance
      if (isGenericFallback && closestMatch && closestDist < tolerance * 5) {
        console.log(`[SurveyPlanMap] ✅ Found close match for generic fallback: ${closestMatch} (${closestDist.toFixed(3)}m) with extended tolerance`)
        return closestMatch
      }
      
      console.log(`[SurveyPlanMap] ⚠️ No match for vertex (${vertexY.toFixed(2)}, ${vertexX.toFixed(2)}) - closest: ${closestMatch} (${closestDist.toFixed(3)}m)`)
      return null
    }
    
    // ⭐ CRITICAL FIX: Helper to detect generic fallback names like "PEGGINGA", "P1", etc.
    const isGenericFallbackName = (name: string): boolean => {
      if (!name) return true
      // Detect patterns like: PEGGINGA, PEGGINGB, STANDA, STANDB, P1, P2, A, B, etc.
      const genericPatterns = [
        /^PEGGING[A-Z]$/,           // PEGGINGA, PEGGINGB, etc.
        /^[A-Z]+[A-Z]$/,            // STANDA, STANDB, etc. (stand name + letter)
        /^P\d+$/,                   // P1, P2, etc.
        /^[A-Z]$/,                   // Single letters A, B, C...
        /^POINT\d+$/,               // POINT1, POINT2...
        /^BEACON\d+$/               // BEACON1, BEACON2...
      ]
      return genericPatterns.some(pattern => pattern.test(name))
    }
    
    // Format edges from stored data (matches Area/Consistency exactly)
    const formattedEdges = storedEdges.map((edge: any, index: number) => {
      // ⭐ ALWAYS use spatial matching to get correct beacon names from coordinate_points
      // This ensures we use the latest coordinate_points data, not stale metadata
      let fromName = null
      let toName = null
      
      // Match coordinates to coordinate points (single source of truth)
      if (edge.from?.y !== undefined && edge.from?.x !== undefined) {
        fromName = findPointName(edge.from.y, edge.from.x)
      }
      if (edge.to?.y !== undefined && edge.to?.x !== undefined) {
        toName = findPointName(edge.to.y, edge.to.x)
      }
      
      // ⭐ CRITICAL FIX: Check if stored names are generic fallbacks (e.g., "PEGGINGA", "P1", "A")
      // If spatial matching failed but we have a stored name, check if it's generic
      const storedFromName = edge.from?.id || edge.from?.name
      const storedToName = edge.to?.id || edge.to?.name
      
      // If spatial matching failed and stored name is generic, try again with extended tolerance
      if (!fromName && storedFromName && isGenericFallbackName(storedFromName)) {
        console.warn(`[SurveyPlanMap] ⚠️ Generic from-name detected: "${storedFromName}" - trying extended tolerance...`)
        fromName = findPointName(edge.from.y, edge.from.x, true) // true = isGenericFallback
      }
      if (!toName && storedToName && isGenericFallbackName(storedToName)) {
        console.warn(`[SurveyPlanMap] ⚠️ Generic to-name detected: "${storedToName}" - trying extended tolerance...`)
        toName = findPointName(edge.to.y, edge.to.x, true) // true = isGenericFallback
      }
      
      // Fallback to stored names only if spatial matching fails AND no generic name detected
      if (!fromName) {
        fromName = storedFromName || String.fromCharCode(65 + index)
        if (isGenericFallbackName(fromName)) {
          console.warn(`[SurveyPlanMap] ⚠️ USING GENERIC FROM-NAME: "${fromName}" for edge ${index} - please verify coordinate points are loaded and match parcel vertices`)
        }
      }
      if (!toName) {
        toName = storedToName || String.fromCharCode(65 + ((index + 1) % storedEdges.length))
        if (isGenericFallbackName(toName)) {
          console.warn(`[SurveyPlanMap] ⚠️ USING GENERIC TO-NAME: "${toName}" for edge ${index} - please verify coordinate points are loaded and match parcel vertices`)
        }
      }
      
      // Use pre-computed values (banker's rounded) from Area/Consistency
      const distance = edge.distanceRounded ?? edge.distance
      
      // Get direction from metadata, or compute on-the-fly if missing
      let direction = edge.directionDMS || ''
      
      // If direction is missing, compute it from coordinates
      if (!direction && edge.from?.y !== undefined && edge.from?.x !== undefined && 
          edge.to?.y !== undefined && edge.to?.x !== undefined) {
        const deltaY = edge.to.y - edge.from.y  // Westing difference
        const deltaX = edge.to.x - edge.from.x  // Southing difference
        
        // Calculate bearing in degrees (0° = South, clockwise)
        let bearingDeg = Math.atan2(deltaY, deltaX) * (180 / Math.PI)
        if (bearingDeg < 0) bearingDeg += 360
        
        // Convert to DMS using the helper function (with distance for correct resolution)
        const rawDistance = edge.distance || Math.sqrt(deltaY * deltaY + deltaX * deltaX)
        direction = decimalToDMS(bearingDeg, rawDistance)
        
        console.log(`[SurveyPlanMap] 🧭 Computed direction for ${fromName}-${toName}: ${direction}`)
      }
      
      // The row names its START point, so it carries that point's own coordinates
      const fromY = edge.from?.y ?? 0
      const fromX = edge.from?.x ?? 0
      
      const side = `${fromName}-${toName}`
      
      console.log(`[SurveyPlanMap] 📐 Edge ${index}: ${side} (${distance}m, ${direction}) - beacon: ${fromName}`)
      
      return {
        side,
        distance,
        direction,
        pointId: fromName,
        y: fromY,
        x: fromX
      }
    })
    
    // Constants row: first point coordinates from first edge
    // ⭐ ALWAYS use spatial matching first (single source of truth)
    let firstName = null
    
    // Match coordinates to coordinate points
    if (storedEdges[0]?.from?.y !== undefined && storedEdges[0]?.from?.x !== undefined) {
      firstName = findPointName(storedEdges[0].from.y, storedEdges[0].from.x)
    }
    
    // Fallback to stored name if spatial matching fails
    if (!firstName) {
      firstName = storedEdges[0]?.from?.id || storedEdges[0]?.from?.name || 'A'
    }
    
    const firstY = storedEdges[0]?.from?.y ?? 0
    const firstX = storedEdges[0]?.from?.x ?? 0
    
    console.log('[SurveyPlanMap] 📐 First point (Constants):', firstName, `Y=${firstY.toFixed(2)}, X=${firstX.toFixed(2)}`)
    
    return {
      edges: formattedEdges,
      constants: {
        pointId: firstName,
        y: firstY,
        x: firstX
      }
    }
  }
  
  // ⚠️ FALLBACK: No stored edges or stale - compute from geometry (less accurate)
  // This should only happen if Area/Consistency hasn't been run yet or geometry changed
  console.log('[SurveyPlanMap] ⚠️ No valid stored edges - computing from geometry (run Area/Consistency for accurate data)')
  
  // Reuse parcelGeom from stale detection above
  if (!parcelGeom || !parcelGeom.coordinates || !parcelGeom.coordinates[0] || parcelGeom.coordinates[0].length < 3) {
    console.log('[SurveyPlanMap] ⚠️ Outside Figure parcel found but no valid geometry')
    return null
  }
  
  const coords = parcelGeom.coordinates[0]
  const vertices = orderVerticesNorthClockwise(coords.slice(0, -1))
  
  // Helper function to generate letter labels
  const getLetterLabel = (index: number): string => {
    const cycle = Math.floor(index / 26)
    const letter = String.fromCharCode(65 + (index % 26))
    return cycle === 0 ? letter : `${letter}${cycle}`
  }
  
  // Helper to match vertex to coordinate point
  const findPointName = (vertexY: number, vertexX: number): string | null => {
    const tolerance = 1.0
    for (const cp of coordinatePoints.value) {
      const cpWesting = Number(cp.x)
      const cpSouthing = Number(cp.y)
      const dist = Math.sqrt(Math.pow(cpWesting - vertexY, 2) + Math.pow(cpSouthing - vertexX, 2))
      if (dist < tolerance) return cp.name
    }
    return null
  }
  
  const formattedEdges = vertices.map((coord: number[], index: number) => {
    const nextIndex = (index + 1) % vertices.length
    const nextCoord = vertices[nextIndex]
    // Round to the lodged precision (2dp, banker's) BEFORE deriving distance and
    // bearing — the same starting point the Area & Consistency computation uses.
    // The published co-ordinates are the record, so a preview fallback must read
    // the same sides and directions as the consistency sheet does from them.
    const fromY = bankersRound(coord[0], 2), fromX = bankersRound(coord[1], 2)
    const toY = bankersRound(nextCoord[0], 2), toX = bankersRound(nextCoord[1], 2)
    
    const fromName = findPointName(fromY, fromX) || getLetterLabel(index)
    const toName = findPointName(toY, toX) || getLetterLabel(nextIndex)
    
    const rawDistance = Math.sqrt(Math.pow(toY - fromY, 2) + Math.pow(toX - fromX, 2))
    const distance = bankersRound(rawDistance, 2)
    let bearing = Math.atan2(toY - fromY, toX - fromX) * (180 / Math.PI)
    if (bearing < 0) bearing += 360
    // ⭐ Pass distance for correct seconds resolution (10" for <6km, 1" for >=6km)
    const direction = decimalToDMS(bearing, rawDistance)
    
    return {
      side: `${fromName}-${toName}`,
      distance,
      direction,
      pointId: fromName,
      y: fromY,
      x: fromX
    }
  })
  
  const firstCoord = vertices[0]
  const firstName = findPointName(firstCoord[0], firstCoord[1]) || 'A'
  
  return {
    edges: formattedEdges,
    constants: {
      pointId: firstName,
      y: firstCoord[0],
      x: firstCoord[1]
    }
  }
})

// =====================================================================
// Diagram selection & plan-type watches
// =====================================================================

// Clear diagram selection when leaving diagram mode
watch(() => config.value.planType, () => {
  if (!isDiagramMode.value) {
    selectedDiagramParcelId.value = null
  }
  applyDiagramHighlight(selectedDiagramParcelId.value)
})

// The stored cut (or the tags) changed: redraw the read-only tag labels.
watch(sheetSubjects, () => { updateSubjectSidesLayer() })

// Reset side annotations whenever the diagram subject changes
watch(selectedDiagramParcelId, () => {
  updateSubjectSidesLayer()
  updateSubjectVerticesLayer()
})

// Keep the paper size valid for the plan type: Diagram → A4/A3; others → auto/ISO.
watch(() => config.value.planType, (pt) => {
  if (pt === 'diagram') {
    if (config.value.sheetSize !== 'A4' && config.value.sheetSize !== 'A3') {
      config.value.sheetSize = 'A4'
    }
  } else if (config.value.sheetSize === 'A4' || config.value.sheetSize === 'A3') {
    config.value.sheetSize = 'auto'
  }
}, { immediate: true })


// Helper: Format coordinate with + prefix and 2 decimal places
function formatCoordinate(value: number): string {
  const sign = value >= 0 ? '+' : ''
  return `${sign}${value.toFixed(2)}`
}

// Helper: Format coordinate with + prefix (alias for template compatibility)
function formatCoordinateWithSign(value: number): string {
  const sign = value >= 0 ? '+ ' : '- '
  return `${sign}${Math.abs(value).toFixed(2)}`
}

// Lifecycle
onMounted(async () => {
  console.log('[SurveyPlanMap] 🚀 Component mounted')
  console.log('[SurveyPlanMap] Props:', {
    projectId: props.projectId,
    projectInfo: props.projectInfo
  })
  console.log('[SurveyPlanMap] Map container ref:', mapContainer.value)
  
  if (!props.projectId) {
    console.error('[SurveyPlanMap] ❌ No project ID provided!')
    return
  }
  
  if (!mapContainer.value) {
    console.error('[SurveyPlanMap] ❌ Map container not found!')
    return
  }
  
  // Check GeoPDF availability
  try {
    const status = await checkGeoPDFAvailability()
    geoPDFAvailable.value = status.available
    geoPDFStatus.value = status
    console.log('[SurveyPlanMap] 🌍 GeoPDF status:', status)
  } catch (error) {
    console.warn('[SurveyPlanMap] ⚠️ Could not check GeoPDF availability:', error)
    geoPDFAvailable.value = false
    geoPDFStatus.value = { available: false, message: 'GeoPDF service unavailable' }
  }
  
  const loaded = loadData()
  loadSideAnnotations()

  // Warms the module-scope cache that the `recordComposition` computed reads from.
  await loadComposition(props.projectId, props.workflowState)
  // config.planType is state independent of the composition: without this, opening on
  // a general-plans-only record while 'diagram' is selected leaves the <select>
  // sitting on a disabled option. This covers the already-warm-cache case, where the
  // computed never changes and so the watch above never fires.
  config.value.planType = normalizePlanTypeSelection(config.value.planType, recordComposition.value)

  // Diagrams saved before the last re-import show the old coordinates: redraw them now.
  await loaded
  // Renamed land: the diagrams first, then the record that encloses them.
  await whenMapLoaded()
  const landChange = await pendingLandChange()
  if (viewGone) return
  const redrawn = await redrawOutdatedDiagrams(landChange?.at)
  if (landChange && redrawn !== false && !viewGone && !isExporting.value) await remakeForNewLandName(landChange)
})

let viewGone = false
onUnmounted(() => {
  viewGone = true
  console.log('[SurveyPlanMap] 🔚 Component unmounting')
  // Leaving the screen mid-generation stops the request and its timer.
  generationAbort.value?.abort()
  stopElapsed()
  if (map.value) {
    map.value.remove()
  }
})
</script>

<style scoped>
.survey-plan-map-container {
  display: grid;
  grid-template-columns: 1fr 340px;
  grid-template-rows: minmax(0, 1fr) auto;
  /* Fill the viewport under the (compact) header and ribbon instead of overflowing it. */
  height: var(--plan-h, max(30rem, calc(100vh - 11rem)));
  gap: 1rem;
  transition: grid-template-columns 0.3s ease;
}

.survey-plan-map-container.panel-collapsed {
  grid-template-columns: 1fr 0px;
  gap: 0;
}

/* A dock, not a page: header, tabs and footer stay put; only the tab body scrolls (and rarely needs to). */
.config-panel {
  background: white;
  border-radius: 8px;
  box-shadow: 0 2px 4px rgba(0,0,0,0.1);
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}

.config-header {
  padding: 0.4rem 0.6rem 0.4rem 0.9rem;
  border-bottom: 1px solid #e5e7eb;
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-shrink: 0;
}

.config-title {
  font-size: 0.8rem;
  font-weight: 700;
  letter-spacing: 0.03em;
  text-transform: uppercase;
  color: #374151;
}

.config-tabs {
  display: flex;
  gap: 2px;
  padding: 4px 4px 0;
  background: #e5e7eb;
  border-bottom: 1px solid #d1d5db;
  flex-shrink: 0;
}

.config-tab {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 6px 4px 5px;
  font-size: 0.75rem;
  font-weight: 500;
  color: #4b5563;
  background: transparent;
  border: 1px solid transparent;
  border-bottom: none;
  border-radius: 0.375rem 0.375rem 0 0;
  white-space: nowrap;
  margin-bottom: -1px;
}
.config-tab:hover { background: #f3f4f6; color: #111827; }
.config-tab:focus-visible { outline: 2px solid #4f46e5; outline-offset: -2px; }
.config-tab-active {
  background: #ffffff;
  border-color: #d1d5db;
  color: #1d4ed8;
  font-weight: 600;
}

.config-footer {
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 6px 10px 8px;
  background: #f9fafb;
  border-top: 1px solid #d1d5db;
  box-shadow: 0 -2px 6px rgba(0,0,0,0.05);
}
.format-toggles { display: flex; align-items: center; gap: 12px; font-size: 0.8rem; }
.format-caption { font-size: 0.65rem; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; color: #6b7280; }
.config-footer .btn-export { margin: 0; line-height: 1.2; }
.footer-primary { width: 100%; font-size: 0.9rem; padding: 0.45rem; white-space: nowrap; }
.footer-secondary { width: 100%; font-size: 0.75rem; padding: 0.3rem; white-space: nowrap; }
.footer-status { font-size: 0.65rem; line-height: 1.2; }
.config-header .collapse-btn { padding: 0.15rem 0.5rem; font-size: 0.8rem; }

.collapse-btn {
  background: #f3f4f6;
  border: none;
  border-radius: 4px;
  padding: 0.5rem 0.75rem;
  cursor: pointer;
  font-size: 1rem;
  color: #6b7280;
  transition: all 0.2s;
}

.collapse-btn:hover {
  background: #e5e7eb;
  color: #374151;
}

.expand-btn {
  position: absolute;
  top: 1rem;
  right: 1rem;
  z-index: 1000;
  background: white;
  border: 2px solid #4f46e5;
  border-radius: 8px;
  padding: 0.75rem 1rem;
  cursor: pointer;
  font-size: 0.875rem;
  font-weight: 600;
  color: #4f46e5;
  box-shadow: 0 4px 6px rgba(0,0,0,0.1);
  transition: all 0.2s;
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.expand-btn:hover {
  background: #4f46e5;
  color: white;
  transform: translateX(-2px);
  box-shadow: 0 6px 8px rgba(0,0,0,0.15);
}

.config-content {
  padding: 0.75rem 0.9rem;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}

.config-group {
  margin-bottom: 0.55rem;
}

.config-label {
  display: block;
  font-size: 0.8rem;
  font-weight: 500;
  color: #374151;
  margin-bottom: 0.15rem;
}

.config-input {
  width: 100%;
  padding: 0.3rem 0.5rem;
  border: 1px solid #d1d5db;
  border-radius: 4px;
  font-size: 0.875rem;
}

.plan-type-gated-note {
  margin-top: 0.25rem;
  font-size: 0.75rem;
  color: #6b7280;
}

.paper-size-display {
  padding: 0.5rem;
  background: #f3f4f6;
  border-radius: 4px;
  display: flex;
  align-items: center;
}

.export-section {
  margin-top: 1.5rem;
  padding-top: 1.5rem;
  border-top: 2px solid #e5e7eb;
}

.export-header {
  margin-bottom: 1rem;
}

.export-header .config-label {
  font-size: 1rem;
  font-weight: 600;
  color: #1f2937;
  margin-bottom: 0.25rem;
}

.export-buttons {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.btn-export {
  padding: 0.75rem;
  border: none;
  border-radius: 4px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.2s;
}

.btn-professional {
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  color: white;
  font-weight: 600;
  padding: 1rem;
  box-shadow: 0 4px 6px rgba(102, 126, 234, 0.2);
}

.btn-professional:hover:not(:disabled) {
  transform: translateY(-2px);
  box-shadow: 0 8px 16px rgba(102, 126, 234, 0.3);
}

.btn-geopdf {
  background: linear-gradient(135deg, #10b981 0%, #059669 100%);
  color: white;
  font-weight: 600;
  padding: 1rem;
  box-shadow: 0 4px 6px rgba(16, 185, 129, 0.2);
}

.btn-geopdf:hover:not(:disabled) {
  transform: translateY(-2px);
  box-shadow: 0 8px 16px rgba(16, 185, 129, 0.3);
}

.btn-geopdf:disabled {
  background: #9ca3af;
  cursor: not-allowed;
  opacity: 0.5;
}

.btn-optimize {
  background: #f59e0b;
  color: white;
}

.btn-optimize:hover:not(:disabled) {
  background: #d97706;
}

.btn-pdf {
  background: #ef4444;
  color: white;
}

.btn-pdf:hover:not(:disabled) {
  background: #dc2626;
}

.btn-dxf {
  background: #3b82f6;
  color: white;
}

.btn-dxf:hover:not(:disabled) {
  background: #2563eb;
}

.btn-png {
  background: #10b981;
  color: white;
}

.btn-png:hover:not(:disabled) {
  background: #059669;
}

.btn-summary {
  background: #8b5cf6;
  color: white;
}

.btn-summary:hover:not(:disabled) {
  background: #7c3aed;
}

.btn-export:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.map-canvas-container {
  position: relative;
  background: white;
  border-radius: 8px;
  box-shadow: 0 2px 4px rgba(0,0,0,0.1);
  overflow: hidden;
  min-height: 600px;
}

.map-canvas {
  width: 100%;
  height: 100%;
  min-height: 600px;
}








































/* SI 727 Schedule of Areas Table */
.schedule-table-si727 {
  width: 100%;
  border-collapse: collapse;
  font-family: 'Arial', sans-serif;
  font-size: 11px;
  background: white;
}

.schedule-table-si727 th,
.schedule-table-si727 td {
  border: 1px solid #000;
  padding: 4px 6px;
  text-align: center;
  vertical-align: middle;
  line-height: 1.3;
}

/* Header cells */
.schedule-table-si727 thead th {
  font-weight: bold;
  font-size: 10px;
  background: white;
}

/* Column widths */
.schedule-table-si727 .stand-col {
  width: 60px;
}

.schedule-table-si727 .area-col {
  width: 80px;
}

.schedule-table-si727 .diagram-col {
  width: 70px;
}

.schedule-table-si727 .deed-header {
  font-weight: bold;
}

.schedule-table-si727 .deed-number-col {
  width: 70px;
}

.schedule-table-si727 .deed-date-col {
  width: 70px;
}

.schedule-table-si727 .surveyor-col {
  width: 80px;
}

/* Body cells */
.schedule-table-si727 tbody td {
  font-size: 11px;
  padding: 2px 4px;
}

.schedule-table-si727 .stand-cell {
  text-align: center;
  font-weight: 500;
}

.schedule-table-si727 .area-cell {
  text-align: center;
}

/* Old schedule table (keep for compatibility) */
.schedule-table {
  width: 100%;
  font-size: 0.75rem;
}

.schedule-table th,
.schedule-table td {
  padding: 0.25rem;
  text-align: right;
}

.schedule-table th:first-child,
.schedule-table td:first-child {
  text-align: left;
}

.schedule-table thead {
  border-bottom: 1px solid #e5e7eb;
}

.schedule-table tfoot {
  border-top: 1px solid #e5e7eb;
  font-weight: 600;
}

.stand-cell {
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
}

.stand-number {
  font-weight: 600;
  color: #111827;
}

.stand-desc {
  font-size: 0.625rem;
  color: #6b7280;
  font-style: italic;
}

.area-value {
  font-family: 'Courier New', monospace;
  font-size: 0.75rem;
}

/* ⭐ Outside Figure Data Table */
.outside-figure-data {
  background: white;
  border: 2px solid #000;
  max-width: 600px;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
}

.outside-figure-table {
  width: 100%;
  border-collapse: collapse;
  font-family: 'Arial', sans-serif;
  font-size: 8px;
}

.outside-figure-table th,
.outside-figure-table td {
  border: 1px solid #000;
  padding: 2px 4px;
  text-align: center;
  vertical-align: middle;
}

/* Header styling */
.outside-figure-table .section-header {
  font-weight: bold;
  font-size: 9px;
  background: white;
  padding: 4px;
}

/* Column widths - DYNAMIC to avoid wrapping */
.outside-figure-table .col-sides {
  white-space: nowrap;
  font-weight: bold;
}

.outside-figure-table .col-metres {
  white-space: nowrap;
}

.outside-figure-table .col-direction {
  white-space: nowrap;
}

.outside-figure-table .col-constants {
  white-space: nowrap;
}

.outside-figure-table .col-y,
.outside-figure-table .col-x {
  white-space: nowrap;
}

/* Body cells */
.outside-figure-table .constants-row {
  background: #f9f9f9;
}

.outside-figure-table .constants-cell {
  font-weight: bold;
  text-align: center;
}

.outside-figure-table .side-cell {
  font-weight: 600;
  font-size: 8px;
  white-space: nowrap;
}

.outside-figure-table .distance-cell,
.outside-figure-table .coord-cell {
  font-family: 'Courier New', monospace;
  font-size: 7px;
  text-align: right;
  padding-right: 6px;
  white-space: nowrap;
}

.outside-figure-table .direction-cell {
  font-family: 'Courier New', monospace;
  font-size: 7px;
  white-space: nowrap;
}

.outside-figure-table .point-cell {
  font-weight: 600;
  font-size: 8px;
  white-space: nowrap;
}

/* Utility class for no-wrap */
.outside-figure-table .nowrap {
  white-space: nowrap;
}

.map-controls {
  position: absolute;
  top: 10px;
  right: 10px;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.control-btn {
  width: 40px;
  height: 40px;
  background: white;
  border: none;
  border-radius: 4px;
  box-shadow: 0 2px 4px rgba(0,0,0,0.1);
  cursor: pointer;
  font-size: 1.25rem;
  transition: all 0.2s;
}

.control-btn:hover {
  background: #f3f4f6;
}

.status-bar {
  grid-column: 1 / -1;
  background: white;
  border-radius: 8px;
  box-shadow: 0 2px 4px rgba(0,0,0,0.1);
  padding: 0.75rem 1rem;
  display: flex;
  gap: 2rem;
}

.status-item {
  display: flex;
  gap: 0.5rem;
}

.status-label {
  font-weight: 500;
  color: #6b7280;
}

.status-value {
  color: #111827;
  font-weight: 600;
}








/* SI 727 Label Density Warning Banner */
.label-warning {
  margin: 1rem;
  padding: 1rem 1.5rem;
  border-radius: 8px;
  display: flex;
  gap: 1rem;
  align-items: flex-start;
  box-shadow: 0 4px 6px rgba(0,0,0,0.1);
  animation: slideDown 0.3s ease-out;
}

@keyframes slideDown {
  from {
    opacity: 0;
    transform: translateY(-10px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.label-warning.warning-moderate {
  background: #fef3c7;
  border: 2px solid #fbbf24;
}

.label-warning.warning-high {
  background: #fed7aa;
  border: 2px solid #f97316;
}

.label-warning.warning-critical {
  background: #fecaca;
  border: 2px solid #ef4444;
}

.label-warning.warning-success {
  background: #d1fae5;
  border: 2px solid #10b981;
}

.label-warning .warning-icon {
  font-size: 2rem;
  line-height: 1;
}

.label-warning .warning-content {
  flex: 1;
}

.label-warning .warning-title {
  font-weight: 700;
  font-size: 1rem;
  margin-bottom: 0.25rem;
  color: #1f2937;
}

.label-warning .warning-message {
  font-size: 0.875rem;
  color: #374151;
  margin-bottom: 0.5rem;
}

.label-warning .warning-details {
  font-size: 0.75rem;
  color: #6b7280;
  font-family: 'Courier New', monospace;
}

.label-warning .warning-action {
  margin-top: 0.75rem;
  padding: 0.75rem;
  background: rgba(255, 255, 255, 0.7);
  border-radius: 4px;
  font-size: 0.875rem;
  color: #1f2937;
}

.label-warning.warning-critical .warning-action {
  background: rgba(255, 255, 255, 0.9);
  border-left: 4px solid #ef4444;
}

/* ⭐ WYSIWYG LAYOUT EDITOR STYLES */





/* Shared row styles */



/* =====================================================================
   OUTSIDE FIGURE DATA — sidebar panel styles
   ===================================================================== */
.ofd-coord-system {
  font-size: 10px;
  color: #6b7280;
  margin-bottom: 4px;
}
.ofd-constants-row {
  font-size: 10px;
  color: #374151;
  margin-bottom: 4px;
}
.ofd-label { font-weight: 600; }
.ofd-table-wrapper {
  overflow-x: auto;
  max-height: 260px;
  overflow-y: auto;
  border: 1px solid #e5e7eb;
  border-radius: 4px;
}
.ofd-sidebar-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 9.5px;
  font-family: monospace;
}
.ofd-sidebar-table th {
  background: #1e3a5f;
  color: white;
  padding: 3px 4px;
  text-align: center;
  white-space: nowrap;
  position: sticky;
  top: 0;
  z-index: 1;
}
.ofd-sidebar-table td {
  padding: 2px 4px;
  border-bottom: 1px solid #f3f4f6;
  text-align: right;
  white-space: nowrap;
}
.ofd-sidebar-table td:first-child { text-align: left; }
.ofd-sidebar-table tr:nth-child(even) td { background: #f8fafc; }
.ofd-no-data {
  font-size: 11px;
  color: #6b7280;
  font-style: italic;
  padding: 4px 0;
}
.layer-controls-sidebar {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 4px 0;
}
.layer-sidebar-item {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: #374151;
  cursor: pointer;
}
.layer-sidebar-item input[type="checkbox"] {
  width: 14px;
  height: 14px;
  cursor: pointer;
}

.layer-controls-sidebar {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 4px 0;
}
.layer-sidebar-item {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: #374151;
  cursor: pointer;
}
.layer-sidebar-item input[type="checkbox"] {
  width: 14px;
  height: 14px;
  cursor: pointer;
}

.side-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1000;
  background: rgba(0, 0, 0, 0.35);
  display: flex;
  align-items: center;
  justify-content: center;
}
.side-modal {
  background: #fff;
  border-radius: 8px;
  padding: 16px;
  min-width: 260px;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.25);
  display: flex;
  flex-direction: column;
  gap: 10px;
  font-size: 13px;
}
.side-modal-title { font-weight: 600; font-size: 14px; }
.boundaries-list { margin: 4px 0; padding-left: 16px; font-size: 12px; list-style: disc; }
.conn-measure { display: flex; gap: 18px; font-size: 13px; padding: 6px 0; }
.conn-measure div { display: flex; flex-direction: column; }
.conn-measure span { color: #6b7280; font-size: 11px; }
.conn-hint { font-size: 12px; color: #6b7280; margin: 4px 0 0; }
.conn-warn { font-size: 12px; color: #b45309; margin: 4px 0 0; }
.side-modal label { display: flex; flex-direction: column; gap: 3px; }
.side-modal select, .side-modal input { padding: 4px 6px; border: 1px solid #cbd5e1; border-radius: 4px; }
.side-modal-actions { display: flex; gap: 8px; justify-content: flex-end; margin-top: 4px; }
.side-modal button { cursor: pointer; padding: 5px 12px; border: 1px solid #cbd5e1; border-radius: 4px; background: #f8fafc; }
.side-modal .btn-primary { background: #2563eb; color: #fff; border-color: #2563eb; }

</style>
