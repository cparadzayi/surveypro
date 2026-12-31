<template>
  <div class="h-screen flex flex-col bg-gray-50 relative">
    <!-- Header — hidden in focus mode so the whole viewport becomes map -->
    <div v-if="!focusMode" class="bg-white border-b border-gray-200 px-6 py-3 z-20 relative flex-shrink-0">
      <div class="flex items-center justify-between">
        <div>
          <h2 class="text-lg font-semibold text-gray-900">📐 Parcel Digitization & Areas</h2>
          <p class="text-xs text-gray-600 mt-0.5">🛰️ Satellite overlay with interactive parcel digitizing</p>
        </div>
        <!-- Auto-save indicator -->
        <div class="flex items-center gap-3">
          <div v-if="isSaving" class="text-xs text-blue-600 flex items-center gap-1">
            <div class="animate-spin rounded-full h-3 w-3 border-b-2 border-blue-600"></div>
            <span>Auto-saving...</span>
          </div>
          <div v-else-if="lastSaved" class="text-xs text-green-600">
            ✅ Last saved: {{ formatTime(lastSaved) }}
          </div>
          <div v-if="savedParcels.size > 0" class="text-xs text-gray-500">
            💾 {{ savedParcels.size }} parcel(s) in database
          </div>
        </div>
      </div>

      <!-- Compact auto-calculation note (the action buttons live in the ribbon now) -->
      <div class="mt-2 bg-blue-50 border border-blue-200 rounded-md px-3 py-1.5 text-xs text-blue-800">
        <span class="font-semibold">⚡ Auto-calculation enabled:</span>
        <span class="ml-1">Areas, perimeters, and centroids are automatically computed from geometry when parcels are saved.</span>
      </div>
    </div>

    <!-- Ribbon (QGIS / ArcGIS style) -->
    <ParcelDigitizeRibbon
      v-if="!focusMode"
      :is-drawing="isDrawing"
      :digitizing-locked="digitizingLocked"
      :is-splitting="isSplitting"
      :is-editing-vertices="isEditingVertices"
      :editing-parcel-designation="editingParcelDesignation"
      :selected-count="selectedPoints.length"
      :cut-vertex-count="cutDraft.vertices.length"
      :cut-ready="cutDraft.verdict === 'ok'"
      :insert-after-index="insertAfterIndex"
      :insert-after-label="insertAfterIndex !== null ? (selectedPoints[insertAfterIndex]?.id ?? '') : ''"
      :is-computing="isComputing"
      :is-recomputing="isRecomputing"
      :has-stored-cut="!!storedCut"
      :show-labels="showLabels"
      :show-trig-inset="showTrigInset"
      :satellite-visible="satelliteVisible"
      :trig-beacon-count="trigBeacons.length"
      :saved-parcel-count="savedParcels.size"
      :computed-parcel-count="parcels.length"
      :show-rename-panel="showRenamePanel"
      :survey-peg-count="surveyPegPoints.length"
      :dock-open="dockOpen"
      :focus-mode="focusMode"
      :collapsed="ribbonCollapsed"
      @update:collapsed="ribbonCollapsed = $event"
      @action="runRibbonAction"
    />

    <!-- Overlap warning: sits over the map, clear of the ribbon -->
    <div
      v-if="overlapMessage"
      class="absolute top-3 left-1/2 -translate-x-1/2 bg-red-50 border border-red-300 text-red-800 px-4 py-2 rounded-md shadow-lg z-40 max-w-xl text-sm flex items-center gap-3"
    >
      <div class="flex-1 flex items-center gap-2">
        <span class="font-semibold">Parcel overlap detected:</span>
        <span>{{ overlapMessage }}</span>
      </div>
      <button
        type="button"
        @click="dismissOverlapWarning"
        class="text-xs px-2 py-1 rounded border border-red-300 bg-white text-red-700 hover:bg-red-100 transition-colors"
      >
        Dismiss
      </button>
    </div>

    <!-- Point Rename Panel (in-flow, between header and map) -->
    <div v-if="showRenamePanel && !focusMode" class="bg-white border-b border-gray-200 px-4 py-3 overflow-y-auto" style="max-height: 380px; flex-shrink: 0;">
      <div v-if="surveyPegPoints.length === 0" class="bg-amber-50 border border-amber-200 rounded-lg px-4 py-3 text-sm text-amber-800">
        ⚠️ No survey points available. Complete Calculations Part 1 first to load coordinate points.
      </div>
      <PointRenamePanel
        v-else
        :points="surveyPegPoints"
        :edit-handler="editPanelHandler"
        :delete-handler="deletePanelHandler"
        :adopt-handler="adoptPanelHandler"
        @close="showRenamePanel = false"
        @edit-complete="(payload) => handleRenameComplete(payload.patch?.name ? [{ oldName: payload.oldName, newName: payload.patch.name }] : [])"
      />
    </div>

    <!-- Map Container -->
    <div class="flex-1 relative bg-gray-200">
      <div ref="mapContainer" class="absolute inset-0 w-full h-full"></div>
      
      <!-- Loading Overlay -->
      <div v-if="isLoading" class="absolute inset-0 bg-white bg-opacity-75 flex items-center justify-center z-50">
        <div class="text-center">
          <div class="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto mb-4"></div>
          <p class="text-gray-700 font-medium">Transforming coordinates...</p>
          <p class="text-sm text-gray-500">Converting {{ coordinatePoints.length }} points to WGS84</p>
        </div>
      </div>

      <!-- Empty state: no survey points. Shown inline rather than throwing, so a
           surveyor who lands here sees what to do next instead of a modal. -->
      <div v-else-if="mapError" class="absolute inset-0 bg-gray-50 flex items-center justify-center z-40 p-8">
        <div class="max-w-md text-center">
          <div aria-hidden="true" class="text-4xl mb-3">🗺️</div>
          <h3 class="text-lg font-semibold text-gray-900 mb-2">No survey points to display</h3>
          <p class="text-sm text-gray-600 mb-4">{{ mapError }}</p>
          <p class="text-xs text-gray-500">
            Import a CSV of coordinates and complete Calculations Part 1 first —
            the map needs points to initialize.
          </p>
        </div>
      </div>

      <!-- Split-figure verdict line: under the map, not a toast that can be missed -->
      <div
        v-if="isSplitting"
        class="absolute bottom-4 z-30 bg-white rounded-lg shadow-lg px-4 py-2 flex items-center gap-3 text-sm font-medium -translate-x-1/2"
        :class="[
          focusMode || dockOpen ? 'left-[calc(50%-10.5rem)]' : 'left-1/2',
          cutDraft.verdict === 'ok' ? 'text-green-700' : cutDraft.verdict === 'incomplete' ? 'text-gray-500' : 'text-red-700'
        ]"
      >
        ✂️ {{ verdictText }}
        <span v-if="cutSnapCandidate" class="text-amber-600 ml-1">· snap {{ cutSnapCandidate.id }}</span>
      </div>

      <!-- Stored-cut summary: shown once a cut is saved, not while drawing -->
      <div
        v-if="storedCut && !isSplitting"
        class="absolute bottom-4 z-30 bg-white rounded-lg shadow-lg px-4 py-2 flex items-center gap-3 text-sm font-medium text-indigo-700 -translate-x-1/2"
        :class="focusMode || dockOpen ? 'left-[calc(50%-10.5rem)]' : 'left-1/2'"
      >
        📐 Stored cut divides the figure into {{ storedSheetCount ?? 2 }} sheet{{ storedSheetCount === 1 ? '' : 's' }}.
      </div>

      <!-- Names for the points the stored cut creates -->
      <div
        v-if="showCutNames && !isSplitting"
        class="absolute top-16 left-1/2 -translate-x-1/2 z-40 w-[22rem] bg-white rounded-lg shadow-xl border border-indigo-200 p-3 text-sm"
      >
        <div class="flex items-center justify-between mb-2">
          <h3 class="font-semibold text-indigo-700">🏷️ Name the cut points</h3>
          <button class="text-gray-500 hover:text-gray-800" title="Close without saving" @click="showCutNames = false">✕</button>
        </div>
        <p class="text-xs text-gray-500 mb-2">These points are on more than one sheet. Each sheet's table shows the name given here.</p>
        <div v-for="(d, i) in cutNameDrafts" :key="i" class="flex items-center gap-2 mb-1.5">
          <input
            v-model="d.name"
            maxlength="12"
            :disabled="d.existing"
            :title="d.existing ? 'The cut lands on this existing point, so it keeps its name' : ''"
            class="w-24 border border-gray-300 rounded px-2 py-1 font-medium uppercase disabled:bg-gray-100 disabled:text-gray-600"
            :aria-label="'Name of cut point ' + (i + 1)"
          />
          <span class="flex-1 text-xs text-gray-500">
            <template v-if="d.existing">existing point</template>
            <template v-else>Y {{ d.y.toFixed(2) }} · X {{ d.x.toFixed(2) }}</template>
          </span>
          <button v-if="!d.existing && d.auto" class="text-xs text-gray-500 hover:text-gray-800" title="Back to the automatic name" @click="resetCutName(i)">Reset</button>
          <button class="text-xs text-red-600 hover:text-red-800" title="Delete this point from the cut" @click="deleteCutPoint(i)">Delete</button>
        </div>
        <p v-if="cutNameProblem" class="text-xs text-red-600 mb-2">{{ cutNameProblem }}</p>
        <div class="flex justify-end gap-2 mt-2">
          <button class="px-3 py-1 rounded border border-gray-300 text-gray-700" @click="showCutNames = false">Cancel</button>
          <button
            class="px-3 py-1 rounded bg-indigo-600 text-white disabled:opacity-50"
            :disabled="!!cutNameProblem"
            @click="saveCutNames"
          >Update</button>
        </div>
      </div>

      <!-- Focus-mode escape hatch: the only chrome left when the map is bare -->
      <button
        v-if="focusMode"
        @click="toggleFocusMode"
        class="absolute top-3 right-3 z-40 flex items-center gap-1.5 px-3 py-1.5 bg-white/95 border border-gray-300 rounded-md shadow-lg text-xs font-medium text-gray-700 hover:bg-gray-50 transition-colors"
        title="Bring back the header, ribbon and side panel"
      >
        ⤢ Show Ribbon
      </button>

      <!-- Trig Beacon Inset Map -->
      <div
        v-if="showTrigInset && trigBeacons.length > 0 && !focusMode"
        class="absolute top-3 bg-white rounded-lg shadow-xl border-2 border-red-500 z-20"
        :class="dockOpen ? 'right-[21.5rem]' : 'right-3'"
        style="width: 300px; height: 250px;"
      >
        <div class="bg-gradient-to-r from-red-600 to-red-700 text-white px-3 py-1.5 rounded-t-lg flex items-center justify-between">
          <div class="flex items-center gap-2">
            <span aria-hidden="true" class="text-sm">🔺</span>
            <h3 class="font-semibold text-xs">Control Points & Trig Beacons</h3>
          </div>
          <button 
            @click="showTrigInset = false"
            class="text-white hover:bg-red-800 rounded px-1.5 py-0.5 text-xs transition-colors"
          >
            ✕
          </button>
        </div>
        <!-- Mini map container for trig beacons -->
        <div ref="insetMapContainer" class="w-full h-full rounded-b-lg" style="height: calc(100% - 32px);"></div>
      </div>

      <!-- Drawing Status Bar (bottom, non-obstructive) -->
      <div
        v-if="isDrawing"
        class="absolute bottom-0 flex items-center gap-3 px-3 py-1.5 z-30 text-xs"
        :class="[
          focusMode || dockOpen ? 'left-3' : 'left-0',
          focusMode ? 'right-3 rounded-t-md' : 'right-0',
          isEditingVertices ? 'bg-orange-600/90' : 'bg-gray-900/80'
        ]"
      >
        <span class="font-semibold text-white whitespace-nowrap">
          {{ isEditingVertices ? `✏️ Editing: ${editingParcelDesignation}` : '✏️ Drawing' }}
        </span>
        <span class="text-white/70">·</span>
        <span class="text-white/90">
          {{ selectedPoints.length }} pt{{ selectedPoints.length !== 1 ? 's' : '' }} selected
        </span>
        <span class="text-white/50">·</span>
        <span class="text-white/70">
          <template v-if="isEditingVertices && insertAfterIndex !== null">
            Click beacon to insert after <strong class="text-white">{{ selectedPoints[insertAfterIndex]?.id }}</strong>
          </template>
          <template v-else-if="isEditingVertices">Click beacon to append · ➕ to insert at position</template>
          <template v-else>Click pegs to build polygon · click start to close · <kbd class="bg-white/20 px-1 rounded">ESC</kbd> to finish</template>
        </span>
        <template v-if="!isEditingVertices">
          <span class="text-white/50">·</span>
          <label
            class="flex items-center gap-1.5 cursor-pointer select-none text-white/80"
            title="Right-click only completes the parcel in auto-increment mode with a number in the box"
          >
            <input v-model="autoIncrementMode" type="checkbox" class="accent-teal-400 cursor-pointer" />
            Auto #
          </label>
          <input
            v-if="autoIncrementMode"
            ref="parcelDesignationInputEl"
            v-model="parcelDesignationInput"
            @keydown.enter.prevent="completePolygon()"
            placeholder="Designation…"
            class="w-28 bg-white/15 border border-white/25 rounded px-1.5 py-0.5 text-white placeholder-white/40 focus:outline-none focus:border-teal-300"
          />
        </template>
        <span v-if="autoIncrementHint" class="text-yellow-300 whitespace-nowrap" role="status">{{ autoIncrementHint }}</span>
        <span class="flex-1"></span>
        <span v-if="selectedPoints.length < 3" class="text-yellow-300 text-xs">min 3 pts</span>
      </div>

      <!-- Coordinate capture bar: what the next click on the map would record -->
      <div
        v-if="pickingCoordinates"
        class="absolute bottom-0 flex items-center gap-3 px-3 py-1.5 z-30 text-xs bg-teal-700/90"
        :class="[
          focusMode || dockOpen ? 'left-3' : 'left-0',
          focusMode ? 'right-3 rounded-t-md' : 'right-0'
        ]"
      >
        <span class="font-semibold text-white whitespace-nowrap">📍 Pick a coordinate</span>
        <span class="text-white/70">·</span>
        <span class="text-white/90">
          Click the position — Y/X are captured from it ·
          snaps to a beacon within {{ PICK_SNAP_RADIUS_PX }}px ·
          <kbd class="bg-white/20 px-1 rounded">ESC</kbd> cancels
        </span>
        <span class="flex-1"></span>
        <span class="font-mono text-teal-100 whitespace-nowrap">{{ pickReadout || '…' }}</span>
      </div>

      <!-- Drag hover chip: what releasing here will do. Nothing is written until mouseup. -->
      <div
        v-if="draggingVertexIndex !== null && dragChipPx"
        class="absolute z-40 pointer-events-none px-2 py-1 rounded text-xs shadow-lg whitespace-nowrap"
        :class="snapCandidate ? 'bg-red-600 text-white font-semibold' : 'bg-gray-900/90 text-gray-100'"
        :style="{ left: `${dragChipPx.x + 14}px`, top: `${dragChipPx.y - 10}px` }"
      >
        <template v-if="snapCandidate">
          ⤵ snap to <strong>{{ snapCandidate.id }}</strong>
          <span v-if="snapCandidate.source === 'parcel-vertex'" class="ml-1 font-normal opacity-90">
            (parcel vertex — no beacon record)
          </span>
          <span v-if="snapCandidateDivergence !== null" class="ml-1 font-normal opacity-90">
            ⚠ differs from the beacon record by {{ snapCandidateDivergence.toFixed(2) }} m
          </span>
        </template>
        <template v-else>release to cancel — no point within snap range</template>
      </div>

      <!-- ══ Side dock: parcels / vertices / legend ══════════════════════ -->
      <SideDock
        v-if="dockOpen && !focusMode"
        v-model="dockTab"
        :tabs="dockTabs"
        :open="true"
        @close="dockOpen = false"
      >
        <!-- ── Parcels tab ─────────────────────────────────────────── -->
        <div v-if="dockTab === 'parcels'" class="p-3">
          <!-- Saved Parcels (from database) -->
          <template v-if="savedParcels.size > 0 && parcels.length === 0">
            <div class="flex items-center justify-between mb-3">
              <h3 class="font-semibold text-gray-900 text-sm">💾 Saved Parcels ({{ savedParcels.size }})</h3>
              <button
                @click="refreshParcelsFromDatabase"
                class="px-3 py-1 bg-gray-600 text-white rounded-md text-xs font-medium hover:bg-gray-700 transition-colors"
                title="Refresh from database"
              >
                🔄 Refresh
              </button>
            </div>
            <div class="mb-3">
              <ParcelSelect
                :options="savedParcelOptions"
                v-model="managedParcelSelection"
                placeholder="Find a saved parcel…"
                @select="onManagedParcelPicked"
              />
            </div>
            <div class="space-y-2">
              <div
                v-for="[designation, dbParcel] in Array.from(savedParcels.entries())" 
                :key="dbParcel.id"
                :class="[
                  'border-2 rounded-lg p-3',
                  dbParcel.status === 'finalized' ? 'border-blue-600 bg-blue-50' :
                  dbParcel.status === 'approved' ? 'border-green-600 bg-green-50' :
                  'border-amber-500 bg-amber-50'
                ]"
              >
                <div class="flex items-center justify-between mb-2">
                  <h4 class="font-semibold text-gray-900 text-sm truncate">{{ designation }}</h4>
                  <div class="flex items-center gap-1 flex-shrink-0">
                    <span :class="[
                      'text-xs font-bold px-2 py-0.5 rounded',
                      dbParcel.status === 'finalized' ? 'bg-blue-200 text-blue-900' :
                      dbParcel.status === 'approved' ? 'bg-green-200 text-green-900' :
                      'bg-amber-200 text-amber-900'
                    ]">
                      {{ dbParcel.status === 'finalized' ? '✅ FIN' : 
                         dbParcel.status === 'approved' ? '🎯 APP' : 
                         '📝 DRAFT' }}
                    </span>
                    <button
                      @click="startEditingVertices(designation)"
                      :disabled="isEditingVertices || isSplitting"
                      class="text-orange-600 hover:text-orange-800 hover:bg-orange-100 rounded p-1 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                      :title="isEditingVertices ? 'Finish or cancel the current vertex edit first' : 'Edit vertices (add/remove beacons)'"
                    >
                      🔺
                    </button>
                    <button
                      @click="openParcelRenameModal({ id: dbParcel.id, oldName: designation, source: 'saved' })"
                      class="text-blue-600 hover:text-blue-800 hover:bg-blue-100 rounded p-1 transition-colors"
                      title="Rename parcel"
                    >
                      ✏️
                    </button>
                    <button
                      @click="deleteSavedParcel(dbParcel)"
                      class="text-red-600 hover:text-red-800 hover:bg-red-100 rounded p-1 transition-colors"
                      title="Delete parcel from database"
                    >
                      🗑️
                    </button>
                  </div>
                </div>
                
                <div class="text-xs text-gray-700 space-y-1">
                  <p><strong>Area:</strong> {{ Number(dbParcel.area_m2 || 0).toFixed(2) }} m² ({{ (Number(dbParcel.area_m2 || 0) / 10000).toFixed(4) }} ha)</p>
                  <p v-if="dbParcel.metadata?.points_count"><strong>Points:</strong> {{ dbParcel.metadata.points_count }}</p>
                  <p v-if="dbParcel.metadata?.closure_ratio"><strong>Closure Ratio:</strong> {{ dbParcel.metadata.closure_ratio }}</p>
                </div>
              </div>
            </div>
          </template>

          <!-- Computed Parcels (in memory) -->
          <template v-else-if="parcels.length > 0">
            <div class="flex items-center justify-between mb-3">
              <h3 class="font-semibold text-gray-900 text-sm">📊 Computed ({{ parcels.length }})</h3>
              <div class="flex gap-1.5">
                <button
                  @click="exportAreaConsistencyPDF"
                  class="px-2 py-1 bg-blue-600 text-white rounded-md text-xs font-medium hover:bg-blue-700 transition-colors"
                  title="Export Area & Consistency PDF (SGO Format)"
                >
                  📄
                </button>
                <button
                  @click="saveAllParcels"
                  class="px-2 py-1 bg-green-600 text-white rounded-md text-xs font-medium hover:bg-green-700 transition-colors"
                  title="Save all parcels to the database"
                >
                  💾
                </button>
              </div>
            </div>
            <div class="relative mb-3">
              <input
                v-model="parcelSearchQuery"
                type="text"
                placeholder="Search parcel… e.g. 1996"
                class="w-full px-3 py-1.5 pr-7 text-xs border border-gray-300 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
              <button
                v-if="parcelSearchQuery"
                @click="clearParcelSearch"
                class="absolute right-1 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-600 px-1 text-sm leading-none"
                title="Clear search"
              >✕</button>
            </div>
            <div ref="parcelsListRef" class="space-y-2">
              <div
                v-if="filteredParcels.length === 0"
                class="text-xs text-gray-500 text-center py-4"
              >
                No parcels match "{{ parcelSearchQuery }}"
              </div>
              <div 
                v-for="parcel in filteredParcels" 
                :key="parcel.designation"
                :class="[
                  'border-2 rounded-lg p-3',
                  parcel.areaResult 
                    ? 'border-blue-500 bg-blue-50'
                    : 'border-gray-300 bg-gray-50'
                ]"
              >
                <div class="flex items-center justify-between mb-2">
                  <h4 class="font-semibold text-gray-900 text-sm truncate">{{ parcel.designation }}</h4>
                  <div class="flex items-center gap-1 flex-shrink-0">
                    <span v-if="parcel.areaResult" class="text-xs font-bold px-2 py-0.5 rounded bg-blue-200 text-blue-900">
                      ✅ OK
                    </span>
                    <span v-else class="text-xs text-gray-500">…</span>
                    <button
                      @click="startEditingVertices(parcel.designation)"
                      :disabled="isEditingVertices || isSplitting"
                      class="text-orange-600 hover:text-orange-800 hover:bg-orange-100 rounded p-1 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                      :title="isEditingVertices ? 'Finish or cancel the current vertex edit first' : 'Edit vertices (add/remove beacons)'"
                    >
                      🔺
                    </button>
                    <button
                      @click="openParcelRenameModal({ id: typeof parcel.id === 'number' ? parcel.id : undefined, oldName: parcel.designation, source: 'memory', parcelRef: parcel })"
                      class="text-blue-600 hover:text-blue-800 hover:bg-blue-100 rounded p-1 transition-colors"
                      title="Rename parcel"
                    >
                      ✏️
                    </button>
                    <button
                      @click="deleteParcelConfirm(parcel)"
                      class="text-red-600 hover:text-red-800 hover:bg-red-100 rounded p-1 transition-colors"
                      title="Delete parcel"
                    >
                      🗑️
                    </button>
                  </div>
                </div>
                
                <div v-if="parcel.areaResult" class="text-xs text-gray-700 space-y-1">
                  <p><strong>Area:</strong> {{ formatArea(parcel.areaResult.area) }}</p>
                  <p><strong>Points:</strong> {{ parcel.points.length }}</p>
                  <p><strong>Closure Ratio:</strong> 1:{{ Math.round(calculateClosureRatio(parcel)).toLocaleString() }}</p>
                  <p class="text-gray-600 italic">
                    <strong>Closure Error:</strong> {{ (Math.sqrt((parcel.areaResult.residuals?.sumDy || 0)**2 + (parcel.areaResult.residuals?.sumDx || 0)**2)).toFixed(3) }}m
                  </p>
                </div>
              </div>
            </div>
          </template>

          <!-- Nothing digitized yet -->
          <div v-else class="text-center py-8 px-3">
            <div aria-hidden="true" class="text-3xl mb-2">🗺️</div>
            <p class="text-sm font-medium text-gray-700">No parcels yet</p>
            <p class="text-xs text-gray-500 mt-1">
              Press <strong>✏️ Draw Parcel</strong> in the ribbon, then click the pegs on the map to trace the boundary.
              <strong>Right-click</strong> to close the parcel — or click the first point again.
            </p>
          </div>
        </div>

        <!-- ── Vertices tab (only meaningful while editing) ────────── -->
        <div v-else-if="dockTab === 'vertices'" class="p-3">
          <div v-if="!isEditingVertices" class="text-center py-8 px-3">
            <div aria-hidden="true" class="text-3xl mb-2">🔺</div>
            <p class="text-sm font-medium text-gray-700">No parcel being edited</p>
            <p class="text-xs text-gray-500 mt-1">
              Press 🔺 on a parcel in the Parcels tab to edit its vertices.
            </p>
          </div>

          <div v-else>
            <div class="px-2 py-1.5 bg-orange-100 border border-orange-300 rounded text-xs text-orange-800 font-semibold text-center mb-2">
              ✏️ Editing: {{ editingParcelDesignation }}
            </div>
            <p class="text-xs text-gray-600 mb-2">
              <span v-if="insertAfterIndex === null">Click a beacon on the map to <strong>append</strong> it, or press ➕ to <strong>insert after</strong> a specific vertex.</span>
              <span v-else class="text-orange-700 font-semibold">⬇️ Click a beacon to insert after vertex {{ insertAfterIndex + 1 }} ({{ selectedPoints[insertAfterIndex]?.id }})</span>
            </p>
            <div class="space-y-0.5">
              <template v-for="(pt, idx) in selectedPoints" :key="pt.id + '-' + idx">
                <!-- Vertex row -->
                <div
                  :class="[
                    'flex items-center justify-between text-xs rounded px-2 py-0.5',
                    insertAfterIndex === idx
                      ? 'bg-orange-100 border border-orange-400'
                      : 'bg-white border border-gray-200'
                  ]"
                >
                  <span class="font-mono text-gray-800 truncate">{{ idx + 1 }}. {{ pt.id }}</span>
                  <div class="flex items-center gap-1 ml-2 flex-shrink-0">
                    <!-- Insert-after toggle -->
                    <button
                      @click="setInsertAfter(idx)"
                      :class="[
                        'font-bold leading-none transition-colors',
                        insertAfterIndex === idx
                          ? 'text-orange-600 hover:text-orange-800'
                          : 'text-green-500 hover:text-green-700'
                      ]"
                      :title="insertAfterIndex === idx ? 'Cancel insert mode' : `Insert new vertex after ${pt.id}`"
                    >{{ insertAfterIndex === idx ? '✕ins' : '➕' }}</button>
                    <!-- Remove vertex -->
                    <button
                      @click="removeVertexByIndex(idx)"
                      :disabled="selectedPoints.length <= 3"
                      class="text-red-500 hover:text-red-700 disabled:opacity-30 font-bold leading-none"
                      title="Remove this vertex"
                    >✕</button>
                  </div>
                </div>
                <!-- Insert-here indicator -->
                <div
                  v-show="insertAfterIndex === idx"
                  class="text-center text-xs text-orange-600 font-semibold py-0.5 bg-orange-50 border-x border-orange-200"
                >⬇ next click inserts here ⬇</div>
              </template>
            </div>
            <div class="flex gap-2 mt-3">
              <button
                @click="commitVertexEdit"
                :disabled="selectedPoints.length < 3 || isComputing"
                class="flex-1 px-3 py-2 bg-green-600 text-white rounded-md text-xs font-medium transition-colors hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed"
                title="Save vertex changes"
              >
                <span aria-hidden="true" v-if="isComputing" class="inline-block animate-spin mr-1">⏳</span>
                💾 Save ({{ selectedPoints.length }} pts)
              </button>
              <button
                @click="cancelVertexEdit"
                class="px-3 py-2 bg-red-600 text-white rounded-md text-xs font-medium transition-colors hover:bg-red-700"
                title="Cancel without saving"
              >
                ✕ Cancel
              </button>
            </div>
          </div>
        </div>

        <!-- ── Legend tab ──────────────────────────────────────────── -->
        <div v-else class="p-3">
          <h3 class="font-semibold text-gray-900 text-xs mb-2">🎨 Parcel Status</h3>
          <div class="space-y-1.5 text-xs">
            <div class="flex items-center gap-2">
              <div class="w-4 h-4 rounded border-2 border-amber-600 bg-amber-400 bg-opacity-30 flex-shrink-0"></div>
              <span class="text-gray-700">📝 Draft</span>
            </div>
            <div class="flex items-center gap-2">
              <div class="w-4 h-4 rounded border-2 border-blue-700 bg-blue-500 bg-opacity-30 flex-shrink-0"></div>
              <span class="text-gray-700">✅ Finalized</span>
            </div>
            <div class="flex items-center gap-2">
              <div class="w-4 h-4 rounded border-2 border-green-700 bg-green-500 bg-opacity-30 flex-shrink-0"></div>
              <span class="text-gray-700">🎯 Approved</span>
            </div>
          </div>

          <div class="mt-3 pt-3 border-t border-gray-200 text-xs text-gray-600">
            <p class="font-medium">🛡️ Overlap Protection:</p>
            <p class="text-gray-500">All existing parcels checked</p>
          </div>

          <div class="mt-3 pt-3 border-t border-gray-200 text-xs text-gray-600 space-y-1">
            <p class="font-semibold text-gray-900">🌍 Coordinate System</p>
            <p><strong>Source:</strong> {{ sourceEPSG }} ({{ loZoneDisplay }})</p>
            <p><strong>Display:</strong> EPSG:4326 (WGS84)</p>
            <p><strong>Points:</strong> {{ coordinatePoints.length }} survey points</p>
            <p><strong>Trig Beacons:</strong> <span class="text-red-600 font-semibold">{{ trigBeacons.length }}</span></p>
            <p v-if="parcels.length > 0" class="text-green-700 font-semibold">
              <strong>Parcels:</strong> {{ parcels.length }} computed
            </p>
            <p class="text-xs text-gray-500 mt-1">
              ℹ️ Coordinates transformed once at load - no runtime overhead
            </p>
          </div>
        </div>
      </SideDock>
    </div>

    <!-- Parcel rename modal -->
    <Teleport to="body">
    <Transition name="map-rename-modal">
      <div
        v-if="parcelRenameModal"
        v-dialog="{ label: 'Rename parcel' }"
        class="fixed inset-0 flex items-center justify-center"
        style="z-index: 99999;"
        @click.self="parcelRenameModal = null"
        @keydown.escape="parcelRenameModal = null"
      >
        <div class="absolute inset-0 bg-black/40 backdrop-blur-sm"></div>
        <div class="relative bg-white rounded-xl shadow-2xl w-full max-w-sm mx-4 overflow-hidden">
          <div class="bg-indigo-600 px-5 py-4">
            <h3 class="text-white font-semibold text-base">Rename Land Parcel</h3>
            <p class="text-indigo-200 text-xs mt-0.5">Enter the correct parcel designation</p>
          </div>
          <div class="px-5 py-4 bg-gray-50 border-b border-gray-100 flex items-center gap-4">
            <div class="w-12 h-12 rounded-full bg-indigo-100 flex items-center justify-center font-bold text-indigo-700 text-xs flex-shrink-0 text-center leading-tight px-1">
              {{ parcelRenameModal.oldName }}
            </div>
            <div class="flex-1 min-w-0">
              <p class="text-xs text-gray-500">Current name</p>
              <p class="font-semibold text-gray-900 text-sm truncate">{{ parcelRenameModal.oldName }}</p>
            </div>
          </div>
          <div class="px-5 py-4">
            <label class="block text-sm font-medium text-gray-700 mb-1">New designation</label>
            <input
              ref="parcelRenameInputRef"
              v-model="parcelRenameModal.newName"
              type="text"
              class="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400 focus:border-transparent"
              placeholder="e.g. 1735"
              @keydown.enter="confirmParcelRename"
              @keydown.escape="parcelRenameModal = null"
            />
            <p v-if="parcelRenameModal.error" class="mt-2 text-xs text-red-600">{{ parcelRenameModal.error }}</p>
          </div>
          <div class="px-5 pb-5 flex gap-3 justify-end">
            <button
              @click="parcelRenameModal = null"
              class="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors"
            >Cancel</button>
            <button
              @click="confirmParcelRename"
              :disabled="parcelRenameModal.saving || !parcelRenameModal.newName.trim() || parcelRenameModal.newName.trim() === parcelRenameModal.oldName"
              class="px-4 py-2 text-sm font-medium text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex items-center gap-2"
            >
              <span v-if="parcelRenameModal.saving" class="animate-spin rounded-full h-3 w-3 border-b-2 border-white"></span>
              {{ parcelRenameModal.saving ? 'Saving...' : 'Rename' }}
            </button>
          </div>
        </div>
      </div>
    </Transition>
    </Teleport>

    <!-- Add / Edit Beacon modal -->
    <Teleport to="body">
    <Transition name="map-rename-modal">
      <div
        v-if="beaconModal"
        v-dialog="{ label: 'Beacon' }"
        class="fixed inset-0 flex items-center justify-center"
        style="z-index: 99999;"
        @click.self="beaconModal = null"
        @keydown.escape="beaconModal = null"
      >
        <div class="absolute inset-0 bg-black/40 backdrop-blur-sm"></div>
        <div class="relative bg-white rounded-xl shadow-2xl w-full max-w-sm mx-4 overflow-hidden">
          <!-- Header -->
          <div class="bg-teal-600 px-5 py-4">
            <h3 class="text-white font-semibold text-base">
              {{ beaconModal.mode === 'add' ? '➕ Add New Beacon' : '✏️ Edit Beacon' }}
            </h3>
            <p class="text-teal-200 text-xs mt-0.5">Cape Lo coordinates (EPSG:22291)</p>
          </div>
          <!-- Fields -->
          <div class="px-5 py-4 space-y-3">
            <div>
              <label class="block text-xs font-medium text-gray-700 mb-1">Name / ID</label>
              <input
                ref="beaconModalNameRef"
                v-model="beaconModal.name"
                type="text"
                class="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-teal-400"
                placeholder="e.g. 1718A"
                @keydown.enter="confirmBeaconSave"
                @keydown.escape="beaconModal = null"
              />
            </div>
            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-medium text-gray-700 mb-1">Y — Westing</label>
                <input
                  v-model="beaconModal.y"
                  type="number"
                  step="0.001"
                  class="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-teal-400"
                  placeholder="e.g. 97581.234"
                  @keydown.enter="confirmBeaconSave"
                  @keydown.escape="beaconModal = null"
                />
              </div>
              <div>
                <label class="block text-xs font-medium text-gray-700 mb-1">X — Southing</label>
                <input
                  v-model="beaconModal.x"
                  type="number"
                  step="0.001"
                  class="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-teal-400"
                  placeholder="e.g. 2247733.456"
                  @keydown.enter="confirmBeaconSave"
                  @keydown.escape="beaconModal = null"
                />
              </div>
            </div>
            <p
              v-if="beaconModal.captured"
              class="text-xs text-teal-700 bg-teal-50 border border-teal-100 rounded-md px-2 py-1"
            >📍 {{ beaconModal.captured }}</p>
            <div>
              <label class="block text-xs font-medium text-gray-700 mb-1">Description <span class="text-gray-500">(optional)</span></label>
              <input
                v-model="beaconModal.description"
                type="text"
                class="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-teal-400"
                placeholder="e.g. Corner beacon"
                @keydown.enter="confirmBeaconSave"
                @keydown.escape="beaconModal = null"
              />
            </div>
            <div v-if="beaconModal.mode === 'edit' && !isOfficialControlStatus(beaconModal.status)" class="bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 space-y-2">
              <p class="text-xs font-semibold text-amber-900">🏛 Adopted beacon</p>
              <p class="text-[11px] text-amber-800">
                Move this point out of field observations into ADOPTED BEACONS, citing the source record. Its Y/X, status and description are carried forward.
              </p>
              <div class="grid grid-cols-2 gap-2">
                <div>
                  <label class="block text-xs font-medium text-amber-900 mb-1">S.R. number</label>
                  <input
                    v-model="beaconModal.srNumber"
                    type="text"
                    maxlength="20"
                    class="w-full border border-amber-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400"
                    placeholder="e.g. 112/2021"
                  />
                </div>
                <div>
                  <label class="block text-xs font-medium text-amber-900 mb-1">Date of survey</label>
                  <input
                    v-model="beaconModal.surveyDateRaw"
                    type="text"
                    maxlength="30"
                    class="w-full border border-amber-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400"
                    placeholder="e.g. February-21"
                  />
                </div>
              </div>
            </div>
            <p v-if="beaconModal.error" class="text-xs text-red-600">{{ beaconModal.error }}</p>
          </div>
          <!-- Actions -->
          <div class="px-5 pb-5 flex gap-3 justify-between">
            <button
              @click="beginCoordinatePick"
              :disabled="beaconModal.saving"
              class="px-4 py-2 text-sm font-medium text-teal-700 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100 disabled:opacity-50 transition-colors"
              title="Close this dialog and click the position on the map — Y and X are captured from where you click"
            >📍 Pick on map</button>
            <div class="flex gap-3">
              <button
                v-if="beaconModal.mode === 'edit' && !isOfficialControlStatus(beaconModal.status)"
                @click="confirmBeaconAdopt"
                :disabled="beaconModal.saving || !beaconModal.srNumber.trim()"
                class="px-4 py-2 text-sm font-medium text-white bg-amber-600 rounded-lg hover:bg-amber-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                title="Move this point to ADOPTED BEACONS with the source S.R. number and survey date"
              >🏛 Adopt</button>
              <button
                @click="beaconModal = null"
                :disabled="beaconModal.saving"
                class="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors"
              >Cancel</button>
              <button
                @click="confirmBeaconSave"
                :disabled="beaconModal.saving || !beaconModal.name.trim() || !beaconModal.y || !beaconModal.x"
                class="px-4 py-2 text-sm font-medium text-white bg-teal-600 rounded-lg hover:bg-teal-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex items-center gap-2"
              >
                <span v-if="beaconModal.saving" class="animate-spin rounded-full h-3 w-3 border-b-2 border-white"></span>
                {{ beaconModal.saving ? 'Saving...' : (beaconModal.mode === 'add' ? 'Add Beacon' : 'Save Changes') }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </Transition>
    </Teleport>

    <!-- Map click-to-rename modal -->
    <Teleport to="body">
    <Transition name="map-rename-modal">
      <div
        v-if="mapRenameModal"
        v-dialog="{ label: 'Rename on map' }"
        class="fixed inset-0 flex items-center justify-center"
        style="z-index: 99999;"
        @click.self="closeMapRenameModal"
        @keydown.escape="closeMapRenameModal"
      >
        <div class="absolute inset-0 bg-black/40 backdrop-blur-sm"></div>
        <div class="relative bg-white rounded-xl shadow-2xl w-full max-w-sm mx-4 overflow-hidden">
          <!-- Header -->
          <div :class="mapRenameModal.conflictPoint ? 'bg-amber-500' : 'bg-blue-600'" class="px-5 py-4">
            <h3 class="text-white font-semibold text-base">
              {{ mapRenameModal.conflictPoint ? 'Name Conflict' : 'Rename Survey Point' }}
            </h3>
            <p class="text-white/70 text-xs mt-0.5">{{ mapRenameModal.lngLat }}</p>
          </div>

          <!-- ── Normal rename view ── -->
          <template v-if="!mapRenameModal.conflictPoint">
            <!-- Point badge -->
            <div class="px-5 py-4 bg-gray-50 border-b border-gray-100 flex items-center gap-4">
              <div class="w-12 h-12 rounded-full bg-blue-100 flex items-center justify-center font-bold text-blue-700 text-sm flex-shrink-0">
                {{ mapRenameModal.status || 'P' }}
              </div>
              <div>
                <p class="font-mono font-bold text-gray-900 text-base">{{ mapRenameModal.pointId }}</p>
                <p class="text-xs text-gray-500 mt-0.5">Click Rename to save, Escape to cancel</p>
              </div>
            </div>
            <!-- Input -->
            <div class="px-5 py-4">
              <label class="block text-xs font-medium text-gray-600 mb-1.5">New name</label>
              <input
                ref="mapRenameInputRef"
                v-model="mapRenameModal.newName"
                @keydown.enter="confirmMapRename"
                @keydown.escape="closeMapRenameModal"
                @input="mapRenameModal.error = ''"
                type="text"
                :class="[
                  'w-full border rounded-lg px-3 py-2.5 font-mono text-sm focus:outline-none focus:ring-2 transition-colors',
                  mapRenameModal.error
                    ? 'border-red-400 bg-red-50 focus:ring-red-400'
                    : 'border-gray-300 focus:ring-blue-500 focus:border-blue-500'
                ]"
                :placeholder="mapRenameModal.pointId"
              />
              <p v-if="mapRenameModal.error" class="mt-1.5 text-xs text-red-600">{{ mapRenameModal.error }}</p>
            </div>
            <!-- Actions -->
            <div class="px-5 py-3 bg-gray-50 border-t border-gray-100 flex justify-end gap-2">
              <button
                @click="closeMapRenameModal"
                :disabled="mapRenameModal.saving"
                class="px-4 py-2 text-sm text-gray-600 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-50 transition-colors"
              >
                Cancel
              </button>
              <button
                @click="confirmMapRename"
                :disabled="mapRenameModal.saving || !mapRenameModal.newName.trim() || mapRenameModal.newName.trim() === mapRenameModal.pointId"
                class="px-4 py-2 text-sm text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex items-center gap-2"
              >
                <span v-if="mapRenameModal.saving" class="animate-spin inline-block w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full"></span>
                {{ mapRenameModal.saving ? 'Saving...' : 'Rename' }}
              </button>
            </div>
          </template>

          <!-- ── Conflict resolution view ── -->
          <template v-else>
            <div class="px-5 py-4 border-b border-gray-100">
              <p class="text-sm text-gray-700 mb-3">
                A point named <span class="font-mono font-semibold text-gray-900">{{ mapRenameModal.newName }}</span> already exists.
                Choose which one to keep.
              </p>
              <!-- Two-point comparison -->
              <div class="flex gap-3">
                <!-- Existing point (conflicting) -->
                <div class="flex-1 rounded-lg border-2 border-amber-300 bg-amber-50 p-3">
                  <p class="text-xs font-semibold text-amber-600 uppercase tracking-wide mb-1.5">Existing</p>
                  <div class="flex items-center gap-2 mb-2">
                    <div class="w-8 h-8 rounded-full bg-amber-200 flex items-center justify-center font-bold text-amber-700 text-xs flex-shrink-0">
                      {{ mapRenameModal.conflictPoint.status || 'P' }}
                    </div>
                    <p class="font-mono font-bold text-gray-900 text-sm">{{ mapRenameModal.conflictPoint.id }}</p>
                  </div>
                  <p class="text-xs text-gray-500 font-mono leading-tight">
                    <template v-if="mapRenameModal.conflictPoint.x || mapRenameModal.conflictPoint.y">
                      Y: {{ mapRenameModal.conflictPoint.y.toFixed(3) }}<br>
                      X: {{ mapRenameModal.conflictPoint.x.toFixed(3) }}
                    </template>
                    <template v-else>Coordinates not in current session</template>
                  </p>
                </div>
                <!-- This point (being renamed) -->
                <div class="flex-1 rounded-lg border-2 border-blue-300 bg-blue-50 p-3">
                  <p class="text-xs font-semibold text-blue-600 uppercase tracking-wide mb-1.5">This point</p>
                  <div class="flex items-center gap-2 mb-2">
                    <div class="w-8 h-8 rounded-full bg-blue-200 flex items-center justify-center font-bold text-blue-700 text-xs flex-shrink-0">
                      {{ mapRenameModal.status || 'P' }}
                    </div>
                    <p class="font-mono font-bold text-gray-900 text-sm">{{ mapRenameModal.pointId }}</p>
                  </div>
                  <p class="text-xs text-gray-500 leading-tight">{{ mapRenameModal.lngLat }}</p>
                </div>
              </div>
            </div>
            <!-- Conflict actions -->
            <div class="px-5 py-3 bg-gray-50 border-t border-gray-100 flex flex-col gap-2">
              <button
                @click="resolveRenameConflict(true)"
                :disabled="mapRenameModal.saving"
                class="w-full px-4 py-2 text-sm text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-2"
              >
                <span v-if="mapRenameModal.saving" class="animate-spin inline-block w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full"></span>
                <template v-else>
                  Delete "{{ mapRenameModal.conflictPoint.id }}" and rename this point
                </template>
                <template v-if="mapRenameModal.saving">Processing...</template>
              </button>
              <button
                @click="resolveRenameConflict(false)"
                :disabled="mapRenameModal.saving"
                class="w-full px-4 py-2 text-sm text-gray-600 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-50 transition-colors"
              >
                Cancel — keep both points
              </button>
            </div>
          </template>
        </div>
      </div>
    </Transition>
    </Teleport>

    <!-- Affected-parcels confirm modal (destructive point edits/deletes) -->
    <Teleport to="body">
      <Transition name="modal">
        <div
          v-if="affectedParcelsConfirm"
          v-dialog="{ label: 'Parcels affected by this change' }"
          class="fixed inset-0 flex items-center justify-center"
          style="z-index: 999999;"
          tabindex="-1"
          @click.self="rejectAffectedParcelsConfirm"
          @keydown.escape="rejectAffectedParcelsConfirm"
        >
          <div class="absolute inset-0 bg-black/40 backdrop-blur-sm"></div>
          <div class="relative bg-white rounded-xl shadow-2xl w-full max-w-md mx-4 overflow-hidden">
            <div class="px-5 py-4 bg-amber-500">
              <h3 class="text-white font-semibold text-base">
                {{ affectedParcelsConfirm.intent === 'delete' ? 'Delete this point?' : (affectedParcelsConfirm.intent === 'adopt' ? 'Adopt this beacon?' : 'Apply this change?') }}
              </h3>
              <p class="text-amber-100 text-xs mt-0.5">
                Point "{{ affectedParcelsConfirm.pointName }}" is used by {{ affectedParcelsConfirm.parcels.length }} parcel{{ affectedParcelsConfirm.parcels.length === 1 ? '' : 's' }}.
              </p>
            </div>
            <div class="px-5 py-3 max-h-48 overflow-y-auto bg-gray-50">
              <ul class="text-xs text-gray-700 space-y-1 font-mono">
                <li v-for="p in affectedParcelsConfirm.parcels" :key="p.id">
                  &bull; {{ p.stand }} &mdash; {{ p.designation }}
                </li>
              </ul>
            </div>
            <div class="px-5 py-3 text-xs text-gray-600 bg-amber-50 border-t border-amber-100">
              {{ affectedParcelsConfirm.intent === 'adopt'
                ? 'Proceeding will move the point into ADOPTED BEACONS with its source S.R. number and date, and re-run parcel computation.'
                : 'Proceeding will apply the change and re-run parcel computation so the affected parcels pick up the new beacon geometry.' }}
            </div>
            <div class="px-5 py-3 bg-gray-50 border-t border-gray-100 flex justify-end gap-2">
              <button
                @click="rejectAffectedParcelsConfirm"
                class="px-4 py-2 text-sm text-gray-600 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors"
              >
                Cancel
              </button>
              <button
                @click="resolveAffectedParcelsConfirm"
                class="px-4 py-2 text-sm text-white bg-amber-600 rounded-lg hover:bg-amber-700 transition-colors"
              >
                Proceed
              </button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- Repair Beacon Names confirm modal (multi-rename plan preview) -->
    <Teleport to="body">
      <Transition name="modal">
        <div
          v-if="repairConfirm"
          v-dialog="{ label: 'Confirm repair' }"
          class="fixed inset-0 flex items-center justify-center"
          style="z-index: 999999;"
          tabindex="-1"
          @click.self="rejectRepairConfirm"
          @keydown.escape="rejectRepairConfirm"
        >
          <div class="absolute inset-0 bg-black/40 backdrop-blur-sm"></div>
          <div class="relative bg-white rounded-xl shadow-2xl w-full max-w-lg mx-4 overflow-hidden">
            <div class="px-5 py-4 bg-teal-600">
              <h3 class="text-white font-semibold text-base">🔧 Repair Beacon Names</h3>
              <p class="text-teal-200 text-xs mt-0.5">Preview — nothing is written until you proceed</p>
            </div>
            <div class="px-5 py-3 max-h-80 overflow-y-auto bg-gray-50 text-xs text-gray-700 font-mono">
              <template v-for="(section, si) in repairConfirm.sections" :key="si">
                <p class="font-bold text-gray-900 mt-2 first:mt-0">{{ section.heading }}</p>
                <p v-for="(line, li) in section.lines" :key="li" class="whitespace-pre-wrap">{{ line }}</p>
              </template>
            </div>
            <div class="px-5 py-3 text-xs text-gray-600 bg-teal-50 border-t border-teal-100">
              Proceeding will normalise beacon names, update every workflow copy, and
              patch each affected parcel's stored names (metadata only — no recompute,
              no geometry change).
            </div>
            <div class="px-5 py-3 bg-gray-50 border-t border-gray-100 flex justify-end gap-2">
              <button
                @click="rejectRepairConfirm"
                class="px-4 py-2 text-sm text-gray-600 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors"
              >
                Cancel
              </button>
              <button
                @click="resolveRepairConfirm"
                class="px-4 py-2 text-sm text-white bg-teal-600 rounded-lg hover:bg-teal-700 transition-colors"
              >
                Proceed
              </button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { confirmDialog, notifyError, notifyFailure, notifySuccess, notifyWarning } from '@/composables/useNotifications'
import { describeError } from '@/utils/errorMessage'
import { loadCoverLetterhead } from '@/utils/letterheadInfo'
import { withAdoptedPoints } from '@/utils/adoptedPoints'
import { ref, onMounted, onBeforeUnmount, inject, computed, watch, nextTick } from 'vue';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// axios no longer used directly: all calls go through the shared client so the
// bearer token is attached.
import { capeLoToWGS84, capeLoArrayToWGS84, calculateWGS84Bounds, geoJsonToCapeLoPoint, type CapeLoPoint } from '../../../utils/coordinateTransform';
import { wgs84ToCape, type LoZone } from '../../../utils/geodeticTransform';
import { newDraft, addVertex, undoVertex, clearDraft, type CutDraft } from '../../../utils/cutDrawing';
import { readCuts, writeCuts, type StoredCut } from '../../../utils/cutStorage';
import { buildSheetPayloads } from '../../../utils/sheetPayloads';
import { nameCutPoints } from '../../../../../app-shared/cutPointNames';
import { shoelaceAreaYX } from '../../../utils/registryGeometry';
import { splitFigure, splitFigureMultiple, resolveEndpointToward } from '../../../../../app-shared/figureSplit';
import { areaCompute, type AreaComputeResponse } from '../../../services/compute';
import { asBaseMapParcel, parcelFromBaseRecord } from '../../../utils/surveyParcels';
import { useAreaCompliance, type AreaType, type Parcel } from '../../../composables/useAreaCompliance';
import { useParcelGeometry } from '../../../composables/useParcelGeometry';
import { useComprehensivePDF, type NarrativeReportOptions } from '../../../composables/useComprehensivePDF';
import { dispensationFromWorkflow } from '../../../composables/useDispensationCertificate';
import { dsgCertificateFromWorkflow } from '../../../composables/useDSGCertificate';
import { useAreaConsistencyPDF } from '../../../composables/useAreaConsistencyPDF';
import { CalculationsPart1Generator, type SurveyPoint } from '../../../utils/calculations-part1';
import { ComprehensiveDocumentGenerator } from '../../../utils/comprehensive-document';
import { siteCalibrationFrom, localControlFrom, localControlToRegistryRows } from '../../../utils/siteCalibration';
import { generateCalibrationReportPDF } from '../../../utils/calibration-pdf';
import { displayTrigName } from '../../../../../app-shared/trigName';
import { isOfficialControlStatus } from '../../../utils/beaconStatus';
import { drawControlTriangle, isOcpPoint } from '../../../utils/controlTriangleIcon';
import { autoSaveStepProducts } from '../../../services/workflowProductStorage';
import { polygon as turfPolygon, featureCollection } from '@turf/helpers';
import booleanContains from '@turf/boolean-contains';
import intersect from '@turf/intersect';
import area from '@turf/area';
import { listLandParcels, createLandParcel, finalizeLandParcels, deleteLandParcel, updateLandParcel, listCoordinatePoints, renameCoordinatePoint, createCoordinatePoint, updateCoordinatePoint, deleteCoordinatePoint, deleteCoordinatePointByName, normalizeCoordinatePointNames, type LandParcel, type CoordinatePoint } from '../../../services/spatial';
import { useCadastralWorkflow } from '../../../composables/useCadastralWorkflow';
import api from '../../../services/api';
import { adoptCoordinatePoint, listAdoptedBeacons, listOwnSrNumbers, calibrationSourceSr } from '../../../services/adoptedBeacons';
import { adoptedPointRef } from '../../../utils/adoptedBasis';
import { saveDocument } from '../../../services/documentStorage';
import { validateParcel, formatValidationMessage, type ValidationResult } from '../../../services/parcelValidation';
import { nextDesignation } from '../../../utils/parcelNumbering';
import PointRenamePanel from '../../../components/cadastral/PointRenamePanel.vue';
import ParcelDigitizeRibbon from '../../../components/cadastral/ParcelDigitizeRibbon.vue';
import SideDock from '../../../components/ribbon/SideDock.vue';
import ParcelSelect from '@/components/inputs/ParcelSelect.vue'
import { buildParcelOptions } from '@/components/inputs/parcelSelect'
import { buildPlanDesignation, composeSurveySource } from '@/utils/planDesignation';
import { designationStandNames } from '@/utils/designationParcels';
import { surveyDateForPrint, undatedPointDate } from '@/utils/surveyDate';
import { checkLodgementDocuments } from '@/composables/useLodgementCheck';
import { useRecordComposition } from '@/composables/useRecordComposition';
import { buildLodgementWarnings, withRecordPlans } from '@/utils/lodgementDocuments';
import { collectEnclosures, enclosureWarnings, type CollectedEnclosures } from '@/services/recordEnclosures'
import { missingDiagramWarning, withEnclosures } from '@/utils/recordEnclosures'
import { coordinatesChangedAt } from './diagramFreshness'
import { documentsChangeOf } from './landRename'
import { bringReportUpToPermit, permitRecordWarnings } from '@/services/permitCheck';
import { saveSurveyRecordSections } from '@/composables/useSurveyRecordOutputs';
import { buildReportDataFromWorkflow } from '@/utils/reportDataFromWorkflow';
import { sampleDataProblem, foundBeaconRows } from '@/utils/sampleBeacons';
import { resolveSurveyDesignation } from '@/utils/surveyDesignation';
import type { ReportOnSurveyData } from '@/types/cadastral';
import {
  buildSnapIndex,
  eligibleCandidates,
  nearestCandidate,
  applySubstitution,
  planCascade,
  describeCascadeOutcome,
  SNAP_RADIUS_PX,
  type SnapCandidate,
  type VertexPoint,
  type CascadeOutcome,
} from './vertexSnap';
import { outsideFigureFirst } from './parcelRenderOrder';
import { normalizeBeaconName, findCaseFoldDuplicates, splitBeaconName, labelParts } from '../../../../../app-shared/beaconName';
import { formatSummary } from './beaconReconcile';
import { propagateRename, describeRepairResult, renameWorkflowCopies, renamePointList, buildBeaconRepairPlan, runBeaconRepair } from './beaconRepairFlow';

// Inject workflow state
const workflowState = inject<any>('workflowState');

// ── Ribbon / dock shell ───────────────────────────────────────────────────────
// dockOpen + focusMode default to false so the map starts completely clear for
// digitizing. Focus mode additionally drops the header, ribbon and every overlay,
// leaving the whole viewport as bare map.
const dockOpen = ref(false);
const focusMode = ref(false);
const dockTab = ref<'parcels' | 'vertices' | 'legend'>('parcels');
// Ribbon can be minimised to just its tab strip, the way AutoCAD and QGIS let
// you reclaim the canvas without losing access to the commands.
const ribbonCollapsed = ref(false);

const dockTabs = computed(() => [
  {
    id: 'parcels',
    label: 'Parcels',
    icon: '🗺️',
    title: 'Saved and computed parcels',
    badge: savedParcels.value.size + parcels.value.length || null,
  },
  {
    id: 'vertices',
    label: 'Vertices',
    icon: '🔺',
    title: 'Vertex list of the parcel being edited',
    badge: isEditingVertices.value ? selectedPoints.value.length : null,
  },
  { id: 'legend', label: 'Legend', icon: '🎨', title: 'Parcel status colours and CRS info' },
]);

/** Single entry point for every ribbon tile. */
function runRibbonAction(id: string) {
  switch (id) {
    // Parcel
    case 'start-drawing': return startDrawing();
    case 'toggle-digitizing-lock': {
      const wasLocked = digitizingLocked.value;
      digitizingLocked.value = !digitizingLocked.value;
      // "Stop Digitizing" must actually stop: while an active sketch survives
      // the lock, the Drawing group (Undo/Complete/Cancel and the "N points
      // placed" note) keeps rendering unchanged and map clicks keep adding
      // points — the control looked like it did nothing. Unlocking below
      // assumes no sketch is running, and startDrawing() refuses while
      // locked, so a mid-sketch lock was a dead end. A vertex edit also sets
      // isDrawing but belongs to Modify, not digitizing — leave it open.
      if (digitizingLocked.value) {
        if (isSplitting.value) cancelSplit();
        if (isDrawing.value && !isEditingVertices.value) cancelDrawing();
        return;
      }
      // "Start Digitizing" should drop straight into a new parcel sketch —
      // no separate "Draw Parcel" click needed each time.
      if (wasLocked && !isDrawing.value && !isSplitting.value) {
        startDrawing();
      }
      return;
    }
    case 'start-splitting': return startSplitting();
    case 'delete-cut': return deleteStoredCut();
    case 'name-cut-points': return openCutNames();
    case 'add-beacon': return openAddBeaconModal();
    case 'pick-point': return startPickPoint();

    // Drawing
    case 'undo-point': return undoLastPoint();
    case 'complete-polygon': return completePolygon();
    case 'cancel-drawing': return cancelDrawing();

    // Cut line
    case 'undo-cut': return undoCut();
    case 'finish-split': return finishSplit();
    case 'cancel-split': return cancelSplit();

    // Vertex editing
    case 'commit-vertex-edit': return commitVertexEdit();
    case 'cancel-vertex-edit': return cancelVertexEdit();

    // Output
    case 'export-pdf': return exportAreaConsistencyPDF();
    case 'save-all': return saveAllParcels();

    // Layers
    case 'toggle-satellite': return toggleSatellite();
    case 'toggle-labels': return toggleLabels();
    case 'toggle-trigs':
      showTrigInset.value = !showTrigInset.value;
      return;

    // Navigation
    case 'fit-view': return fitToPoints();
    case 'refresh': return refreshParcelsFromDatabase();
    case 'recompute': return recomputeAllParcels();

    // Points
    case 'toggle-rename':
      showRenamePanel.value = !showRenamePanel.value;
      return;
    case 'repair-beacons': return repairParcelBeaconNames();

    // Shell
    case 'toggle-dock': return toggleDock();
    case 'toggle-focus': return toggleFocusMode();
    case 'open-panel': return toggleDock();
    default: return;
  }
}

/** Side panel. Vertex editing forces it open on the Vertices tab. */
function toggleDock() {
  dockOpen.value = !dockOpen.value;
}

function toggleFocusMode() {
  focusMode.value = !focusMode.value;
  // Leaving focus mode restores the header and ribbon but deliberately leaves the
  // side panel as the user had it, so returning from a cleared drawing area gives
  // the bare map back rather than popping the parcels panel open.
}

const { loadComposition } = useRecordComposition();

// Map references
const mapContainer = ref<HTMLDivElement | null>(null);
const insetMapContainer = ref<HTMLDivElement | null>(null);
let map: maplibregl.Map | null = null;
let insetMap: maplibregl.Map | null = null;
const isLoading = ref(true);
const showLabels = ref(true);
const satelliteVisible = ref(false); // Start with OSM - satellite tiles may be blocked
const showTrigInset = ref(true); // Show trig beacon inset by default

// No emits needed - MapLibre is the only viewer

// ── Point Rename ──────────────────────────────────────────────────────────────
const showRenamePanel = ref(false);
const { saveWorkflowState: _saveWorkflowState, removePointsFromWorkflow } = useCadastralWorkflow();

// Live set of point names from DB — fetched on init and kept up-to-date after renames.
// Used for pre-flight duplicate detection so stale in-memory state never causes a missed conflict.
const dbPointNames = ref<Set<string>>(new Set());

// Map of point name → numeric DB row id — used by openEditBeaconModal to pass _dbId.
const dbPointIds = ref<Map<string, number>>(new Map());

async function refreshDbPointNames() {
  const pid = workflowState?.projectInfo?.projectId;
  if (!pid) return;
  try {
    const pts = await listCoordinatePoints(Number(pid));
    dbPointNames.value = new Set(pts.map((p: any) => p.name));
    dbPointIds.value = new Map(pts.map((p: any) => [p.name, p.id]));

    // Reconcile: patch any adjustedCoordinates entries whose pointId no longer matches
    // the DB name for those coordinates (happens when a previous rename save silently failed).
    if (!Array.isArray(workflowState?.adjustedCoordinates) || pts.length === 0) return;

    // Build a coordinate-keyed map: "y_rounded,x_rounded" -> current DB name
    // Round to 2 dp to absorb trivial float differences between DB and in-memory values.
    const coordToName = new Map<string, string>();
    for (const p of pts) {
      const key = `${Number(p.y).toFixed(2)},${Number(p.x).toFixed(2)}`;
      coordToName.set(key, p.name);
    }

    let patched = false;
    const reconciled = workflowState.adjustedCoordinates.map((c: any) => {
      const key = `${Number(c.y).toFixed(2)},${Number(c.x).toFixed(2)}`;
      const dbName = coordToName.get(key);
      const currentId = c.pointId || c.id || c.name;
      if (dbName && dbName !== currentId) {
        console.log(`[Reconcile] Patching stale name: "${currentId}" → "${dbName}"`);
        patched = true;
        return {
          ...c,
          ...(('pointId' in c) && { pointId: dbName }),
          ...(('id' in c) && { id: dbName }),
          ...(('name' in c) && { name: dbName }),
        };
      }
      return c;
    });

    if (patched) {
      workflowState.adjustedCoordinates = reconciled;
      // Persist the corrected coordinates so future reloads are already correct.
      try {
        await api.patch(`/survey-projects/${pid}/workflow`, {
          step: 'calculations-part1',
          action: 'update',
          metadata: {
            adjusted_coordinates: reconciled,
            timestamp: new Date().toISOString()
          }
        });
        console.log('[Reconcile] ✅ Persisted corrected adjusted_coordinates to step_data');
      } catch (e) {
        console.warn('[Reconcile] ⚠️ Could not persist reconciled coordinates:', e);
      }
    }
  } catch {
    // Non-fatal: fall back to in-memory check
  }
}

// Tracked GeoJSON for live map updates — updated immediately on rename
const livePegGeojson = ref<GeoJSON.FeatureCollection | null>(null);
watch(livePegGeojson, (geojson) => {
  if (!geojson || !map) return;
  const src = map.getSource('survey-pegs') as maplibregl.GeoJSONSource | undefined;
  if (src) src.setData(geojson);
}, { deep: false });

// Map click-to-rename modal state
const mapRenameModal = ref<{
  pointId: string;
  newName: string;
  status: string;
  lngLat: string;
  error: string;
  saving: boolean;
  conflictPoint?: { id: string; x: number; y: number; status: string } | null;
} | null>(null);
const mapRenameInputRef = ref<HTMLInputElement | null>(null);

// Affected-parcels confirm gate (destructive point edits / deletes)
const affectedParcelsConfirm = ref<{
  pointName: string;
  parcels: Array<{ id: number; stand: string; designation: string }>;
  intent: 'edit' | 'delete' | 'adopt';
  resolve: () => void;
  reject: (e: Error) => void;
} | null>(null);

function resolveAffectedParcelsConfirm() {
  const m = affectedParcelsConfirm.value;
  if (!m) return;
  affectedParcelsConfirm.value = null;
  m.resolve();
}

function rejectAffectedParcelsConfirm() {
  const m = affectedParcelsConfirm.value;
  if (!m) return;
  affectedParcelsConfirm.value = null;
  m.reject(new Error('cancelled'));
}

// Repair Beacon Names confirm gate (multi-rename plan preview)
const repairConfirm = ref<{
  summary: string;
  sections: Array<{ heading: string; lines: string[] }>;
  resolve: () => void;
  reject: (reason: Error) => void;
} | null>(null);

async function showRepairConfirm(summary: any, text: string): Promise<void> {
  return new Promise((resolve, reject) => {
    repairConfirm.value = { summary: text, sections: summary.sections, resolve, reject };
  });
}
function resolveRepairConfirm() {
  const m = repairConfirm.value;
  repairConfirm.value = null;
  m?.resolve();
}
function rejectRepairConfirm() {
  const m = repairConfirm.value;
  repairConfirm.value = null;
  m?.reject(new Error('cancelled'));
}

function openMapRenameModal(pointId: string, status: string, lngLat: string) {
  mapRenameModal.value = { pointId, newName: pointId, status, lngLat, error: '', saving: false, conflictPoint: null };
  nextTick(() => { mapRenameInputRef.value?.focus(); mapRenameInputRef.value?.select(); });
}

function closeMapRenameModal() {
  mapRenameModal.value = null;
}

function _findConflictPoint(name: string): { id: string; x: number; y: number; status: string } {
  // Try in-memory first; fall back to a stub so the conflict UI always shows
  const found = coordinatePoints.value.find((p: any) => p.id === name);
  return found
    ? { id: found.id, x: found.x ?? 0, y: found.y ?? 0, status: found.status || 'P' }
    : { id: name, x: 0, y: 0, status: 'P' };
}

async function confirmMapRename() {
  const modal = mapRenameModal.value;
  if (!modal || modal.saving) return;
  const newName = normalizeBeaconName(modal.newName.trim());
  if (!newName || newName === modal.pointId) { closeMapRenameModal(); return; }
  if (!newName) { modal.error = 'Name cannot be empty'; return; }

  // In-memory duplicate check — case-fold aware (decision 15)
  const inMemory = coordinatePoints.value.some(
    (p: any) => p.id !== modal.pointId && normalizeBeaconName(p.id) === newName
  );
  if (inMemory) {
    modal.conflictPoint = _findConflictPoint(newName);
    modal.error = '';
    return;
  }

  modal.saving = true;
  modal.error = '';
  modal.conflictPoint = null;
  try {
    await handlePointRename({ oldName: modal.pointId, newName });
    handleRenameComplete([{ oldName: modal.pointId, newName }]);
    closeMapRenameModal();
  } catch (e: any) {
    const backendMsg = e?.response?.data?.error;
    if (e?.response?.status === 409) {
      // Always show conflict UI — _findConflictPoint stubs missing points
      modal.conflictPoint = _findConflictPoint(newName);
      modal.error = '';
    } else if (e?.response?.status === 404) {
      modal.error = backendMsg || `Point "${modal.pointId}" not found — try reloading`;
    } else {
      modal.error = backendMsg || e?.message || 'Rename failed';
    }
    modal.saving = false;
  }
}

async function resolveRenameConflict(deleteConflicting: boolean) {
  const modal = mapRenameModal.value;
  if (!modal || modal.saving || !modal.conflictPoint) return;
  const newName = normalizeBeaconName(modal.newName.trim());
  const conflictName = modal.conflictPoint.id;

  if (!deleteConflicting) {
    modal.conflictPoint = null;
    return;
  }

  modal.saving = true;
  const projectId = workflowState?.projectInfo?.projectId;
  try {
    // Delete the conflicting point from DB (404 = memory-only, that's fine)
    try {
      await deleteCoordinatePointByName(Number(projectId), conflictName);
    } catch (dbErr: any) {
      if (dbErr?.response?.status !== 404) throw dbErr;
    }
    // Remove from workflowState
    if (Array.isArray(workflowState?.adjustedCoordinates)) {
      workflowState.adjustedCoordinates = workflowState.adjustedCoordinates.filter((c: any) => {
        const cId = c.id || c.pointId || c.name || c.label;
        return cId !== conflictName;
      });
    }
    dbPointNames.value.delete(conflictName);
    dbPointIds.value.delete(conflictName);

    // Now perform the rename
    await handlePointRename({ oldName: modal.pointId, newName });
    handleRenameComplete([{ oldName: modal.pointId, newName }]);
    closeMapRenameModal();
  } catch (e: any) {
    modal.conflictPoint = null;
    modal.error = e?.response?.data?.error || e?.message || 'Operation failed';
    modal.saving = false;
  }
}

// ── Parcel rename modal state ─────────────────────────────────────────────────
const parcelRenameModal = ref<{
  id: number | undefined;
  oldName: string;
  newName: string;
  source: 'saved' | 'memory';
  parcelRef?: any;
  error: string;
  saving: boolean;
} | null>(null);
const parcelRenameInputRef = ref<HTMLInputElement | null>(null);

function openParcelRenameModal(opts: { id: number | undefined; oldName: string; source: 'saved' | 'memory'; parcelRef?: any }) {
  parcelRenameModal.value = { ...opts, newName: opts.oldName, error: '', saving: false };
  nextTick(() => { parcelRenameInputRef.value?.focus(); parcelRenameInputRef.value?.select(); });
}

async function confirmParcelRename() {
  const modal = parcelRenameModal.value;
  if (!modal || modal.saving) return;
  const newName = modal.newName.trim();
  if (!newName || newName === modal.oldName) { parcelRenameModal.value = null; return; }

  // Duplicate guard: new name must not already exist in savedParcels or parcels
  const nameExists =
    savedParcels.value.has(newName) ||
    parcels.value.some((p: any) => p.designation === newName);
  if (nameExists) {
    modal.error = `"${newName}" already exists. Each parcel must have a unique designation.`;
    return;
  }

  modal.saving = true;
  modal.error = '';

  try {
    // 1. Persist to DB if we have a DB id
    if (modal.id) {
      await updateLandParcel(modal.id, { stand: newName, designation: newName });
    }

    const oldName = modal.oldName;

    // 2. Update savedParcels map (re-key with new name)
    if (savedParcels.value.has(oldName)) {
      const entry = savedParcels.value.get(oldName)!;
      entry.stand = newName;
      entry.designation = newName;
      savedParcels.value.delete(oldName);
      savedParcels.value.set(newName, entry);
    }

    // 3. Update existingParcelIds map
    if (existingParcelIds.value.has(oldName)) {
      const id = existingParcelIds.value.get(oldName)!;
      existingParcelIds.value.delete(oldName);
      existingParcelIds.value.set(newName, id);
    }

    // 4. Update in-memory parcels array
    const memParcel = modal.parcelRef ?? parcels.value.find((p: any) => p.designation === oldName);
    if (memParcel) {
      memParcel.designation = newName;
    }

    // 5. Refresh map source so the label updates immediately
    const source = map?.getSource('parcels') as maplibregl.GeoJSONSource | undefined;
    if (source) {
      // Rebuild features from savedParcels (same logic as refreshParcelsFromDatabase)
      const features = Array.from(savedParcels.value.values()).map((dbParcel) => {
        const parcelName = dbParcel.designation || dbParcel.stand;
        const areaValue = Math.abs(Number(dbParcel.area_m2 ?? 0));
        const areaDisplay = areaValue >= 10000
          ? `${(areaValue / 10000).toFixed(4)} ha`
          : `${areaValue.toFixed(2)} m²`;
        let geometry = dbParcel.geom || (dbParcel as any).geometry;
        if (typeof geometry === 'string') { try { geometry = JSON.parse(geometry); } catch { return null; } }
        if (geometry?.crs) delete geometry.crs;
        if (geometry?.coordinates) {
          const loZone = workflowState?.projectInfo?.centralMeridian || 31;
          geometry = transformGeometryToWGS84(geometry, loZone);
        }
        return geometry ? {
          type: 'Feature' as const,
          geometry,
          properties: { id: dbParcel.id, designation: parcelName, area: areaDisplay, status: dbParcel.status || 'draft' }
        } : null;
      }).filter(Boolean);
      source.setData({ type: 'FeatureCollection', features: outsideFigureFirst(features as any[]) });
    }

    console.log(`[ParcelRename] ✅ Renamed "${oldName}" → "${newName}"`);
    parcelRenameModal.value = null;
  } catch (e: any) {
    const backendMsg = e?.response?.data?.error;
    modal.error = backendMsg || e?.message || 'Rename failed';
    modal.saving = false;
  }
}

const surveyPegPoints = computed(() =>
  coordinatePoints.value.filter((p: any) => !isOfficialControlStatus(p.status))
);

async function findAffectedParcels(
  pointName: string
): Promise<Array<{ id: number; stand: string; designation: string; capeLoPoints: any[] }>> {
  const projectId = workflowState?.projectInfo?.projectId;
  if (!projectId) return [];
  const parcels = await listLandParcels(Number(projectId));
  const out: Array<{ id: number; stand: string; designation: string; capeLoPoints: any[] }> = [];
  for (const p of parcels) {
    const capeLoPoints: any[] = (p.metadata as any)?.cape_lo_points ?? [];
    if (capeLoPoints.some(v => v?.id === pointName)) {
      out.push({
        id: p.id,
        stand: p.stand,
        designation: (p as any).designation ?? p.stand,
        // Carried so planCascade can pre-flight without a second listLandParcels call.
        capeLoPoints,
      });
    }
  }
  return out;
}

/**
 * Show the affected-parcels gate for an ALREADY-FETCHED list. Resolves on Proceed,
 * rejects with Error('cancelled') on Cancel. Split out of
 * requireAffectedParcelsConfirm so a caller holding the list does not refetch it.
 */
async function showAffectedParcelsConfirm(
  pointName: string,
  parcels: Array<{ id: number; stand: string; designation: string }>,
  intent: 'edit' | 'delete' | 'adopt'
): Promise<void> {
  if (parcels.length === 0) return;
  await new Promise<void>((resolve, reject) => {
    affectedParcelsConfirm.value = { pointName, parcels, intent, resolve, reject };
  });
}

async function requireAffectedParcelsConfirm(
  pointName: string,
  intent: 'edit' | 'delete' | 'adopt'
): Promise<Array<{ id: number; stand: string; designation: string; capeLoPoints: any[] }>> {
  const parcels = await findAffectedParcels(pointName);
  await showAffectedParcelsConfirm(pointName, parcels, intent);
  return parcels;
}

async function editPanelHandler(
  oldName: string,
  patch: { name?: string; y?: number; x?: number; description?: string }
): Promise<void> {
  // Classify the patch. Description-only is non-destructive: no affected-
  // parcels confirm, no recompute. Anything else (name / y / x) is destructive.
  const onlyDescription =
    patch.description !== undefined
    && patch.name === undefined
    && patch.y === undefined
    && patch.x === undefined;

  // Affected parcels list — captured here so we can pass it to
  // recomputeAllParcels and avoid re-iterating every parcel on the page
  // (a 210-parcel project takes ~15s of serial network round-trips).
  let affectedParcels: Array<{ id: number; stand: string; designation: string }> = [];

  if (!onlyDescription) {
    try {
      affectedParcels = await requireAffectedParcelsConfirm(oldName, 'edit');
    } catch (e: any) {
      // User cancel comes from rejectAffectedParcelsConfirm with message
      // 'cancelled'. Other errors (e.g. listLandParcels network failure)
      // must surface so the panel can show them instead of silently aborting.
      if (e?.message === 'cancelled') throw new Error('cancelled');
      throw e;
    }
  }

  // Name change goes through the existing rename pipeline (DB + workflow +
  // land_parcels.metadata.cape_lo_points + map labels). Normalise the typed
  // form so the stored string equals the canonical one (decision 12).
  if (patch.name && normalizeBeaconName(patch.name) !== oldName) {
    patch.name = normalizeBeaconName(patch.name);
    await handlePointRename({ oldName, newName: patch.name });
  }

  // Y / X / description go through PUT /coordinate-points/:id.
  const hasFieldChange = patch.y !== undefined
    || patch.x !== undefined
    || patch.description !== undefined;

  if (hasFieldChange) {
    const currentName = patch.name ?? oldName;

    // Resolve numeric DB id via dbPointIds (with listCoordinatePoints fallback).
    let resolvedDbId = dbPointIds.value.get(currentName);
    if (resolvedDbId === undefined) {
      const projectId = workflowState?.projectInfo?.projectId;
      if (!projectId) {
        throw new Error(`Cannot find point id for "${currentName}": no project loaded`);
      }
      try {
        const all = await listCoordinatePoints(Number(projectId));
        const match = all.find((p: any) => p.name === currentName);
        if (match?.id !== undefined) {
          dbPointIds.value.set(currentName, match.id);
          resolvedDbId = match.id;
        }
      } catch {
        // fall through to throw below
      }
    }
    if (resolvedDbId === undefined) {
      throw new Error(`Cannot find point id for "${currentName}"`);
    }

    const apiPatch: { y?: number; x?: number; description?: string } = {};
    if (patch.y !== undefined)           apiPatch.y = patch.y;
    if (patch.x !== undefined)           apiPatch.x = patch.x;
    if (patch.description !== undefined) apiPatch.description = patch.description;
    await updateCoordinatePoint(resolvedDbId, apiPatch);

    const updateEntry = (entry: any) => {
      if (entry === null || typeof entry !== 'object') return entry;
      const id = entry.pointId ?? entry.id ?? entry.name;
      if (id !== currentName) return entry;
      return {
        ...entry,
        ...(patch.y !== undefined && { y: patch.y }),
        ...(patch.x !== undefined && { x: patch.x }),
        ...(patch.description !== undefined && { description: patch.description }),
      };
    };
    if (Array.isArray(workflowState?.adjustedCoordinates)) {
      workflowState.adjustedCoordinates = workflowState.adjustedCoordinates.map(updateEntry);
    }
    if (Array.isArray(workflowState?.importedPoints)) {
      workflowState.importedPoints = workflowState.importedPoints.map(updateEntry);
    }

    const projectId = workflowState?.projectInfo?.projectId;
    if (projectId) {
      try {
        await api.patch(`/survey-projects/${projectId}/workflow`, {
          step: 'calculations-part1',
          action: 'update',
          metadata: {
            adjusted_coordinates: workflowState.adjustedCoordinates,
            point_edit: { name: currentName, patch: apiPatch, at: new Date().toISOString() },
            timestamp: new Date().toISOString(),
          },
        });
      } catch (e) {
        console.warn('[PointEdit] Could not persist edit to workflow state:', e);
      }
    }
  }

  // Rebuild affected parcels: rewrite geom + cape_lo_points to reflect the
  // edit. recomputeAllParcels would only refresh residuals using stale
  // metadata, leaving the parcel geometry pointing at the OLD beacon coords.
  if (!onlyDescription && affectedParcels.length > 0) {
    await rebuildAffectedParcels(affectedParcels, {
      kind: 'edit',
      name: patch.name ?? oldName,
      y: patch.y,
      x: patch.x,
      description: patch.description,
    });
  }

  // Force the survey-peg map source to re-read from workflowState. The panel
  // also emits 'edit-complete' which triggers this via the parent, but doing
  // it here makes the refresh part of the same handler so the marker can't
  // stall behind the panel's close transition.
  handleRenameComplete([]);
}

async function deletePanelHandler(name: string): Promise<void> {
  let affectedParcels: Array<{ id: number; stand: string; designation: string }> = [];
  try {
    affectedParcels = await requireAffectedParcelsConfirm(name, 'delete');
  } catch (e: any) {
    if (e?.message === 'cancelled') throw new Error('cancelled');
    throw e;
  }

  const workflowProjectId = workflowState?.projectInfo?.projectId;
  if (!workflowProjectId) throw new Error('No project loaded');

  // Resolve numeric DB id. Memory-only points (entered into the workflow but
  // not yet persisted to coordinate_points) won't have a row to delete —
  // we skip the DB call and just clean the workflow state.
  let resolvedDbId = dbPointIds.value.get(name);
  if (resolvedDbId === undefined) {
    if (workflowProjectId) {
      try {
        const all = await listCoordinatePoints(Number(workflowProjectId));
        const match = all.find((p: any) => p.name === name);
        if (match?.id !== undefined) {
          dbPointIds.value.set(name, match.id);
          resolvedDbId = match.id;
        }
      } catch {
        // fall through — treat as memory-only
      }
    }
  }
  if (resolvedDbId !== undefined) {
    try {
      await deleteCoordinatePoint(resolvedDbId);
    } catch (e: any) {
      // 404 means the row was already gone (e.g. a previous deletion attempt
      // partially succeeded). Treat as memory-only cleanup.
      if (e?.response?.status !== 404) throw e;
      console.warn(`[PointDelete] DB row for "${name}" already gone — continuing memory cleanup`);
    }
  } else {
    console.warn(`[PointDelete] "${name}" not in DB — memory-only cleanup only`);
  }

  if (dbPointNames.value.has(name)) dbPointNames.value.delete(name);
  if (dbPointIds.value.has(name))   dbPointIds.value.delete(name);

  // Out of every copy the workflow keeps -- the import step's points as well as the adjusted coordinates --
  // and persisted. This used to filter the in-memory lists and save only the adjusted coordinates, so the
  // import copy still held the point and the next Calculations run brought it back into the Field Book and
  // the Co-ordinate List.
  try {
    await removePointsFromWorkflow([name], workflowProjectId);
  } catch (e) {
    console.warn('[PointDelete] Could not persist delete to workflow state:', e);
  }

  if (affectedParcels.length > 0) {
    await rebuildAffectedParcels(affectedParcels, { kind: 'delete', name });
  }

  // Force the survey-peg map source to drop the deleted marker immediately.
  handleRenameComplete([]);
}

/**
 * Move one field point into the adopted-beacon set, with the source record's
 * S.R. number and survey date. This is the Areas-module equivalent of the
 * Import CSV "remove from this survey and adopt instead" correction: the point
 * leaves coordinate_points (so a CSV merge cannot resurrect it) and every
 * workflow copy, but its coordinates/status/description are carried into
 * project_adopted_beacons for the Co-ordinate List's ADOPTED BEACONS section.
 */
async function adoptPanelHandler(
  name: string,
  srNumber: string,
  surveyDateRaw?: string | null,
): Promise<void> {
  const projectId = workflowState?.projectInfo?.projectId;
  if (!projectId) throw new Error('No project loaded');

  const recordNumber = String(srNumber ?? '').trim();
  if (!recordNumber) throw new Error('S.R. number is required');
  if (recordNumber.length > 20) throw new Error('S.R. number must be 20 characters or fewer');

  const pointName = normalizeBeaconName(String(name).trim());
  if (!pointName) throw new Error('Point name is required');

  // Official control belongs in the TRIG/OCP sections of the record, never in
  // ADOPTED BEACONS. Both entry points hide the action, and this guard keeps a
  // stale panel/popup from adopting one after its status changes.
  const sourcePoint =
    surveyPegPoints.value.find((p: any) => normalizeBeaconName(String(p.id ?? p.name ?? '')) === pointName)
    ?? coordinatePoints.value.find((p: any) => normalizeBeaconName(String(p.id ?? p.name ?? '')) === pointName);
  if (sourcePoint && isOfficialControlStatus(sourcePoint.status)) {
    throw new Error('Official control points cannot be adopted');
  }

  const affectedParcels = await requireAffectedParcelsConfirm(name, 'adopt');
  await adoptCoordinatePoint(projectId, {
    pointName,
    srNumber: recordNumber,
    surveyDate: String(surveyDateRaw ?? '').trim() || null,
  });

  // The point is no longer a live observation: drop it from the map's DB
  // lookups and every persisted workflow copy, just as the delete path does.
  dbPointNames.value.delete(name);
  dbPointNames.value.delete(pointName);
  dbPointIds.value.delete(name);
  dbPointIds.value.delete(pointName);
  await removePointsFromWorkflow([name, pointName], projectId);

  if (affectedParcels.length > 0) {
    await rebuildAffectedParcels(affectedParcels, { kind: 'delete', name });
  }

  handleRenameComplete([]);
  notifySuccess(`"${pointName}" is now an adopted beacon (S.R. ${recordNumber}).`);
}

async function handlePointRename(payload: { oldName: string; newName: string }) {
  payload.newName = normalizeBeaconName(payload.newName);
  const projectId = workflowState?.projectInfo?.projectId;
  if (!projectId) throw new Error('No project ID available');

  // 1. Persist name change to database (coordinate_points table)
  await renameCoordinatePoint(projectId, payload.oldName, payload.newName);

  // 2. Replace array items with new objects so Vue reactive system detects the change
  //    and coordinatePoints computed re-evaluates immediately.
  //    In-place property mutation on reactive array items does NOT trigger Vue reactivity.
  if (Array.isArray(workflowState?.adjustedCoordinates)) {
    workflowState.adjustedCoordinates = workflowState.adjustedCoordinates.map((c: any) => {
      const currentId = c.pointId || c.id || c.name;
      if (currentId !== payload.oldName) return c;
      return {
        ...c,
        ...(('pointId' in c) && { pointId: payload.newName }),
        ...(('id' in c) && { id: payload.newName }),
        ...(('name' in c) && { name: payload.newName }),
      };
    });
  }

  // 3. Also replace importedPoints item so field book regeneration sees new name
  if (Array.isArray(workflowState?.importedPoints)) {
    workflowState.importedPoints = workflowState.importedPoints.map((p: any) =>
      p.id === payload.oldName ? { ...p, id: payload.newName } : p
    );
  }

  // 4. Persist back to calculations-part1 step — that is where loadWorkflowState
  //    reads adjustedCoordinates from on reload (step_data['calculations-part1'].adjusted_coordinates).
  //    Use api directly (not _saveStepData) to guarantee the correct projectId is used,
  //    since the composable's module-level projectId.value may be null in this component context.
  try {
    const resp = await api.patch(`/survey-projects/${projectId}/workflow`, {
      step: 'calculations-part1',
      action: 'update',
      metadata: {
        adjusted_coordinates: workflowState.adjustedCoordinates,
        point_rename: { from: payload.oldName, to: payload.newName, at: new Date().toISOString() },
        timestamp: new Date().toISOString()
      }
    });
    if (resp.data.ok) {
      console.log(`[PointRename] ✅ Persisted rename to calculations-part1 step_data`);
    } else {
      console.warn('[PointRename] ⚠️ Workflow PATCH returned not-ok:', resp.data);
    }
  } catch (e) {
    console.warn('[PointRename] ⚠️ Could not persist rename to workflow state:', e);
  }

  // Keep dbPointNames in sync
  dbPointNames.value.delete(payload.oldName);
  dbPointNames.value.add(payload.newName);

  // Keep dbPointIds in sync — without this a combined rename+coord edit
  // would fall back to listCoordinatePoints because dbPointIds still holds
  // the old name as its key after handlePointRename returns.
  const oldDbId = dbPointIds.value.get(payload.oldName);
  if (oldDbId !== undefined) {
    dbPointIds.value.delete(payload.oldName);
    dbPointIds.value.set(payload.newName, oldDbId);
  }

  // 5. Propagate rename into land_parcels.metadata.cape_lo_points (Resolved #3)
  try {
    const rows = await listLandParcels(Number(projectId));
    const { written, failed } = await propagateRename(rows, payload.oldName, payload.newName, {
      updateParcel: async (parcelId, { metadata }) => {
        await updateLandParcel(parcelId, { metadata });
      }
    });
    if (written.length) {
      console.log(`[PointRename] ✅ Propagated to ${written.length} parcel(s): ${written.join(', ')}`);
    }
    if (failed.length) {
      console.warn('[PointRename] ⚠️ Some parcels were not updated:', failed);
    }
  } catch (e) {
    console.warn('[PointRename] ⚠️ Could not propagate rename to parcels:', e);
  }

  console.log(`[PointRename] ✅ Renamed "${payload.oldName}" → "${payload.newName}"`);
}

/**
 * Repair stale beacon names in all saved parcels.
 * Fetches both parcels and coordinate points directly from the API (does NOT rely
 * on in-memory state), re-matches each parcel's cape_lo_points by coordinate
 * proximity, and writes back corrected names to the DB.
 * Use this after beacon renames that happened before the auto-propagation fix.
 */
async function repairParcelBeaconNames() {
  const projectId = workflowState?.projectInfo?.projectId;
  if (!projectId) {
    notifyWarning('No project loaded. Please select a project first.')
    return;
  }

  isRecomputing.value = true;
  try {
    const [dbParcels, dbPoints] = await Promise.all([
      listLandParcels(Number(projectId)),
      listCoordinatePoints(Number(projectId))
    ]);

    if (dbParcels.length === 0) {
      notifySuccess('No saved parcels found in the database for this project.')
      return;
    }
    if (dbPoints.length === 0) {
      notifyError('No coordinate points found in the database. Cannot re-match beacon names.')
      return;
    }

    const plan = buildBeaconRepairPlan(dbParcels, dbPoints);
    const summary = plan.summary;

    if (!summary.hasWork) {
      notifyWarning('No beacon name changes needed — every parcel already matches its nearest coordinate point.')
      return;
    }
    await showRepairConfirm(summary, formatSummary(summary)); // reject → return, nothing written

    const outcome = await runBeaconRepair(plan, {
      executeA1: async renames => {
        try {
          const r = await normalizeCoordinatePointNames(projectId, renames);
          return { ok: true, renamed: r.renamed };
        } catch (e: any) {
          return { ok: false, error: e?.response?.data?.error || e?.message || String(e) };
        }
      },
      executeA2: async renames => {
        // Fresh copy: operate on the persisted shapes, not the possibly-stale
        // in-memory workflowState.
        const loaded = (await api.get(`/survey-projects/${projectId}/workflow`)).data?.workflow_state;
        const copies = renameWorkflowCopies(loaded?.step_data ?? {}, renames);
        const failed: Array<{ step: string; error: string }> = [];
        for (const copy of copies) {
          try {
            await api.patch(`/survey-projects/${projectId}/workflow`, {
              step: copy.step, action: 'update', metadata: copy.metadata
            });
          } catch (e: any) {
            failed.push({ step: copy.step, error: e?.response?.data?.error || e?.message || String(e) });
          }
        }
        if (failed.length === 0) {
          // In-memory copies (never persisted — rebuilt from importedPoints).
          for (const { from, to } of renames) {
            workflowState.importedPoints = renamePointList(workflowState.importedPoints, from, to);
            workflowState.adjustedCoordinates = renamePointList(workflowState.adjustedCoordinates, from, to);
          }
          workflowState.documents.coordinateList = undefined; // rebuilt on next generate
        }
        return { ok: failed.length === 0, failed };
      },
      updateParcels: async writes => {
        const outcome: CascadeOutcome = { written: [], failed: [] };
        for (const w of writes) {
          try {
            await updateLandParcel(w.parcelId, { metadata: w.metadata });
            outcome.written.push(String(w.parcelId));
          } catch (e: any) {
            const designation = plan.parcelPlan.writes.find(pw => pw.parcelId === w.parcelId)?.designation ?? String(w.parcelId);
            outcome.failed.push({ designation, message: e?.response?.data?.error || e?.message || String(e) });
          }
        }
        return outcome;
      },
      refresh: () => { refreshParcelsFromDatabase(); },
    });

    notifySuccess(describeRepairResult(outcome), { title: 'Beacon repair finished' });
    console.log('[RepairBeacons]', describeRepairResult(outcome));
  } catch (e: any) {
    console.error('[RepairBeacons] ❌ Error:', e);
    notifyError(`Repair failed: ${e?.message || 'Unknown error'}`)
  } finally {
    isRecomputing.value = false;
  }
}

function handleRenameComplete(renames: Array<{ oldName: string; newName: string }>) {
  // Note: do NOT gate on map.isStyleLoaded(). refreshParcelsFromDatabase
  // calls setData on the parcels source which briefly flips that flag false
  // — and we get called from editPanelHandler immediately after, so the
  // gate was silently skipping the marker refresh and the dot stayed at
  // its old position until the next hard reload. setData on the survey-pegs
  // source itself is safe whether the overall style is reloading or not.
  if (!map) return;

  const loZone = workflowState?.projectInfo?.centralMeridian || 31;
  const rawCoords = (workflowState?.adjustedCoordinates ?? []) as any[];

  // Normalize to CapeLoPoint using same id-resolution as coordinatePoints computed
  const capePoints: CapeLoPoint[] = rawCoords.map((c: any, i: number) => ({
    id: c.id || c.point_id || c.pointId || c.name || c.label || `P${i + 1}`,
    x: parseFloat(c.x),
    y: parseFloat(c.y),
    status: c.status || 'P',
    description: c.description || ''
  }));

  // the adopted beacons stay on the map (a name the survey has is the survey's)
  const haveIds = new Set(capePoints.map((p) => String(p.id)));
  const adoptedSr = new Map<string, string>();
  for (const a of adoptedMapPoints.value) {
    if (haveIds.has(String(a.id))) continue;
    capePoints.push(a as CapeLoPoint);
    adoptedSr.set(String(a.id), a.srNumber);
  }

  const wgs84 = capeLoArrayToWGS84(capePoints, loZone);

  const newGeojson: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: wgs84
      .filter((p: any) => !isOfficialControlStatus(p.status))
      .map((p: any) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
        properties: {
          id: p.id, status: p.status,
          ...(adoptedSr.has(String(p.id)) ? { adopted: true, srNumber: adoptedSr.get(String(p.id)) } : {})
        }
      }))
  };

  // Update the ref so any other observers see the new value, but ALSO call
  // setData directly. The watcher fires on the next tick, which can race
  // with refreshParcelsFromDatabase's tile re-render and silently no-op —
  // the direct setData call here is the reliable refresh.
  livePegGeojson.value = newGeojson;
  const src = map.getSource('survey-pegs') as maplibregl.GeoJSONSource | undefined;
  if (src) src.setData(newGeojson);

  console.log(`[PointRename] ${renames.length} rename(s) complete. Map labels updated immediately.`);
}

// ============================================================================
// BEACON ADD / EDIT MODAL
// ============================================================================

type BeaconModalState = {
  mode: 'add' | 'edit';
  dbId: number | null;       // null when adding a new beacon
  originalName: string;      // name at modal open — survives rename in the form
  name: string;
  y: string;                 // Cape Lo Y (Westing)
  x: string;                 // Cape Lo X (Southing)
  description: string;
  /** Status of the point being edited — official control is not adoptable. */
  status: string | null;
  /** Source-record citation for the Adopt button (edit mode only). */
  srNumber: string;
  surveyDateRaw: string;
  error: string;
  saving: boolean;
  /** Where the Y/X came from — shown under the fields (map click, snap target). */
  captured?: string;
};

const beaconModal = ref<BeaconModalState | null>(null);

const beaconModalNameRef = ref<HTMLInputElement | null>(null);

function openAddBeaconModal() {
  beaconModal.value = { mode: 'add', dbId: null, originalName: '', name: '', y: '', x: '', description: '', status: null, srNumber: '', surveyDateRaw: '', error: '', saving: false };
  nextTick(() => { beaconModalNameRef.value?.focus(); });
}

function openEditBeaconModal(pt: { id: string | number; y: number; x: number; description?: string; status?: string | null; _dbId?: number }) {
  // _dbId is the numeric DB row id (set during loadParcelsFromDatabase / listCoordinatePoints reconcile)
  const resolvedId = pt._dbId ?? dbPointIds.value.get(String(pt.id)) ?? null;
  beaconModal.value = {
    mode: 'edit',
    dbId: resolvedId,
    originalName: String(pt.id),
    name: String(pt.id),
    y: String(pt.y),
    x: String(pt.x),
    description: pt.description ?? '',
    status: pt.status ?? null,
    srNumber: '',
    surveyDateRaw: '',
    error: '',
    saving: false
  };
  // If we still don't have a DB id, refresh in the background so the save handler finds it
  if (!resolvedId) refreshDbPointNames().catch(() => {});
  nextTick(() => { beaconModalNameRef.value?.focus(); });
}

// ── Capture coordinates from a map click ──────────────────────────────────────
// Typing Y/X stays available; this is the other way in, for points that only
// exist as a place on the plan: park the dialog, click the position, and the
// dialog comes back with the coordinates filled in.

/** Clicks within this many pixels prefer a known point's stored coordinates. */
const PICK_SNAP_RADIUS_PX = 10;

/** The dialog parked on the way to the map, so the click has somewhere to land. */
const pickDraft = ref<BeaconModalState | null>(null);
const pickingCoordinates = ref(false);
/** Live Y/X (or snap target) under the cursor — what the click would record. */
const pickReadout = ref('');

/**
 * Cape Lo → WGS84 for every known point, built once per pick. The transform is
 * the slow part; `map.project` per mousemove is not, so snapping stays cheap.
 */
type PickSnapTarget = { id: string; y: number; x: number; lng: number; lat: number };

let pickSnapTargets: PickSnapTarget[] | null = null;

function pickSnapTargetsNow(): PickSnapTarget[] {
  if (pickSnapTargets) return pickSnapTargets;
  const zone = splitLoZone();
  const targets: PickSnapTarget[] = [];
  for (const p of mapPoints.value as any[]) {
    if (!Number.isFinite(p?.y) || !Number.isFinite(p?.x)) continue;
    try {
      const wgs = capeLoToWGS84({ id: String(p.id), y: p.y, x: p.x }, zone);
      targets.push({ id: String(p.id), y: p.y, x: p.x, lng: wgs.lng, lat: wgs.lat });
    } catch {
      // A point whose zone will not invert is simply not snappable.
    }
  }
  pickSnapTargets = targets;
  return targets;
}

/** Nearest known point within PICK_SNAP_RADIUS_PX of a screen position, or null. */
function nearestKnownPoint(pt: { x: number; y: number }) {
  if (!map) return null;
  let best: { id: string; y: number; x: number; lng: number; lat: number; dist: number } | null = null;
  for (const t of pickSnapTargetsNow()) {
    const sp = map.project([t.lng, t.lat]);
    const dist = Math.hypot(sp.x - pt.x, sp.y - pt.y);
    if (dist <= PICK_SNAP_RADIUS_PX && (!best || dist < best.dist)) {
      best = { ...t, dist };
    }
  }
  return best;
}

/** Ribbon entry: straight to the map, with a blank add-draft waiting behind it. */
function startPickPoint() {
  beaconModal.value = { mode: 'add', dbId: null, originalName: '', name: '', y: '', x: '', description: '', status: null, srNumber: '', surveyDateRaw: '', error: '', saving: false };
  beginCoordinatePick();
}

/** Park the dialog and hand the map over: the next click supplies Y and X. */
function beginCoordinatePick() {
  const modal = beaconModal.value;
  if (!modal || modal.saving) return;
  if (isSplitting.value) return; // the split owns every click — refuse rather than fight it
  pickDraft.value = { ...modal };
  beaconModal.value = null;
  pickingCoordinates.value = true;
  pickReadout.value = '';
  pickSnapTargets = null; // points may have been added since the last pick
  if (map) map.getCanvas().style.cursor = 'crosshair';
  console.log('[BeaconPick] 📍 Click the map to capture coordinates');
}

/** Escape / abort: give the parked draft back exactly as it was. */
function cancelCoordinatePick() {
  if (!pickingCoordinates.value) return;
  pickingCoordinates.value = false;
  pickReadout.value = '';
  if (map) map.getCanvas().style.cursor = '';
  const draft = pickDraft.value;
  pickDraft.value = null;
  if (draft) {
    beaconModal.value = draft;
    nextTick(() => { beaconModalNameRef.value?.focus(); });
  }
  console.log('[BeaconPick] ❌ Coordinate pick cancelled');
}

/**
 * A click lands here: snapped to a known point when one is under the cursor,
 * otherwise the clicked position converted to Cape Lo at millimetre precision.
 */
function capturePickedCoordinate(e: { point: { x: number; y: number }; lngLat: { lng: number; lat: number } }) {
  if (!pickingCoordinates.value) return;
  const draft = pickDraft.value;
  pickDraft.value = null;
  pickReadout.value = '';
  if (map) map.getCanvas().style.cursor = '';
  // Cleared on nextTick rather than now: this dispatch still has the trig- and
  // peg-layer click handlers to run (registered after the generic handler), and
  // they test this flag to stay out of the way of the capture.
  nextTick(() => { pickingCoordinates.value = false; });

  const snap = nearestKnownPoint(e.point);
  let y: number;
  let x: number;
  let captured: string;
  if (snap) {
    y = snap.y;
    x = snap.x;
    captured = `Map click — snapped to ${snap.id}`;
  } else {
    const cape = wgs84ToCape(e.lngLat.lng, e.lngLat.lat, splitLoZone(), 'M');
    y = Math.round(cape.y * 1000) / 1000;
    x = Math.round(cape.x * 1000) / 1000;
    captured = 'Map click';
  }

  if (draft) {
    beaconModal.value = { ...draft, y: String(y), x: String(x), error: '', captured };
    nextTick(() => { beaconModalNameRef.value?.focus(); });
  }
  console.log(`[BeaconPick] 📍 Captured Y=${y} X=${x}${snap ? ` (snapped to ${snap.id})` : ''}`);
}

async function confirmBeaconSave() {
  const modal = beaconModal.value;
  if (!modal || modal.saving) return;

  const name = normalizeBeaconName(modal.name.trim());
  const yVal = parseFloat(modal.y);
  const xVal = parseFloat(modal.x);

  if (!name) { modal.error = 'Name is required.'; return; }
  if (isNaN(yVal) || isNaN(xVal)) { modal.error = 'Y and X must be valid numbers.'; return; }

  const projectId = workflowState?.projectInfo?.projectId;
  if (!projectId) { modal.error = 'No project loaded.'; return; }

  modal.saving = true;
  modal.error = '';

  try {
    let saved: CoordinatePoint;

    if (modal.mode === 'add') {
      // Duplicate name check — case-fold aware (decision 15)
      if (coordinatePoints.value.some((p: any) => normalizeBeaconName(p.id) === name)) {
        modal.error = `"${name}" already exists.`;
        modal.saving = false;
        return;
      }
      saved = await createCoordinatePoint({
        project_id: projectId,
        name,
        y: yVal,
        x: xVal,
        description: modal.description.trim() || undefined
      });

      // Append to workflowState.adjustedCoordinates so it appears on the map immediately
      if (Array.isArray(workflowState?.adjustedCoordinates)) {
        workflowState.adjustedCoordinates = [
          ...workflowState.adjustedCoordinates,
          { id: name, pointId: name, name, y: yVal, x: xVal, status: 'P', description: modal.description.trim() }
        ];
      }
      dbPointNames.value.add(name);

    } else {
      // Edit existing — route through editPanelHandler so the parcel rebuild,
      // affected-parcels gate, workflow PATCH, and beacon refresh all go
      // through one code path (same one used by the Edit Point Names panel).
      const patch: { name?: string; y?: number; x?: number; description?: string } = {};
      if (name !== modal.originalName) patch.name = name;
      patch.y = yVal;
      patch.x = xVal;
      patch.description = modal.description.trim();

      try {
        await editPanelHandler(modal.originalName, patch);
      } catch (e: any) {
        if (e?.message === 'cancelled') {
          modal.saving = false;
          return;
        }
        throw e;
      }
      console.log(`[BeaconEdit] ✅ Updated beacon "${modal.originalName}" → "${name}" (Y=${yVal}, X=${xVal})`);
      beaconModal.value = null;
      return;
    }

    // Add-mode persistence: persist new point + workflow + refresh map.
    try {
      await api.patch(`/survey-projects/${projectId}/workflow`, {
        step: 'calculations-part1',
        action: 'update',
        metadata: {
          adjusted_coordinates: workflowState.adjustedCoordinates,
          beacon_edit: { mode: modal.mode, name, at: new Date().toISOString() },
          timestamp: new Date().toISOString()
        }
      });
    } catch (e) {
      console.warn('[BeaconEdit] ⚠️ Could not persist to workflow state:', e);
    }

    handleRenameComplete([]);
    console.log(`[BeaconEdit] ✅ Added beacon "${name}" (Y=${yVal}, X=${xVal})`);
    beaconModal.value = null;

  } catch (e: any) {
    modal.error = e?.response?.data?.error || e?.message || 'Save failed';
    modal.saving = false;
  }
}

/** Adopt the point this edit modal was opened for, using the citation typed below. */
async function confirmBeaconAdopt() {
  const modal = beaconModal.value;
  if (!modal || modal.mode !== 'edit' || modal.saving) return;

  const srNumber = modal.srNumber.trim();
  if (!srNumber) { modal.error = 'S.R. number is required.'; return; }

  modal.saving = true;
  modal.error = '';
  try {
    await adoptPanelHandler(modal.originalName, srNumber, modal.surveyDateRaw);
    beaconModal.value = null;
  } catch (e: any) {
    if (e?.message === 'cancelled') {
      modal.saving = false;
      return;
    }
    modal.error = e?.response?.data?.error || e?.message || 'Adoption failed';
    modal.saving = false;
  }
}

// SI 727/1979 Compliance Composable
const {
  calculateClosureRatio,
  validateSI727Compliance,
  getSI727Tolerance,
  formatArea,
  formatCoordinate,
  getAreaTypeLabel
} = useAreaCompliance();

// Helper function to format time
function formatTime(date: Date): string {
  const now = new Date();
  const diff = now.getTime() - date.getTime();
  const seconds = Math.floor(diff / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  
  if (seconds < 60) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  if (hours < 24) return `${hours}h ago`;
  
  return date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
}

function transformGeometryToWGS84(geometry: any, loZone: number | string): any {
  if (!geometry?.coordinates) {
    return geometry;
  }

  if (geometry.type === 'Polygon') {
    return {
      type: 'Polygon',
      coordinates: geometry.coordinates.map((ring: number[][]) => {
        // Batch transform entire ring at once (not one vertex at a time)
        const capeLoPoints: CapeLoPoint[] = ring.map((coord: number[], i: number) => {
          const clp = geoJsonToCapeLoPoint(coord as [number, number]);
          return { id: `v${i}`, y: clp.y, x: clp.x } as CapeLoPoint;
        });
        const wgs84Points = capeLoArrayToWGS84(capeLoPoints, loZone);
        return wgs84Points.map(p => [p.lng, p.lat]);
      })
    };
  }

  if (geometry.type === 'MultiPolygon') {
    return {
      type: 'MultiPolygon',
      coordinates: geometry.coordinates.map((polygon: number[][][]) =>
        polygon.map((ring: number[][]) => {
          // Batch transform entire ring at once
          const capeLoPoints: CapeLoPoint[] = ring.map((coord: number[], i: number) => {
            const clp = geoJsonToCapeLoPoint(coord as [number, number]);
            return { id: `v${i}`, y: clp.y, x: clp.x } as CapeLoPoint;
          });
          const wgs84Points = capeLoArrayToWGS84(capeLoPoints, loZone);
          return wgs84Points.map(p => [p.lng, p.lat]);
        })
      )
    };
  }

  return geometry;
}

function getExteriorRingForBounds(geometry: any): number[][] {
  if (!geometry?.coordinates) {
    return [];
  }

  if (geometry.type === 'Polygon' && Array.isArray(geometry.coordinates?.[0])) {
    return geometry.coordinates[0] as number[][];
  }

  if (geometry.type === 'MultiPolygon' && Array.isArray(geometry.coordinates?.[0]?.[0])) {
    return geometry.coordinates[0][0] as number[][];
  }

  return [];
}

// PDF Generation Composables
const { generateAreaConsistencyPDF } = useAreaConsistencyPDF();

// Drawing state
const isDrawing = ref(false);

/**
 * When true, parcel drawing is locked — the "Draw Parcel" button is disabled
 * and `startDrawing()` refuses to enter drawing mode. Toggle via the ribbon's
 * "Stop Digitizing" / "Start Digitizing" control.
 */
const digitizingLocked = ref(false);
const selectedPoints = ref<any[]>([]);
const areaType = ref<AreaType>('urban'); // Default to urban
const isComputing = ref(false);
const overlapMessage = ref<string | null>(null);

// ── Split-the-figure drawing ───────────────────────────────────────────────────
// The cut that divides the outside figure into sheets is drawn HERE, in the
// MapLibre view only (see docs/superpowers/plans/2026-09-27-interactive-split-tool.md).
// Every rule lives in cutDrawing.ts; this view owns only pointer events and
// painting. While active, a click CANNOT also digitise a parcel.
const isSplitting = ref(false);
const cutDraft = ref<CutDraft>(newDraft());
const cutCursorLngLat = ref<{ lng: number; lat: number } | null>(null);
// The coordinate point the cut's cursor is currently snapped to (hover preview).
const cutSnapCandidate = ref<SnapCandidate | null>(null);

/** The cut the surveyor finished and saved. Restored on mount; drives the renderers. */
const storedCut = ref<StoredCut | null>(null);
const storedCutsArray = ref<StoredCut[]>([]);

let cutVerticesSource: maplibregl.GeoJSONSource | null = null;
let cutLineSource: maplibregl.GeoJSONSource | null = null;
let cutRubberSource: maplibregl.GeoJSONSource | null = null;
let cutSnapPreviewSource: maplibregl.GeoJSONSource | null = null;
let splitSheetLabelsSource: maplibregl.GeoJSONSource | null = null;
/** The cut's parts, painted as regions: what makes the figure read as divided. */
let splitPartsSource: maplibregl.GeoJSONSource | null = null;

/** One colour per sheet, so the two parts of a divided figure are tellable apart. */
const PART_COLORS = ['#4f46e5', '#0d9488'];

/** The figure being split is the Outside Figure parcel, ring in Cape Lo. */
const splitFigureRing = computed<{ y: number; x: number; id?: string }[]>(() => {
  for (const p of savedParcels.value.values()) {
    const name = p.designation || p.stand;
    if (name && name.toLowerCase().includes('outside figure')) {
      return ((p.metadata?.cape_lo_points as any[]) || []).map((pt: any) => ({ y: pt.y, x: pt.x, id: pt.id != null ? String(pt.id) : undefined }));
    }
  }
  return [];
});

/** Every stand the cut may slice; public places are exempt by splitFigure itself. */
const splitStands = computed<{ name: string; ring: { y: number; x: number }[] }[]>(() => {
  const out: { name: string; ring: { y: number; x: number }[] }[] = [];
  for (const p of savedParcels.value.values()) {
    const name = p.designation || p.stand;
    if (!name || name.toLowerCase().includes('outside figure')) continue;
    const ring = ((p.metadata?.cape_lo_points as any[]) || []).map((pt: any) => ({ y: pt.y, x: pt.x }));
    if (ring.length < 3) continue;
    out.push({ name, ring });
  }
  return out;
});

/**
 * Every point a cut vertex may snap to: the project's coordinate points plus
 * every saved parcel's vertices -- the Outside Figure's ring among them. A
 * click within SNAP_RADIUS_PX reuses the target's OWN stored Lo values instead
 * of the raw click coordinate, so cuts land exactly on surveyed points and
 * create no slivers beside them.
 */
const splitSnapCandidates = computed<SnapCandidate[]>(() => {
  const parcels = (Array.from(savedParcels.value.values()) as any[])
    .map((p: any) => ({
      id: p.id,
      designation: p.designation || p.stand,
      points: (p.metadata?.cape_lo_points as any[]) || [],
    }))
    .filter((p) => p.points.length >= 3);
  return buildSnapIndex(mapPoints.value as any[], parcels).candidates;
});

/**
 * The stored cut, rebuilt into renderer payloads at drawer level. Same inputs
 * as the draft's verdict (ring + stands from savedParcels, vertices at 2dp), so
 * what is shown here is exactly what the plan will render. Sheet NUMBERING
 * still comes from buildSheetPayloads/orderSheets's single implementation --
 * this view only displays the result, never re-derives it.
 */
const storedSheets = computed(() => {
  if (storedCutsArray.value.length === 0) return null;
  return buildSheetPayloads({
    ring: splitFigureRing.value,
    polylines: storedCutsArray.value.map(c => c.vertices),
    cutPointNames: storedCutsArray.value.flatMap(c => c.pointNames ?? []),
    knownPoints: splitSnapCandidates.value.map((c: any) => ({ y: c.y, x: c.x, id: String(c.id) })),
    stands: splitStands.value,
  });
});

const storedSheetCount = computed(() => {
  const built = storedSheets.value;
  if (!built || !built.ok) return null;
  return built.sheets.length;
});

// ── Click-to-insert vertex editing ────────────────────────────────────────────
// Vertex-editing state (edit existing saved parcel geometry).
//
// This flow ADDS and REMOVES vertices, which is the one thing drag-to-snap below
// cannot do — a drag only re-references an existing vertex to another existing
// point. The two coexist and are mutually exclusive while active: `isDrawing` is
// the switch (this flow sets it so handlePointClick and Undo can be reused, and
// every drag-to-snap entry point refuses while it is true), and entering this flow
// calls exitVertexDragMode() first.
const isEditingVertices = ref(false)
const editingParcelDesignation = ref<string | null>(null)
const editingParcelDbId = ref<number | null>(null)
const insertAfterIndex = ref<number | null>(null)
const setInsertAfter = (index: number | null) => {
  insertAfterIndex.value = index
}

// Starting a vertex edit reveals the vertex list — open the dock on its Vertices
// tab so the insert/remove controls are reachable without hunting for them.
watch(isEditingVertices, (editing) => {
  if (!editing) return
  dockTab.value = 'vertices'
  if (!focusMode.value) dockOpen.value = true
});

// ── Vertex drag-to-snap ───────────────────────────────────────────────────────
// A drag is a RE-REFERENCE, never a coordinate change: the dragged vertex is
// replaced by the snap target's stored values, copied verbatim. See
// docs/superpowers/specs/2026-09-10-vertex-drag-snap-design.md.
//
// It re-references a vertex; it never changes how many a parcel has. Adding or
// removing one is the click-to-insert flow above, and the two never run at once.
const selectedParcelId = ref<number | null>(null);   // DB id, never a designation
const draggingVertexIndex = ref<number | null>(null);
const snapCandidate = ref<SnapCandidate | null>(null);
const dragChipPx = ref<{ x: number; y: number } | null>(null);
const dragDivergent = ref<Map<string, number>>(new Map());

/** The selected parcel's DB row, resolved BY ID -- never through a savedParcels key. */
const selectedParcel = computed<any | null>(() => {
  if (selectedParcelId.value === null) return null;
  return (Array.from(savedParcels.value.values()) as any[])
    .find(p => p.id === selectedParcelId.value) ?? null;
});

/** The selected parcel's stored ring. Empty when nothing is selected. */
const selectedParcelPoints = computed<VertexPoint[]>(
  () => (selectedParcel.value?.metadata?.cape_lo_points as VertexPoint[]) || []
);

/** Layers a click may land on without clearing the selection. */
function visibleSelectionLayers(): string[] {
  return ['parcels-fill', 'vertices-circle'].filter(id => !!map?.getLayer(id));
}

/**
 * Re-apply the selected-parcel paint.
 *
 * A MapLibre paint expression cannot read a Vue ref, so the expression is rebuilt
 * every time the selection changes. The status `match` branches are copied from the
 * layer definitions so an unselected parcel keeps exactly its existing colours.
 */
function applySelectionPaint() {
  if (!map || !map.getLayer('parcels-fill') || !map.getLayer('parcels-outline')) return;
  const id = selectedParcelId.value ?? -1;
  map.setPaintProperty('parcels-fill', 'fill-opacity', ['case', ['==', ['get', 'id'], id], 0.6, 0.4]);
  map.setPaintProperty('parcels-outline', 'line-width', ['case', ['==', ['get', 'id'], id], 5, 3]);
  map.setPaintProperty('parcels-outline', 'line-color', [
    'case',
    ['==', ['get', 'id'], id], '#dc2626',
    ['match', ['get', 'status'],
      'draft', '#f59e0b',
      'finalized', '#1d4ed8',
      'approved', '#059669',
      '#6b7280'],
  ]);
}

watch(selectedParcelId, () => applySelectionPaint());

/**
 * Leave drag-to-snap mode: drop any drag in flight and clear the parcel selection.
 *
 * One half of the mutual exclusion between the two vertex editors. Both flows that
 * take the map over — startDrawing and startEditingVertices — call this on entry, so
 * no selection, no vertex markers and no half-finished drag survive into a mode that
 * does not own them. The other half is `isDrawing`: while it is true, clicking a
 * parcel selects nothing and a marker cannot be grabbed.
 *
 * Writes nothing: a drag cancelled this way is a drag that never happened.
 */
function exitVertexDragMode() {
  if (draggingVertexIndex.value !== null) cancelVertexDrag();
  selectedParcelId.value = null;
}

// Parcels
const parcels = ref<Parcel[]>([]);

// In-memory parcel list search: filter by designation and reveal the card so
// its 🔺 / 🗑️ actions are reachable without scrolling the whole list.
const parcelSearchQuery = ref('');
const parcelsListRef = ref<HTMLElement | null>(null);
const filteredParcels = computed(() => {
  const q = parcelSearchQuery.value.trim().toLowerCase();
  if (!q) return parcels.value;
  return parcels.value.filter(p => String(p.designation ?? '').toLowerCase().includes(q));
});
function clearParcelSearch() {
  parcelSearchQuery.value = '';
}
watch(parcelSearchQuery, () => {
  nextTick(() => {
    if (parcelsListRef.value) parcelsListRef.value.scrollTop = 0;
  });
});

// Designation the surveyor last entered THIS session, used to pre-fill the next
// one (last-entered + 1). Deliberately not derived from parcels[] order — the
// list is seeded from the DB with the Outside Figure last, which is not a stand.
const lastEnteredDesignation = ref('');

// Auto-increment mode: when activated, the designation input box in the drawing
// status bar holds the next number (last-entered + 1) and right-click closes the
// sketch with that value. Right-click completion is ONLY available in this mode
// with a non-blank value in the box.
const autoIncrementMode = ref(false);
const parcelDesignationInput = ref('');
const parcelDesignationInputEl = ref<HTMLInputElement | null>(null);
// Transient hint shown in the drawing status bar when right-click completion is
// unavailable (auto-increment off or a blank designation box).
const autoIncrementHint = ref('');
let autoIncrementHintTimer: ReturnType<typeof setTimeout> | undefined;

// Turning auto-increment on seeds the box with the next suggested number so the
// surveyor can confirm (or edit) it while tracing the parcel. When nothing can be
// suggested (a plan with no numbered parcels) the box is focused so the first
// designation can be typed straight in.
watch(autoIncrementMode, (on) => {
  if (!on) return;
  parcelDesignationInput.value = suggestNextDesignation();
  nextTick(() => {
    if (!parcelDesignationInput.value && parcelDesignationInputEl.value) {
      parcelDesignationInputEl.value.focus();
    }
  });
});

// Beacon labels (intelligent labeling: suffix inside parcels, full names outside)
interface BeaconLabel {
  beaconName: string;
  displayLabel: string;
  stand: string;
  beaconY: number;
  beaconX: number;
  y: number;
  x: number;
  offset: number;
  clearance: number;
  parcelId: string;
}
const beaconLabels = ref<BeaconLabel[]>([]);

// Auto-save state
const isSaving = ref(false);
const lastSaved = ref<Date | null>(null);
const isRecomputing = ref(false);
const savedParcels = ref<Map<string, LandParcel>>(new Map()); // designation -> LandParcel
const existingParcelIds = ref<Map<string, number>>(new Map()); // designation -> database ID (ALL parcels, including geometry-less)

const savedParcelOptions = computed(() =>
  buildParcelOptions(Array.from(savedParcels.value.values()) as any[]))

function onManagedParcelPicked(option: { id: string | number }) {
  if (!map) return
  const dbParcel = Array.from(savedParcels.value.values())
    .find((p: any) => String(p.id) === String(option.id)) as any
  let geometry = dbParcel?.geom
  if (typeof geometry === 'string') { try { geometry = JSON.parse(geometry) } catch { return } }
  if (!geometry?.coordinates) return
  const loZone = workflowState?.projectInfo?.centralMeridian || 31
  const wgs84 = transformGeometryToWGS84(geometry, loZone)
  const ring = getExteriorRingForBounds(wgs84)
  if (ring.length === 0) return
  const bounds = new maplibregl.LngLatBounds(ring[0] as [number, number], ring[0] as [number, number])
  for (const c of ring) bounds.extend(c as [number, number])
  map.fitBounds(bounds, { padding: 60, maxZoom: 19 })
}
const managedParcelSelection = ref<string | number | null>(null)

// MapLibre drawing layer sources
let tempPolygonSource: maplibregl.GeoJSONSource | null = null;
let parcelsSource: maplibregl.GeoJSONSource | null = null;
let overlapSource: maplibregl.GeoJSONSource | null = null;
let verticesSource: maplibregl.GeoJSONSource | null = null;

// Control points fetched from API
const controlPoints = ref<any[]>([]);

// Beacons adopted from an earlier approved survey (project_adopted_beacons). They are never field points, so
// they stay out of coordinatePoints, which feeds the Calculations and the field book. A stand may still be built
// on them (SR 237's stand 973 has four corners from SR 236/2026): the map draws them (flagged `adopted`, with no
// rename/delete/adopt actions), and digitising, snapping, validation and the PDF's name matching use mapPoints.
const adoptedBeaconRows = ref<any[]>([]);
const adoptedMapPoints = computed(() => {
  const have = new Set(coordinatePoints.value.map((p: any) => String(p.id)));
  return (withAdoptedPoints([], adoptedBeaconRows.value) as any[])
    .filter((p) => !have.has(p.name))
    .map((p) => ({
      id: p.name, x: p.x, y: p.y, status: p.status || 'F', description: p.description || '',
      surveyDate: '', adopted: true, srNumber: p.sr_number ?? '',
    }));
});
const mapPoints = computed(() => [...coordinatePoints.value, ...adoptedMapPoints.value]);
async function loadAdoptedBeaconRows() {
  const projectId = workflowState?.projectInfo?.projectId;
  if (!projectId) { adoptedBeaconRows.value = []; return; }
  try {
    adoptedBeaconRows.value = await listAdoptedBeacons(projectId);
  } catch (e: any) {
    console.warn('[MapLibre] ⚠️ Adopted beacons not loaded:', e?.message);
    adoptedBeaconRows.value = [];
  }
}

// Fetch control points from API (same logic as coordinate list generator)
const fetchControlPoints = async () => {
  const projectId = workflowState?.projectInfo?.projectId;
  const controlPointIds = workflowState?.projectInfo?.controlPointIds || [];
  const centralMeridian = workflowState?.projectInfo?.centralMeridian || 31;
  
  if (!projectId || (controlPointIds.length === 0 && localControlFrom(workflowState).length === 0)) {
    console.log('[MapLibre] No control points configured');
    controlPoints.value = [];
    return;
  }
  
  try {
    console.log(`[MapLibre] Fetching control points for Lo${centralMeridian}, IDs:`, controlPointIds);

    // Shared client: raw fetch() sent no Authorization header.
    const response = await api.get('/control-points', {
      params: { gauss_lo: centralMeridian, limit: 5000 }
    });
    const data = response.data;

    if (data.data && Array.isArray(data.data)) {
      controlPoints.value = [
        ...data.data.filter((cp: any) => controlPointIds.includes(cp.id)),
        // control the calibration report names that the registry does not hold
        ...localControlToRegistryRows(localControlFrom(workflowState), centralMeridian),
      ];
      console.log(`[MapLibre] ✅ Fetched ${controlPoints.value.length} control points:`, 
                  controlPoints.value.map((cp: any) => cp.monu_num));
      
      // Log full details of first control point to debug naming
      if (controlPoints.value.length > 0) {
        console.log('[MapLibre] 🔍 First control point FULL DATA:', controlPoints.value[0]);
      }
      
      // Log selected control points with details
      console.log('\n========== SELECTED CONTROL POINTS ==========');
      console.log(`Total: ${controlPoints.value.length} control points`);
      controlPoints.value.forEach((cp: any, index: number) => {
        const y = Number(cp.y_gauss ?? cp.yGauss ?? cp.y_coordinate ?? cp.y ?? cp.Y ?? cp.northing);
        const x = Number(cp.x_gauss ?? cp.xGauss ?? cp.x_coordinate ?? cp.x ?? cp.X ?? cp.easting);
        console.log(`${index + 1}. ${cp.monu_num || cp.name || 'Unnamed'} - [Y: ${y.toFixed(6)}, X: ${x.toFixed(6)}]`);
      });
      console.log('=============================================\n');
    } else {
      console.error('[MapLibre] Unexpected API response format:', data);
      controlPoints.value = [];
    }
  } catch (error) {
    console.error('[MapLibre] Error fetching control points:', error);
    controlPoints.value = [];
  }
};

// Coordinate points from workflow
// Combine adjusted coordinates with project control points (same as coordinate list generator)
const coordinatePoints = computed(() => {
  const coords = workflowState?.adjustedCoordinates || [];
  
  console.log('[MapLibre] Adjusted coordinates:', coords.length, 'points');
  console.log('[MapLibre] Control points from API:', controlPoints.value.length, 'points');
  
  // Map adjusted coordinates
  const adjustedPoints = coords.map((c: any) => ({
    id: c.id || c.point_id || c.pointId || c.name || c.label || `P${coords.indexOf(c) + 1}`,
    x: parseFloat(c.x),
    y: parseFloat(c.y),
    status: c.status || 'P',
    description: c.description || c.desc || '',
    // Carried through to the field book's Date column. Dropping it here left the
    // documents with no date of their own and falling back to the project's.
    surveyDate: c.surveyDate || c.survey_date || ''
  }));
  
  // Map control points (same format as coordinate list generator)
  const controlPointsMapped = controlPoints.value.map((cp: any, index: number) => {
    const yRaw = cp.y_gauss || cp.yGauss || cp.y_coordinate || cp.y || cp.Y || cp.northing;
    const xRaw = cp.x_gauss || cp.xGauss || cp.x_coordinate || cp.x || cp.X || cp.easting;
    
    const y = typeof yRaw === 'number' ? yRaw : parseFloat(yRaw) || 0;
    const x = typeof xRaw === 'number' ? xRaw : parseFloat(xRaw) || 0;
    
    // Extract trig beacon name from various possible fields
    const trigName = displayTrigName(cp.monu_name || cp.name || cp.description || cp.desc || cp.monument_name || cp.monu_num || `Control Point ${index + 1}`);
    
    console.log(`[MapLibre] Control point ${index + 1}:`, {
      id: cp.monu_num || cp.id,
      monu_name: cp.monu_name,
      name: cp.name,
      description: cp.description,
      desc: cp.desc,
      monument_name: cp.monument_name,
      finalName: trigName
    });
    
    return {
      id: cp.monu_num || cp.id || `CP${index + 1}`,
      x: x,
      y: y,
      // the registry names the kind: an official control point (OCP) is control like a trig beacon, and kept distinct
      status: String(cp.type ?? '').toUpperCase() === 'OCP' ? 'OCP' : 'TRIG',
      description: trigName,
      surveyDate: ''
    };
  });
  
  // Combine control points first, then adjusted coordinates (same order as coordinate list)
  const allPoints = [...controlPointsMapped, ...adjustedPoints];
  
  console.log('[MapLibre] Total combined points:', allPoints.length);
  if (allPoints.length > 0) {
    console.log('[MapLibre] First point (should be control point):', allPoints[0]);
  }
  
  return allPoints;
});

// Separate trig beacons from regular survey points
// Use ONLY the explicitly selected control points from workflow state
const trigBeacons = computed(() => {
  // Return only the control points that were explicitly selected in the Control Point Selection step
  // These are already filtered in coordinatePoints by the selected IDs
  const trigs = coordinatePoints.value.filter((p: any) => isOfficialControlStatus(p.status));
  
  console.log(`[MapLibre] 🔺 Trig beacons (selected control points): ${trigs.length}`, trigs.map((p: any) => p.id));
  
  return trigs;
});

const surveyPegs = computed(() => {
  // Return all points that are NOT control points (status !== 'TRIG')
  const pegs = coordinatePoints.value.filter((p: any) => !isOfficialControlStatus(p.status));
  console.log(`[MapLibre] 📍 Survey pegs (non-control points): ${pegs.length}`, pegs.map((p: any) => p.id));
  
  return pegs;
});

// Dynamic EPSG code and Lo zone display
const sourceEPSG = computed(() => {
  const loZone = workflowState?.projectInfo?.centralMeridian || 31;
  const epsgMap: Record<number, string> = {
    25: 'EPSG:22285',  // Cape Lo 25
    27: 'EPSG:22287',  // Cape Lo 27
    29: 'EPSG:22289',  // Cape Lo 29
    31: 'EPSG:22291',  // Cape Lo 31
    33: 'EPSG:22293'   // Cape Lo 33
  };
  return epsgMap[loZone] || 'EPSG:22291';
});

const loZoneDisplay = computed(() => {
  const loZone = workflowState?.projectInfo?.centralMeridian || 31;
  return `Cape Lo${loZone}`;
});

// Two paths reach map initialisation and they can overlap.
//
// onMounted awaits control points and parcels before calling it, while a
// watcher calls it the moment coordinate points arrive -- and points usually
// arrive DURING that awaiting, because the control-point fetch is what grows
// the set. The watcher's `if (map)` guard does not help: initialisation is
// async and spends most of its time waiting on the map's `load` event, so the
// second caller arrives while the first is still in flight.
//
// MapLibre then throws on the repeated setup, e.g. `An image named
// "trig-triangle" already exists` followed by `Source "temp-polygon" already
// exists`, which aborts the second pass partway. The map survived only because
// the first pass had already finished everything the second one died before
// reaching.
//
// Single-flight: the second caller awaits the first rather than racing it. The
// promise is released on failure so a genuine retry is still possible.
let mapInitPromise: Promise<void> | null = null;

function initializeMap(): Promise<void> {
  if (mapInitPromise) return mapInitPromise;

  mapInitPromise = initializeMapOnce().catch((error) => {
    mapInitPromise = null;
    throw error;
  });

  return mapInitPromise;
}

// Resolve once the map's style has been PARSED (isStyleLoaded()), which is all
// that addSource/addLayer actually require. Deliberately does NOT wait for the
// network-gated "load"/loaded() state so a slow OSM/Esri tile fetch can never
// stall (or time out and half-abort) survey-data layer creation. Polls via
// setTimeout so it also keeps running while the tab is backgrounded and rAF is
// throttled. Throws after a generous window rather than silently proceeding:
// calling addSource before the style is ready throws "Style is not done
// loading" and leaves the map without its survey layers.
async function waitForMapStyle(theMap: maplibregl.Map | null = map, timeoutMs = 90000): Promise<void> {
  if (!theMap) return;
  if (theMap.isStyleLoaded()) return;

  console.log('[MapLibre] ⏳ Waiting for map style to load...');
  await new Promise<void>((resolve, reject) => {
    const deadline = Date.now() + timeoutMs;

    const check = () => {
      if (theMap.isStyleLoaded()) {
        console.log('[MapLibre] ✅ Map style loaded');
        resolve();
        return;
      }
      if (Date.now() > deadline) {
        reject(new Error(`Map style load timeout after ${timeoutMs / 1000} seconds`));
        return;
      }
      setTimeout(check, 150);
    };

    check();
  });
}

// Initialize MapLibre map
const mapError = ref<string | null>(null);

async function initializeMapOnce() {
  if (!mapContainer.value) return;

  console.log('[MapLibre] 🗺️ Initializing main map (survey pegs only)...');
  console.log(`[MapLibre] 📊 Total points: ${coordinatePoints.value.length}`);

  try {
    isLoading.value = true;
    mapError.value = null;

    // Check if we have points to transform
    if (coordinatePoints.value.length === 0) {
      // Report inline instead of throwing: a modal alert plus a console stack
      // trace is no way to tell a surveyor they simply have no data yet.
      mapError.value = 'No coordinate points available to display on map.';
      isLoading.value = false;
      return;
    }

    console.log('[MapLibre] 🔄 Starting coordinate transformation...');
    console.log(`[MapLibre] 📊 Points to transform: ${coordinatePoints.value.length}`);
    
    // Get Lo zone from workflow state
    const loZone = workflowState?.projectInfo?.centralMeridian || 31;
    console.log(`[MapLibre] 🎯 Using Lo ${loZone} for transformation`);
    
    // Transform ALL points for adding to map
    const allWgs84Points = capeLoArrayToWGS84(mapPoints.value as CapeLoPoint[], loZone);
    console.log(`[MapLibre] ✅ Transformation complete: ${allWgs84Points.length} WGS84 points`);
    
    // Calculate and log survey centroid
    if (allWgs84Points.length > 0) {
      const surveyPegsOnly = allWgs84Points.filter((p: any) => 
        p.id && !p.id.toString().toUpperCase().startsWith('CP')
      );
      
      if (surveyPegsOnly.length > 0) {
        const centroidLat = surveyPegsOnly.reduce((sum: number, p: any) => sum + p.lat, 0) / surveyPegsOnly.length;
        const centroidLng = surveyPegsOnly.reduce((sum: number, p: any) => sum + p.lng, 0) / surveyPegsOnly.length;
        
        console.log('\n========== SURVEY CENTROID ==========');
        console.log(`Calculated from ${surveyPegsOnly.length} survey pegs`);
        console.log(`Latitude:  ${centroidLat.toFixed(6)}°`);
        console.log(`Longitude: ${centroidLng.toFixed(6)}°`);
        console.log(`WGS84: [${centroidLat.toFixed(6)}, ${centroidLng.toFixed(6)}]`);
        console.log('=====================================\n');
      }
    }
    
    // Calculate bounds based on survey pegs only (for zooming)
    const surveyPegsOnly = surveyPegs.value;
    console.log(`[MapLibre] 📍 Survey pegs for main map bounds: ${surveyPegsOnly.length}`);
    
    let bounds;
    if (surveyPegsOnly.length > 0) {
      const wgs84Pegs = capeLoArrayToWGS84(surveyPegsOnly as CapeLoPoint[], loZone);
      bounds = calculateWGS84Bounds(wgs84Pegs);
      console.log('[MapLibre] 📍 Bounds (from survey pegs):', bounds);
    } else {
      // Fallback: use all points if no survey pegs
      console.warn('[MapLibre] ⚠️ No survey pegs found, using all points for bounds');
      bounds = calculateWGS84Bounds(allWgs84Points);
      console.log('[MapLibre] 📍 Bounds (from all points):', bounds);
    }

    // Create map
    map = new maplibregl.Map({
      container: mapContainer.value,
      style: {
        version: 8,
        sources: {
          // OpenStreetMap raster tiles (free basemap)
          'osm-raster': {
            type: 'raster',
            tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
            tileSize: 256,
            maxzoom: 19,  // OSM tiles max at z19; MapLibre overzooms beyond this
            attribution: '© OpenStreetMap contributors'
          },
          // Satellite imagery (Esri World Imagery - free tier)
          'satellite': {
            type: 'raster',
            tiles: [
              'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
            ],
            tileSize: 256,
            maxzoom: 23,  // Esri native tiles go to z23
            attribution: '© Esri',
            // Add these to help with loading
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
              visibility: satelliteVisible.value ? 'visible' : 'none'
            }
          },
          {
            id: 'osm-layer',
            type: 'raster',
            source: 'osm-raster',
            layout: {
              visibility: satelliteVisible.value ? 'none' : 'visible'
            }
          }
        ]
      },
      center: bounds.center,
      zoom: 16,        // Higher initial zoom for survey data detail
      minZoom: 12,     // Prevent zooming out too far (keeps survey area visible)
      maxZoom: 24,     // Allow overzooming past tile z19 for close-up beacon inspection
      pitch: 0,
      bearing: 0
    });

    // Add navigation controls
    // Top-left, not top-right: the side dock lives on the right and would sit
    // on top of the zoom buttons.
    map.addControl(new maplibregl.NavigationControl(), 'top-left');
    map.addControl(new maplibregl.ScaleControl(), 'bottom-left');

    let suppressedOsmTileErrors = 0;

    // Listen for tile errors (filter expected OSM CORS noise)
    map.on('error', (e: any) => {
      const message = String(e?.error?.message || '');
      const isOsmTileCorsError =
        message.includes('tile.openstreetmap.org') &&
        message.toLowerCase().includes('failed to fetch');

      if (isOsmTileCorsError) {
        suppressedOsmTileErrors += 1;
        if (suppressedOsmTileErrors <= 3) {
          console.warn('[MapLibre] ⚠️ OSM tile request failed (likely CORS/network).');
        } else if (suppressedOsmTileErrors === 4) {
          console.warn('[MapLibre] ⚠️ Suppressing further repeated OSM tile fetch errors.');
        }
        return;
      }

      console.error('[MapLibre] ⚠️ Map error:', e.error);
      if (message) {
        console.error('[MapLibre] Error details:', message);
      }
    });

    // Log successful tile loads (once per source) and style loading
    const loggedSources = new Set<string>();
    map.on('data', (e: any) => {
      if (e.dataType === 'source' && e.isSourceLoaded && e.tile) {
        if (!loggedSources.has(e.sourceId)) {
          loggedSources.add(e.sourceId);
          console.log('[MapLibre] ✅ Tiles loaded for:', e.sourceId);
        }
      }
      if (e.dataType === 'style') {
        console.debug('[MapLibre] 🎨 Style data event:', e.sourceDataType);
      }
    });
    
    // ⚠️ IMPORTANT: wait only for the STYLE to be parsed, never for the full
    // map "load" event. map.loaded()/the "load" event wait for the initial
    // raster tiles to finish rendering over the network (OSM/Esri), which can
    // exceed 30s on a slow connection. addSource/addLayer only require
    // isStyleLoaded() — a purely local style parse that never depends on the
    // tile network. The old gate timed out on slow tiles, "continued anyway",
    // then addSource at addSurveyPoints() threw "Style is not done loading"
    // and aborted initialization with no survey points or parcels drawn.
    await waitForMapStyle();
    console.log('[MapLibre] ✅ Map and style loaded successfully');
    console.log('[MapLibre] Current center:', map!.getCenter());
    console.log('[MapLibre] Current zoom:', map!.getZoom());
    
    // Check if canvas exists in DOM
    const canvas = mapContainer.value?.querySelector('canvas');
    console.log('[MapLibre] Canvas element:', canvas ? '✅ Found in DOM' : '❌ NOT FOUND');
    if (canvas) {
      console.log('[MapLibre] Canvas size:', canvas.width, 'x', canvas.height);
      console.log('[MapLibre] Canvas style:', canvas.style.cssText);
    }

    // Create custom triangle icon for trig beacons (SGO cadastral standard symbol)
    const triangleSize = 48;
    const triangleCanvas = document.createElement('canvas');
    triangleCanvas.width = triangleSize;
    triangleCanvas.height = triangleSize;
    const ctx = triangleCanvas.getContext('2d')!;
    
    // Draw black triangle (cadastral symbol for trigonometrical beacon)
    ctx.fillStyle = '#000000'; // Black fill (SGO standard)
    ctx.strokeStyle = '#ffffff'; // White border for visibility
    ctx.lineWidth = 3;
    
    // Triangle path (equilateral triangle pointing up)
    ctx.beginPath();
    ctx.moveTo(triangleSize / 2, 8); // Top point
    ctx.lineTo(triangleSize - 8, triangleSize - 8); // Bottom right
    ctx.lineTo(8, triangleSize - 8); // Bottom left
    ctx.closePath();
    
    // Fill and stroke
    ctx.fill();
    ctx.stroke();
    
    // Draw white inscribed circle (SGO standard enhancement)
    // Calculate incircle for equilateral triangle
    const triangleHeight = triangleSize - 16; // Height of the triangle (32px)
    const side = (triangleHeight * 2) / Math.sqrt(3); // Side length from height
    const fullInRadius = (side * Math.sqrt(3)) / 6; // Full incircle radius
    const inRadius = fullInRadius * 0.25; // Reduce by 75% (keep 25%)
    
    // Position at centroid (center of mass) of the triangle
    // For equilateral triangle, centroid is at 1/3 of height from base
    const centerX = triangleSize / 2; // Horizontal center
    const centerY = triangleSize - 8 - (triangleHeight / 3); // Centroid Y position
    
    ctx.fillStyle = '#ffffff'; // White circle fill
    ctx.strokeStyle = '#000000'; // Black circle outline
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(centerX, centerY, inRadius, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke(); // Add black circumference
    
    // Add the triangle icon to the map
    map!.addImage('trig-triangle', ctx.getImageData(0, 0, triangleSize, triangleSize));
    // An official control point (OCP, the "6091/V" series) is the same sign inverted.
    map!.addImage('ocp-triangle', drawControlTriangle({ inverted: true }).getContext('2d')!.getImageData(0, 0, 48, 48));
    console.log('[MapLibre] ✅ SGO cadastral triangle symbol added (with inscribed circle)');

    // Add all survey points (trigs and pegs)
    addSurveyPoints(allWgs84Points);

    // ========== DRAWING LAYERS - SI 727/1979 Interactive Polygon Builder ==========
    // Add temporary polygon source and layer (for real-time preview)
    map.addSource('temp-polygon', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] }
    });

    map.addLayer({
      id: 'temp-polygon-line',
      type: 'line',
      source: 'temp-polygon',
      paint: {
        'line-color': '#fbbf24',
        'line-width': 3,
        'line-dasharray': [2, 2]
      }
    });

    tempPolygonSource = map.getSource('temp-polygon') as maplibregl.GeoJSONSource;

    // ========== SPLIT-FIGURE LAYERS ==========
    // The cut's committed vertices, the polyline through them, and the rubber
    // band from the last vertex to the cursor. All display-only; the rules live
    // in utils/cutDrawing.ts.
    map.addSource('cut-vertices', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] }
    });
    map.addLayer({
      id: 'cut-vertices-circle',
      type: 'circle',
      source: 'cut-vertices',
      paint: {
        'circle-radius': 6,
        'circle-color': ['case', ['get', 'snapped'], '#059669', '#7c3aed'],
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 2
      }
    });

    map.addLayer({
      id: 'cut-vertices-label',
      type: 'symbol',
      source: 'cut-vertices',
      layout: {
        'text-field': ['coalesce', ['get', 'name'], ''],
        'text-font': ['Open Sans Regular', 'Arial Unicode MS Regular'],
        'text-size': 13,
        'text-offset': [0, -1.1],
        'text-anchor': 'bottom',
        'text-allow-overlap': true
      },
      paint: {
        'text-color': '#4c1d95',
        'text-halo-color': '#ffffff',
        'text-halo-width': 2
      }
    });

    map.addSource('cut-line', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] }
    });
    map.addLayer({
      id: 'cut-line-path',
      type: 'line',
      source: 'cut-line',
      paint: {
        'line-color': '#7c3aed',
        'line-width': 3
      }
    });

    map.addSource('cut-stored-lines', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] }
    });
    map.addLayer({
      id: 'cut-stored-lines-path',
      type: 'line',
      source: 'cut-stored-lines',
      paint: {
        'line-color': '#a855f7',
        'line-width': 3
      }
    });

    map.addSource('cut-rubber', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] }
    });
    map.addLayer({
      id: 'cut-rubber-path',
      type: 'line',
      source: 'cut-rubber',
      paint: {
        'line-color': '#c084fc',
        'line-width': 2,
        'line-dasharray': [1, 2]
      }
    });

    // The ring that marks a point the cursor is about to snap to -- feedback
    // only. The click re-derives the same target from the cursor position, so
    // the preview can never leak a coordinate that was not meant to commit.
    map.addSource('cut-snap-preview', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] }
    });
    map.addLayer({
      id: 'cut-snap-preview-circle',
      type: 'circle',
      source: 'cut-snap-preview',
      paint: {
        'circle-radius': 13,
        'circle-color': 'transparent',
        'circle-stroke-color': '#f59e0b',
        'circle-stroke-width': 3
      }
    });

    // Per-sheet number labels over a STORED cut's parts (display-only; the
    // parts come from buildSheetPayloads, the same source the renderers read).
    map.addSource('split-sheet-labels', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] }
    });
    map.addLayer({
      id: 'split-sheet-labels-symbol',
      type: 'symbol',
      source: 'split-sheet-labels',
      layout: {
        'text-field': ['get', 'label'],
        'text-font': ['Open Sans Regular', 'Arial Unicode MS Regular'],
        'text-size': 15,
        'text-offset': [0, -0.4],
        'text-anchor': 'center',
        'text-allow-overlap': true
      },
      paint: {
        'text-color': '#4338ca',
        'text-halo-color': '#ffffff',
        'text-halo-width': 2
      }
    });

    cutVerticesSource = map.getSource('cut-vertices') as maplibregl.GeoJSONSource;
    cutLineSource = map.getSource('cut-line') as maplibregl.GeoJSONSource;
    cutRubberSource = map.getSource('cut-rubber') as maplibregl.GeoJSONSource;
    cutSnapPreviewSource = map.getSource('cut-snap-preview') as maplibregl.GeoJSONSource;
    splitSheetLabelsSource = map.getSource('split-sheet-labels') as maplibregl.GeoJSONSource;
    // Sources exist now; repaint a stored cut restored before map init.
    paintStoredCut();
    // ========== END SPLIT-FIGURE LAYERS ==========

    // Add completed parcels source and layers
    map.addSource('parcels', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] }
    });

    map.addLayer({
      id: 'parcels-fill',
      type: 'fill',
      source: 'parcels',
      paint: {
        'fill-color': [
          'match',
          ['get', 'status'],
          'draft', '#fbbf24',      // Amber/yellow for draft parcels
          'finalized', '#3b82f6',  // Blue for finalized parcels
          'approved', '#10b981',   // Green for approved parcels
          '#9ca3af'                // Gray fallback
        ],
        'fill-opacity': 0.4  // Increased from 0.2 for better visibility
      }
    });

    map.addLayer({
      id: 'parcels-outline',
      type: 'line',
      source: 'parcels',
      paint: {
        'line-color': [
          'match',
          ['get', 'status'],
          'draft', '#f59e0b',      // Dark amber for draft parcels
          'finalized', '#1d4ed8',  // Dark blue for finalized parcels
          'approved', '#059669',   // Dark green for approved parcels
          '#6b7280'                // Dark gray fallback
        ],
        'line-width': 3
      }
    });

    // The cut's PARTS, painted as regions: this is what makes the figure read
    // as divided rather than as a whole polygon with a line across it. Derived
    // from the stored cut on every paint (storedSheets), never stored itself --
    // the design keeps one digitised figure and computes its parts, see
    // specs/2026-09-26-multi-sheet-outside-figure-split-design.md "why the
    // parts are not parcels". Placed above parcels-fill so the parts sit on the
    // figure's own wash, and below parcels-outline so the boundary stays crisp.
    map.addSource('split-parts', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] }
    });

    map.addLayer({
      id: 'split-parts-fill',
      type: 'fill',
      source: 'split-parts',
      paint: {
        'fill-color': ['get', 'color'],
        'fill-opacity': 0.3
      }
    }, 'parcels-outline');

    splitPartsSource = map.getSource('split-parts') as maplibregl.GeoJSONSource;
    // The source exists now; a cut restored before map init paints with it.
    paintStoredCut();

    map.addLayer({
      id: 'parcels-labels',
      type: 'symbol',
      source: 'parcels',
      layout: {
        'text-field': [
          'concat',
          ['get', 'designation'],
          '\n',
          ['get', 'area'],
          ' • ',
          [
            'match',
            ['get', 'status'],
            'draft', '📝 Draft',
            'finalized', '✅ Final',
            'approved', '🎯 Approved',
            ''
          ]
        ],
        'text-size': 13,
        'text-anchor': 'center',
        'text-line-height': 1.2
      },
      paint: {
        'text-color': '#1f2937',
        'text-halo-color': '#ffffff',
        'text-halo-width': 2
      }
    });

    // Vertex markers for the selected parcel. Added AFTER parcels-labels so the
    // markers always sit on top and stay grabbable.
    map.addSource('vertices', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] }
    });

    map.addLayer({
      id: 'vertices-circle',
      type: 'circle',
      source: 'vertices',
      paint: {
        'circle-radius': 7,
        'circle-color': ['case', ['get', 'dragging'], '#dc2626', '#ffffff'],
        'circle-stroke-color': '#dc2626',
        'circle-stroke-width': 3
      }
    });

    verticesSource = map.getSource('vertices') as maplibregl.GeoJSONSource;

    parcelsSource = map.getSource('parcels') as maplibregl.GeoJSONSource;

    // The cut stack was added BEFORE the parcels, so the figure's gray wash and
    // the part colours would otherwise cover the line the surveyor just drew.
    // Lift it above them, one move each, directly under the selected-parcel
    // vertex markers -- those must stay topmost because they are dragged. The
    // order of the moves is what keeps the stack's own order sensible: rubber
    // band, cut line, its vertices, then the sheet labels on top of them.
    for (const id of ['cut-rubber-path', 'cut-line-path', 'cut-vertices-circle', 'cut-vertices-label', 'split-sheet-labels-symbol', 'cut-snap-preview-circle']) {
      map.moveLayer(id, 'vertices-circle');
    }

    // Click a parcel to select it for drag-to-snap. The 🔺 buttons are the entry
    // point for the other editor (click-to-insert), which adds and removes vertices.
    map.on('click', 'parcels-fill', (e) => {
      // A coordinate pick is in progress: this click is Y/X, never a selection.
      if (pickingCoordinates.value) return;
      // isDrawing covers BOTH flows that own the map: drawing a new parcel and
      // click-to-insert vertex editing, which sets isDrawing to reuse the drawing
      // click handler. Neither may have a parcel selected underneath it.
      if (isDrawing.value) return;
      // Split mode owns the click too: it draws cut vertices, never selects.
      if (isSplitting.value) return;
      if (!e.features || e.features.length === 0) return;
      const id = Number(e.features[0].properties?.id);
      if (!Number.isFinite(id)) {
        console.warn('[VertexDrag] Parcel feature carries no usable id property');
        return;
      }
      selectedParcelId.value = selectedParcelId.value === id ? null : id;
      console.log(`[VertexDrag] Selected parcel id ${selectedParcelId.value ?? '(none)'}`);
    });

    // Clicking bare ground clears the selection. MapLibre fires both the layer
    // handler and this one for the same click, so re-query rather than assume order.
    // In split mode the ground click is a cut vertex instead.
    map.on('click', (e) => {
      // Capture wins over everything: this click is being recorded as Y/X, not
      // as a selection, a cut vertex, or a beacon action.
      if (pickingCoordinates.value) {
        capturePickedCoordinate(e);
        return;
      }
      if (isSplitting.value) {
        addCutVertex(e.lngLat, e.point);
        return;
      }
      if (draggingVertexIndex.value !== null) return;
      const hits = map!.queryRenderedFeatures(e.point, { layers: visibleSelectionLayers() });
      if (hits.length === 0) selectedParcelId.value = null;
    });

    // Double-click finishes a legal split; the two clicks before it are vertices.
    map.on('dblclick', () => {
      if (isSplitting.value && cutDraft.value.verdict === 'ok') finishSplit();
    });

    // Right-click closes the in-progress sketch — but ONLY when auto-increment
    // mode is on and the designation box has a value (that value is taken as-is;
    // a blank box never completes, not even via the prompt). MapLibre fires this
    // only for a PLAIN right-click — a right-button drag is the rotate/pitch
    // gesture and is suppressed — and its own drag handlers already preventDefault
    // the browser menu. The guards mirror the start-vertex close: a vertex edit
    // shares isDrawing but must not complete (it would build a second parcel from
    // the geometry being edited), and a coordinate pick owns its clicks.
    map.on('contextmenu', () => {
      if (!isDrawing.value || isEditingVertices.value) return;
      if (pickingCoordinates.value) return;
      if (selectedPoints.value.length < 3) return;
      if (!autoIncrementMode.value || !parcelDesignationInput.value.trim()) {
        console.log('[MapLibre] 🖱️ Right-click ignored — right-click completion needs auto-increment ON and a number in the designation box', {
          autoIncrement: autoIncrementMode.value,
          designation: parcelDesignationInput.value || '(blank)',
        });
        // Visible feedback instead of a silent ignore: focus the box and flash a
        // hint so the surveyor knows why the parcel did not close.
        autoIncrementHint.value = autoIncrementMode.value
          ? 'Right-click needs a number — type a designation in the box'
          : 'Enable Auto # and type a designation to complete with right-click';
        parcelDesignationInputEl.value?.focus();
        if (autoIncrementHintTimer) clearTimeout(autoIncrementHintTimer);
        autoIncrementHintTimer = setTimeout(() => { autoIncrementHint.value = ''; }, 4000);
        return;
      }
      autoIncrementHint.value = '';
      if (autoIncrementHintTimer) {
        clearTimeout(autoIncrementHintTimer);
        autoIncrementHintTimer = undefined;
      }
      console.log('[MapLibre] 🖱️ Right-click — closing polygon');
      closePolygonWithSuggestion();
    });

    map.on('mouseenter', 'parcels-fill', () => {
      if (map && !isDrawing.value && !isSplitting.value) map.getCanvas().style.cursor = 'pointer';
    });
    map.on('mouseleave', 'parcels-fill', () => {
      if (map && !isDrawing.value && draggingVertexIndex.value === null && !isSplitting.value) map.getCanvas().style.cursor = '';
    });

    // MapLibre has no vertex-drag primitive, so the gesture is assembled from raw
    // handlers. e.preventDefault() on the layer mousedown is what suppresses the
    // map pan for the duration of the drag.
    map.on('mouseenter', 'vertices-circle', () => {
      if (map && draggingVertexIndex.value === null && !isSplitting.value) map.getCanvas().style.cursor = 'grab';
    });
    map.on('mouseleave', 'vertices-circle', () => {
      if (map && draggingVertexIndex.value === null) map.getCanvas().style.cursor = '';
    });

    map.on('mousedown', 'vertices-circle', (e) => {
      // Refuse before preventDefault: while drawing or click-to-insert editing owns
      // the map, a stale marker must never swallow a beacon click.
      if (pickingCoordinates.value) return;
      if (isDrawing.value) return;
      if (isSplitting.value) return;
      if (!e.features || e.features.length === 0) return;
      e.preventDefault();
      beginVertexDrag(Number(e.features[0].properties?.index));
    });
    map.on('mousemove', (e) => {
      if (pickingCoordinates.value) {
        // Live readout of what a click here would record.
        const snap = nearestKnownPoint(e.point);
        if (snap) {
          pickReadout.value = `snap ${snap.id} · Y ${snap.y} · X ${snap.x}`;
        } else {
          const cape = wgs84ToCape(e.lngLat.lng, e.lngLat.lat, splitLoZone(), 'M');
          pickReadout.value =
            `Y ${(Math.round(cape.y * 1000) / 1000).toFixed(3)} · ` +
            `X ${(Math.round(cape.x * 1000) / 1000).toFixed(3)}`;
        }
        return;
      }
      if (isSplitting.value) {
        cutCursorLngLat.value = { lng: e.lngLat.lng, lat: e.lngLat.lat };
        const target = snappedCutTarget(e.point);
        cutSnapCandidate.value = target;
        paintCutSnapPreview(target);
        if (target) {
          const w = cutTargetWgs84(target);
          if (w) paintCutRubber(w);
          if (map) map.getCanvas().style.cursor = 'pointer';
        } else {
          paintCutRubber(e.lngLat);
          if (map) map.getCanvas().style.cursor = 'crosshair';
        }
        return;
      }
      if (draggingVertexIndex.value !== null) moveVertexDrag(e.point, e.lngLat);
    });
    map.on('mouseup', () => endVertexDrag());

    // Field use is on tablets: the same path, single touch only.
    map.on('touchstart', 'vertices-circle', (e) => {
      if (pickingCoordinates.value) return;
      if (isDrawing.value) return;
      if (isSplitting.value) return;
      if (!e.features || e.features.length === 0) return;
      if (e.points.length !== 1) return;
      e.preventDefault();
      beginVertexDrag(Number(e.features[0].properties?.index));
    });
    map.on('touchmove', (e) => {
      if (draggingVertexIndex.value === null) return;
      if (e.points.length !== 1) return;
      e.preventDefault();
      moveVertexDrag(e.points[0], e.lngLat);
    });
    map.on('touchend', () => endVertexDrag());

    map.addSource('parcel-overlap', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] }
    });

    map.addLayer({
      id: 'parcel-overlap-outline',
      type: 'line',
      source: 'parcel-overlap',
      paint: {
        'line-color': '#dc2626',
        'line-width': 4,
        'line-dasharray': [1, 1]
      }
    });

    overlapSource = map.getSource('parcel-overlap') as maplibregl.GeoJSONSource;

    console.log('[MapLibre] ✅ Drawing layers initialized');
    // ========== END DRAWING LAYERS ==========

    // Render any parcels that were loaded from database before map initialization
    let fittedToParcels = false;
    if (savedParcels.value.size > 0) {
      try {
        console.log(`[MapLibre] 🎨 Rendering ${savedParcels.value.size} loaded parcels on map...`);
        console.log('[MapLibre] Sample parcel:', Array.from(savedParcels.value.values())[0]);
        
        const features = Array.from(savedParcels.value.values()).map((dbParcel, index) => {
          const parcelName = dbParcel.designation || dbParcel.stand;
          console.log(`[MapLibre] Processing parcel ${index + 1}/${savedParcels.value.size}:`, parcelName);
          
          // DEBUG: Log full parcel object to see geometry
          console.log(`[MapLibre] 📦 Full parcel object:`, JSON.parse(JSON.stringify(dbParcel)));
          
          // Format area properly based on size
          const areaValue = Math.abs(Number(dbParcel.area_m2) || 0);
          const areaDisplay = areaValue >= 10000
            ? `${(areaValue / 10000).toFixed(4)} ha`
            : `${areaValue.toFixed(2)} m²`;
          
          // Parse geometry - handle both GeoJSON object and string
          let geometry = dbParcel.geom || dbParcel.geometry;
          
          // DEBUG: Log geometry before parsing
          console.log(`[MapLibre] 🔍 Raw geometry type:`, typeof geometry);
          console.log(`[MapLibre] 🔍 Has geom:`, !!dbParcel.geom, '| Has geometry:', !!dbParcel.geometry);
          
          if (typeof geometry === 'string') {
            try {
              geometry = JSON.parse(geometry);
              console.log(`[MapLibre] ✅ Parsed geometry from string`);
            } catch (e) {
              console.error(`[MapLibre] ❌ Failed to parse geometry for ${parcelName}:`, e);
              return null;
            }
          }
          
          // Validate geometry
          if (!geometry) {
            console.error(`[MapLibre] ❌ No geometry for parcel ${parcelName}`);
            return null;
          }
          
          if (!geometry.coordinates || !Array.isArray(geometry.coordinates)) {
            console.error(`[MapLibre] ❌ Invalid geometry coordinates for parcel ${parcelName}:`, geometry);
            return null;
          }
          
          // Remove CRS from geometry (MapLibre doesn't support it)
          if (geometry.crs) {
            delete geometry.crs;
          }
          
          // Transform Cape Lo coordinates to WGS84 for MapLibre
          // CRITICAL: Backend ST_Transform may not actually convert coordinate values
          // The coordinates appear to be in the project's native CRS (Lo 29), not Lo 31
          // Use the project's central meridian for correct transformation
          const loZone = workflowState?.projectInfo?.centralMeridian || 31;
          geometry = transformGeometryToWGS84(geometry, loZone);
          console.log(`[MapLibre] ✅ Transformed ${parcelName} from Cape Lo ${loZone} to WGS84`);
          
          const feature = {
            type: 'Feature' as const,
            geometry: geometry,
            properties: {
              id: dbParcel.id,
              designation: parcelName,
              area: areaDisplay,
              status: dbParcel.status || 'draft',
              closureRatio: dbParcel.metadata?.closure_ratio,
              closureError: typeof dbParcel.closure_error_m === 'number' ? dbParcel.closure_error_m.toFixed(3) : '0.000'
            }
          };
          
          console.log(`[MapLibre] ✅ Created feature for ${parcelName}`);
          return feature;
        }).filter(f => f !== null);
        
        console.log(`[MapLibre] Total features created: ${features.length}`);
        console.log('[MapLibre] Features array:', features);
        
        // Debug: Log first feature's coordinates
        if (features.length > 0 && features[0].geometry?.coordinates) {
          const sampleRing = getExteriorRingForBounds(features[0].geometry);
          console.log('[MapLibre] 🔍 First parcel coordinates (should be WGS84 lon/lat):', sampleRing.slice(0, 3));
        }
        
        // Check if parcelsSource is available
        if (!parcelsSource) {
          console.error('[MapLibre] ❌ parcelsSource is null - map not fully initialized');
          console.log('[MapLibre] 💡 Attempting to get source from map...');
          parcelsSource = map?.getSource('parcels') as maplibregl.GeoJSONSource;
        }
        
        if (parcelsSource) {
          parcelsSource.setData({
            type: 'FeatureCollection',
            features: outsideFigureFirst(features)
          });

          console.log(`[MapLibre] ✅ Rendered ${features.length} parcels on map`);
          console.log('[MapLibre] Parcels source data set successfully');
        } else {
          console.error('[MapLibre] ❌ Failed to get parcels source - parcels will not display');
        }
        
        // Fit map to parcels if they exist
        if (features.length > 0) {
          fittedToParcels = true;
          setTimeout(() => {
            console.log('[MapLibre] 🎯 Fitting map to parcels...');
            const bounds = features.reduce((acc, feature) => {
              const coords = getExteriorRingForBounds(feature.geometry);
              coords.forEach((coord: number[]) => {
                if (!acc) {
                  acc = { minLng: coord[0], maxLng: coord[0], minLat: coord[1], maxLat: coord[1] };
                } else {
                  acc.minLng = Math.min(acc.minLng, coord[0]);
                  acc.maxLng = Math.max(acc.maxLng, coord[0]);
                  acc.minLat = Math.min(acc.minLat, coord[1]);
                  acc.maxLat = Math.max(acc.maxLat, coord[1]);
                }
              });
              return acc;
            }, null as any);
            
            if (bounds && map) {
              console.log('[MapLibre] 📍 Parcel bounds:', bounds);
              map.fitBounds(
                [[bounds.minLng, bounds.minLat], [bounds.maxLng, bounds.maxLat]],
                { padding: 100, duration: 1000 }
              );
            }
          }, 500);
        }
        
      } catch (error) {
        console.error('[MapLibre] ❌ Error rendering parcels:', error);
        console.error('[MapLibre] Error details:', error);
      }
    } else {
      console.log('[MapLibre] No saved parcels to render');
    }

    // Fit to bounds with delay to ensure points are rendered. Skipped when the view was just fitted to
    // the parcels: both timers fire together, and the later fit to the points won, so a project with a
    // lone control point (or points far from the parcels) opened on the points with the parcels off screen.
    if (!fittedToParcels) {
      setTimeout(() => {
        console.log('[MapLibre] Fitting to points...');
        fitToPoints();
      }, 500);
    }

    isLoading.value = false;

  } catch (error) {
    console.error('[MapLibre] ❌ Error initializing map:', error);
    notifyFailure('Failed to initialize the map', error);
    isLoading.value = false;
  }
}

// Initialize inset map for trig beacons and control points (regional view)
async function initializeInsetMap() {
  if (!insetMapContainer.value) {
    console.log('[MapLibre Inset] ⚠️ Cannot initialize: no container');
    return;
  }
  
  // Combine trig beacons and control points for inset map
  const combinedPoints = [...trigBeacons.value];
  
  // Add control points to inset map
  if (controlPoints.value.length > 0) {
    const controlPointsForMap = controlPoints.value.map((cp: any) => ({
      id: `CP-${cp.monu_num || cp.name || cp.id}`,
      y: cp.y_gauss || cp.yGauss || cp.y_coordinate || cp.y || cp.Y || cp.northing,
      x: cp.x_gauss || cp.xGauss || cp.x_coordinate || cp.x || cp.X || cp.easting,
      // status survives the WGS84 transform (type does not): an OCP from the registry stays an OCP
      status: String(cp.type ?? '').toUpperCase() === 'OCP' ? 'OCP' : 'CP',
      description: cp.monu_num || cp.name || `CP${cp.id}`
    }));
    combinedPoints.push(...controlPointsForMap);
  }
  
  if (combinedPoints.length === 0) {
    console.log('[MapLibre Inset] ⚠️ No trig beacons or control points to display');
    return;
  }

  console.log('[MapLibre Inset] 🗺️ Initializing control points & trig beacon inset map...');
  console.log(`[MapLibre Inset] 📍 ${trigBeacons.value.length} trig beacons`);
  console.log(`[MapLibre Inset] 🔺 ${controlPoints.value.length} control points`);
  console.log(`[MapLibre Inset] 📊 ${combinedPoints.length} total points`);

  try {
    // Transform all points to WGS84
    const loZone = workflowState?.projectInfo?.centralMeridian || 31;
    const allWgs84 = capeLoArrayToWGS84(combinedPoints as CapeLoPoint[], loZone);
    const bounds = calculateWGS84Bounds(allWgs84);

    console.log('[MapLibre Inset] Bounds:', bounds);

    // Create inset map with simplified style
    insetMap = new maplibregl.Map({
      container: insetMapContainer.value,
      style: {
        version: 8,
        sources: {
          'osm-raster': {
            type: 'raster',
            tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
            tileSize: 256,
            maxzoom: 19,
            attribution: '© OSM'
          }
        },
        layers: [
          {
            id: 'background',
            type: 'background',
            paint: { 'background-color': '#f0f0f0' }
          },
          {
            id: 'osm-layer',
            type: 'raster',
            source: 'osm-raster'
          }
        ]
      },
      center: bounds.center,
      zoom: 8,  // Much smaller scale for regional view
      interactive: true,
      attributionControl: false
    });

    // Wait for inset map style (style parse only — the 'load' event waits on
    // slow OSM tiles and can hang the inset render for minutes)
    await waitForMapStyle(insetMap, 60000);

    console.log('[MapLibre Inset] ✅ Inset map loaded');

    // Create custom triangle icon for trig beacons (SGO cadastral standard symbol)
    const triangleSize = 48;
    const triangleCanvas = document.createElement('canvas');
    triangleCanvas.width = triangleSize;
    triangleCanvas.height = triangleSize;
    const ctx = triangleCanvas.getContext('2d')!;
    
    // Draw black triangle (cadastral symbol for trigonometrical beacon)
    ctx.fillStyle = '#000000'; // Black fill (SGO standard)
    ctx.strokeStyle = '#ffffff'; // White border for visibility
    ctx.lineWidth = 3;
    
    // Triangle path (equilateral triangle pointing up)
    ctx.beginPath();
    ctx.moveTo(triangleSize / 2, 8); // Top point
    ctx.lineTo(triangleSize - 8, triangleSize - 8); // Bottom right
    ctx.lineTo(8, triangleSize - 8); // Bottom left
    ctx.closePath();
    
    // Fill and stroke
    ctx.fill();
    ctx.stroke();
    
    // Draw white inscribed circle (SGO standard enhancement)
    // Calculate incircle for equilateral triangle
    const triangleHeight = triangleSize - 16; // Height of the triangle (32px)
    const side = (triangleHeight * 2) / Math.sqrt(3); // Side length from height
    const fullInRadius = (side * Math.sqrt(3)) / 6; // Full incircle radius
    const inRadius = fullInRadius * 0.25; // Reduce by 75% (keep 25%)
    
    // Position at centroid (center of mass) of the triangle
    // For equilateral triangle, centroid is at 1/3 of height from base
    const centerX = triangleSize / 2; // Horizontal center
    const centerY = triangleSize - 8 - (triangleHeight / 3); // Centroid Y position
    
    ctx.fillStyle = '#ffffff'; // White circle fill
    ctx.strokeStyle = '#000000'; // Black circle outline
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(centerX, centerY, inRadius, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke(); // Add black circumference
    
    // Add the triangle icon to the map
    insetMap!.addImage('trig-triangle', ctx.getImageData(0, 0, triangleSize, triangleSize));
    // An official control point (OCP, the "6091/V" series) is the same sign inverted.
    insetMap!.addImage('ocp-triangle', drawControlTriangle({ inverted: true }).getContext('2d')!.getImageData(0, 0, 48, 48));

    // Create GeoJSON for all points (trig beacons and control points)
    console.log('[MapLibre Inset] 🏷️ Creating GeoJSON with point names:', allWgs84.map((p: any) => ({ id: p.id, description: p.description })));
    
    const allPointsGeojson: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: allWgs84.map((point: any) => ({
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates: [point.lng, point.lat]
        },
        properties: {
          id: point.id,
          description: point.description || (point.id.startsWith('CP-') ? 'Control Point' : 'Trig Beacon'),
          isControlPoint: point.id && point.id.toString().startsWith('CP-'),
          isOcp: isOcpPoint(point),
          // Extract short ID (e.g., "2836B" from full description)
          shortId: point.id.length > 6 ? point.id.substring(0, 6) : point.id
        }
      }))
    };

    // Add source
    insetMap!.addSource('inset-trig-beacons', {
      type: 'geojson',
      data: allPointsGeojson
    });

    // Add symbol layer for trig beacons using cadastral triangle symbol
    insetMap!.addLayer({
      id: 'inset-trig-symbols',
      type: 'symbol',
      source: 'inset-trig-beacons',
      layout: {
        'icon-image': ['case', ['get', 'isOcp'], 'ocp-triangle', 'trig-triangle'],
        'icon-size': [
          'interpolate', ['linear'], ['zoom'],
          6, 0.3,   // Small at zoom 6
          10, 0.5,  // Medium at zoom 10
          14, 0.7   // Larger at zoom 14
        ],
        'icon-allow-overlap': true,
        'icon-ignore-placement': false
      }
    });

    // Add adaptive labels with zoom-based text
    insetMap!.addLayer({
      id: 'inset-trig-labels',
      type: 'symbol',
      source: 'inset-trig-beacons',
      layout: {
        // Adaptive text field based on zoom level
        'text-field': [
          'step', ['zoom'],
          '',  // No labels below zoom 8
          8, ['get', 'shortId'],  // Short ID from zoom 8-11
          11, ['get', 'description'],  // Trig name (e.g., "Manyanga", "Munaka") from zoom 11-13
          13, [
            'concat',
            ['get', 'description'],  // Trig name
            '\n',
            ['get', 'id']  // ID below name at zoom 13+
          ]
        ],
        'text-font': ['Open Sans Regular', 'Arial Unicode MS Regular'],
        'text-size': [
          'interpolate', ['linear'], ['zoom'],
          8, 9,    // Small text at zoom 8
          11, 11,  // Medium at zoom 11
          14, 13   // Larger at zoom 14
        ],
        'text-offset': [0, 1.5],
        'text-anchor': 'top',
        'text-max-width': 12,
        'text-allow-overlap': false,
        'text-optional': true
      },
      paint: {
        'text-color': '#7f1d1d',
        'text-halo-color': '#ffffff',
        'text-halo-width': 2,
        'text-halo-blur': 0.5
      }
    });

    // Add click interaction for popups
    insetMap!.on('click', 'inset-trig-symbols', (e: any) => {
      if (e.features && e.features.length > 0) {
        const feature = e.features[0];
        const coordinates = feature.geometry.coordinates.slice();
        const { id, description } = feature.properties;

        new maplibregl.Popup()
          .setLngLat(coordinates)
          .setHTML(`
            <div style="font-family: system-ui; padding: 4px;">
              <p style="font-weight: 600; margin: 0; font-size: 13px;">${id}</p>
              <p style="font-size: 11px; color: #666; margin: 4px 0 0 0;">${description}</p>
            </div>
          `)
          .addTo(insetMap!);
      }
    });

    // Change cursor on hover
    insetMap!.on('mouseenter', 'inset-trig-symbols', () => {
      insetMap!.getCanvas().style.cursor = 'pointer';
    });

    insetMap!.on('mouseleave', 'inset-trig-symbols', () => {
      insetMap!.getCanvas().style.cursor = '';
    });

    // Fit to all points bounds
    insetMap!.fitBounds([
      [bounds.minLng, bounds.minLat],
      [bounds.maxLng, bounds.maxLat]
    ], {
      padding: 30,
      maxZoom: 10
    });
    
    console.log(`[MapLibre Inset] ✅ Displayed ${trigBeacons.value.length} trig beacons and ${controlPoints.value.length} control points`);

  } catch (error) {
    console.error('[MapLibre Inset] ❌ Error initializing inset map:', error);
  }
}

// Destroy inset map
function destroyInsetMap() {
  if (insetMap) {
    console.log('[MapLibre Inset] 🗑️ Destroying inset map');
    insetMap.remove();
    insetMap = null;
  }
}

// Second line of defence for a map that mounted before its data arrived.
//
// initializeMap throws when there are no points, and nothing used to run it
// again -- so a component that mounted a moment too early stayed blank for the
// rest of the session even though the points turned up straight afterwards.
// The ordering that caused that is fixed at source (loadWorkflowState now
// publishes currentStep last, once the coordinates are in place), but the map
// should not depend on winning a race to be useful: any path that delivers
// points late gets a working map instead of an empty one.
watch(() => coordinatePoints.value.length, async (count, before) => {
  if (!count || map || !mapContainer.value) return;
  console.log(`[MapLibre] 📍 ${count} points arrived after mount (was ${before ?? 0}) — initializing map now`);
  await initializeMap().catch((error) => {
    console.warn('[MapLibre] ⚠️ Late initialization failed:', error);
  });
});

// Watch for inset visibility changes
watch(showTrigInset, async (newVal) => {
  if (newVal && trigBeacons.value.length > 0) {
    // Wait for next tick to ensure DOM is updated
    await new Promise(resolve => setTimeout(resolve, 100));
    initializeInsetMap();
  } else {
    destroyInsetMap();
  }
});

// Add survey points to map
function addSurveyPoints(wgs84Points: any[]) {
  if (!map) {
    console.error('[MapLibre] ❌ Cannot add points: map is null');
    return;
  }

  console.log(`[MapLibre] 🎨 Adding ${wgs84Points.length} survey points`);
  
  // Separate control points (status='TRIG') from regular survey pegs
  // Only points explicitly selected in Control Point Selection step have status='TRIG'
  const trigPoints = wgs84Points.filter((p: any) => isOfficialControlStatus(p.status));
  const pegPoints = wgs84Points.filter((p: any) => !isOfficialControlStatus(p.status));
  
  console.log(`[MapLibre] 🔺 ${trigPoints.length} control points (selected), 📍 ${pegPoints.length} survey pegs`);
  
  // Check for missing IDs
  const missingIds = wgs84Points.filter(p => !p.id || p.id === 'undefined');
  if (missingIds.length > 0) {
    console.warn('[MapLibre] ⚠️ Found', missingIds.length, 'points with missing IDs:', missingIds.slice(0, 3));
  }

  // Create GeoJSON for trig beacons
  const trigGeojson: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: trigPoints.map(point => ({
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [point.lng, point.lat]
      },
      properties: {
        id: point.id,
        status: point.status,
        description: point.description,
        isOcp: isOcpPoint(point)
      }
    }))
  };
  
  // Create GeoJSON for survey pegs (adopted beacons among them are flagged: the click popup is information only)
  const adoptedSr = new Map(adoptedMapPoints.value.map((p) => [String(p.id), p.srNumber]));
  const pegGeojson: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: pegPoints.map(point => ({
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [point.lng, point.lat]
      },
      properties: {
        id: point.id,
        status: point.status,
        ...(adoptedSr.has(String(point.id)) ? { adopted: true, srNumber: adoptedSr.get(String(point.id)) } : {})
      }
    }))
  };

  console.log('[MapLibre] GeoJSON created:', trigGeojson.features.length, 'trigs +', pegGeojson.features.length, 'pegs');

  // If sources already exist, just update the data (e.g. after a point rename)
  const trigSource = map.getSource('trig-beacons') as maplibregl.GeoJSONSource | undefined;
  const pegSource = map.getSource('survey-pegs') as maplibregl.GeoJSONSource | undefined;

  if (trigSource && pegSource) {
    trigSource.setData(trigGeojson);
    pegSource.setData(pegGeojson);
    console.log('[MapLibre] ✅ Survey point data updated (setData)');
    return;
  }

  // Add trig beacon source
  map.addSource('trig-beacons', {
    type: 'geojson',
    data: trigGeojson
  });
  console.log('[MapLibre] ✅ Source "trig-beacons" added');
  
  // Add survey pegs source
  map.addSource('survey-pegs', {
    type: 'geojson',
    data: pegGeojson
  });
  console.log('[MapLibre] ✅ Source "survey-pegs" added');

  // Add trig beacon layer using cadastral standard triangle symbol
  map.addLayer({
    id: 'trig-beacons-symbol',
    type: 'symbol',
    source: 'trig-beacons',
    layout: {
      'icon-image': ['case', ['get', 'isOcp'], 'ocp-triangle', 'trig-triangle'],
      'icon-size': [
        'interpolate', ['linear'], ['zoom'],
        12, 0.3,  // Small at zoom 12
        16, 0.5,  // Medium at zoom 16
        20, 0.7   // Larger at zoom 20
      ],
      'icon-allow-overlap': true,
      'icon-ignore-placement': false
    }
  });
  console.log('[MapLibre] ✅ Trig beacon layer added (cadastral triangle symbol)');
  
  // Add survey pegs layer (circles)
  map.addLayer({
    id: 'survey-pegs-circle',
    type: 'circle',
    source: 'survey-pegs',
    paint: {
      'circle-radius': 10,        // Slightly smaller than before
      'circle-color': '#3b82f6',  // Blue fill
      'circle-stroke-color': '#ffffff',  // White stroke for contrast
      'circle-stroke-width': 2,
      'circle-opacity': 1.0       // Full opacity
    }
  });
  console.log('[MapLibre] ✅ Survey pegs layer added (circles)');

  // Add labels for trig beacons with adaptive collision detection
  map.addLayer({
    id: 'trig-beacons-labels',
    type: 'symbol',
    source: 'trig-beacons',
    layout: {
      'text-field': ['get', 'id'],
      'text-size': 14,
      'text-offset': [0, -2.2],     // Position above triangle
      'text-anchor': 'bottom',
      // ✅ ADAPTIVE LABELING: Enable collision detection to prevent overlaps
      'text-allow-overlap': false,  // Don't allow labels to overlap
      'text-ignore-placement': false,  // Respect other labels
      'text-optional': true,  // Hide label if it would overlap
      // Zoom-based visibility: show more labels when zoomed in
      'text-padding': [
        'interpolate', ['linear'], ['zoom'],
        12, 50,   // Wide spacing when zoomed out
        16, 20,   // Medium spacing at medium zoom
        20, 5     // Tight spacing when zoomed in
      ],
      visibility: showLabels.value ? 'visible' : 'none'
    },
    paint: {
      'text-color': '#7f1d1d',      // Dark red for trig labels
      'text-halo-color': '#ffffff',
      'text-halo-width': 3,
      'text-halo-blur': 0.5
    }
  });
  
  // Add labels for survey pegs with adaptive collision detection
  map.addLayer({
    id: 'survey-pegs-labels',
    type: 'symbol',
    source: 'survey-pegs',
    layout: {
      'text-field': ['get', 'id'],
      'text-size': 14,
      'text-offset': [0, -1.5],     // Position above circle
      'text-anchor': 'bottom',
      // ✅ ADAPTIVE LABELING: Enable collision detection to prevent overlaps
      'text-allow-overlap': false,  // Don't allow labels to overlap
      'text-ignore-placement': false,  // Respect other labels
      'text-optional': true,  // Hide label if it would overlap
      // Zoom-based visibility: show more labels when zoomed in
      'text-padding': [
        'interpolate', ['linear'], ['zoom'],
        12, 50,   // Wide spacing when zoomed out
        16, 20,   // Medium spacing at medium zoom
        20, 5     // Tight spacing when zoomed in
      ],
      visibility: showLabels.value ? 'visible' : 'none'
    },
    paint: {
      'text-color': '#000000',
      'text-halo-color': '#ffffff',
      'text-halo-width': 3,
      'text-halo-blur': 0.5
    }
  });
  console.log('[MapLibre] ✅ Labels layers added (visibility:', showLabels.value ? 'visible' : 'none', ')');

  // Add hover effect for trig beacons
  map.on('mouseenter', 'trig-beacons-symbol', () => {
    if (map) map.getCanvas().style.cursor = 'pointer';
  });
  map.on('mouseleave', 'trig-beacons-symbol', () => {
    if (map) map.getCanvas().style.cursor = '';
  });
  
  // Add hover effect for survey pegs
  map.on('mouseenter', 'survey-pegs-circle', () => {
    if (map) map.getCanvas().style.cursor = 'pointer';
  });
  map.on('mouseleave', 'survey-pegs-circle', () => {
    if (map) map.getCanvas().style.cursor = '';
  });

  // Add click handler for trig beacons
  map.on('click', 'trig-beacons-symbol', (e) => {
    if (pickingCoordinates.value) return; // the generic handler captures this click
    if (isSplitting.value) return; // the generic handler takes the vertex
    if (!e.features || e.features.length === 0) return;
    const props = e.features[0].properties;
    new maplibregl.Popup()
      .setLngLat(e.lngLat)
      .setHTML(`
        <div class="p-2">
          <h3 class="font-semibold text-red-800">🔺 ${props.id}</h3>
          <p class="text-sm text-gray-600">Trig Beacon</p>
          <p class="text-xs text-gray-500">${props.description || 'N/A'}</p>
          <p class="text-xs text-gray-500 mt-1">
            ${e.lngLat.lng.toFixed(6)}, ${e.lngLat.lat.toFixed(6)}
          </p>
        </div>
      `)
      .addTo(map!);
  });
  
  // Add click handler for survey pegs (with drawing mode support)
  map.on('click', 'survey-pegs-circle', (e) => {
    if (pickingCoordinates.value) return; // the generic handler captures this click
    if (!e.features || e.features.length === 0) return;
    const props = e.features[0].properties;
    
    // If split mode is active, the click is a split vertex: let the generic
    // handler own it, never a beacon popup.
    if (isSplitting.value) return;
    
    // If drawing mode is active, add point to polygon
    if (isDrawing.value) {
      // Find the full point data (an adopted beacon can be a corner too)
      const point = mapPoints.value.find(p => p.id === props.id);
      if (point) {
        handlePointClick(point);
      }
      return; // Don't show popup in drawing mode
    }

    // An adopted beacon is not a field point of this survey: it is renamed, moved or removed in the Import CSV
    // step's adopted-beacons panel, not here.
    if (props.adopted === true || props.adopted === 'true') {
      const sr = String(props.srNumber ?? '').replace(/[<>&"]/g, '');
      new maplibregl.Popup({ closeButton: true, className: 'beacon-action-popup' })
        .setLngLat(e.lngLat)
        .setHTML(`
          <div style="padding:8px;min-width:160px">
            <div style="font-weight:700;font-size:13px;margin-bottom:4px;color:#1e293b">${String(props.id).replace(/[<>&"]/g, '')}</div>
            <div style="font-size:12px;color:#475569">Adopted beacon${sr ? ` (S.R. ${sr})` : ''}.<br>Edit it in the Import CSV step.</div>
          </div>
        `)
        .addTo(map!);
      return;
    }

    // Show a small popup with Rename + Edit Coords options
    const popup = new maplibregl.Popup({ closeButton: true, className: 'beacon-action-popup' })
      .setLngLat(e.lngLat)
      .setHTML(`
        <div style="padding:8px;min-width:140px">
          <div style="font-weight:700;font-size:13px;margin-bottom:6px;color:#1e293b">${props.id}</div>
          <button id="beacon-rename-btn" style="display:block;width:100%;text-align:left;padding:5px 8px;border-radius:6px;background:#eff6ff;color:#1d4ed8;font-size:12px;border:none;cursor:pointer;margin-bottom:4px">✏️ Rename</button>
          <button id="beacon-editcoords-btn" style="display:block;width:100%;text-align:left;padding:5px 8px;border-radius:6px;background:#f0fdf4;color:#15803d;font-size:12px;border:none;cursor:pointer;margin-bottom:4px">📐 Edit Coordinates</button>
          ${isOfficialControlStatus(props.status) ? '' : `<button id="beacon-adopt-btn" style="display:block;width:100%;text-align:left;padding:5px 8px;border-radius:6px;background:#fffbeb;color:#b45309;font-size:12px;border:none;cursor:pointer;margin-bottom:4px">🏛️ Adopt as Beacon</button>`}
          <button id="beacon-delete-btn" style="display:block;width:100%;text-align:left;padding:5px 8px;border-radius:6px;background:#fef2f2;color:#dc2626;font-size:12px;border:none;cursor:pointer">🗑️ Delete Point</button>
        </div>
      `)
      .addTo(map!);

    // Wire buttons — use setTimeout(0) so MapLibre finishes injecting the popup DOM
    setTimeout(() => {
      const renameBtn = document.getElementById('beacon-rename-btn');
      const editBtn = document.getElementById('beacon-editcoords-btn');

      if (renameBtn) {
        renameBtn.addEventListener('click', () => {
          popup.remove();
          openMapRenameModal(props.id, props.status, `${e.lngLat.lng.toFixed(6)}, ${e.lngLat.lat.toFixed(6)}`);
        });
      }
      if (editBtn) {
        editBtn.addEventListener('click', () => {
          popup.remove();
          const fullPt = coordinatePoints.value.find((p: any) => p.id === props.id);
          openEditBeaconModal({
            id: props.id,
            y: fullPt?.y ?? 0,
            x: fullPt?.x ?? 0,
            description: fullPt?.description ?? props.description ?? '',
            status: props.status,
            _dbId: dbPointIds.value.get(props.id)
          });
        });
      }

      const adoptBtn = document.getElementById('beacon-adopt-btn');
      if (adoptBtn) {
        adoptBtn.addEventListener('click', () => {
          popup.remove();
          const fullPt = coordinatePoints.value.find((p: any) => p.id === props.id);
          openEditBeaconModal({
            id: props.id,
            y: fullPt?.y ?? 0,
            x: fullPt?.x ?? 0,
            description: fullPt?.description ?? props.description ?? '',
            status: props.status,
            _dbId: dbPointIds.value.get(props.id)
          });
        });
      }

      const deleteBtn = document.getElementById('beacon-delete-btn');
      if (deleteBtn) {
        deleteBtn.addEventListener('click', async () => {
          popup.remove();
          // Route through the panel handler so the affected-parcels gate,
          // DB delete, workflow PATCH, parcel rebuild, and map refresh all
          // happen the same way as a delete from the Edit Point Names panel.
          // Single source of truth = one place to fix bugs.
          try {
            await deletePanelHandler(props.id as string);
          } catch (err: any) {
            if (err?.message === 'cancelled') return;
            notifyError(`Failed to delete beacon "${props.id}": ${err?.response?.data?.error || err?.message || 'Unknown error'}`)
          }
        });
      }
    }, 0);
  });

  console.log('[MapLibre] ✅ Survey points added successfully');
  
  // Verify layers were added
  setTimeout(() => {
    if (map) {
      const layers = map.getStyle().layers;
      console.log('[MapLibre] 🔍 Layer verification:');
      console.log('  - Trig beacon layer:', layers?.some((l: any) => l.id === 'trig-beacons-symbol') ? '✅ Found' : '❌ Not found');
      console.log('  - Survey peg layer:', layers?.some((l: any) => l.id === 'survey-pegs-circle') ? '✅ Found' : '❌ Not found');
      console.log('  - Trig labels:', layers?.some((l: any) => l.id === 'trig-beacons-labels') ? '✅ Found' : '❌ Not found');
      console.log('  - Peg labels:', layers?.some((l: any) => l.id === 'survey-pegs-labels') ? '✅ Found' : '❌ Not found');
      
      const trigSource = map.getSource('trig-beacons') as any;
      const pegSource = map.getSource('survey-pegs') as any;
      if (trigSource && trigSource._data) {
        console.log('  - Trig beacon features:', trigSource._data.features?.length || 0);
      }
      if (pegSource && pegSource._data) {
        console.log('  - Survey peg features:', pegSource._data.features?.length || 0);
      }
    }
  }, 100);
}

// Toggle labels
function toggleLabels() {
  showLabels.value = !showLabels.value;
  if (map) {
    // Toggle trig beacon labels
    map.setLayoutProperty(
      'trig-beacons-labels',
      'visibility',
      showLabels.value ? 'visible' : 'none'
    );
    // Toggle survey peg labels
    map.setLayoutProperty(
      'survey-pegs-labels',
      'visibility',
      showLabels.value ? 'visible' : 'none'
    );
  }
}

// Fit view to survey pegs (main work area)
function fitToPoints() {
  if (!map || coordinatePoints.value.length === 0) {
    console.warn('[MapLibre] Cannot fit to points: no map or no points');
    return;
  }

  // Fit to survey pegs only (exclude trig beacons for focused view)
  const pegsOnly = surveyPegs.value;
  const pointsToFit = pegsOnly.length > 0 ? pegsOnly : coordinatePoints.value;
  
  console.log(`[MapLibre] Fitting to ${pointsToFit.length} points (${pegsOnly.length > 0 ? 'survey pegs' : 'all points'})...`);
  
  const loZone = workflowState?.projectInfo?.centralMeridian || 31;
  const wgs84Points = capeLoArrayToWGS84(pointsToFit as CapeLoPoint[], loZone);
  const bounds = calculateWGS84Bounds(wgs84Points);

  console.log('[MapLibre] Target bounds:', {
    southwest: [bounds.minLng, bounds.minLat],
    northeast: [bounds.maxLng, bounds.maxLat],
    center: bounds.center
  });

  map.fitBounds(
    [[bounds.minLng, bounds.minLat], [bounds.maxLng, bounds.maxLat]],
    {
      padding: 80,      // More padding for better visibility
      minZoom: 14,      // Don't zoom out too far for survey areas
      maxZoom: 19,      // OSM tile server maximum zoom level
      duration: 1000
    }
  );
  
  console.log('[MapLibre] ✅ Fit bounds complete');
}

// Toggle satellite imagery
function toggleSatellite() {
  satelliteVisible.value = !satelliteVisible.value;
  if (map) {
    map.setLayoutProperty(
      'satellite-layer',
      'visibility',
      satelliteVisible.value ? 'visible' : 'none'
    );
    map.setLayoutProperty(
      'osm-layer',
      'visibility',
      satelliteVisible.value ? 'none' : 'visible'
    );
  }
}

// Zoom to a specific trig beacon point
function zoomToPoint(point: any) {
  if (!map) return;
  
  // Transform the point to WGS84
  const loZone = workflowState?.projectInfo?.centralMeridian || 31;
  const wgs84Point = capeLoToWGS84({
    id: point.id,
    x: point.x,
    y: point.y,
    status: point.status
  }, loZone);
  
  if (!wgs84Point) return;
  
  console.log(`[MapLibre] 🎯 Zooming to trig beacon: ${point.id}`);
  
  // Fly to the point with animation
  map.flyTo({
    center: [wgs84Point.lng, wgs84Point.lat],
    zoom: 17,
    duration: 1500,
    essential: true
  });
  
  // Show popup after animation
  setTimeout(() => {
    new maplibregl.Popup({ closeOnClick: true })
      .setLngLat([wgs84Point.lng, wgs84Point.lat])
      .setHTML(`
        <div class="p-2">
          <h3 class="font-semibold text-red-800">🔺 ${point.id}</h3>
          <p class="text-sm text-gray-600">Trig Beacon</p>
          <p class="text-xs text-gray-500">${point.description || 'N/A'}</p>
          <p class="text-xs text-gray-500 mt-1">
            ${wgs84Point.lng.toFixed(6)}, ${wgs84Point.lat.toFixed(6)}
          </p>
        </div>
      `)
      .addTo(map!);
  }, 1600);
}

// ============================================================================
// DRAWING FUNCTIONS - SI 727/1979 Interactive Polygon Builder
// ============================================================================

/**
 * Start drawing mode
 */
function startDrawing() {
  // Digitizing lock: refuse to enter drawing mode when the user has stopped.
  if (digitizingLocked.value) {
    console.log('[MapLibre] ⏸️ Digitizing is locked — toggle "Start Digitizing" to resume');
    return;
  }
  // A click belongs to one mode at a time: hand the parked dialog back first.
  if (pickingCoordinates.value) cancelCoordinatePick();
  // A fresh sketch replaces any vertex edit in progress rather than wiping its
  // points and leaving the edit flags set (a state where clicks go nowhere).
  if (isEditingVertices.value) cancelVertexEdit();
  // Parcel drawing and split mode never overlap: a click can do only one.
  if (isSplitting.value) cancelSplit();
  // Check if we have coordinate points to digitize
  if (coordinatePoints.value.length === 0) {
    notifyError('Cannot start digitizing: no survey points were found.', {
      title: 'No coordinate points available',
      details: [
        'Complete Calculations Part 1 (coordinate adjustments) first.',
        'The workflow state must contain adjusted coordinates.',
        'Open this step through the normal workflow.',
        'If you just refreshed the page, the workflow data may have been lost.',
      ],
    });
    console.error('[MapLibre] ❌ Cannot start drawing - no coordinate points available');
    console.log('[MapLibre] Workflow state:', workflowState);
    console.log('[MapLibre] Adjusted coordinates:', workflowState?.adjustedCoordinates?.length || 0);
    return;
  }
  
  // Drawing owns the map: no parcel stays selected and no drag survives into it.
  exitVertexDragMode();

  isDrawing.value = true;
  selectedPoints.value = [];
  overlapMessage.value = null;
  if (overlapSource) {
    overlapSource.setData({ type: 'FeatureCollection', features: [] });
  }
  if (map) map.getCanvas().style.cursor = 'crosshair';
  console.log('[MapLibre] 🎨 Drawing mode started');
  console.log('[MapLibre] Available points for digitizing:', coordinatePoints.value.length);
}

/**
 * Cancel drawing mode
 */
function cancelDrawing() {
  // Leaving drawing must also leave vertex editing. The two share `isDrawing`,
  // so a half-exited edit (isEditingVertices true, isDrawing false) ignores every
  // beacon click while keeping the 🔺 buttons disabled — the editor looks dead.
  // cancelVertexEdit clears the edit state and the preview, and is idempotent here.
  if (isEditingVertices.value) cancelVertexEdit();
  isDrawing.value = false;
  selectedPoints.value = [];
  if (map) map.getCanvas().style.cursor = '';
  updateTempPolygon([]);
  console.log('[MapLibre] ❌ Drawing cancelled');
}

// ── Split-the-figure interactions ──────────────────────────────────────────────
const splitLoZone = () => (workflowState?.projectInfo?.centralMeridian || 31) as LoZone;

function clearCutPaint() {
  if (cutVerticesSource) cutVerticesSource.setData({ type: 'FeatureCollection', features: [] });
  if (cutLineSource) cutLineSource.setData({ type: 'FeatureCollection', features: [] });
  if (cutRubberSource) cutRubberSource.setData({ type: 'FeatureCollection', features: [] });
  if (cutSnapPreviewSource) cutSnapPreviewSource.setData({ type: 'FeatureCollection', features: [] });
}

function renderCutDraft() {
  if (!map || !cutVerticesSource || !cutLineSource) return;
  const vertices = cutDraft.value.vertices;
  const wgs84 = capeLoArrayToWGS84(
    vertices.map((v, i) => ({ id: String(i), y: v.y, x: v.x })),
    splitLoZone()
  );
  const n = wgs84.length;
  // Name every vertex as it is placed. A vertex on a surveyed point (a beacon, a stand corner) carries that
  // point's own name; any other is a point the cut creates, shown with the automatic name it will take (C1,
  // C2, ...) until the surveyor names it. The label used to read a `name` these features never had.
  const known = (v: { y: number; x: number }) =>
    splitSnapCandidates.value.find(c => Math.hypot(c.y - v.y, c.x - v.x) < 0.01);
  const named = vertices.map(v => known(v)?.id ?? null);
  const taken = [
    ...splitSnapCandidates.value.map(c => c.id),
    ...splitFigureRing.value.map((p: any) => String(p.id ?? p.name ?? '')),
  ];
  const auto = nameCutPoints(vertices.filter((_, i) => named[i] == null), taken);
  let nextAuto = 0;
  cutVerticesSource.setData({
    type: 'FeatureCollection',
    features: wgs84.map((w, i) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [w.lng, w.lat] },
      properties: {
        index: i,
        name: named[i] ?? auto[nextAuto++]?.name ?? '',
        snapped:
          i === 0 ? (cutDraft.value.startsAt?.snapped ?? false)
            : i === n - 1 ? (cutDraft.value.endsAt?.snapped ?? false)
            : false,
      },
    })),
  });
  cutLineSource.setData({
    type: 'FeatureCollection',
    features: n >= 2 ? [{
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: wgs84.map(w => [w.lng, w.lat]) },
      properties: {},
    }] : [],
  });
}

/**
 * Rubber-band the cut from its last vertex to the cursor. Drawn straight in WGS84,
 * exactly like previewDragToCursor: turning the cursor into Cape Lo would be the
 * coordinate-deriving path. The committed vertices carry the only Lo values.
 */
function paintCutRubber(cursor: { lng: number; lat: number }) {
  if (!map || !cutRubberSource) return;
  const vertices = cutDraft.value.vertices;
  if (vertices.length === 0) {
    cutRubberSource.setData({ type: 'FeatureCollection', features: [] });
    return;
  }
  const last = vertices[vertices.length - 1];
  const [w] = capeLoArrayToWGS84([{ id: 'last', y: last.y, x: last.x }], splitLoZone());
  cutRubberSource.setData({
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: [[w.lng, w.lat], [cursor.lng, cursor.lat]] },
      properties: {},
    }],
  });
}

/** The outside figure parcel this view saves the cut to, if any. */
function getOutsideFigureParcelForSplit() {
  for (const p of savedParcels.value.values()) {
    const name = p.designation || p.stand;
    if (name && name.toLowerCase().includes('outside figure')) return p;
  }
  return null;
}

/**
 * Persist the cut the way a parcel edit is persisted: it belongs to the Outside
 * Figure parcel, so it rides that parcel's metadata and updateLandParcel (the
 * same API the view already uses everywhere else). writeCuts stores only the
 * vertices -- parts, sheet numbers and labels stay derived, never stored.
 */
async function saveStoredCut(cut: StoredCut | null) {
  const parcel = getOutsideFigureParcelForSplit();
  if (!parcel?.id) {
    console.warn('[MapLibre] ✂️ No Outside Figure parcel to persist the cut to');
    return;
  }
  const cutsToStore = storedCutsArray.value.length > 0 ? storedCutsArray.value : (cut ? [cut] : [])
  const metadata = writeCuts((parcel.metadata as object) ?? {}, cutsToStore);
  try {
    const db = await updateLandParcel(parcel.id, { metadata });
    savedParcels.value.set(parcel.designation || parcel.stand, {
      ...parcel,
      metadata: (db && db.metadata) || metadata,
    });
    console.log(`[MapLibre] ✂️ Cut persisted to Outside Figure parcel ${parcel.id}`);
  } catch (e) {
    console.warn('[MapLibre] ⚠️ Failed to persist cut to Outside Figure parcel:', e);
  }
}

/** Paint the STORED cut: its line in the shared cut-line layer, its sheet numbers on it. */
function paintStoredCut() {
  const cutLineSourceStored = (map && (map.getSource('cut-stored-lines') as any)) as maplibregl.GeoJSONSource | null
  if (cutLineSourceStored) {
    const features = (storedCutsArray.value || []).filter(c => c.vertices.length >= 2).map(c => ({
      type: 'Feature' as const,
      geometry: { type: 'LineString' as const, coordinates: capeLoArrayToWGS84(
        c.vertices.map((v, i) => ({ id: String(i), y: v.y, x: v.x })),
        splitLoZone()
      ).map(w => [w.lng, w.lat]) },
      properties: {},
    }))
    cutLineSourceStored.setData({ type: 'FeatureCollection', features })
  }
  if (cutLineSource) {
    const draft = storedCut.value
    cutLineSource.setData(
      draft && draft.vertices.length >= 2
        ? {
            type: 'FeatureCollection',
            features: [{
              type: 'Feature',
              geometry: { type: 'LineString', coordinates: capeLoArrayToWGS84(
                draft.vertices.map((v, i) => ({ id: String(i), y: v.y, x: v.x })),
                splitLoZone()
              ).map(w => [w.lng, w.lat]) },
              properties: {},
            }],
          }
        : { type: 'FeatureCollection', features: [] }
    );
  }
  paintStoredCutPoints();
  paintStoredSheetLabels();
}

/**
 * The points the stored cut creates, each with its name, as dots and labels on the map. The draft's own dots
 * stay in the source after a cut is finished, and showed a cut that had since been edited or deleted: this
 * replaces them with what the stored cut now derives.
 */
function paintStoredCutPoints() {
  if (!cutVerticesSource || isSplitting.value) return;
  const rows = cutPointRows.value;
  const wgs84 = rows.length
    ? capeLoArrayToWGS84(rows.map((p, k) => ({ id: String(k), y: p.y, x: p.x })), splitLoZone())
    : [];
  cutVerticesSource.setData({
    type: 'FeatureCollection',
    features: wgs84.map((w, k) => ({
      type: 'Feature' as const,
      geometry: { type: 'Point' as const, coordinates: [w.lng, w.lat] },
      properties: { name: rows[k].name, snapped: rows[k].existing === true },
    })),
  });
}

/** Paint the cut's parts: each part as its own coloured region, with its sheet
 *  name and area at the part's centroid, from buildSheetPayloads -- displayed,
 *  never re-derived. Empty whenever there is no stored cut, so a deleted cut
 *  clears both the regions and the labels. */
function paintStoredSheetLabels() {
  const built = storedSheets.value;
  const painted = built && built.ok && built.sheets.length > 1 ? built : null;

  if (splitPartsSource) {
    splitPartsSource.setData({
      type: 'FeatureCollection',
      features: painted
        ? painted.sheets.flatMap((sheet) => {
            if (sheet.ring.length < 3) return [];
            const coords = capeLoArrayToWGS84(
              sheet.ring.map((p, i) => ({ id: String(i), y: p.y, x: p.x })),
              splitLoZone()
            ).map((w) => [w.lng, w.lat] as [number, number]);
            // GeoJSON rings are closed; the parts arrive open from splitFigure.
            coords.push(coords[0]);
            return [{
              type: 'Feature' as const,
              geometry: { type: 'Polygon' as const, coordinates: [coords] },
              properties: {
                color: PART_COLORS[(sheet.sheetNumber - 1) % PART_COLORS.length],
              },
            }];
          })
        : [],
    });
  }

  if (!splitSheetLabelsSource) return;
  if (!painted) {
    splitSheetLabelsSource.setData({ type: 'FeatureCollection', features: [] });
    return;
  }
  const features = painted.sheets.map((sheet) => {
    const pts = sheet.ring.length ? sheet.ring : [{ y: 0, x: 0 }];
    const centroid = {
      y: pts.reduce((s, p) => s + p.y, 0) / pts.length,
      x: pts.reduce((s, p) => s + p.x, 0) / pts.length,
    };
    const [w] = capeLoArrayToWGS84([{ id: 'centroid', y: centroid.y, x: centroid.x }], splitLoZone());
    const area = Math.abs(shoelaceAreaYX(sheet.ring));
    const areaText = area >= 10000
      ? `${(area / 10000).toFixed(4)} ha`
      : `${area.toFixed(2)} m²`;
    return {
      type: 'Feature' as const,
      geometry: { type: 'Point' as const, coordinates: [w.lng, w.lat] },
      properties: { label: `${sheet.figureLabel}\n${sheet.sheetNumber}/${sheet.totalSheets} • ${areaText}` },
    };
  });
  splitSheetLabelsSource.setData({ type: 'FeatureCollection', features });
}

function clearStoredCutPaint() {
  if (splitSheetLabelsSource) splitSheetLabelsSource.setData({ type: 'FeatureCollection', features: [] });
  if (splitPartsSource) splitPartsSource.setData({ type: 'FeatureCollection', features: [] });
  const storedLines = (map && (map.getSource('cut-stored-lines') as any)) as maplibregl.GeoJSONSource | null
  if (storedLines) storedLines.setData({ type: 'FeatureCollection', features: [] });
}

// ── The cut's points as calculated points ─────────────────────────────────────
// A point a cut creates (where it meets the figure, a bend in it) has a position and nothing in the ground:
// a calculated, not-beaconed point. It is kept with the project's calculated points (coordinate_points and
// the workflow's adjusted coordinates, status C), so the Coordinate List, the Calculations and the beacon
// descriptions state it the way they state any other. The ones this adds are recognised by their
// description, so a changed or deleted cut takes exactly its own points away again.
const CUT_POINT_DESCRIPTION = 'Not Beaconed - figure cut';
const isCutPointEntry = (p: any) => String(p?.description ?? '').startsWith(CUT_POINT_DESCRIPTION);

async function syncCutPointsToCalculations() {
  const projectId = workflowState?.projectInfo?.projectId;
  if (!projectId) return;
  const desired = storedCutsArray.value.length === 0
    ? []
    : cutPointRows.value.filter(p => p.existing !== true);
  const current: any[] = Array.isArray(workflowState.adjustedCoordinates) ? workflowState.adjustedCoordinates : [];
  const managed = current.filter(isCutPointEntry);
  const nameOf = (p: any) => String(p.pointId ?? p.id ?? p.name ?? '');
  const same = (a: any, b: any) => normalizeBeaconName(nameOf(a)) === normalizeBeaconName(String(b.name))
    && Math.abs(Number(a.y) - b.y) < 0.005 && Math.abs(Number(a.x) - b.x) < 0.005;

  const toRemove = managed.filter(m => !desired.some(d => same(m, d)));
  const toAdd = desired.filter(d => !managed.some(m => same(m, d)));
  if (toRemove.length === 0 && toAdd.length === 0) return;

  // Names that belong to something else are not ours to overwrite.
  const taken = new Set(current.filter(p => !isCutPointEntry(p)).map(p => normalizeBeaconName(nameOf(p))));
  const addable = toAdd.filter(d => {
    if (taken.has(normalizeBeaconName(d.name))) {
      console.warn(`[CutPoints] "${d.name}" is already a point of the project; not added as a calculated point`);
      return false;
    }
    return true;
  });

  for (const m of toRemove) {
    try { await deleteCoordinatePointByName(projectId, nameOf(m)); }
    catch (err: any) { console.warn(`[CutPoints] "${nameOf(m)}" not deleted from coordinate_points:`, err?.response?.status ?? err?.message); }
  }
  for (const d of addable) {
    try {
      await createCoordinatePoint({ project_id: projectId, name: d.name, y: d.y, x: d.x, status: 'C', description: CUT_POINT_DESCRIPTION });
    } catch (err: any) { console.warn(`[CutPoints] "${d.name}" not saved to coordinate_points:`, err?.response?.data?.error ?? err?.message); }
  }

  workflowState.adjustedCoordinates = [
    ...current.filter(p => !toRemove.includes(p)),
    ...addable.map(d => ({ id: d.name, pointId: d.name, name: d.name, y: d.y, x: d.x, status: 'C', description: CUT_POINT_DESCRIPTION })),
  ];
  try {
    await api.patch(`/survey-projects/${projectId}/workflow`, {
      step: 'calculations-part1',
      action: 'update',
      metadata: {
        adjusted_coordinates: workflowState.adjustedCoordinates,
        cut_points_synced: new Date().toISOString(),
        timestamp: new Date().toISOString(),
      },
    });
  } catch (e) {
    console.warn('[CutPoints] Could not persist the calculated cut points to the workflow state:', e);
  }
  handleRenameComplete([]);
  console.log(`[CutPoints] Calculated points: +${addable.length} -${toRemove.length}`);
}

// ── Naming the points a cut creates ───────────────────────────────────────────
// A cut's points (where it meets the outside figure, and any bend in it) are named C1, C2, ... unless the
// surveyor names them. The names are stored with the cut, by coordinate, and the sheets are re-derived
// from them, so a name appears on every sheet the point is on.
const showCutNames = ref(false);
const cutNameDrafts = ref<Array<{ y: number; x: number; name: string; existing: boolean; auto: string }>>([]);

/** The points the stored cut(s) create, with the names they carry now. */
const cutPointRows = computed(() => {
  const built = storedSheets.value;
  if (!built || !built.ok) return [];
  return built.sheets[0]?.newPoints ?? [];
});

const cutNameProblem = computed(() => {
  const seen = new Set<string>();
  const taken = new Set(splitFigureRing.value.map((p: any) => String(p.id ?? p.name ?? '').trim().toUpperCase()).filter(Boolean));
  for (const d of cutNameDrafts.value) {
    if (d.existing) continue;
    const n = d.name.trim().toUpperCase();
    if (!n) return 'Every point needs a name.';
    if (n.length > 12) return 'Names are at most 12 characters.';
    if (seen.has(n)) return `"${d.name.trim()}" is used twice.`;
    if (taken.has(n)) return `"${d.name.trim()}" is already a beacon of the figure.`;
    seen.add(n);
  }
  return '';
});

/** Give a point back its automatic name. */
function resetCutName(i: number) {
  const d = cutNameDrafts.value[i];
  if (d && !d.existing) d.name = d.auto || d.name;
}

/**
 * Delete a cut point. A bend in the cut is removed from the line. A point where the cut meets the figure
 * retracts the cut one vertex: the cut then runs on to the figure from the vertex before it, which makes a
 * NEW point on the boundary (named automatically, and offered for naming). Either way the cut must still
 * divide the figure cleanly. A cut of only two vertices has nothing to retract to, so deleting an end of
 * it deletes the cut.
 */
async function deleteCutPoint(i: number) {
  const d = cutNameDrafts.value[i];
  if (!d) return;
  const near = (v: { y: number; x: number }) => Math.abs(v.y - d.y) < 0.005 && Math.abs(v.x - d.x) < 0.005;
  const ring = splitFigureRing.value;
  // Where a cut's end really lands on the figure: the stored end vertex is resolved onto the boundary when
  // the sheets are derived, so the point shown here need not equal the stored vertex.
  const landing = (c: StoredCut, atStart: boolean) => {
    const n = c.vertices.length;
    const p = atStart ? c.vertices[0] : c.vertices[n - 1];
    const toward = atStart ? c.vertices[1] : c.vertices[n - 2];
    return resolveEndpointToward(ring, p, toward).point;
  };
  let idx = -1;
  let at = -1;
  storedCutsArray.value.forEach((c, k) => {
    if (idx >= 0) return;
    const exact = c.vertices.findIndex(near);
    if (exact >= 0) { idx = k; at = exact; return; }
    if (near(landing(c, true))) { idx = k; at = 0; return; }
    if (near(landing(c, false))) { idx = k; at = c.vertices.length - 1; }
  });
  if (idx < 0) {
    notifyWarning(`Could not find ${d.name} in the stored cut.`);
    return;
  }
  const cut = storedCutsArray.value[idx];
  const isEnd = at === 0 || at === cut.vertices.length - 1;
  let next: StoredCut[];
  if (isEnd && cut.vertices.length <= 2) {
    const ok = await confirmDialog({
      title: 'Delete this cut?',
      message: `${d.name} is where the cut meets the figure and the cut has no other point to retract to, so deleting it removes the whole cut.`,
      confirmLabel: 'Delete cut',
      tone: 'danger',
    });
    if (!ok) return;
    next = storedCutsArray.value.filter((_, k) => k !== idx);
  } else {
    const vertices = cut.vertices.filter((_, k) => k !== at);
    const outcome = splitFigureMultiple({
      ring,
      polylines: storedCutsArray.value.map((c, k) => (k === idx ? vertices : c.vertices)),
      stands: splitStands.value,
    });
    if (!outcome.ok) {
      notifyWarning(`Removing ${d.name} would leave a cut that does not divide the figure cleanly (${outcome.error}).`);
      return;
    }
    next = storedCutsArray.value.map((c, k) => (k === idx
      ? { vertices, pointNames: (c.pointNames ?? []).filter(n => !near(n)) }
      : c));
  }
  storedCutsArray.value = next;
  storedCut.value = next[next.length - 1] ?? null;
  await saveStoredCut(storedCut.value);
  paintStoredCut();
  await syncCutPointsToCalculations();
  if (next.length === 0) { showCutNames.value = false; return; }
  openCutNames();
}

function openCutNames() {
  if (cutPointRows.value.length === 0) return;
  const saved = storedCutsArray.value.flatMap(c => c.pointNames ?? []);
  cutNameDrafts.value = cutPointRows.value.map(p => ({
    y: p.y, x: p.x, name: p.name, existing: p.existing === true,
    // the automatic C-number it holds now, if the surveyor has named none
    auto: saved.some(n => Math.abs(n.y - p.y) < 0.005 && Math.abs(n.x - p.x) < 0.005) ? '' : p.name,
  }));
  showCutNames.value = true;
}

async function saveCutNames() {
  if (cutNameProblem.value) return;
  const near = (a: { y: number; x: number }, b: { y: number; x: number }) => Math.abs(a.y - b.y) < 0.005 && Math.abs(a.x - b.x) < 0.005;
  // A point that took an existing point's name carries none of its own; one left as its automatic
  // C-number stays automatic (so it is not frozen at today's number).
  const names = cutNameDrafts.value
    .filter(d => !d.existing && d.name.trim() !== '' && d.name.trim() !== d.auto)
    .map(d => ({ y: d.y, x: d.x, name: d.name.trim() }));
  // Each name rides with the cut that has that point as a vertex (the last cut when none does).
  storedCutsArray.value = storedCutsArray.value.map((c, i, all) => ({
    vertices: c.vertices,
    pointNames: names.filter(n => c.vertices.some(v => near(v, n)) || (i === all.length - 1 && !all.some(o => o.vertices.some(v => near(v, n))))),
  }));
  storedCut.value = storedCutsArray.value[storedCutsArray.value.length - 1] ?? null;
  showCutNames.value = false;
  await saveStoredCut(storedCut.value);
  paintStoredCut();
  await syncCutPointsToCalculations();
}

/** Remove the stored cut: clears the Overlay so the plan renders one sheet again. */
async function deleteStoredCut() {
  if (!storedCut.value) return;
  storedCut.value = null;
  storedCutsArray.value = [];
  await saveStoredCut(null);
  paintStoredCut();
  await syncCutPointsToCalculations();
  console.log('[MapLibre] ✂️ Stored cut deleted');
}

function startSplitting() {
  if (pickingCoordinates.value) cancelCoordinatePick();
  if (isDrawing.value) cancelDrawing();
  exitVertexDragMode();
  if (splitFigureRing.value.length < 3) {
    notifyWarning('No Outside Figure parcel to split. Designate a parcel as "Outside Figure" first.')
    return;
  }
  isSplitting.value = true;
  cutDraft.value = newDraft();
  cutCursorLngLat.value = null;
  cutSnapCandidate.value = null;
  clearCutPaint();
  if (map) map.getCanvas().style.cursor = 'crosshair';
  console.log('[MapLibre] ✂️ Split-figure mode started');
}

/** Cape Lo of a snap target back to WGS84, for painting it on the map. */
function cutTargetWgs84(target: SnapCandidate): { lng: number; lat: number } | null {
  const [w] = capeLoArrayToWGS84([{ id: target.id || 'target', y: target.y, x: target.x }], splitLoZone());
  return w ?? null;
}

/** The point under the cursor a cut vertex would snap to, or null past the radius. */
function snappedCutTarget(pt: { x: number; y: number }): SnapCandidate | null {
  if (!map) return null;
  const targets = splitSnapCandidates.value;
  if (targets.length === 0) return null;
  return nearestCandidate(targets, pt, (c) => {
    const w = cutTargetWgs84(c);
    return w ? map!.project([w.lng, w.lat]) : null;
  }, SNAP_RADIUS_PX);
}

/** Paint (or clear) the ring around the point the cursor is about to snap to. */
function paintCutSnapPreview(target: SnapCandidate | null) {
  if (!cutSnapPreviewSource) return;
  if (!target) {
    cutSnapPreviewSource.setData({ type: 'FeatureCollection', features: [] });
    return;
  }
  const w = cutTargetWgs84(target);
  cutSnapPreviewSource.setData({
    type: 'FeatureCollection',
    features: w ? [{
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [w.lng, w.lat] },
      properties: { id: target.id },
    }] : [],
  });
}

/**
 * A click lands here. When the cursor is over a known point (within
 * SNAP_RADIUS_PX) that vertex commits that point's OWN stored Lo values instead
 * of the raw WGS84 click -- including points along the Outside Figure's ring --
 * so the cut reuses surveyed points exactly and no slivers appear beside them.
 */
function addCutVertex(lngLat: { lng: number; lat: number }, point?: { x: number; y: number }) {
  if (splitFigureRing.value.length < 3) return;
  const target = point ? snappedCutTarget(point) : null;
  cutSnapCandidate.value = target;
  paintCutSnapPreview(target);
  let lo: { y: number; x: number };
  if (target) {
    lo = { y: target.y, x: target.x };
    console.log(`[MapLibre] ✂️ Cut vertex snapped to point ${target.id} at Y ${target.y}, X ${target.x}`);
  } else {
    const cape = wgs84ToCape(lngLat.lng, lngLat.lat, splitLoZone(), 'M');
    lo = { y: cape.y, x: cape.x };
  }
  cutDraft.value = addVertex(cutDraft.value, splitFigureRing.value, splitStands.value, lo);
  cutCursorLngLat.value = { lng: lngLat.lng, lat: lngLat.lat };
  renderCutDraft();
  if (target) {
    const w = cutTargetWgs84(target);
    if (w) paintCutRubber(w);
  } else {
    paintCutRubber(lngLat);
  }
}

function undoCut() {
  cutDraft.value = undoVertex(cutDraft.value, splitFigureRing.value, splitStands.value);
  renderCutDraft();
  if (cutCursorLngLat.value) paintCutRubber(cutCursorLngLat.value);
}

/**
 * Leave the mode and persist the valid cut. Only an `ok` verdict gets this far
 * (the Finish control is disabled otherwise), so this is the single write path.
 */
async function finishSplit() {
  if (cutDraft.value.verdict !== 'ok') return;
  isSplitting.value = false;
  cutCursorLngLat.value = null;
  cutSnapCandidate.value = null;
  if (map) map.getCanvas().style.cursor = '';
  const newCut: StoredCut = { vertices: cutDraft.value.vertices };
  storedCutsArray.value = [...storedCutsArray.value, newCut];
  storedCut.value = newCut;
  await saveStoredCut(newCut);
  paintStoredCut();
  await syncCutPointsToCalculations();
  console.log('[MapLibre] ✂️ Split-figure finished and persisted');
  // Offer the names straight away: the points are what the sheets are tied together by.
  openCutNames();
}

/** Escape / Cancel: clear the draft AND leave the mode, so parcel digitising returns. */
function cancelSplit() {
  isSplitting.value = false;
  cutDraft.value = newDraft();
  cutCursorLngLat.value = null;
  cutSnapCandidate.value = null;
  clearCutPaint();
  paintStoredCut();
  if (map) map.getCanvas().style.cursor = '';
  console.log('[MapLibre] ❌ Split-figure cancelled');
}

/** Sheet count from splitFigure's parts — the verdict's own source, not a re-estimate. */
const cutPartsCount = computed<number | null>(() => {
  if (cutDraft.value.verdict !== 'ok' || cutDraft.value.vertices.length < 2) return null;
  const polylines = [...storedCutsArray.value.map(c => c.vertices), cutDraft.value.vertices];
  const outcome = splitFigureMultiple({
    ring: splitFigureRing.value,
    polylines,
    stands: splitStands.value,
  });
  return outcome.ok ? outcome.parts.length : null;
});

const verdictText = computed(() => {
  const d = cutDraft.value;
  switch (d.verdict) {
    case 'incomplete': return 'Click a second point to close the cut.';
    case 'ok': return `This cut divides the figure into ${cutPartsCount.value ?? 2} sheet${cutPartsCount.value === 1 ? '' : 's'}.`;
    case 'straddles-stands': return `Would slice stand ${d.offenders.join(', ')}.`;
    case 'interior-outside': return 'The cut leaves the figure.';
    case 'self-intersecting': return 'The cut crosses itself.';
    case 'degenerate': return 'Both ends land in the same place.';
    default: return '';
  }
});

function dismissOverlapWarning() {
  overlapMessage.value = null;
  if (overlapSource) {
    overlapSource.setData({ type: 'FeatureCollection', features: [] });
  }
}

/**
 * Check if adding a new point would create a self-intersecting polygon
 * Uses useParcelGeometry composable for consistent validation
 */
function wouldCreateIntersection(newPoint: any): boolean {
  if (selectedPoints.value.length < 2) return false;
  
  // Create temporary coordinates array including the new point
  const tempCoords = [
    ...selectedPoints.value.map(p => ({ y: p.y, x: p.x })),
    { y: newPoint.y, x: newPoint.x }
  ];
  
  // Close the polygon for validation
  tempCoords.push(tempCoords[0]);
  
  // Use composable's checkSelfIntersections function
  // Note: We need to check if the composable has this as an exported function
  // For now, use the generatePolygon which includes self-intersection check
  const { generatePolygon } = useParcelGeometry();
  
  const pointIds = [
    ...selectedPoints.value.map(p => p.id),
    newPoint.id
  ];
  
  const allPoints = mapPoints.value.map(p => ({
    pointId: p.id,
    y: p.y,
    x: p.x,
    status: 'PEG',
    description: '',
    surveyDate: '',
    fieldBookPage: '',
    calculationsPage: 0,
    adjustment: {
      isDuplicate: false,
      observationCount: 1,
      method: 'gps' as const
    }
  }));
  
  const result = generatePolygon(pointIds, allPoints);
  
  // If validation failed due to self-intersections, return true
  return result ? result.validation.selfIntersections > 0 : false;
}

/**
 * Handle survey peg click during drawing
 */
function handlePointClick(point: any) {
  if (!isDrawing.value) return;
  
  // Check if starting point clicked again (auto-complete)
  // Skipped while editing vertices: the first vertex is a normal point there, and
  // completing would prompt for a NEW designation and build a second parcel from
  // the geometry being edited.
  if (!isEditingVertices.value && selectedPoints.value.length >= 3 && point.id === selectedPoints.value[0].id) {
    console.log('[MapLibre] 🎯 Starting point clicked again - auto-completing polygon');
    completePolygon();
    return;
  }
  
  // REFINEMENT 1: Prevent repeated vertices
  const isDuplicate = selectedPoints.value.some(p => p.id === point.id);
  if (isDuplicate) {
    console.warn('[MapLibre] ⚠️ Point already selected:', point.id);
    notifyWarning(`Point ${point.id} is already selected!\n\nCadastral survey regulation: Each vertex must be unique.`)
    return;
  }
  
  // REFINEMENT 2: Prevent self-intersecting polygons
  // Skip when in insert mode — wouldCreateIntersection tests an append, giving a
  // false positive for mid-sequence insertions between two adjacent vertices.
  const isInsertingMidSequence = isEditingVertices.value && insertAfterIndex.value !== null;
  if (!isInsertingMidSequence && wouldCreateIntersection(point)) {
    console.warn('[MapLibre] ⚠️ Would create crossing polygon');
    notifyError(`Cannot add point ${point.id} - it would create a self-intersecting polygon!\n\nCadastral survey regulation: Parcel boundaries must not cross themselves.`)
    return;
  }
  
  // Insert or append
  if (isEditingVertices.value && insertAfterIndex.value !== null) {
    const insertAt = insertAfterIndex.value + 1;
    selectedPoints.value.splice(insertAt, 0, point);
    console.log(`[MapLibre] ➕ Point ${point.id} inserted at position ${insertAt} (after vertex ${insertAfterIndex.value + 1})`);
    insertAfterIndex.value = null; // clear insert mode after one insertion
  } else {
    selectedPoints.value.push(point);
    console.log(`[MapLibre] 📍 Point selected: ${point.id} (${selectedPoints.value.length} total)`);
  }

  // Update temporary polygon preview
  updateTempPolygon(selectedPoints.value);
}

/**
 * Undo last selected point
 */
function undoLastPoint() {
  if (selectedPoints.value.length === 0) return;
  
  const removed = selectedPoints.value.pop();
  console.log(`[MapLibre] ↩️ Removed point: ${removed?.id}`);
  
  // Update temporary polygon preview
  updateTempPolygon(selectedPoints.value);
}

/**
 * Of the designations given, return the one carrying the numerically largest
 * trailing run of digits (e.g. "STAND 390" over "LOT 12"; "Outside Figure" is
 * skipped). Used to seed the auto-increment box on a fresh session where the
 * surveyor has not typed a designation yet — the plan itself determines the
 * next number, so right-click completion works from the very first parcel.
 */
function maxNumberedDesignation(existing: string[]): string {
  let best = '';
  let bestN = -1;
  for (const d of existing) {
    const m = String(d).match(/(\d+)(\D*)$/);
    if (!m) continue;
    const n = Number(m[1]);
    if (Number.isFinite(n) && n > bestN) {
      bestN = n;
      best = d;
    }
  }
  return best;
}

/**
 * Suggested designation for the next parcel: the one last entered THIS session
 * bumped past any number already on the plan, or — when nothing has been typed
 * yet — the highest-numbered stand already on the plan bumped by one. Empty
 * only when the plan itself has no numbered parcels (a truly empty project,
 * where the first designation must be typed by hand).
 */
function suggestNextDesignation(): string {
  const _existing = parcels.value.map((p: any) => p.designation ?? '').filter(Boolean);
  // Fresh session (nothing typed yet): fall back to the highest-numbered stand
  // already on the plan so the auto-increment box opens with a real value.
  const _seed = lastEnteredDesignation.value || maxNumberedDesignation(_existing);
  const _suggestion = _seed ? nextDesignation(_seed, _existing) : '';
  console.log('[MapLibre] 🔢 Next-designation suggestion', {
    seed: _seed || '(none — type the first designation)',
    lastEntered: lastEnteredDesignation.value || '(none yet this session)',
    suggestion: _suggestion || '(empty — a first designation must be typed)',
    existingCount: _existing.length,
  });
  return _suggestion;
}

/**
 * Complete polygon and compute area — prompts for the designation first.
 * The start-vertex click and the ribbon's Complete button both land here.
 */
async function completePolygon() {
  if (selectedPoints.value.length < 3) {
    notifyWarning('Minimum 3 points required to create a polygon.')
    return;
  }

  // Auto-increment mode: the designation already sits in the box — complete
  // straight from it without a dialog. The prompt remains the fallback when
  // the box is blank or auto-increment is off.
  if (autoIncrementMode.value && parcelDesignationInput.value.trim()) {
    await finalizePolygon(parcelDesignationInput.value.trim());
    return;
  }

  const designation = prompt(
    'Enter parcel designation (e.g., LOT 1, STAND 2283):',
    suggestNextDesignation()
  );
  if (!designation || designation.trim() === '') {
    console.log('[MapLibre] Polygon completion cancelled - no designation provided');
    return;
  }
  await finalizePolygon(designation);
}

/**
 * Right-click close: the designation is taken as-is from the auto-increment
 * box so the surveyor never leaves the map or touches a dialog. Only reachable
 * when auto-increment mode is on AND the box has a value (the contextmenu
 * handler gates it) — a blank box must not complete, not even via the prompt,
 * so a stray right-click can never silently name a parcel.
 */
async function closePolygonWithSuggestion() {
  const suggestion = parcelDesignationInput.value.trim();
  if (!suggestion) return;
  console.log(`[MapLibre] 🖱️ Right-click close, designation ${suggestion}`);
  await finalizePolygon(suggestion);
}

/**
 * Validate the designation and geometry, then build the parcel: the half of
 * completion after the prompt (duplicate/overlap guards, create, chain the
 * next sketch, compute the area). Shared by both close paths.
 */
async function finalizePolygon(designation: string) {
  // === Check for duplicate designation (case/whitespace-insensitive) ===
  const _submitted = designation.trim();
  const duplicateParcel = parcels.value.find(p =>
    (p.designation ?? '').trim().toLowerCase() === _submitted.toLowerCase()
  );
  if (duplicateParcel) {
    overlapMessage.value =
      `Duplicate designation: "${_submitted}" already exists in this project. ` +
      `It may have been created earlier and loaded from a previous save, or added by parcel detection. ` +
      `Each parcel must have a unique designation — delete the existing one or choose a different number.`;
    console.warn('[MapLibre] ❌ Duplicate designation rejected', {
      submitted: _submitted,
      matchedExisting: duplicateParcel.designation,
      totalParcelsInList: parcels.value.length,
    });
    return;
  }
  
  // === Overlap guard: prevent parcels from overlaying each other ===
  // Build new polygon in WGS84 (same coordinates used for map rendering)
  if (parcelsSource && selectedPoints.value.length >= 3) {
    const loZone = workflowState?.projectInfo?.centralMeridian || 31;
    const wgs84New = capeLoArrayToWGS84(selectedPoints.value.map(p => ({
      id: p.id,
      x: p.x,
      y: p.y
    })), loZone);

    const newCoords: [number, number][] = wgs84New.map(p => [p.lng, p.lat]);
    // Close the polygon ring
    if (newCoords.length > 0) {
      newCoords.push(newCoords[0]);
    }

    const currentData = (parcelsSource as any)._data as any;
    const features = currentData?.features || [];

    const isNewOutsideFigure = designation.trim().toLowerCase().includes('outside figure');

    let conflictingFeature: any = null;
    for (const f of features) {
      if (!f.geometry) continue;

      // Extract exterior ring from Polygon or MultiPolygon
      let ring: [number, number][] = [];
      if (f.geometry.type === 'Polygon') {
        ring = (f.geometry.coordinates?.[0]) || [];
      } else if (f.geometry.type === 'MultiPolygon') {
        ring = (f.geometry.coordinates?.[0]?.[0]) || [];
      } else {
        continue;
      }
      if (!ring || ring.length < 4) continue;
      
      // Check if either parcel is an "Outside Figure" parcel
      const existingDesignation = (f.properties?.designation || f.properties?.stand || '').toLowerCase();
      const isExistingOutsideFigure = existingDesignation.includes('outside figure');
      
      if (polygonsOverlap(newCoords, ring)) {
        // Allow overlap when either parcel is Outside Figure (standard cadastral practice)
        if (isExistingOutsideFigure || isNewOutsideFigure) {
          console.log(`[MapLibre] ✅ Allowing Outside Figure overlap: new="${designation.trim()}", existing="${f.properties?.designation || 'unknown'}"`);
          continue;
        }
        
        conflictingFeature = f;
        break;
      }
    }

    if (conflictingFeature) {
      overlapMessage.value = `New parcel "${designation.trim()}" overlaps existing parcel "${conflictingFeature.properties?.designation || 'unknown'}".`;
      if (overlapSource) {
        overlapSource.setData({
          type: 'FeatureCollection',
          features: [conflictingFeature]
        });
      }
      console.warn('[MapLibre] ❌ Overlap detected - new parcel rejected to prevent spatial overlay');
      return;
    }
  }

  console.log(`[MapLibre] 📊 Computing area for parcel: ${designation}`);
  
  // Create parcel object
  const parcel: Parcel = {
    designation: designation.trim(),
    points: [...selectedPoints.value]
  };
  
  // Add to parcels list (computing)
  parcels.value.push(parcel);
  const parcelIndex = parcels.value.length - 1;

  // Remember what was just entered so the next parcel pre-fills as this + 1.
  lastEnteredDesignation.value = parcel.designation;

  // Auto-increment mode: advance the box to the next number so the right-click
  // chain (and the seeded box) stays one ahead of parcel creation.
  if (autoIncrementMode.value) {
    const next = suggestNextDesignation();
    if (next) parcelDesignationInput.value = next;
  }
  // Any transient right-click hint is stale once a parcel closed.
  autoIncrementHint.value = '';
  if (autoIncrementHintTimer) {
    clearTimeout(autoIncrementHintTimer);
    autoIncrementHintTimer = undefined;
  }

  // Reset drawing state
  isDrawing.value = false;
  selectedPoints.value = [];
  updateTempPolygon([]);

  if (map) {
    map.getCanvas().style.cursor = '';
  }

  // Chain digitizing: once the user has "Started Digitizing", completing a
  // parcel drops straight into the next sketch instead of requiring another
  // "Draw Parcel" click. Locking (Stop Digitizing) breaks the chain, and so does
  // an open vertex edit — that mode owns the map, not the next sketch.
  if (!digitizingLocked.value && !isSplitting.value && !isEditingVertices.value) {
    startDrawing();
  }

  // Compute area in background
  try {
    isComputing.value = true;
    
    // Call areaCompute service
    const response = await areaCompute({
      points: parcel.points.map(p => ({ y: p.y, x: p.x })),
      includeResiduals: true,
      roundMetersDecimals: 2,
      roundHectaresDecimals: 4
    });
    
    // Update parcel with results
    parcels.value[parcelIndex].areaResult = response;
    
    const closureError = Math.sqrt(
      (response.residuals?.sumDy || 0) ** 2 + (response.residuals?.sumDx || 0) ** 2
    );
    
    console.log(`[MapLibre] ✅ Area computed for ${designation}:`);
    console.log(`  - Area: ${formatArea(response.area)}`);
    console.log(`  - Closure error: ${closureError.toFixed(3)}m`);
    console.log(`  - Closure ratio: 1:${Math.round(calculateClosureRatio(parcels.value[parcelIndex])).toLocaleString()}`);
    
    // Add completed polygon to map
    addCompletedParcelToMap(parcels.value[parcelIndex]);
    
    // === AUTO-SAVE TO DATABASE ===
    await autoSaveParcel(parcels.value[parcelIndex], closureError);
    
  } catch (error) {
    console.error('[MapLibre] ❌ Error computing area:', error);
    notifyFailure('Failed to compute the area', error);
    
    // Remove failed parcel
    parcels.value.splice(parcelIndex, 1);
  } finally {
    isComputing.value = false;
  }
}

/**
 * Load existing parcels from database
 */
async function loadParcelsFromDatabase() {
  if (!workflowState?.projectInfo?.projectId) {
    console.log('[MapLibre] 📦 No project ID - skipping parcel load');
    return;
  }
  
  // Cache is rebuilt from the database every load — never carry stale
  // (deleted/renamed) designation→id mappings across reloads.
  existingParcelIds.value.clear();
  
  try {
    console.log('[MapLibre] 📦 Loading existing parcels from database...');
    console.log('[MapLibre] 📦 Project ID:', workflowState.projectInfo.projectId);
    
    const existingParcels = await listLandParcels(workflowState.projectInfo.projectId);
    
    console.log('[MapLibre] 📦 API Response:', existingParcels);
    console.log('[MapLibre] 📦 Response type:', typeof existingParcels);
    console.log('[MapLibre] 📦 Is array?', Array.isArray(existingParcels));
    
    if (!existingParcels || existingParcels.length === 0) {
      console.log('[MapLibre] 📝 No existing parcels found - starting fresh');
      return;
    }
    
    console.log(`[MapLibre] ✅ Found ${existingParcels.length} existing parcels in API response`);
    
    // DEBUG: Check each parcel's status and geometry
    existingParcels.forEach((p, i) => {
      console.log(`[MapLibre] 📦 Parcel ${i + 1}: ${p.designation || p.stand} | status: ${p.status} | has geom: ${!!p.geom} | has geometry: ${!!p.geometry}`);
    });
    
    // Build designation→ID lookup for ALL parcels (used by autoSaveParcel to detect existing parcels)
    for (const p of existingParcels) {
      const name = p.designation || p.stand;
      if (name && p.id) {
        existingParcelIds.value.set(name, p.id);
      }
    }
    console.log(`[MapLibre] 📇 Indexed ${existingParcelIds.value.size} parcel designations for duplicate detection`);
    
    // Check if coordinate points are available for vertex matching
    const hasCoordinatePoints = coordinatePoints.value && coordinatePoints.value.length > 0;
    if (!hasCoordinatePoints) {
      console.warn('[MapLibre] ⚠️ WARNING: No coordinate points available for vertex matching');
      console.warn('[MapLibre] 💡 Parcels will load with generic vertex names (P1, P2, etc.)');
      console.warn('[MapLibre] 💡 To get proper beacon names, complete Calculations Part 1 first');
      
      // Show user warning
      notifyWarning('Parcels will load with generic vertex names (P1, P2, ...) instead of beacon names. Complete Calculations Part 1 first to get proper names in PDF exports.', {
        title: 'Coordinate points not available',
        sticky: true,
      });
    }
    
    const skippedParcelsNoPoints: string[] = [];

    const getExteriorRing = (rawGeometry: any): [number, number][] => {
      let geometry = rawGeometry;

      if (typeof geometry === 'string') {
        try {
          geometry = JSON.parse(geometry);
        } catch {
          return [];
        }
      }

      if (!geometry?.coordinates) {
        return [];
      }

      if (geometry.type === 'Polygon' && Array.isArray(geometry.coordinates?.[0])) {
        return geometry.coordinates[0] as [number, number][];
      }

      if (geometry.type === 'MultiPolygon' && Array.isArray(geometry.coordinates?.[0]?.[0])) {
        return geometry.coordinates[0][0] as [number, number][];
      }

      return [];
    };

    // Convert database parcels to UI parcels format
    for (const dbParcel of existingParcels) {
      // ALWAYS extract from geometry and re-match to get correct beacon names
      // (ignore old metadata which may have generic A, B, C names)
      let capeLoPoints = [];
      
      // Check both 'geom' (from backend) and 'geometry' (alternative field name)
      const geometry = dbParcel.geom || dbParcel.geometry;
      
      const coords = getExteriorRing(geometry);

      if (coords.length > 0) {
        // QGIS-digitized parcel: Extract points from geometry and match to beacon names
        console.log(`[MapLibre] 🔧 Extracting Cape Lo points from geometry for QGIS parcel ${dbParcel.stand}`);
        console.log(`[MapLibre] 🔍 Geometry type:`, geometry?.type);
        console.log(`[MapLibre] 🔍 Exterior ring points:`, coords.length);
        
        // Define tolerance for coordinate matching
        // INCREASED from 0.01m to 0.5m to handle minor coordinate differences after CSV reimport
        // This allows parcels to be restored even when beacon names change but coordinates are similar
        const tolerance = 0.5; // 0.5m (50cm) tolerance for coordinate matching
        
        {
          // Skip last point (duplicate of first in closed polygon)
          const numPoints = coords.length - 1; // Exclude closing duplicate
          console.log(`[MapLibre] 🔍 Will process ${numPoints} points (excluding duplicate closing point)`);
          
          for (let i = 0; i < numPoints; i++) {
            console.log(`[MapLibre] 🔍 Processing coordinate ${i}/${numPoints - 1}:`, coords[i]);
            
            try {
              // PERMANENT FIX: Use geoJsonToCapeLoPoint utility
              const capeLoPoint = geoJsonToCapeLoPoint(coords[i]);
              console.log(`[MapLibre] 🔍 geoJsonToCapeLoPoint result for coord ${i}:`, capeLoPoint);
              
              if (!capeLoPoint || typeof capeLoPoint.y !== 'number' || typeof capeLoPoint.x !== 'number') {
                console.error(`[MapLibre] ❌ geoJsonToCapeLoPoint returned invalid result:`, capeLoPoint);
                continue;
              }
              
              const vertexY = capeLoPoint.y; // Westing (~97k)
              const vertexX = capeLoPoint.x; // Southing (~2247k)
              
              console.log(`[MapLibre] 🔍 Vertex ${i}: Y=${vertexY.toFixed(2)}, X=${vertexX.toFixed(2)}`);
              
              if (hasCoordinatePoints) {
                console.log(`[MapLibre] 🔍 Looking for exact match within ${tolerance}m tolerance`);
                console.log(`[MapLibre] 🔍 Available coordinate points: ${coordinatePoints.value.length}`);
              }
              
              // Find matching coordinate point by Euclidean distance
              let matchedPoint = null;
              let minDistance = Infinity;
              
              if (hasCoordinatePoints) {
                for (const pt of mapPoints.value) {
                  const dist = Math.sqrt(Math.pow(pt.y - vertexY, 2) + Math.pow(pt.x - vertexX, 2));
                  if (dist < tolerance && dist < minDistance) {
                    matchedPoint = pt;
                    minDistance = dist;
                  }
                }
              }
              
              if (matchedPoint) {
                console.log(`[MapLibre] ✅ Exact match: ${matchedPoint.id} (Y=${matchedPoint.y.toFixed(2)}, X=${matchedPoint.x.toFixed(2)}) at ${minDistance.toFixed(4)}m`);
              } else {
                if (hasCoordinatePoints) {
                  // Debug: find nearest 3 points to help diagnose the issue
                  const allDistances = coordinatePoints.value.map(pt => ({
                    pt,
                    dist: Math.sqrt(Math.pow(pt.y - vertexY, 2) + Math.pow(pt.x - vertexX, 2))
                  })).sort((a, b) => a.dist - b.dist);
                  
                  console.debug(`[MapLibre] No match found within ${tolerance}m tolerance`);
                  console.debug(`[MapLibre] Nearest 3 beacons:`);
                  for (let j = 0; j < Math.min(3, allDistances.length); j++) {
                    const { pt, dist } = allDistances[j];
                    console.debug(`[MapLibre]   ${j + 1}. ${pt.id}: Y=${pt.y.toFixed(2)}, X=${pt.x.toFixed(2)}, distance=${dist.toFixed(3)}m`);
                  }
                }
              }
              
              if (matchedPoint) {
                // Use actual beacon name
                capeLoPoints.push({
                  id: matchedPoint.id,
                  y: matchedPoint.y,
                  x: matchedPoint.x,
                  status: matchedPoint.status || 'P',
                  description: matchedPoint.description || matchedPoint.id
                });
                console.log(`[MapLibre] ✅ Vertex ${i} matched to beacon ${matchedPoint.id}`);
              } else {
                // Fallback to generic name if no match found
                capeLoPoints.push({
                  id: `${dbParcel.stand}_P${i + 1}`,
                  y: vertexY,
                  x: vertexX,
                  status: 'P',
                  description: `Beacon ${i + 1}`
                });
                console.debug(`[MapLibre] Vertex ${i} not matched - using generic name`);
              }
            } catch (pointError) {
              console.error(`[MapLibre] ❌ Error processing point ${i}:`, pointError);
              continue;
            }
          }
        }
        
        console.log(`[MapLibre] ✅ Extracted ${capeLoPoints.length} points from geometry`);
      }
      
      if (capeLoPoints.length === 0) {
        skippedParcelsNoPoints.push(dbParcel.designation || dbParcel.stand);
        console.debug(`[MapLibre] No points available for parcel ${dbParcel.designation || dbParcel.stand} - skipping`);
        continue;
      }
      
      const parcel: Parcel = {
        designation: dbParcel.designation || dbParcel.stand,
        points: capeLoPoints, // Restored from metadata or extracted from geometry
        areaResult: {
          ok: true,
          area: (() => {
            const areaM2 = Number(dbParcel.area_m2) || 0;
            const absM2 = Math.abs(areaM2);
            return {
              signed_m2: areaM2,
              abs_m2: absM2,
              meters_rounded: Number(absM2.toFixed(2)),
              hectares_rounded: Number((absM2 / 10000).toFixed(4)),
              display: absM2 >= 10000
                ? { hectares: absM2 / 10000, unit: 'ha' as const }
                : { square_meters: absM2, unit: 'm2' as const }
            };
          })(),
          centroid: (() => {
            try {
              // Calculate centroid from geometry coordinates (simple average)
              const centroidCoords = getExteriorRing(geometry);
              if (centroidCoords.length > 0) {
                // GeoJSON: coords are [X, Y] order
                const sumX = centroidCoords.reduce((sum: number, c: number[]) => sum + c[0], 0);
                const sumY = centroidCoords.reduce((sum: number, c: number[]) => sum + c[1], 0);
                return { 
                  y: sumY / centroidCoords.length, 
                  x: sumX / centroidCoords.length 
                };
              }
              return { y: 0, x: 0 };
            } catch {
              return { y: 0, x: 0 };
            }
          })(),
          residuals: dbParcel.metadata?.residuals
        },
        status: dbParcel.status,
        id: dbParcel.id
      };
      
      parcels.value.push(parcel);
      savedParcels.value.set(dbParcel.designation || dbParcel.stand, dbParcel);
    }

    if (skippedParcelsNoPoints.length > 0) {
      console.warn(
        `[MapLibre] ⚠️ Skipped ${skippedParcelsNoPoints.length} parcels with no extractable ring points. Sample: ${skippedParcelsNoPoints.slice(0, 8).join(', ')}`
      );
    }
    
    console.log(`[MapLibre] ✅ Loaded ${existingParcels.length} parcels from database`);
    console.log(`[MapLibre] 📍 Parcels will be rendered on map after initialization`);
    
    // ⭐ Auto-update Outside Figure metadata with matched beacon names
    console.log('[MapLibre] 🔍 Checking for Outside Figure parcel to update metadata...');
    const outsideFigureParcel = existingParcels.find(p => 
      p.designation?.toLowerCase().includes('outside figure') ||
      p.stand?.toLowerCase().includes('outside figure')
    );
    
    if (outsideFigureParcel) {
      console.log('[MapLibre] 🔧 Found Outside Figure parcel - updating metadata with matched beacon names...');
      
      // Find the corresponding in-memory parcel with matched beacon names
      const inMemoryParcel = parcels.value.find(p => 
        p.designation?.toLowerCase().includes('outside figure')
      );
      
      if (inMemoryParcel && inMemoryParcel.points.length > 0) {
        console.log('[MapLibre] 📊 Recomputing Outside Figure with matched beacon names:', 
          inMemoryParcel.points.map(p => p.id).join(', '));
        
        try {
          // Recompute area with matched beacon names
          const response = await areaCompute({
            points: inMemoryParcel.points.map(p => ({ 
              y: p.y,  // CRITICAL FIX: No swap needed - both frontend and backend use Cape Lo (Y=Westing, X=Southing)
              x: p.x, 
              id: p.id, 
              name: p.id 
            })),
            includeResiduals: true,
            roundMetersDecimals: 2,
            roundHectaresDecimals: 4
          });
          
          console.log('[MapLibre] ✅ Outside Figure recomputed with actual beacon names');
          console.log('[MapLibre] 📊 Edges:', response.residuals?.edges?.map((e: any) => 
            `${e.from?.id || e.from?.name}-${e.to?.id || e.to?.name}`
          ).join(', '));
          
          // Update the in-memory parcel
          inMemoryParcel.areaResult = response;
          
          // Update the database metadata
          const updatedMetadata = {
            ...outsideFigureParcel.metadata,
            residuals: response.residuals,
            points: inMemoryParcel.points,
            updated_at: new Date().toISOString(),
            update_reason: 'Auto-updated with matched beacon names after load'
          };
          
          await updateLandParcel(outsideFigureParcel.id, {
            metadata: updatedMetadata
          });
          
          console.log('[MapLibre] ✅ Outside Figure metadata updated in database with actual beacon names');
          
          // Update savedParcels map
          savedParcels.value.set(outsideFigureParcel.designation || outsideFigureParcel.stand, {
            ...outsideFigureParcel,
            metadata: updatedMetadata
          });
          
        } catch (error) {
          console.error('[MapLibre] ❌ Failed to update Outside Figure metadata:', error);
        }
      } else {
        console.warn('[MapLibre] ⚠️ Outside Figure parcel found in DB but not in memory - skipping update');
      }
    } else {
      console.log('[MapLibre] ℹ️ No Outside Figure parcel found - skipping metadata update');
    }

    // Restore any stored cut from the Outside Figure parcel's metadata and show
    // what it produces. Kept after the metadata recompute above so the read is
    // against the same object the renderers will read.
    const storedFigure = existingParcels.find(p =>
      p.designation?.toLowerCase().includes('outside figure') ||
      p.stand?.toLowerCase().includes('outside figure')
    );
    const restored = storedFigure ? readCuts(storedFigure.metadata) : [];
    storedCutsArray.value = restored;
    storedCut.value = restored.length > 0 ? restored[restored.length - 1] : null;
    if (storedCutsArray.value.length > 0) {
      console.log(`[MapLibre] ✂️ Restored ${storedCutsArray.value.length} stored cut(s) from Outside Figure metadata`);
    }
    paintStoredCut();
    // A cut stored before its points were kept as calculated points gets them now (a no-op when they are there).
    if (restored.length > 0) void nextTick().then(() => syncCutPointsToCalculations());

  } catch (error) {
    console.error('[MapLibre] ❌ Failed to load parcels from database:', error);
  }
}

/**
 * Refresh parcels from database (reload with updated area values)
 */
async function refreshParcelsFromDatabase() {
  console.log('[MapLibre] 🔄 Refreshing parcels from database...');
  
  // Clear existing parcels
  parcels.value = [];
  savedParcels.value.clear();
  existingParcelIds.value.clear();
  
  // Reload from database
  await loadParcelsFromDatabase();
  
  // Re-render parcels on map
  if (map && savedParcels.value.size > 0) {
    console.log('[MapLibre] 🗺️ Re-rendering parcels on map...');
    
    const features = Array.from(savedParcels.value.values()).map((dbParcel, index) => {
      const parcelName = dbParcel.designation || dbParcel.stand;
      console.log(`[MapLibre] Processing parcel ${index + 1}:`, parcelName);
      
      // Format area properly based on size
      const areaValue = Math.abs(Number(dbParcel.area_m2 ?? dbParcel.area_sqm ?? 0));
      const areaDisplay = areaValue >= 10000
        ? `${(areaValue / 10000).toFixed(4)} ha`
        : `${areaValue.toFixed(2)} m²`;
      
      // Parse geometry - handle both GeoJSON object and string
      let geometry = dbParcel.geom || dbParcel.geometry;
      if (typeof geometry === 'string') {
        try {
          geometry = JSON.parse(geometry);
        } catch (e) {
          console.error(`[MapLibre] Failed to parse geometry for ${parcelName}:`, e);
          return null;
        }
      }
      
      // Remove CRS from geometry (MapLibre doesn't support it)
      if (geometry && geometry.crs) {
        delete geometry.crs;
      }
      
      // Transform Cape Lo coordinates to WGS84 for MapLibre
      // CRITICAL: Backend ST_Transform may not actually convert coordinate values
      // The coordinates appear to be in the project's native CRS (Lo 29), not Lo 31
      // Use the project's central meridian for correct transformation
      if (geometry?.coordinates) {
        const loZone = workflowState?.projectInfo?.centralMeridian || 31;
        geometry = transformGeometryToWGS84(geometry, loZone);
      }
      
      return {
        type: 'Feature' as const,
        geometry: geometry,
        properties: {
          id: dbParcel.id,
          designation: parcelName,
          area: areaDisplay,
          status: dbParcel.status || 'draft',
          closureRatio: dbParcel.metadata?.closure_ratio,
          closureError: typeof dbParcel.closure_error_m === 'number' ? dbParcel.closure_error_m.toFixed(3) : '0.000'
        }
      };
    }).filter(f => f !== null);

    // Update the parcels source
    const source = map.getSource('parcels') as maplibregl.GeoJSONSource;
    if (source) {
      source.setData({
        type: 'FeatureCollection',
        features: outsideFigureFirst(features)
      });
      console.log(`[MapLibre] ✅ Rendered ${features.length} parcels on map with updated areas`);
    }
  }
  
  console.log('[MapLibre] ✅ Parcels refreshed successfully');
}

// ============================================================================
// VERTEX EDITING — add / remove vertices on an existing saved parcel
// ============================================================================

/**
 * Enter vertex-editing mode for a saved parcel.
 * Pre-loads the parcel's existing matched points into selectedPoints so the
 * user can add or remove vertices before committing the new geometry.
 *
 * This is the only flow that can change a parcel's vertex COUNT; drag-to-snap can
 * only re-reference a vertex it already has. Entering here takes the map over from
 * drag-to-snap (exitVertexDragMode below), and `isDrawing` keeps it out for the
 * duration — the two editors never run at the same time.
 */
async function startEditingVertices(designation: string) {
  const dbParcel = savedParcels.value.get(designation);
  if (!dbParcel) {
    notifyError(`Cannot edit vertices: parcel "${designation}" not found.`)
    return;
  }

  // Resolve DB id
  const dbId = dbParcel.id ?? existingParcelIds.value.get(designation) ?? null;
  if (!dbId) {
    notifyError(`Cannot edit vertices: parcel "${designation}" has no database ID.`)
    return;
  }

  // Prefer the in-memory parcel's points: the loader re-matches every saved
  // parcel's geometry against the current coordinate_points, so these always
  // carry the latest beacon names even when land_parcels.metadata is stale.
  // Fall back to the stored ring only when the parcel is not in memory.
  const memParcel = parcels.value.find(p => p.designation === designation);
  let startPoints: any[] = memParcel?.points?.length ? memParcel.points : (dbParcel.metadata?.cape_lo_points ?? []);
  if (startPoints.length === 0) {
    notifyError(`Cannot edit vertices: no vertex data found for "${designation}". Try refreshing first.`)
    return;
  }

  // Past every guard, so this mode is definitely being entered: hand the map over
  // from drag-to-snap, and from an in-progress sketch. Done here rather than at the
  // top so a refused entry (no parcel, no id, no vertices) leaves an existing
  // selection alone. Without this an open sketch would silently win — the editor
  // would never load while `isDrawing` stayed true.
  if (isDrawing.value) {
    if (
      selectedPoints.value.length > 0 &&
      !(await confirmDialog({ title: 'Discard the parcel sketch?', message: 'A parcel sketch is in progress. Editing vertices will discard it.', confirmLabel: 'Discard and edit', tone: 'danger' }))
    ) {
      return;
    }
    cancelDrawing();
  }
  exitVertexDragMode();

  // Map to the same shape handlePointClick uses
  selectedPoints.value = startPoints.map((p: any) => ({
    id: p.id,
    y: p.y,
    x: p.x,
    status: p.status || 'P',
    description: p.description || p.id
  }));

  editingParcelDesignation.value = designation;
  editingParcelDbId.value = dbId as number;
  insertAfterIndex.value = null; // always start in append mode
  isEditingVertices.value = true;
  isDrawing.value = true; // reuse drawing mode so handlePointClick + undo work

  // Show the temporary polygon preview with current vertices
  updateTempPolygon(selectedPoints.value);

  if (map) map.getCanvas().style.cursor = 'crosshair';
  console.log(`[VertexEdit] ✏️ Editing vertices of "${designation}" — ${selectedPoints.value.length} existing points pre-loaded`);
}

/**
 * Cancel vertex editing without saving.
 */
function cancelVertexEdit() {
  isEditingVertices.value = false;
  isDrawing.value = false;
  editingParcelDesignation.value = null;
  editingParcelDbId.value = null;
  insertAfterIndex.value = null;
  selectedPoints.value = [];
  updateTempPolygon([]);
  if (map) map.getCanvas().style.cursor = '';
  console.log('[VertexEdit] ❌ Vertex edit cancelled');
}

/**
 * Remove a specific point from the current selectedPoints list (vertex deletion).
 */
function removeVertexByIndex(idx: number) {
  selectedPoints.value.splice(idx, 1);
  updateTempPolygon(selectedPoints.value);
}

/**
 * Commit vertex edits: recompute area + persist new geometry to DB.
 */
async function commitVertexEdit() {
  if (selectedPoints.value.length < 3) {
    notifyWarning('A parcel needs at least 3 vertices.')
    return;
  }

  const designation = editingParcelDesignation.value!;
  const dbId = editingParcelDbId.value!;

  // Exit drawing/editing UI state immediately
  isEditingVertices.value = false;
  isDrawing.value = false;
  editingParcelDesignation.value = null;
  editingParcelDbId.value = null;
  updateTempPolygon([]);
  if (map) map.getCanvas().style.cursor = '';

  const newPoints = [...selectedPoints.value];
  selectedPoints.value = [];

  isComputing.value = true;
  try {
    // 1. Recompute area with new vertices
    const areaResult = await areaCompute({
      points: newPoints.map(p => ({ y: p.y, x: p.x, id: p.id, name: p.id })),
      includeResiduals: true,
      roundMetersDecimals: 2,
      roundHectaresDecimals: 4
    });

    const closureError = Math.sqrt(
      (areaResult.residuals?.sumDy || 0) ** 2 + (areaResult.residuals?.sumDx || 0) ** 2
    );

    // 2. Build Cape Lo GeoJSON geometry
    const coordinates = newPoints.map(p => [p.x, p.y]);
    coordinates.push(coordinates[0]); // close ring
    const geometry = {
      type: 'Polygon',
      coordinates: [coordinates],
      crs: { type: 'name', properties: { name: 'EPSG:22291' } }
    } as any;

    // 3. Build updated metadata
    const closureRatio = (() => {
      const perimeter = newPoints.reduce((sum, p, i) => {
        const next = newPoints[(i + 1) % newPoints.length];
        return sum + Math.sqrt((next.y - p.y) ** 2 + (next.x - p.x) ** 2);
      }, 0);
      const err = closureError || 0.001;
      return perimeter / err;
    })();

    const updatedMetadata = {
      points_count: newPoints.length,
      closure_ratio: `1:${Math.round(closureRatio).toLocaleString()}`,
      closure_error_m: closureError,
      residuals: areaResult.residuals,
      cape_lo_points: newPoints.map(p => ({ id: p.id, y: p.y, x: p.x, status: p.status, description: p.description })),
      vertex_edited_at: new Date().toISOString()
    };

    // 4. Persist to DB
    await updateLandParcel(dbId, {
      geom: geometry,
      metadata: updatedMetadata
    });

    console.log(`[VertexEdit] ✅ "${designation}" geometry updated in DB (${newPoints.length} vertices, area ${areaResult.area?.abs_m2?.toFixed(2)} m²)`);

    // 5. Refresh everything from DB so map labels + parcel cards are consistent
    await refreshParcelsFromDatabase();

  } catch (err: any) {
    console.error('[VertexEdit] ❌ Failed to commit vertex edit:', err);
    notifyFailure('Failed to save the vertex edit', err);
  } finally {
    isComputing.value = false;
  }
}

/**
 * Auto-save parcel to database
 */
async function autoSaveParcel(parcel: Parcel, closureError: number) {
  if (!workflowState?.projectInfo?.projectId) {
    console.warn('[MapLibre] ⚠️ No project ID - skipping auto-save');
    console.warn('[MapLibre] ⚠️ workflowState:', workflowState);
    return;
  }
  
  try {
    isSaving.value = true;
    console.log(`[MapLibre] 💾 Auto-saving parcel ${parcel.designation} to database...`);
    console.log(`[MapLibre] 💾 Project ID: ${workflowState.projectInfo.projectId}`);
    
    // LOSSLESS DATA FLOW: Send Cape Lo coordinates directly (no transformation)
    // Backend will store directly in EPSG:22291 without WGS84 round-trip
    // This preserves original CSV precision and ensures perfect topological matching
    
    // Create GeoJSON Polygon in Cape Lo 31 (EPSG:22291)
    // GeoJSON standard: coordinates are [X, Y] order
    // Cape Lo: X=Southing (~2.2M), Y=Westing (~97k)
    
    // DEBUG: Log first point to verify coordinate values
    if (parcel.points.length > 0) {
      console.log('[MapLibre] 🔍 DEBUG First point values:', {
        'p.x': parcel.points[0].x,
        'p.y': parcel.points[0].y,
        'Expected X (Southing)': '~2247733',
        'Expected Y (Westing)': '~97581'
      });
    }
    
    const coordinates = parcel.points.map(p => [p.x, p.y]);
    coordinates.push(coordinates[0]); // Close the ring
    
    console.log('[MapLibre] 🔍 DEBUG First coordinate being saved:', coordinates[0]);
    
    const geometry = {
      type: 'Polygon',
      coordinates: [coordinates],
      // Explicitly specify CRS as Cape Lo 31 (EPSG:22291)
      crs: {
        type: 'name',
        properties: {
          name: 'EPSG:22291'
        }
      }
    } as any;
    
    console.log('[MapLibre] 📐 Sending Cape Lo coordinates directly (lossless):', {
      firstPoint: { y: parcel.points[0].y, x: parcel.points[0].x },
      pointCount: parcel.points.length,
      crs: 'EPSG:22291'
    });
    
    // ========== BACKEND VALIDATION (PostGIS) ==========
    // Check if a parcel with this designation already exists in the database
    const existingDbId = existingParcelIds.value.get(parcel.designation);
    if (existingDbId) {
      console.log(`[MapLibre] 📇 Found existing parcel "${parcel.designation}" (DB ID: ${existingDbId}) - will update instead of create`);
    }
    
    console.log('[MapLibre] 🔍 Running backend validation (PostGIS)...');
    
    try {
      const validation = await validateParcel(
        workflowState.projectInfo.projectId,
        parcel.designation,
        parcel.points,
        mapPoints.value,
        geometry,
        existingDbId // Exclude self from duplicate check when updating existing parcel
      );
      
      if (!validation.canSave) {
        console.warn('[MapLibre] ❌ Validation failed:', validation);
        
        // Format and show detailed error message
        const errorMessage = formatValidationMessage(validation);
        notifyError(errorMessage, { title: 'Parcel not saved' });
        
        // Don't save - validation failed
        isSaving.value = false;
        return;
      }
      
      // Show warnings but allow save
      if (validation.warnings.length > 0) {
        console.warn('[MapLibre] ⚠️ Validation warnings:', validation.warnings);
      }
      
      console.log('[MapLibre] ✅ Backend validation passed');
      
    } catch (validationError) {
      console.error('[MapLibre] ⚠️ Backend validation failed (network/server error):', validationError);
      // Continue with save - don't block on validation service failure
      console.warn('[MapLibre] Proceeding with save despite validation service failure');
    }
    
    // Calculate closure ratio
    const closureRatio = calculateClosureRatio(parcel);
    
    // Extract area value (handle both number and object formats)
    const areaValue = typeof parcel.areaResult?.area === 'number' 
      ? parcel.areaResult.area 
      : parcel.areaResult?.area?.abs_m2 || 0;
    
    // Calculate perimeter from points
    let perimeter = 0;
    for (let i = 0; i < parcel.points.length; i++) {
      const p1 = parcel.points[i];
      const p2 = parcel.points[(i + 1) % parcel.points.length];
      const dy = p2.y - p1.y;
      const dx = p2.x - p1.x;
      perimeter += Math.sqrt(dy * dy + dx * dx);
    }
    
    // Save to database
    // NOTE: area_m2, area_ha, perimeter_m are GENERATED ALWAYS columns - don't send them!
    // PostgreSQL will auto-calculate from geometry
    const parcelData = {
      project_id: workflowState.projectInfo.projectId,
      designation: parcel.designation,
      geometry: geometry,
      status: 'draft' as const,
      metadata: {
        points_count: parcel.points.length,
        area_type: areaType.value,
        calculated_area_sqm: areaValue,
        calculated_perimeter_m: perimeter,
        closure_ratio: `1:${Math.round(closureRatio).toLocaleString()}`,
        closure_error_m: closureError,
        residuals: parcel.areaResult?.residuals,
        cape_lo_points: parcel.points.map(p => ({
          id: p.id,
          y: p.y,
          x: p.x,
          status: p.status,
          description: p.description
        }))
      }
    };
    
    let savedParcel: LandParcel;
    if (existingDbId) {
      // Update existing parcel (e.g. geometry-less parcel from previous import)
      savedParcel = await updateLandParcel(existingDbId, {
        designation: parcelData.designation,
        geom: parcelData.geometry,
        status: 'draft' as const,
        metadata: parcelData.metadata
      });
      console.log(`[MapLibre] 🔄 Updated existing parcel ${parcel.designation} (DB ID: ${existingDbId})`);
    } else {
      // Create new parcel
      savedParcel = await createLandParcel(parcelData);
      // Track the new ID for future saves
      existingParcelIds.value.set(parcel.designation, savedParcel.id);
    }
    
    // Store saved parcel reference
    savedParcels.value.set(parcel.designation, savedParcel);
    lastSaved.value = new Date();
    
    console.log(`[MapLibre] ✅ Parcel ${parcel.designation} auto-saved (ID: ${savedParcel.id})`);
    
  } catch (error: any) {
    console.error('[MapLibre] ❌ Failed to auto-save parcel:', error);
    
    // Show user-friendly error
    if (error.response?.status === 409) {
      const detail = error.response?.data?.details || error.response?.data?.message;
      notifyError(`Parcel ${parcel.designation} already exists in the database.`, { title: 'Parcel not saved', details: detail ? [String(detail)] : [] });
    } else if (error.response?.status) {
      // Non-409 failure: surface the real reason (e.g. 404 → parcel was deleted)
      const detail = error.response?.data?.details || error.response?.data?.error || error.response?.data?.message;
      const detailText = detail || `HTTP ${error.response.status}`;
      notifyError(`Your changes are on screen but are NOT saved: ${detailText}`, { title: 'Parcel not saved', actions: [{ label: 'Retry save', run: () => { void autoSaveParcel(parcel, closureError) } }] });
    } else {
      notifyError(`Your changes are on screen but are NOT saved: ${describeError(error, 'the save did not complete').message}`, { title: 'Parcel not saved', actions: [{ label: 'Retry save', run: () => { void autoSaveParcel(parcel, closureError) } }] });
    }
  } finally {
    isSaving.value = false;
  }
}

/**
 * Rebuild affected parcels after a point edit, delete, or drag-to-snap substitution.
 *
 * Unlike recomputeAllParcels (which only refreshes residuals using stale
 * cape_lo_points), this rewrites each affected parcel's geometry and cape_lo_points
 * to reflect the point mutation, then re-runs the area computation.
 *
 *  - edit:       replaces the matching point's y/x/description
 *  - delete:     removes the matching point
 *  - substitute: replaces the matching point IN PLACE with another beacon, verbatim
 *
 * Returns a per-parcel outcome. Callers that care about a partial cascade (the drag
 * path) render it with describeCascadeOutcome; the point edit/delete paths ignore it
 * and behave exactly as before.
 */
async function rebuildAffectedParcels(
  affectedParcels: Array<{ id: number; stand: string; designation: string }>,
  mutation:
    | { kind: 'edit'; name: string; y?: number; x?: number; description?: string }
    | { kind: 'delete'; name: string }
    | { kind: 'substitute'; name: string; replacement: SnapCandidate }
): Promise<CascadeOutcome> {
  const outcome: CascadeOutcome = { written: [], failed: [] };
  if (affectedParcels.length === 0) return outcome;

  console.log(`[PointEdit] 🔧 Rebuilding ${affectedParcels.length} affected parcel(s) for ${mutation.kind} of "${mutation.name}"...`);

  // Resolve each parcel from the DATABASE ROWS, keyed by id.
  //
  // Not savedParcels: its key is `designation || stand` at :4193 and `stand ||
  // designation` at :5598, and a miss there used to `continue` silently -- leaving a
  // sharing parcel behind, which is the exact non-coincident boundary this path
  // exists to prevent.
  //
  // Fresh, not snapshotted at confirm time: editPanelHandler runs handlePointRename
  // between the confirm and this call, and that rename rewrites cape_lo_points names
  // in the DB. A snapshot taken before it would no longer contain mutation.name and
  // every combined rename+coordinate edit would silently no-op.
  const projectId = workflowState?.projectInfo?.projectId;
  let rows = new Map<number, any>();
  try {
    if (!projectId) throw new Error('no project loaded');
    const fresh = await listLandParcels(Number(projectId));
    rows = new Map(fresh.map((p: any) => [p.id, p]));
  } catch (err: any) {
    const message = `could not be re-read from the database (${err?.response?.data?.error || err?.message || 'unknown error'})`;
    for (const af of affectedParcels) outcome.failed.push({ designation: af.designation, message });
    console.error('[PointEdit] ❌ Could not re-read parcels before rebuilding:', err);
    return outcome;
  }

  for (const af of affectedParcels) {
    try {
      const parcel = rows.get(af.id);
      if (!parcel) throw new Error('no longer exists in the database');

      const existingPoints: VertexPoint[] = parcel.metadata?.cape_lo_points || [];

      let newPoints: VertexPoint[];
      if (mutation.kind === 'edit') {
        newPoints = existingPoints.map(p => {
          if (p.id !== mutation.name) return p;
          return {
            ...p,
            ...(mutation.y !== undefined && { y: mutation.y }),
            ...(mutation.x !== undefined && { x: mutation.x }),
            ...(mutation.description !== undefined && { description: mutation.description }),
          };
        });
      } else if (mutation.kind === 'delete') {
        newPoints = existingPoints.filter(p => p.id !== mutation.name);
      } else {
        const idx = existingPoints.findIndex(p => p.id === mutation.name);
        if (idx === -1) throw new Error(`no longer lists beacon "${mutation.name}"`);
        // In place, by index. planCascade already pre-flighted this, but the ring is
        // re-read here, so a parcel that changed under us fails loudly instead of
        // being written from a stale plan.
        newPoints = applySubstitution(existingPoints, idx, mutation.replacement);
      }

      if (newPoints.length < 3) {
        throw new Error(`only ${newPoints.length} vertices would remain after ${mutation.kind}`);
      }

      const areaResult = await areaCompute({
        points: newPoints.map(p => ({ y: p.y, x: p.x, id: p.id, name: p.id })),
        includeResiduals: true,
        roundMetersDecimals: 2,
        roundHectaresDecimals: 4,
      });

      const closureError = Math.sqrt(
        (areaResult.residuals?.sumDy || 0) ** 2 + (areaResult.residuals?.sumDx || 0) ** 2
      );

      const coordinates = newPoints.map(p => [p.x, p.y]);
      coordinates.push(coordinates[0]);
      const geometry = {
        type: 'Polygon',
        coordinates: [coordinates],
        crs: { type: 'name', properties: { name: 'EPSG:22291' } },
      } as any;

      const perimeter = newPoints.reduce((sum, p, i) => {
        const next = newPoints[(i + 1) % newPoints.length];
        return sum + Math.sqrt((next.y - p.y) ** 2 + (next.x - p.x) ** 2);
      }, 0);
      const closureRatio = perimeter / (closureError || 0.001);

      const stampedAt = new Date().toISOString();
      const updatedMetadata = {
        ...parcel.metadata,
        points_count: newPoints.length,
        closure_ratio: `1:${Math.round(closureRatio).toLocaleString()}`,
        closure_error_m: closureError,
        residuals: areaResult.residuals,
        cape_lo_points: newPoints.map(p => ({
          id: p.id, y: p.y, x: p.x, status: p.status, description: p.description,
        })),
        point_edit_rebuilt_at: stampedAt,
        ...(mutation.kind === 'substitute' && { vertex_drag_snap_at: stampedAt }),
      };

      await updateLandParcel(parcel.id, { geom: geometry, metadata: updatedMetadata });
      outcome.written.push(af.designation);
      console.log(`[PointEdit] ✅ Rebuilt ${af.designation}`);
    } catch (err: any) {
      console.error(`[PointEdit] ❌ Failed to rebuild ${af.designation}:`, err);
      outcome.failed.push({
        designation: af.designation,
        message: err?.response?.data?.error || err?.message || 'unknown error',
      });
    }
  }

  await refreshParcelsFromDatabase();
  return outcome;
}

/**
 * Recompute all parcels with latest backend code
 * This updates existing parcels with new fields like directionDMS
 */
async function recomputeAllParcels({
  skipConfirm = false,
  restrictToDesignations,
}: {
  skipConfirm?: boolean;
  // When set, only parcels whose designation is in this set are recomputed.
  // Used by point-edit/delete handlers so a single edit doesn't re-compute
  // every parcel on the page (a 210-parcel project takes ~15s of serial
  // network round-trips).
  restrictToDesignations?: Set<string>;
} = {}) {
  if (savedParcels.value.size === 0) {
    if (!skipConfirm) notifyWarning('No parcels to recompute. Please draw and save parcels first.');
    return;
  }

  if (!skipConfirm) {
    const confirmed = await confirmDialog({
      title: `Recompute ${savedParcels.value.size} parcel(s)?`,
      message: "This updates all parcels with the latest backend code, including banker's rounding for directions. This cannot be undone.",
      confirmLabel: 'Recompute',
      tone: 'danger',
    });
    if (!confirmed) return;
  }

  isRecomputing.value = true;
  let successCount = 0;
  let errorCount = 0;

  try {
    if (restrictToDesignations) {
      console.log(`[MapLibre] 🔧 Recomputing ${restrictToDesignations.size} affected parcel(s)...`);
    } else {
      console.log('[MapLibre] 🔧 Recomputing all parcels...');
    }

    for (const [designation, savedParcel] of savedParcels.value.entries()) {
      if (restrictToDesignations && !restrictToDesignations.has(designation)) continue;
      try {
        // Get the Cape Lo points from metadata
        const points = savedParcel.metadata?.cape_lo_points || [];
        
        if (points.length < 3) {
          console.warn(`[MapLibre] ⚠️ Skipping ${designation} - insufficient points`);
          errorCount++;
          continue;
        }
        
        console.log(`[MapLibre] 🔧 Recomputing ${designation}...`);
        
        // FIX: Detect and correct swapped coordinates
        // Cape Lo: Y=Westing (~96000), X=Southing (~2247000)
        // If Y > 1,000,000, coordinates are swapped
        const correctedPoints = points.map((p: any) => {
          let y = p.y;
          let x = p.x;
          
          if (y > 1000000) {
            // Coordinates are swapped - fix them
            const temp = y;
            y = x;
            x = temp;
            console.log(`[MapLibre] 🔄 Fixed swapped coordinates for ${p.id}: Y=${y.toFixed(2)}, X=${x.toFixed(2)}`);
          }
          
          return { y, x, id: p.id };
        });
        
        // Call backend compute API with updated code
        const areaResult = await areaCompute({
          points: correctedPoints,
          includeResiduals: true,
          roundMetersDecimals: 2,
          roundHectaresDecimals: 4
        });
        
        // Update the parcel's metadata with new computation results
        const updatedMetadata = {
          ...savedParcel.metadata,
          residuals: areaResult.residuals,
          recomputed_at: new Date().toISOString(),
          recomputed_reason: 'Added directionDMS field with banker\'s rounding'
        };
        
        // Update parcel in database
        await updateLandParcel(savedParcel.id, {
          metadata: updatedMetadata
        });
        
        console.log(`[MapLibre] ✅ Recomputed ${designation}`);
        successCount++;
        
      } catch (error) {
        console.error(`[MapLibre] ❌ Failed to recompute ${designation}:`, error);
        errorCount++;
      }
    }
    
    // Refresh parcels from database to show updated data
    await refreshParcelsFromDatabase();
    
    if (!skipConfirm) {
      const report = { title: 'Recomputation complete', details: [`Succeeded: ${successCount} parcel(s)`, `Failed: ${errorCount} parcel(s)`] };
      if (errorCount > 0) notifyWarning("Some parcels were not recomputed. Regenerate your PDFs to see updated directions for the rest.", { ...report, sticky: true });
      else notifySuccess("Regenerate your PDFs to see the updated directions with banker's rounding.", report);
    }
    
  } catch (error) {
    console.error('[MapLibre] ❌ Recomputation failed:', error);
    notifyFailure('Failed to recompute the parcels', error);
  } finally {
    isRecomputing.value = false;
  }
}

/**
 * Update temporary polygon preview
 */
function updateTempPolygon(points: any[]) {
  if (!map || !tempPolygonSource) return;
  
  if (points.length < 2) {
    tempPolygonSource.setData({ type: 'FeatureCollection', features: [] });
    return;
  }
  
  // Transform Cape Lo coordinates to WGS84
  const loZone = workflowState?.projectInfo?.centralMeridian || 31;
  const wgs84Points = capeLoArrayToWGS84(points.map(p => ({
    id: p.id,
    x: p.x,
    y: p.y
  })), loZone);
  
  // Create LineString for preview
  const coordinates = wgs84Points.map(p => [p.lng, p.lat]);
  
  tempPolygonSource.setData({
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates
      },
      properties: {}
    }]
  });
}

/**
 * Draw the selected parcel's vertices. `overrideLngLat` moves the dragged marker to
 * the cursor -- DISPLAY ONLY. No Cape Lo value is ever derived from it.
 */
function renderSelectedVertices(overrideLngLat?: { lng: number; lat: number }) {
  if (!map || !verticesSource) return;

  const points = selectedParcelPoints.value;
  if (points.length === 0) {
    verticesSource.setData({ type: 'FeatureCollection', features: [] });
    return;
  }

  const loZone = workflowState?.projectInfo?.centralMeridian || 31;
  const wgs84 = capeLoArrayToWGS84(points.map(p => ({ id: p.id, x: p.x, y: p.y })), loZone);

  verticesSource.setData({
    type: 'FeatureCollection',
    features: wgs84.map((w, index) => {
      const dragging = index === draggingVertexIndex.value;
      const coordinates = dragging && overrideLngLat
        ? [overrideLngLat.lng, overrideLngLat.lat]
        : [w.lng, w.lat];
      return {
        type: 'Feature' as const,
        geometry: { type: 'Point' as const, coordinates },
        properties: { index, id: points[index].id, dragging }
      };
    })
  });
}

watch([selectedParcelId, selectedParcelPoints], () => renderSelectedVertices());

/** Candidates and their screen projections, snapshotted once per drag. */
let dragCandidates: SnapCandidate[] = [];
const dragLngLatById = new Map<string, [number, number]>();

/** How far the hovered candidate's two stored copies disagree, or null. */
const snapCandidateDivergence = computed<number | null>(() =>
  snapCandidate.value ? (dragDivergent.value.get(snapCandidate.value.id) ?? null) : null
);

function beginVertexDrag(index: number) {
  // The handlers already refuse, but a drag started while the click-to-insert editor
  // (or drawing) holds the map would fight it for selectedPoints and the preview line.
  if (isDrawing.value) return;

  const parcel = selectedParcel.value;
  const points = selectedParcelPoints.value;
  if (!parcel || !Number.isFinite(index) || index < 0 || index >= points.length) return;

  // Candidate set = project coordinate points ∪ every saved parcel's vertices,
  // minus everything this parcel already lists.
  const snapIndex = buildSnapIndex(
    mapPoints.value as any[],
    (Array.from(savedParcels.value.values()) as any[]).map(p => ({
      id: p.id,
      designation: p.designation || p.stand,
      points: p.metadata?.cape_lo_points || []
    }))
  );
  const eligible = eligibleCandidates(snapIndex, {
    id: parcel.id,
    designation: parcel.designation || parcel.stand,
    points
  });

  // Project once per drag, not per mousemove: capeLoArrayToWGS84 is a proj4 call
  // per point, and mousemove fires at frame rate.
  const loZone = workflowState?.projectInfo?.centralMeridian || 31;
  const wgs84 = capeLoArrayToWGS84(eligible.map(c => ({ id: c.id, x: c.x, y: c.y })), loZone);
  dragLngLatById.clear();
  eligible.forEach((c, i) => dragLngLatById.set(c.id, [wgs84[i].lng, wgs84[i].lat]));
  dragCandidates = eligible;
  dragDivergent.value = new Map(snapIndex.divergent.map(d => [d.id, d.distanceM]));

  draggingVertexIndex.value = index;
  snapCandidate.value = null;
  if (map) map.getCanvas().style.cursor = 'grabbing';
  console.log(`[VertexDrag] ✊ Dragging "${points[index].id}" — ${eligible.length} candidate(s)`);
}

function moveVertexDrag(point: { x: number; y: number }, lngLat: { lng: number; lat: number }) {
  const index = draggingVertexIndex.value;
  if (index === null || !map) return;

  snapCandidate.value = nearestCandidate(
    dragCandidates,
    { x: point.x, y: point.y },
    (candidate) => {
      const lngLatPair = dragLngLatById.get(candidate.id);
      return lngLatPair ? map!.project(lngLatPair) : null;
    },
    SNAP_RADIUS_PX
  );
  dragChipPx.value = { x: point.x, y: point.y };

  renderSelectedVertices(lngLat);
  if (snapCandidate.value) {
    // Snapped: preview the REAL substituted ring through the existing helper.
    updateTempPolygon(applySubstitution(selectedParcelPoints.value, index, snapCandidate.value));
  } else {
    previewDragToCursor(lngLat);
  }
}

/**
 * Rubber-band the two incident edges to the cursor while nothing is under it.
 *
 * Drawn straight in WGS84 rather than through updateTempPolygon, which needs Cape Lo
 * points: turning the cursor into Cape Lo is exactly the coordinate-deriving path
 * decision 1 forbids. This LineString is display only and is never persisted.
 */
function previewDragToCursor(lngLat: { lng: number; lat: number }) {
  const index = draggingVertexIndex.value;
  const points = selectedParcelPoints.value;
  if (!map || !tempPolygonSource || index === null || points.length < 3) return;

  const loZone = workflowState?.projectInfo?.centralMeridian || 31;
  const prev = points[(index - 1 + points.length) % points.length];
  const next = points[(index + 1) % points.length];
  const [a, b] = capeLoArrayToWGS84(
    [{ id: prev.id, x: prev.x, y: prev.y }, { id: next.id, x: next.x, y: next.y }],
    loZone
  );

  tempPolygonSource.setData({
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'LineString',
        coordinates: [[a.lng, a.lat], [lngLat.lng, lngLat.lat], [b.lng, b.lat]]
      }
    }]
  });
}

function endVertexDrag() {
  if (draggingVertexIndex.value === null) return;
  if (snapCandidate.value) {
    void commitVertexDrag();
  } else {
    console.log('[VertexDrag] Released with no candidate — cancelled, nothing written');
    cancelVertexDrag();
  }
}

/** Drop the gesture and every trace of it. Writes nothing. */
function cancelVertexDrag() {
  draggingVertexIndex.value = null;
  snapCandidate.value = null;
  dragChipPx.value = null;
  dragCandidates = [];
  dragLngLatById.clear();
  dragDivergent.value = new Map();
  updateTempPolygon([]);
  if (map) map.getCanvas().style.cursor = '';
  renderSelectedVertices();
}

/**
 * Would the SUBSTITUTED ring cross itself?
 *
 * This is the correct use of the generatePolygon self-intersection test: the ring is
 * complete and in order. The click-to-insert flow has to skip its equivalent check
 * (see isInsertingMidSequence in handlePointClick) only because
 * wouldCreateIntersection tests an APPEND and false-positives on insertion.
 */
function substitutionWouldCross(points: VertexPoint[], index: number, candidate: SnapCandidate): boolean {
  try {
    const ring = applySubstitution(points, index, candidate);
    const { generatePolygon } = useParcelGeometry();
    const allPoints = ring.map(p => ({
      pointId: p.id,
      y: p.y,
      x: p.x,
      status: p.status || 'PEG',
      description: p.description || '',
      surveyDate: '',
      fieldBookPage: '',
      calculationsPage: 0,
      adjustment: { isDuplicate: false, observationCount: 1, method: 'gps' as const }
    }));
    const result = generatePolygon(ring.map(p => p.id), allPoints);
    return result ? result.validation.selfIntersections > 0 : false;
  } catch (err) {
    // A check that cannot run must not block a legitimate edit; the cascade's own
    // blockers and the closure figures still guard the write.
    console.warn('[VertexDrag] Self-intersection check could not run; allowing the commit:', err);
    return false;
  }
}

/**
 * Commit a drag: re-reference the beacon in EVERY parcel that shares it.
 *
 * findAffectedParcels returns the edited parcel too (it contains the beacon), so the
 * edited parcel and its sharers go down ONE path -- requirement 4 is satisfied by
 * construction rather than by a second code path that could drift. The Outside Figure
 * is an ordinary land_parcels row and cascades like any other parcel.
 */
async function commitVertexDrag() {
  const index = draggingVertexIndex.value;
  const candidate = snapCandidate.value;
  const parcel = selectedParcel.value;
  const points = selectedParcelPoints.value;
  const draggedName = index !== null ? points[index]?.id : undefined;

  if (index === null || !candidate || !parcel || !draggedName) {
    cancelVertexDrag();
    return;
  }

  // Clear the gesture UI now; every write below is still gated.
  draggingVertexIndex.value = null;
  snapCandidate.value = null;
  dragChipPx.value = null;
  dragCandidates = [];
  dragLngLatById.clear();
  updateTempPolygon([]);
  if (map) map.getCanvas().style.cursor = '';
  renderSelectedVertices();

  isComputing.value = true;
  try {
    const affected = await findAffectedParcels(draggedName);
    if (affected.length === 0) {
      notifyWarning(`Beacon "${draggedName}" is not listed by any saved parcel, so there is nothing to update.`)
      return;
    }

    const plan = planCascade(
      draggedName,
      candidate,
      affected.map(a => ({ id: a.id, designation: a.designation, points: a.capeLoPoints }))
    );

    if (plan.blockers.length > 0) {
      notifyError('Nothing has been written.', {
        title: `Cannot move "${draggedName}" to "${candidate.id}"`,
        details: plan.blockers.map(b => `${b.designation} — ${b.reason}`),
      });
      return;
    }
    if (plan.writes.length === 0) return;   // dropped on itself: silent no-op

    if (substitutionWouldCross(points, index, candidate)) {
      notifyError('Cadastral survey regulation: parcel boundaries must not cross themselves.', {
        title: `Cannot move "${draggedName}" to "${candidate.id}"`,
        details: ['The parcel boundary would cross itself.'],
      });
      return;
    }

    try {
      await showAffectedParcelsConfirm(draggedName, affected, 'edit');
    } catch (e: any) {
      if (e?.message === 'cancelled') {
        console.log('[VertexDrag] Cancelled at the affected-parcels gate — nothing written');
        return;
      }
      throw e;
    }

    const outcome = await rebuildAffectedParcels(affected, {
      kind: 'substitute',
      name: draggedName,
      replacement: candidate,
    });

    const problem = describeCascadeOutcome(outcome);
    if (problem) {
      notifyError(problem, { title: 'Vertex not moved' });
    } else {
      console.log(`[VertexDrag] ✅ "${draggedName}" → "${candidate.id}" in ${outcome.written.length} parcel(s): ${outcome.written.join(', ')}`);
    }
  } catch (err: any) {
    console.error('[VertexDrag] ❌ Failed to commit the drag:', err);
    notifyError(`Failed to move the vertex: ${err?.response?.data?.error || err?.message || 'Unknown error'}`)
  } finally {
    isComputing.value = false;
    renderSelectedVertices();
  }
}

/**
 * Basic geometry helpers for polygon overlap detection (WGS84 coordinates)
 */
type Coord = [number, number];

function orientation(a: Coord, b: Coord, c: Coord): number {
  const value = (b[1] - a[1]) * (c[0] - b[0]) - (b[0] - a[0]) * (c[1] - b[1]);
  if (Math.abs(value) < 1e-12) return 0; // colinear
  return value > 0 ? 1 : 2; // 1: clockwise, 2: counterclockwise
}

function onSegment(a: Coord, b: Coord, c: Coord): boolean {
  return (
    Math.min(a[0], c[0]) - 1e-12 <= b[0] && b[0] <= Math.max(a[0], c[0]) + 1e-12 &&
    Math.min(a[1], c[1]) - 1e-12 <= b[1] && b[1] <= Math.max(a[1], c[1]) + 1e-12
  );
}

function segmentsIntersect(p1: Coord, p2: Coord, q1: Coord, q2: Coord): boolean {
  const o1 = orientation(p1, p2, q1);
  const o2 = orientation(p1, p2, q2);
  const o3 = orientation(q1, q2, p1);
  const o4 = orientation(q1, q2, p2);

  // GIS topology rule: parcels may share boundaries (edges/vertices) but
  // their interiors must be disjoint. We therefore:
  //   - Treat **proper crossings** (one edge cutting through another) as overlap.
  //   - Ignore colinear / shared-edge cases here; those are handled by the
  //     point-in-polygon tests and usually represent contiguous parcels.

  // Proper intersection occurs only when all orientations are non‑colinear
  // and the segments straddle each other.
  if (o1 !== 0 && o2 !== 0 && o3 !== 0 && o4 !== 0 && o1 !== o2 && o3 !== o4) {
    return true;
  }

  // Colinear or endpoint-touching segments are treated as shared boundaries,
  // not as interior overlap.
  return false;
}

/**
 * Calculate the true area-weighted centroid of a polygon using the shoelace formula.
 * A simple vertex average is unreliable for concave or irregular polygons — it can
 * land outside the polygon or inside an adjacent one, causing false-positive overlaps.
 */
function calculateCentroid(polygon: Coord[]): Coord {
  const n = polygon.length - 1; // exclude closing duplicate
  if (n < 3) return [polygon[0][0], polygon[0][1]];

  let area = 0;
  let cx = 0;
  let cy = 0;

  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const cross = polygon[i][0] * polygon[j][1] - polygon[j][0] * polygon[i][1];
    area += cross;
    cx += (polygon[i][0] + polygon[j][0]) * cross;
    cy += (polygon[i][1] + polygon[j][1]) * cross;
  }

  area /= 2;
  if (Math.abs(area) < 1e-12) {
    // Degenerate polygon — fall back to vertex average
    let sx = 0, sy = 0;
    for (let i = 0; i < n; i++) { sx += polygon[i][0]; sy += polygon[i][1]; }
    return [sx / n, sy / n];
  }

  cx /= (6 * area);
  cy /= (6 * area);
  return [cx, cy];
}

/**
 * Sample interior points from a polygon (excluding boundary)
 * Returns points at 25%, 50%, 75% along diagonals
 */
function sampleInteriorPoints(polygon: Coord[]): Coord[] {
  const centroid = calculateCentroid(polygon);
  const points: Coord[] = [centroid];
  
  // Sample points along lines from centroid to vertices
  const n = polygon.length - 1;
  for (let i = 0; i < Math.min(n, 4); i++) {
    const vertex = polygon[i];
    // Point at 50% between centroid and vertex
    points.push([
      (centroid[0] + vertex[0]) / 2,
      (centroid[1] + vertex[1]) / 2
    ]);
  }
  
  return points;
}

/**
 * Check if a point is inside a polygon using ray casting algorithm
 */
function pointInPolygon(point: Coord, polygon: Coord[]): boolean {
  let inside = false;
  const n = polygon.length;
  if (n < 3) return false;

  // First, check if the point lies exactly on any polygon edge.
  // In cadastral topology, points on shared boundaries are not considered
  // "inside" for overlap purposes – they are allowed adjacency.
  for (let i = 0; i < n - 1; i++) {
    if (onSegment(polygon[i], point, polygon[i + 1])) {
      return false;
    }
  }

  // Standard ray-casting algorithm for strict interior test
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = polygon[i][0], yi = polygon[i][1];
    const xj = polygon[j][0], yj = polygon[j][1];

    const intersect = ((yi > point[1]) !== (yj > point[1])) &&
      (point[0] < (xj - xi) * (point[1] - yi) / ((yj - yi) || 1e-12) + xi);
    if (intersect) inside = !inside;
  }

  return inside;
}

/**
 * FOOLPROOF spatial overlap detection using multi-layered validation
 * 
 * Cadastral topology rules:
 * - Parcels may share boundaries (edges/vertices) → ALLOWED
 * - Parcels may not have overlapping interiors → FORBIDDEN
 * 
 * Multi-layered strategy (if ANY layer detects overlap, reject):
 * 1. Containment check (booleanContains)
 * 2. Intersection + area calculation (intersect + area)
 * 3. Point-in-polygon check (sample interior points)
 * 4. Centroid check (is centroid of A inside B or vice versa)
 */
function polygonsOverlap(a: Coord[], b: Coord[]): boolean {
  // Ensure we have at least a triangle (closed ring with duplicate start/end)
  if (a.length < 4 || b.length < 4) {
    console.warn('[MapLibre] ⚠️ Invalid polygon - less than 4 vertices');
    return false;
  }

  console.log('[MapLibre] 🔍 FOOLPROOF overlap check - Multi-layered validation:');
  console.log('  Polygon A:', a.length - 1, 'vertices');
  console.log('  Polygon B:', b.length - 1, 'vertices');

  try {
    // Create Turf polygon features
    const polyA = turfPolygon([a]);
    const polyB = turfPolygon([b]);

    // === LAYER 1: Containment Check ===
    console.log('  [Layer 1] Containment check...');
    let aContainsB = false;
    let bContainsA = false;
    
    try {
      aContainsB = booleanContains(polyA, polyB);
      bContainsA = booleanContains(polyB, polyA);
      console.log('    A contains B:', aContainsB);
      console.log('    B contains A:', bContainsA);

      if (aContainsB || bContainsA) {
        console.error('[MapLibre] ❌ OVERLAP DETECTED [Layer 1]: Containment');
        return true;
      }
    } catch (e) {
      console.warn('    Containment check failed:', e);
    }

    // === LAYER 2: Intersection + Area ===
    console.log('  [Layer 2] Intersection + area check...');
    try {
      const intersection = intersect(featureCollection([polyA, polyB]));
      
      if (intersection) {
        const intersectionArea = area(intersection.geometry as any);
        console.log('    Intersection type:', intersection.geometry.type);
        console.log('    Intersection area:', intersectionArea.toFixed(6), 'm²');

        // Threshold: 1.0 m² — shared-edge floating-point slivers from Turf/WGS84
        // precision are typically 0.001–0.5 m²; genuine interior overlaps on
        // cadastral parcels (smallest ~130 m²) will always exceed this.
        const OVERLAP_THRESHOLD = 1.0;

        if (intersectionArea > OVERLAP_THRESHOLD) {
          console.error(`[MapLibre] ❌ OVERLAP DETECTED [Layer 2]: Intersection area ${intersectionArea.toFixed(6)} m² > ${OVERLAP_THRESHOLD} m²`);
          return true;
        }
        console.log('    Intersection area below threshold (shared boundary)');
      } else {
        console.log('    No intersection geometry');
      }
    } catch (e) {
      console.warn('    Intersection check failed:', e);
    }

    // === LAYER 3: Point-in-Polygon Check (Sample Interior Points) ===
    // Guard: only treat a sampled point as an overlap witness if it is strictly
    // inside its own polygon. Midpoints toward shared-boundary vertices can drift
    // across the shared edge into the adjacent parcel, giving false positives.
    console.log('  [Layer 3] Point-in-polygon check...');
    try {
      const interiorPointsA = sampleInteriorPoints(a);
      for (const point of interiorPointsA) {
        if (pointInPolygon(point, a) && pointInPolygon(point, b)) {
          console.error('[MapLibre] ❌ OVERLAP DETECTED [Layer 3]: Interior point of A is inside B');
          console.error('    Point:', point);
          return true;
        }
      }

      const interiorPointsB = sampleInteriorPoints(b);
      for (const point of interiorPointsB) {
        if (pointInPolygon(point, b) && pointInPolygon(point, a)) {
          console.error('[MapLibre] ❌ OVERLAP DETECTED [Layer 3]: Interior point of B is inside A');
          console.error('    Point:', point);
          return true;
        }
      }
      console.log('    No interior points overlap');
    } catch (e) {
      console.warn('    Point-in-polygon check failed:', e);
    }

    // === LAYER 4: Centroid Check ===
    // Guard: only use a centroid as a witness if it lies inside its own polygon.
    // Concave polygons can produce centroids outside the polygon boundary, which
    // would give a false positive when tested against an adjacent parcel.
    console.log('  [Layer 4] Centroid check...');
    try {
      const centroidA = calculateCentroid(a);
      const centroidB = calculateCentroid(b);

      const centroidAInOwnPolygon = pointInPolygon(centroidA, a);
      const centroidBInOwnPolygon = pointInPolygon(centroidB, b);

      if (centroidAInOwnPolygon && pointInPolygon(centroidA, b)) {
        console.error('[MapLibre] ❌ OVERLAP DETECTED [Layer 4]: Centroid of A is inside B');
        return true;
      }
      if (!centroidAInOwnPolygon) {
        console.warn('    Centroid of A is outside its own polygon (concave shape) — skipping cross-test');
      }

      if (centroidBInOwnPolygon && pointInPolygon(centroidB, a)) {
        console.error('[MapLibre] ❌ OVERLAP DETECTED [Layer 4]: Centroid of B is inside A');
        return true;
      }
      if (!centroidBInOwnPolygon) {
        console.warn('    Centroid of B is outside its own polygon (concave shape) — skipping cross-test');
      }

      console.log('    Centroids are not inside opposite polygons');
    } catch (e) {
      console.warn('    Centroid check failed:', e);
    }

    console.log('[MapLibre] ✅ NO OVERLAP - All 4 validation layers passed');
    return false;

  } catch (error) {
    console.error('[MapLibre] ❌ CRITICAL ERROR in overlap check:', error);
    console.error('  Polygon A:', a);
    console.error('  Polygon B:', b);
    // FAIL SAFE: On critical error, BLOCK to prevent data corruption
    console.error('[MapLibre] ⚠️ FAIL-SAFE: Blocking parcel due to validation error');
    return true; // Changed from false to true - block on error
  }
}

/**
 * Add completed parcel polygon to map
 */
function addCompletedParcelToMap(parcel: Parcel) {
  if (!map || !parcelsSource || !parcel.areaResult) return;
  
  // Transform points to WGS84
  const loZone = workflowState?.projectInfo?.centralMeridian || 31;
  const wgs84Points = capeLoArrayToWGS84(parcel.points.map(p => ({
    id: p.id,
    x: p.x,
    y: p.y
  })), loZone);
  
  // Create closed polygon coordinates
  const coordinates = wgs84Points.map(p => [p.lng, p.lat]);
  coordinates.push(coordinates[0]); // Close the polygon
  
  // Get existing features
  const currentData = parcelsSource._data as any;
  const features = currentData.features || [];
  
  // Get status from savedParcels or default to 'draft'
  const savedParcel = savedParcels.value.get(parcel.designation);
  const parcelStatus = savedParcel?.status || 'draft';
  
  // Add new parcel
  features.push({
    type: 'Feature',
    geometry: {
      type: 'Polygon',
      coordinates: [coordinates]
    },
    properties: {
      designation: parcel.designation,
      area: formatArea(parcel.areaResult.area),
      status: parcelStatus,  // Include status for color coding
      closureRatio: Math.round(calculateClosureRatio(parcel)),
      closureError: (Math.sqrt((parcel.areaResult.residuals?.sumDy || 0)**2 + (parcel.areaResult.residuals?.sumDx || 0)**2)).toFixed(3)
    }
  });
  
  parcelsSource.setData({
    type: 'FeatureCollection',
    features
  });
  
  // Clear any previous overlap highlight now that a parcel was successfully added
  overlapMessage.value = null;
  if (overlapSource) {
    overlapSource.setData({ type: 'FeatureCollection', features: [] });
  }

  console.log(`[MapLibre] ✅ Added parcel ${parcel.designation} to map`);
}

/**
 * Regenerate Calculations Part 1 PDF with area computation results appended
 */
async function regenerateCalculationsPart1WithAreas() {
  try {
    console.log('[MapLibre] 📄 Regenerating Calculations Part 1 with area computation results...');
    
    // Use coordinatePoints that are already loaded in this component
    if (coordinatePoints.value.length === 0) {
      notifyWarning('No coordinate points found. Please ensure coordinates are loaded from Calculations Part 1.')
      return;
    }
    
    console.log(`[MapLibre] Using ${coordinatePoints.value.length} coordinate points for PDF generation`);
    
    // Convert coordinate points to SurveyPoint format
    const surveyPoints: SurveyPoint[] = coordinatePoints.value.map((coord: any) => ({
      pointId: coord.id,
      y: coord.y,
      x: coord.x,
      status: coord.status || 'P',
      description: coord.description || '',
      surveyDate: coord.surveyDate || undatedPointDate(coordinatePoints.value, workflowState?.surveyorInfo?.surveyDate)
    }));
    
    // Get surveyor info
    const surveyorInfo = {
      name: workflowState.surveyorInfo?.landSurveyor || '',
      licenseNumber: workflowState.surveyorInfo?.licenseNumber || '',
      firm: workflowState.surveyorInfo?.firm || '',
      address: workflowState.surveyorInfo?.address || '',
      surveyDate: workflowState.surveyorInfo?.surveyDate || '',
      surveyDateEnd: workflowState.surveyorInfo?.surveyDateEnd || '',
      projectTitle: workflowState.surveyorInfo?.surveyOf || workflowState.projectInfo?.projectName || '',
      assistedBy: workflowState.surveyorInfo?.assistedBy || '',
      instruments: workflowState.surveyorInfo?.instruments || '',
      instrumentDescription: workflowState.surveyorInfo?.instrumentDescription || '',
      instrumentBaseSerial: workflowState.surveyorInfo?.instrumentBaseSerial || '',
      instrumentRoverSerial: workflowState.surveyorInfo?.instrumentRoverSerial || '',
    };
    
    // Generate Calculations Part 1 PDF
    const generator = new CalculationsPart1Generator();
    const result = await generator.generateCalculationsPart1PDF(
      surveyPoints, surveyorInfo, undefined, false, [], {}, undefined, [], [],
      { loZone: workflowState?.projectInfo?.centralMeridian },
    );
    if (!('pdf' in result)) {
      throw new Error('Calculations Part 1 generation returned measurement mode output unexpectedly');
    }
    
    // TODO: Append area computation results to the PDF
    // For now, just download the base PDF
    const url = URL.createObjectURL(result.pdf);
    const link = document.createElement('a');
    link.href = url;
    const filename = `Calculations_Part1_with_Areas_${surveyorInfo.projectTitle.replace(/\s+/g, '_')}_${new Date().toISOString().split('T')[0]}.pdf`;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    
    console.log('[MapLibre] ✅ Calculations Part 1 PDF regenerated successfully');
    notifySuccess(`Calculations Part 1 PDF regenerated: ${filename}`, { details: ['Area computation results will be added in a future update.'] });
    
  } catch (error: any) {
    console.error('[MapLibre] ❌ Failed to regenerate Calculations Part 1:', error);
    console.error('[MapLibre] Error details:', error.message, error.stack);
    notifyFailure('Failed to regenerate Calculations Part 1', error);
  }
}

/**
 * Save all parcels to database (finalize draft parcels) and regenerate Calculations Part 1 with areas
 */
async function saveAllParcels() {
  if (!workflowState?.projectInfo?.projectId) {
    notifyWarning('No project selected. Please select a project first.')
    return;
  }
  
  // Get all draft parcels that have been saved
  const draftParcelIds = Array.from(savedParcels.value.values())
    .filter(p => p.status === 'draft')
    .map(p => p.id);
  
  if (draftParcelIds.length === 0) {
    notifyWarning('No draft parcels to finalize. All parcels are already finalized.')
    return;
  }
  
  try {
    isSaving.value = true;
    console.log(`[MapLibre] 💾 Finalizing ${draftParcelIds.length} draft parcels...`);
    
    // Step 1: Finalize parcels in database
    const finalizedParcels = await finalizeLandParcels(draftParcelIds);
    
    // Update local state
    for (const finalizedParcel of finalizedParcels) {
      const saved = savedParcels.value.get(finalizedParcel.designation || finalizedParcel.stand);
      if (saved) {
        saved.status = 'finalized';
        saved.finalized_at = finalizedParcel.finalized_at || new Date().toISOString();
      }
    }
    
    console.log(`[MapLibre] ✅ Finalized ${finalizedParcels.length} parcels`);
    
    // Step 2: Regenerate Calculations Part 1 with area computation results
    const shouldRegeneratePDF = await confirmDialog({
      title: `Finalized ${finalizedParcels.length} parcel(s)`,
      message: 'Regenerate Calculations Part 1 with the area computation results?',
      confirmLabel: 'Regenerate PDF',
      cancelLabel: 'Skip',
    });
    
    if (shouldRegeneratePDF) {
      await regenerateCalculationsPart1WithAreas();
    } else {
      notifySuccess(`Parcels finalized successfully!\n\nYou can regenerate the PDF later from the workflow.`)
    }
    
  } catch (error) {
    console.error('[MapLibre] ❌ Failed to finalize parcels:', error);
    notifyError('Failed to finalize parcels. Please try again.')
  } finally {
    isSaving.value = false;
  }
}

/**
 * Delete a saved parcel from database
 */
async function deleteSavedParcel(dbParcel: any) {
  const designation = dbParcel.designation || dbParcel.stand;
  
  // Confirmation dialog
  const confirmed = await confirmDialog({
    title: 'Delete parcel from the database?',
    message:
      `Designation: ${designation}\n` +
      `Status: ${dbParcel.status}\n` +
      `Area: ${(dbParcel.area_m2 || 0).toFixed(2)} m²\n\n` +
      'This permanently deletes the parcel and cannot be undone.',
    confirmLabel: 'Delete parcel',
    cancelLabel: 'Keep parcel',
    tone: 'danger',
  });
  
  if (!confirmed) {
    console.log('[MapLibre] 🚫 Delete cancelled by user');
    return;
  }
  
  try {
    console.log(`[MapLibre] 🗑️ Deleting saved parcel: ${designation} (ID: ${dbParcel.id})`);
    
    // Delete from database
    await deleteLandParcel(dbParcel.id);
    savedParcels.value.delete(designation);
    existingParcelIds.value.delete(designation);
    console.log(`[MapLibre] ✅ Deleted parcel ${designation} from database`);
    
    // Refresh map display
    await refreshParcelsFromDatabase();
    
    notifySuccess(`Parcel "${designation}" deleted successfully`)
    
  } catch (error: any) {
    console.error('[MapLibre] ❌ Failed to delete parcel:', error);
    notifyError(`Failed to delete parcel: ${error.message || 'Unknown error'}`)
  }
}

/**
 * Resolve the DB row (if any) that backs an in-memory parcel whose designation
 * is `designation`, across every place a saved parcel can be tracked.
 *
 * `savedParcels` is keyed differently on different code paths — the loader uses
 * `designation || stand` (:5239), the PDF export re-hydrates it with
 * `stand || designation` (:7031) — and there are legacy rows where the two
 * fields differ. A delete that only looks up the exact designation key can miss
 * the row, silently turning a "delete" into a map-only removal. When that
 * happens the land_parcels row survives, and re-digitizing the same parcel then
 * fails the backend duplicate check ("Identical polygon already exists … /
 * ❌ Cannot save …"). This lookup tries the direct key first, then any key whose
 * designation/stand matches case-insensitively, then the existingParcelIds map.
 */
function findSavedParcelByDesignation(
  designation: string
): { parcel: { id: number } | any; keys: string[] } | null {
  const norm = (s: unknown) => String(s ?? '').trim().toLowerCase();
  const target = norm(designation);
  if (!target) return null;

  const direct = savedParcels.value.get(designation);
  if (direct) return { parcel: direct, keys: [designation] };

  const keys: string[] = [];
  let found: any = null;
  for (const [key, value] of savedParcels.value.entries()) {
    if (norm(key) === target || norm(value.designation) === target || norm(value.stand) === target) {
      keys.push(key);
      if (!found) found = value;
    }
  }
  if (found) return { parcel: found, keys };

  const directId = existingParcelIds.value.get(designation);
  if (directId) return { parcel: { id: directId }, keys: [designation] };

  for (const [key, id] of existingParcelIds.value.entries()) {
    if (norm(key) === target) return { parcel: { id }, keys: [key] };
  }

  return null;
}

/**
 * Delete a parcel with confirmation (in-memory parcels)
 */
async function deleteParcelConfirm(parcel: Parcel) {
  // Resolve the saved parcel from the database (if it exists). Keyed lookup
  // alone is not enough: savedParcels keys drift between the loader, the
  // auto-save path and the PDF export's re-hydration, so fall back to a scan.
  const found = findSavedParcelByDesignation(parcel.designation);
  
  // Confirmation dialog
  const confirmed = await confirmDialog({
    title: 'Delete parcel?',
    message:
      `Designation: ${parcel.designation}\n` +
      `Area: ${parcel.areaResult ? formatArea(parcel.areaResult.area) : 'N/A'}\n` +
      (found?.parcel?.id ? `Database ID: ${found.parcel.id}\n` : ``) +
      '\nThis cannot be undone.',
    confirmLabel: 'Delete parcel',
    cancelLabel: 'Keep parcel',
    tone: 'danger',
  });
  
  if (!confirmed) {
    console.log('[MapLibre] 🚫 Delete cancelled by user');
    return;
  }
  
  try {
    console.log(`[MapLibre] 🗑️ Deleting parcel: ${parcel.designation}`);
    
    // Delete from database if there is a row behind this parcel. A parcel that
    // was only ever drawn in-memory (never auto-saved) has no row and is handled
    // below as a local-only removal.
    if (found?.parcel?.id) {
      const dbId = Number(found.parcel.id);
      await deleteLandParcel(dbId);
      
      // Drop EVERY tracking key that points at this row, not just the one the
      // designation lookup happened to hit — stale keys here are exactly what
      // makes a later re-digitize look like the deleted parcel still exists.
      const obsoleteKeys = new Set<string>(found.keys);
      for (const [key, value] of savedParcels.value.entries()) {
        if (value?.id !== undefined && Number(value.id) === dbId) obsoleteKeys.add(key);
      }
      obsoleteKeys.forEach(key => savedParcels.value.delete(key));
      existingParcelIds.value = new Map(
        [...existingParcelIds.value.entries()].filter(([, id]) => Number(id) !== dbId)
      );
      
      console.log(`[MapLibre] ✅ Deleted parcel ${parcel.designation} from database (ID: ${dbId})`);
    } else {
      console.warn(
        `[MapLibre] ⚠️ Parcel ${parcel.designation} has no saved DB row — removing locally only`
      );
    }
    
    // Remove from local parcels array (normalized match so a case/space variant
    // of the designation cannot linger in the list and trip the duplicate guard)
    const norm = (s: unknown) => String(s ?? '').trim().toLowerCase();
    const target = norm(parcel.designation);
    const index = parcels.value.findIndex(p => norm(p.designation) === target);
    if (index !== -1) {
      parcels.value.splice(index, 1);
      console.log(`[MapLibre] ✅ Removed parcel ${parcel.designation} from local array`);
    }
    
    // Remove from map — by designation AND by DB id, so a feature that carried a
    // different property casing cannot survive as a ghost overlap source.
    if (parcelsSource) {
      const currentData = (parcelsSource as any)._data as any;
      const dbId = found?.parcel?.id !== undefined ? Number(found.parcel.id) : null;
      const features = (currentData?.features || []).filter(
        (f: any) =>
          norm(f.properties?.designation) !== target &&
          (dbId === null || f.properties?.id === undefined || Number(f.properties.id) !== dbId)
      );
      
      parcelsSource.setData({
        type: 'FeatureCollection',
        features: features
      });
      
      console.log(`[MapLibre] ✅ Removed parcel ${parcel.designation} from map`);
    }
    
    console.log(`[MapLibre] ✅ Successfully deleted parcel: ${parcel.designation}`);
    
  } catch (error: any) {
    console.error('[MapLibre] ❌ Failed to delete parcel:', error);
    notifyError(`Failed to delete parcel ${parcel.designation}.\n\nError: ${error?.response?.data?.error || error.message || 'Unknown error'}`)
  }
}

/**
 * Compute residuals (traverse closure data) from Cape Lo points
 * Used for QGIS-digitized parcels that don't have residuals in metadata
 * 
 * IMPORTANT: This computes traverse data (bearing & distance between beacons)
 * NOT absolute coordinate differences. The dy/dx represent the vector components
 * of the traverse line, which are used for closure error calculations.
 */
function computeResidualsFromPoints(points: any[]): any {
  if (!points || points.length < 3) {
    return { edges: [] };
  }
  
  const edges: any[] = [];
  
  // First, compute the centroid for reference (optional, for consistency)
  let sumY = 0, sumX = 0;
  points.forEach(p => {
    sumY += p.y;
    sumX += p.x;
  });
  const centroidY = sumY / points.length;
  const centroidX = sumX / points.length;
  
  for (let i = 0; i < points.length; i++) {
    const fromPoint = points[i];
    const toPoint = points[(i + 1) % points.length];
    
    // Calculate the vector from fromPoint to toPoint
    // These are the actual traverse measurements (in meters)
    const dy = toPoint.y - fromPoint.y;  // Westing difference (Y in Cape Lo)
    const dx = toPoint.x - fromPoint.x;  // Southing difference (X in Cape Lo)
    const distance = Math.sqrt(dy * dy + dx * dx);
    
    // Calculate bearing (azimuth) in degrees
    // CRITICAL: Gauss Lo (Cape Lo) is SOUTH-ORIENTED
    // Bearing is measured clockwise from South: atan2(dY, dX)
    // This matches SurveyPlanMapView.vue for consistency
    let bearing = Math.atan2(dy, dx) * (180 / Math.PI);
    if (bearing < 0) bearing += 360;
    
    edges.push({
      from: fromPoint.id,
      to: toPoint.id,
      distance: distance,
      bearingRoundedDeg: bearing,
      // dy and dx are the vector components (not absolute coordinates)
      // These are used for closure error calculation: Σdy should ≈ 0, Σdx should ≈ 0
      dy: dy,
      dx: dx
    });
  }
  
  return { edges };
}

/**
 * Export Comprehensive Document (SGO Format)
 * Uses two-pass generation to create complete document with all cross-references:
 * 1. Cover Page (Letter + Project Info)
 * 2. Field Book (E1-E99) [placeholder for now]
 * 3. Coordinate List (100-XXX) with cross-references
 * 4. Calculation Sheets (XXX+1+) with cross-references
 * 5. Area & Consistency (continues from Calculations)
 */
async function exportAreaConsistencyPDF() {
  // Declared here, at the function's top, NOT inside the try below: the
  // coordinate-points fallback further down needs it too, and a `const` inside
  // the try block is out of scope by the time that line runs -- a
  // ReferenceError, not an undefined value. `.catch()` could not rescue it
  // either, since `Number(projectId)` is evaluated before the call it guards.
  const projectId = workflowState?.projectInfo?.projectId;

  // ⭐ FIRST: Load all parcels from database to ensure we have complete data
  console.log('[MapLibre] 📥 Loading all parcels from database before PDF generation...');
  
  try {
    if (!projectId) {
      notifyWarning('No project selected. Please select a project first.')
      return;
    }
    
    // Load all parcels from database
    const response = await listLandParcels(projectId);
    console.log('[MapLibre] 📊 Loaded', response.length, 'parcels from database');
    
    // Update savedParcels map
    response.forEach((dbParcel: any) => {
      savedParcels.value.set(dbParcel.designation || dbParcel.stand, dbParcel);
    });
    
  } catch (error) {
    console.error('[MapLibre] ❌ Error loading parcels from database:', error);
    notifyError('Failed to load parcels from database. Please try again.')
    return;
  }
  
  // ⭐ Include ALL parcels: both in-memory (parcels.value) AND saved parcels from database
  // This ensures the PDF includes all parcels, not just the ones digitized in this session
  const allParcels: Parcel[] = [];
  
  // Coordinate points for the shared geometry-matching fallback (beacon names)
  let coordinatePointsForPDF: any[] = mapPoints.value || [];
  if (!coordinatePointsForPDF.length) {
    coordinatePointsForPDF = await listCoordinatePoints(Number(projectId)).catch(() => []);
  }
  
  // Add in-memory parcels (currently digitized)
  parcels.value.forEach(p => {
    if (p.areaResult) {
      allParcels.push(p);
    }
  });
  
  // Add saved parcels from database that aren't already in memory
  // Use for...of to support async operations
  for (const [designation, dbParcel] of savedParcels.value.entries()) {
    console.log(`[MapLibre] 🔍 Processing parcel ${dbParcel.stand} (designation: ${designation})`);
    
    // Check if this is a QGIS parcel (no metadata points)
    const isQGISParcel = !dbParcel.metadata?.cape_lo_points || dbParcel.metadata.cape_lo_points.length === 0;
    console.log(`[MapLibre] 🔍 Parcel ${dbParcel.stand} - is QGIS parcel:`, isQGISParcel);
    
    // Check if this parcel is already in the in-memory list
    const existsInMemory = allParcels.some(p => p.designation === designation);
    console.log(`[MapLibre] 🔍 Parcel ${dbParcel.stand} - exists in memory:`, existsInMemory);
    
    // For QGIS parcels, ALWAYS reconstruct from DB to ensure residuals are computed
    // For UI parcels, only add if not already in memory
    if (!existsInMemory || isQGISParcel) {
      if (existsInMemory && isQGISParcel) {
        console.log(`[MapLibre] 🔄 Replacing in-memory QGIS parcel ${dbParcel.stand} with DB version (to compute residuals)`);
        // Remove the incomplete in-memory version
        const index = allParcels.findIndex(p => p.designation === designation);
        if (index !== -1) {
          allParcels.splice(index, 1);
        }
      }
      // Reconstruct the parcel from its base-map record. The digitized map is the
      // single source of truth: metadata.cape_lo_points verbatim when fresh, QGIS
      // vertex labels next, geometry matching last — identical to Survey Plan and
      // Servitudes, so the PDF can never diverge from the digital parcels.
      const surveyParcel = await parcelFromBaseRecord(asBaseMapParcel(dbParcel), coordinatePointsForPDF);

      if (!surveyParcel) {
        console.warn(`[MapLibre] ⚠️ Skipping parcel ${dbParcel.stand} - no points derivable for PDF`);
        continue;
      }

      const reconstructedParcel: Parcel = {
        id: dbParcel.id?.toString() || '',
        designation: surveyParcel.designation,
        points: surveyParcel.points,
        areaResult: surveyParcel.areaResult,
      };

      console.log(`[MapLibre] 📦 Loaded parcel ${dbParcel.stand} from DB (digitized map = source of truth)`);
      allParcels.push(reconstructedParcel);
      console.log(`[MapLibre] ✅ Added parcel ${dbParcel.stand} to allParcels array`);
    } else {
      console.log(`[MapLibre] ⏭️ Skipping parcel ${dbParcel.stand} - already exists in memory`);
    }
  }
  
  const computedParcels = allParcels;

  console.log('[MapLibre] 🔧 Recomputing residuals for all parcels before PDF generation...');
  for (const parcel of computedParcels) {
    const beforeArea = parcel.areaResult?.area?.abs_m2 || 0;
    console.log(`[MapLibre] 📊 BEFORE recompute - ${parcel.designation}: ${beforeArea.toFixed(2)} m²`);
    console.log(`[MapLibre] 📍 Points for ${parcel.designation}:`, parcel.points.length, 'points');
    console.log(`[MapLibre] 📍 First point:`, parcel.points[0]);
    console.log(`[MapLibre] 📍 Second point:`, parcel.points[1]);
    
    try {
      const resp = await areaCompute({
        points: parcel.points.map((p: any) => ({ y: p.y, x: p.x, id: p.id, name: p.id })), // CRITICAL FIX: No swap needed - both use Cape Lo (Y=Westing, X=Southing)
        includeResiduals: true,
        roundMetersDecimals: 2,
        roundHectaresDecimals: 4
      });
      const afterArea = resp?.area?.abs_m2 || 0;
      console.log(`[MapLibre] 📊 AFTER recompute - ${parcel.designation}: ${afterArea.toFixed(2)} m²`);
      console.log(`[MapLibre] 📊 Area change: ${beforeArea.toFixed(2)} → ${afterArea.toFixed(2)} m² (${afterArea === 0 ? '❌ ZERO!' : '✅'})`);
      parcel.areaResult = resp as any;
    } catch (err) {
      console.warn(`[MapLibre] ⚠️ Failed to recompute residuals for ${parcel.designation}:`, err);
    }
  }
  
  console.log('[MapLibre] 📊 Final parcels array:', computedParcels.map(p => p.designation).join(', '));
  
  if (computedParcels.length === 0) {
    notifySuccess('No computed parcels found. Please wait for area computation to complete or load parcels from database.')
    return;
  }
  
  // ========== BEACON LABEL GENERATION ==========
  // Generate intelligent beacon labels (suffix letters inside parcels, full names outside)
  // This matches the logic from SurveyPlanMapView.vue and backend surveyPlanPreview.js
  console.log('[MapLibre] 🏷️ Generating beacon labels...');
  
  beaconLabels.value = [];
  
  // Helper: Check if point is inside polygon
  function isPointInPolygon(point: { y: number; x: number }, vertices: Array<{ y: number; x: number }>): boolean {
    let inside = false;
    for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
      const yi = vertices[i].y, xi = vertices[i].x;
      const yj = vertices[j].y, xj = vertices[j].x;
      
      const intersect = ((yi > point.y) !== (yj > point.y)) &&
        (point.x < (xj - xi) * (point.y - yi) / (yj - yi) + xi);
      
      if (intersect) inside = !inside;
    }
    return inside;
  }
  
  // Helper: Calculate minimum distance from point to polygon edges
  function distanceToPolygonEdge(point: { y: number; x: number }, vertices: Array<{ y: number; x: number }>) {
    let minDistance = Infinity;
    
    for (let i = 0; i < vertices.length; i++) {
      const j = (i + 1) % vertices.length;
      const x1 = vertices[i].x, y1 = vertices[i].y;
      const x2 = vertices[j].x, y2 = vertices[j].y;
      
      const A = point.x - x1;
      const B = point.y - y1;
      const C = x2 - x1;
      const D = y2 - y1;
      
      const dot = A * C + B * D;
      const lenSq = C * C + D * D;
      let param = -1;
      
      if (lenSq !== 0) {
        param = dot / lenSq;
      }
      
      let xx, yy;
      
      if (param < 0) {
        xx = x1;
        yy = y1;
      } else if (param > 1) {
        xx = x2;
        yy = y2;
      } else {
        xx = x1 + param * C;
        yy = y1 + param * D;
      }
      
      const dx = point.x - xx;
      const dy = point.y - yy;
      const distance = Math.sqrt(dx * dx + dy * dy);
      
      minDistance = Math.min(minDistance, distance);
    }
    
    return minDistance;
  }
  
  // Helper: Calculate polygon centroid
  function calculateCentroid(vertices: Array<{ y: number; x: number }>) {
    let sumY = 0, sumX = 0;
    for (const v of vertices) {
      sumY += v.y;
      sumX += v.x;
    }
    return { y: sumY / vertices.length, x: sumX / vertices.length };
  }
  
  // Helper: Calculate adaptive font size based on parcel geometry
  // Ensures label doesn't exceed 50% of parcel white space
  function calculateAdaptiveFontSize(
    parcelVertices: Array<{ y: number; x: number }>,
    labelText: string,
    minFontSize = 1.5,
    maxFontSize = 4.0
  ) {
    // Calculate parcel area using shoelace formula
    let area = 0;
    for (let i = 0; i < parcelVertices.length; i++) {
      const j = (i + 1) % parcelVertices.length;
      area += parcelVertices[i].y * parcelVertices[j].x;
      area -= parcelVertices[j].y * parcelVertices[i].x;
    }
    area = Math.abs(area) / 2;
    
    // Calculate minimum width (narrowest dimension)
    let minWidth = Infinity;
    for (let i = 0; i < parcelVertices.length; i++) {
      const j = (i + 1) % parcelVertices.length;
      const dy = parcelVertices[j].y - parcelVertices[i].y;
      const dx = parcelVertices[j].x - parcelVertices[i].x;
      const edgeLength = Math.sqrt(dy * dy + dx * dx);
      
      for (let k = 0; k < parcelVertices.length; k++) {
        if (k === i || k === j) continue;
        const A = parcelVertices[k].y - parcelVertices[i].y;
        const B = parcelVertices[k].x - parcelVertices[i].x;
        const perpDist = Math.abs(A * dx - B * dy) / edgeLength;
        minWidth = Math.min(minWidth, perpDist);
      }
    }
    
    // Font size constraints based on geometry
    // 1. Label shouldn't exceed 50% of parcel area
    const maxLabelArea = area * 0.5;
    const textLength = labelText.length;
    const fontSizeFromArea = Math.sqrt(maxLabelArea / (0.7 * textLength * 1.5));
    
    // 2. Label width shouldn't exceed 70% of minimum parcel width
    const maxLabelWidth = minWidth * 0.7;
    const fontSizeFromWidth = maxLabelWidth / (0.7 * textLength);
    
    // Use the more restrictive constraint
    let fontSize = Math.min(fontSizeFromArea, fontSizeFromWidth);
    
    // Clamp to min/max bounds
    fontSize = Math.max(minFontSize, Math.min(maxFontSize, fontSize));
    
    return fontSize;
  }
  
  // Helper: Estimate label dimensions based on text length and font size
  function estimateLabelDimensions(text: string, fontSize: number) {
    // More accurate character width: 0.7 * fontSize
    const charWidth = 0.7 * fontSize;
    const width = text.length * charWidth;
    // Height: 1.5 * fontSize
    const height = 1.5 * fontSize;
    return { width, height };
  }
  
  // Helper: Check if label bounding box is wholly within polygon
  function isLabelBoundingBoxInPolygon(
    centerY: number,
    centerX: number,
    labelWidth: number,
    labelHeight: number,
    vertices: Array<{ y: number; x: number }>
  ) {
    const halfWidth = labelWidth / 2;
    const halfHeight = labelHeight / 2;
    
    const corners = [
      { y: centerY - halfHeight, x: centerX - halfWidth },
      { y: centerY - halfHeight, x: centerX + halfWidth },
      { y: centerY + halfHeight, x: centerX - halfWidth },
      { y: centerY + halfHeight, x: centerX + halfWidth }
    ];
    
    for (const corner of corners) {
      if (!isPointInPolygon(corner, vertices)) {
        return false;
      }
    }
    
    return true;
  }
  
  // Helper: Get minimum distance from label bounding box to polygon edges
  function getLabelBoundingBoxClearance(
    centerY: number,
    centerX: number,
    labelWidth: number,
    labelHeight: number,
    vertices: Array<{ y: number; x: number }>
  ) {
    const halfWidth = labelWidth / 2;
    const halfHeight = labelHeight / 2;
    
    const corners = [
      { y: centerY - halfHeight, x: centerX - halfWidth },
      { y: centerY - halfHeight, x: centerX + halfWidth },
      { y: centerY + halfHeight, x: centerX - halfWidth },
      { y: centerY + halfHeight, x: centerX + halfWidth }
    ];
    
    let minClearance = Infinity;
    for (const corner of corners) {
      const clearance = distanceToPolygonEdge(corner, vertices);
      minClearance = Math.min(minClearance, clearance);
    }
    
    return minClearance;
  }
  
  // Helper: Find optimal label position near beacon but inside polygon
  // Position label towards parcel centroid with clear offset from beacon circle
  // Ensures entire label bounding box is wholly within parcel boundaries
  // Uses adaptive font sizing based on parcel geometry
  function findLabelPositionInPolygon(
    beaconY: number, 
    beaconX: number, 
    vertices: Array<{ y: number; x: number }>,
    labelText = 'A',
    offsetDistance = 4.0, 
    minClearance = 2.0
  ) {
    // Calculate parcel centroid
    const centroid = calculateCentroid(vertices);
    
    // Calculate adaptive font size for this parcel
    const fontSize = calculateAdaptiveFontSize(vertices, labelText);
    
    // Estimate label dimensions with adaptive font size
    const labelDims = estimateLabelDimensions(labelText, fontSize);
    
    // Calculate direction from beacon to centroid
    const dy = centroid.y - beaconY;
    const dx = centroid.x - beaconX;
    const distToCentroid = Math.sqrt(dx * dx + dy * dy);
    
    // Primary direction: towards centroid
    const primaryAngle = Math.atan2(dy, dx) * 180 / Math.PI;
    
    // Try angles: primary direction first, then nearby angles, then fallback to all directions
    const angles = [
      primaryAngle,
      primaryAngle + 30,
      primaryAngle - 30,
      primaryAngle + 45,
      primaryAngle - 45,
      primaryAngle + 60,
      primaryAngle - 60,
      primaryAngle + 90,
      primaryAngle - 90,
      45, 135, 225, 315, 0, 90, 180, 270 // Fallback to standard angles
    ];
    
    for (const angle of angles) {
      const radians = angle * Math.PI / 180;
      const labelY = beaconY + offsetDistance * Math.sin(radians);
      const labelX = beaconX + offsetDistance * Math.cos(radians);
      
      // Check if entire label bounding box is inside polygon
      if (isLabelBoundingBoxInPolygon(labelY, labelX, labelDims.width, labelDims.height, vertices)) {
        // Check if label bounding box has sufficient clearance from edges
        const clearance = getLabelBoundingBoxClearance(labelY, labelX, labelDims.width, labelDims.height, vertices);
        
        if (clearance >= minClearance) {
          return { y: labelY, x: labelX, offset: offsetDistance, clearance: clearance };
        }
      }
    }
    
    // If no position with full clearance found, try smaller offset
    if (offsetDistance > 2.0) {
      return findLabelPositionInPolygon(beaconY, beaconX, vertices, labelText, offsetDistance * 0.75, minClearance);
    }
    
    // If still no luck, reduce clearance requirement
    if (minClearance > 1.5) {
      return findLabelPositionInPolygon(beaconY, beaconX, vertices, labelText, 4.5, minClearance * 0.6);
    }
    
    // Last resort: find best position even with minimal clearance
    let bestPos = { y: beaconY, x: beaconX, offset: 0, clearance: 0 };
    let maxClearance = 0;
    
    for (const angle of angles) {
      const radians = angle * Math.PI / 180;
      const labelY = beaconY + 2.0 * Math.sin(radians);
      const labelX = beaconX + 2.0 * Math.cos(radians);
      
      if (isLabelBoundingBoxInPolygon(labelY, labelX, labelDims.width, labelDims.height, vertices)) {
        const clearance = getLabelBoundingBoxClearance(labelY, labelX, labelDims.width, labelDims.height, vertices);
        if (clearance > maxClearance) {
          maxClearance = clearance;
          bestPos = { y: labelY, x: labelX, offset: 2.0, clearance: clearance };
        }
      }
    }
    
    return bestPos;
  }
  
  // Build a set of all digitized parcel designations for quick lookup
  const digitizedStands = new Set(computedParcels.map(p => p.designation));
  
  // Track which beacons have already been labeled (topologically-aware labeling)
  const labeledBeacons = new Set<string>();
  
  // TOPOLOGICALLY-AWARE LABELING: Each beacon is labeled only once
  // Strategy:
  // 1. For standard beacons (e.g., "1464A", "1464An"): Label in parent parcel (matching prefix)
  // 2. For non-standard beacons: Label in first parcel encountered
  
  computedParcels.forEach(parcel => {
    parcel.points.forEach((point: any) => {
      const beaconName = point.id;
      
      // CRITICAL: Skip if this beacon has already been labeled
      if (labeledBeacons.has(beaconName)) {
        return; // Topologically-aware: no duplicate labels
      }
      
      // Parse beacon name via the shared rule (Part 4 site #6)
      // Examples: "1425A" -> stand: "1425", suffix: "A"
      //           "1464An" -> stand: "1464", suffix: "An"
      //           "2474a" -> stand: "2474", suffix: "A"
      //           "2474AB" -> stand: "2474", suffix: "AB"
      const beaconParts = splitBeaconName(beaconName);
      
      if (beaconParts) {
        // STANDARD BEACON NAMING
        const beaconStand = beaconParts.prefix;
        const suffix = labelParts(beaconName).suffix;
        
        // TOPOLOGICAL RULE: Only label beacon in its parent parcel (matching prefix)
        if (beaconStand !== parcel.designation) {
          return; // This is not the parent parcel, skip
        }
        
        // This is the parent parcel - label with suffix only
        const labelPos = findLabelPositionInPolygon(point.y, point.x, parcel.points, suffix);
        
        beaconLabels.value.push({
          beaconName: beaconName,
          displayLabel: suffix, // Show only suffix in parent parcel
          stand: parcel.designation,
          beaconY: point.y,
          beaconX: point.x,
          y: labelPos.y,
          x: labelPos.x,
          offset: labelPos.offset,
          clearance: labelPos.clearance,
          parcelId: parcel.designation
        });
        
        labeledBeacons.add(beaconName);
      } else {
        // NON-STANDARD BEACON NAMING (e.g., "A", "B", "TRIG1")
        // Label in first parcel encountered (topologically-aware: label once)
        const labelPos = findLabelPositionInPolygon(point.y, point.x, parcel.points, beaconName);
        
        beaconLabels.value.push({
          beaconName: beaconName,
          displayLabel: beaconName, // Show full name for non-standard beacons
          stand: parcel.designation,
          beaconY: point.y,
          beaconX: point.x,
          y: labelPos.y,
          x: labelPos.x,
          offset: labelPos.offset,
          clearance: labelPos.clearance,
          parcelId: parcel.designation
        });
        
        labeledBeacons.add(beaconName);
      }
    });
  });
  
  console.log(`[MapLibre] ✅ Generated ${beaconLabels.value.length} beacon labels`);
  if (beaconLabels.value.length > 0) {
    console.log('[MapLibre] 📍 Sample beacon labels:');
    beaconLabels.value.slice(0, 3).forEach(bl => {
      console.log(`  ${bl.beaconName} → "${bl.displayLabel}" in stand ${bl.stand} (offset: ${bl.offset.toFixed(1)}m, clearance: ${bl.clearance.toFixed(1)}m)`);
    });
  }
  
  console.log('[MapLibre] 🚀 Generating comprehensive document with two-pass system...');
  console.log('[MapLibre] 📊 Processing', computedParcels.length, 'computed parcels (in-memory + database)');
  
  // Check if we have coordinate points
  if (coordinatePoints.value.length === 0) {
    notifySuccess('No coordinate points found. Please ensure Calculations Part 1 was completed first.')
    return;
  }
  
  try {
    // Prepare data for comprehensive document generator
    const surveyPoints: SurveyPoint[] = coordinatePoints.value.map((coord: any) => ({
      pointId: coord.id,
      y: coord.y,
      x: coord.x,
      status: coord.status || 'P',
      description: coord.description || '',
      surveyDate: coord.surveyDate || undatedPointDate(coordinatePoints.value, workflowState?.surveyorInfo?.surveyDate)
    }));
    
    // Stand names for the subject line. Only parcels in the Area & Consistency
    // data appear — the remainder (REM/REMAINDER) and the Outside Figure
    // pseudo-parcel never do, so every designation document says the same thing.
    const recordStandNames = designationStandNames(computedParcels);

    // surveyOf is the composed "SURVEY OF ..." designation from the structured
    // township + parent property fields when the workflow knows them; without
    // it the project designation supplies the township phrase, so the letter,
    // coordinate list and the general-plan title block name the same township.
    const surveySource =
      composeSurveySource(workflowState?.projectInfo?.township, workflowState?.projectInfo?.parentProperty)
      || workflowState?.surveyorInfo?.surveyOf
      || workflowState?.projectInfo?.designation
      || '';

    // Surveyor / designation information, shared with the cover page and the
    // coordinate list inside the comprehensive record. surveyOf is the single
    // source of the "SURVEY OF ..." designation; standNames rebuild its ranges
    // exactly as the general plan does.
    const surveyorInfo = {
      name: workflowState?.surveyorInfo?.landSurveyor || '',
      licenseNumber: workflowState?.surveyorInfo?.licenseNumber || '',
      firm: workflowState?.surveyorInfo?.firm || '',
      address: workflowState?.surveyorInfo?.address || '',
      surveyDate: workflowState?.surveyorInfo?.surveyDate || '',
      surveyDateEnd: workflowState?.surveyorInfo?.surveyDateEnd || '',
      projectTitle: workflowState?.surveyorInfo?.surveyOf || workflowState?.projectInfo?.projectName || '',
      surveyOf: surveySource,
      standNames: recordStandNames,
      district: workflowState?.projectInfo?.district || 'Unknown District',
      centralMeridian: workflowState?.projectInfo?.centralMeridian || 29,
      assistedBy: workflowState?.surveyorInfo?.assistedBy || '',
      instruments: workflowState?.surveyorInfo?.instruments || '',
      instrumentDescription: workflowState?.surveyorInfo?.instrumentDescription || '',
      instrumentBaseSerial: workflowState?.surveyorInfo?.instrumentBaseSerial || '',
      instrumentRoverSerial: workflowState?.surveyorInfo?.instrumentRoverSerial || '',
    };
    
    // Existence check for enclosed documents (ticks + optional warning), scoped to
    // what this record is configured to enclose. This view has no `projectId` prop --
    // read from the workflow-state-injected project info instead.
    //
    // loadComposition, not compositionFor: Area Computation is step 7 and Survey Plan
    // is step 8, so in a forward walk through the workflow the module-scope cache is
    // still cold here (and it is empty after any reload). loadComposition falls back
    // to the persisted workflow state, so a confirmed composition is honoured even
    // when the surveyor never opened the Survey Plan step in this session. The
    // truthiness guard stays: a missing id must yield null, not a NaN cache key.
    const recordWorkingDirectory = workflowState?.projectInfo?.workingDirectory;
    const recordProjectId = workflowState?.projectInfo?.projectId;
    const recordComposition = recordProjectId
      ? await loadComposition(Number(recordProjectId), workflowState)
      : null;
    const { documents: listedDocs, verification, unknownSheetPlans } =
      await checkLodgementDocuments(recordWorkingDirectory, recordComposition);
    // This record draws no plans of its own: they, and the submitted papers, are taken from the project's folders.
    // The certificates are drawn from their saved steps, which the open workflow does not hold.
    const savedSteps = recordProjectId
      ? (await api.get(`/survey-projects/${recordProjectId}/workflow`)).data?.workflow_state?.step_data ?? {}
      : {};
    const drawnSteps = {
      reportOnSurvey: !!buildReportDataFromWorkflow(workflowState, workflowState?.projectInfo?.surveyType),
      dispensation: !!dispensationFromWorkflow(savedSteps, [...savedParcels.value.values()].map((p) => ({ id: p.id, stand: p.stand, designation: p.designation ?? p.stand })), workflowState?.projectInfo as any),
      dsg: !!dsgCertificateFromWorkflow(savedSteps),
    };
    const drawnRows = [
      ...(drawnSteps.reportOnSurvey ? ['Report on Survey'] : []),
      ...(drawnSteps.dispensation ? ['Dispensation Certificate'] : []), ...(drawnSteps.dsg ? ['DSG Certificate (1/96)'] : []),
    ];
    const collected = await collectEnclosures({
      projectId: Number(recordProjectId) || 0, workingDirectory: recordWorkingDirectory, composition: recordComposition, drawn: drawnRows,
      changedAt: Math.max(coordinatesChangedAt(savedSteps, [...savedParcels.value.values()]) ?? 0, documentsChangeOf(savedSteps)?.at ?? 0),
    });
    const lodgementDocs = withEnclosures(
      withRecordPlans(listedDocs, { diagrams: 0, workingPlan: false, drawn: drawnSteps }), collected.enclosures, drawnRows);
    const missingDocs = lodgementDocs.filter((d) => !d.present).map((d) => d.label);

    // The report is read from the open workflow below. If this fails, the permit check names the difference.
    if (recordProjectId) await bringReportUpToPermit(Number(recordProjectId)).catch((e) => console.warn('[ComprehensivePDF] report not updated from the permit:', e));

    if (recordWorkingDirectory) {
      // Warning wording is assembled by one tested helper so both record generators
      // say exactly the same thing. See lodgementDocuments.buildLodgementWarnings.
      const warnings = [...buildLodgementWarnings(missingDocs, verification, unknownSheetPlans), ...missingDiagramWarning(recordStandNames.length, collected.enclosures, recordComposition), ...enclosureWarnings(collected.problems), ...await permitRecordWarnings(Number(recordProjectId) || null)];
      if (warnings.length) {
        const proceed = await confirmDialog({ title: 'Generate anyway?', message: warnings.join('\n\n'), confirmLabel: 'Generate anyway' });
        if (!proceed) {
          console.log('[MapLibre] Comprehensive record generation cancelled by user (document check)');
          return;
        }
      }
    }

    // Cover page information
    const coverPageInfo = {
      // The firm's own letterhead (name, tagline, contact details, logo), from Settings > Firm & letterhead.
      ...(await loadCoverLetterhead()),
      date: new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }),
      projectTitle: surveyorInfo.projectTitle,
      surveyorName: surveyorInfo.name,
      licenseNumber: surveyorInfo.licenseNumber,
      surveyDate: surveyorInfo.surveyDate,
      district: surveyorInfo.district,
      surveyType:
        buildPlanDesignation(recordStandNames, surveySource)
        || `SURVEY OF ${surveyorInfo.projectTitle.toUpperCase()}`,
      documents: lodgementDocs,
      pointsAnalyzed: surveyPoints.length
    };
    
    // Use comprehensive document generator (two-pass system)
    console.log('[MapLibre] 📄 Initializing ComprehensiveDocumentGenerator...');
    
    // Fetch control points if project has them
    let controlPoints: any[] = [];
    const centralMeridian = workflowState?.projectInfo?.centralMeridian || 29;
    
    console.log('[MapLibre] 🔍 Checking for control points...');
    console.log('[MapLibre] - workflowState.projectInfo:', workflowState?.projectInfo);
    console.log('[MapLibre] - projectId:', workflowState?.projectInfo?.projectId);
    console.log('[MapLibre] - controlPointIds:', workflowState?.projectInfo?.controlPointIds);
    console.log('[MapLibre] - centralMeridian:', centralMeridian);
    
    if (workflowState?.projectInfo?.projectId && (workflowState?.projectInfo?.controlPointIds?.length || localControlFrom(workflowState).length)) {
      try {
        console.log('[MapLibre] 📍 Fetching control points...');
        console.log('[MapLibre] - Control Point IDs:', workflowState.projectInfo.controlPointIds);
        
        // Shared client: bare axios bypassed the auth interceptor.
        const response = await api.get('/control-points', {
          params: { 
            gauss_lo: centralMeridian,  // ⭐ FIX: Use gauss_lo parameter
            limit: 5000  // Fetch all control points for this meridian
          }
        });
        
        if (response.data.data && Array.isArray(response.data.data)) {
          controlPoints = [
            ...response.data.data.filter((cp: any) => (workflowState.projectInfo.controlPointIds ?? []).includes(cp.id)),
            ...localControlToRegistryRows(localControlFrom(workflowState), centralMeridian),
          ];
          console.log('[MapLibre] ✅ Found', controlPoints.length, 'control points');
          if (controlPoints.length > 0) {
            console.log('[MapLibre] - Control points:', controlPoints.map((cp: any) => cp.monu_num).join(', '));
            console.log('[MapLibre] - First control point:', controlPoints[0]);
          }
        }
      } catch (error) {
        console.error('[MapLibre] ❌ Failed to fetch control points:', error);
      }
    } else {
      console.warn('[MapLibre] ⚠️ No control point IDs found in project');
      console.log('[MapLibre] - projectId:', workflowState?.projectInfo?.projectId);
      console.log('[MapLibre] - controlPointIds:', workflowState?.projectInfo?.controlPointIds);
    }
    
    const generator = new ComprehensiveDocumentGenerator();
    
    // Debug: Check what data we're passing
    console.log('[MapLibre] 🔍 Data being passed to generator:');
    console.log('[MapLibre] - surveyPoints:', surveyPoints.length);
    console.log('[MapLibre] - adjustedCoordinates:', workflowState?.adjustedCoordinates?.length || 0);
    console.log('[MapLibre] - controlPoints:', controlPoints.length);
    console.log('[MapLibre] - First surveyPoint:', surveyPoints[0]);
    if (workflowState?.adjustedCoordinates && workflowState.adjustedCoordinates.length > 0) {
      console.log('[MapLibre] - First adjustedCoordinate:', workflowState.adjustedCoordinates[0]);
    } else {
      console.warn('[MapLibre] ⚠️ WARNING: No adjustedCoordinates in workflowState!');
      console.log('[MapLibre] - Using surveyPoints as adjustedCoordinates instead');
    }
    
    // Use surveyPoints as adjustedCoordinates if adjustedCoordinates is empty
    const adjustedCoordinates = (workflowState?.adjustedCoordinates && workflowState.adjustedCoordinates.length > 0)
      ? workflowState.adjustedCoordinates
      : surveyPoints.map(pt => ({
          pointId: pt.pointId,
          y: pt.y,
          x: pt.x,
          status: pt.status,
          description: pt.description,
          surveyDate: pt.surveyDate,
          fieldBookPage: '',
          calculationsPage: 0,
          adjustment: {
            isDuplicate: false,
            observationCount: 1,
            method: 'gps' as const
          }
        }));
    
    console.log('[MapLibre] - Final adjustedCoordinates count:', adjustedCoordinates.length);
    
    // ⭐ NEW: Use TWO-PASS generation for 100% accurate cross-references
    // This will:
    // 1. PASS 1: Measure document structure (get actual page numbers)
    // 2. PASS 2: Render with accurate cross-references
    // 3. Merge everything together
    console.log('[MapLibre] 🎯 Using TWO-PASS generation for accurate cross-references...');

    // Both collated reports are rebuilt from workflow state at collation time.
    const reportData = buildReportDataFromWorkflow(workflowState, workflowState?.projectInfo?.surveyType);
    // Red flag, not a silent print: the tool's sample beacons once reached the Surveyor-General in a survey's place.
    const sampleProblem = sampleDataProblem(foundBeaconRows(reportData?.beacons), 'The Report on Survey');
    if (sampleProblem) throw new Error(sampleProblem);
    const reportOptions = {
      surveyorName: workflowState?.surveyorInfo?.landSurveyor || '',
      licenseNumber: workflowState?.surveyorInfo?.licenseNumber || '',
      surveyDate: surveyDateForPrint(workflowState?.surveyorInfo),
      surveyOf: workflowState?.surveyorInfo?.surveyOf || surveyorInfo.projectTitle || '',
    };
    // The survey designation comes from one resolver: digitized parcels' stands
    // + township phrase, the same source the standalone report uses.
    const designation = await resolveSurveyDesignation(workflowState);
    const narrativeOptions = {
      ...reportOptions,
      surveyOf: designation.surveyOf,
      firm: workflowState?.surveyorInfo?.firm || '',
      address: workflowState?.surveyorInfo?.address || '',
      district: workflowState?.projectInfo?.district || '',
      assistant: workflowState?.surveyorInfo?.assistedBy || '',
      township: designation.township,
      parentProperty: designation.parentProperty,
      wholePortion: designation.wholePortion,
      standNames: designation.standNames,
      instrumentDescription: surveyorInfo.instrumentDescription || '',
      instrumentBaseSerial: surveyorInfo.instrumentBaseSerial || '',
      instrumentRoverSerial: surveyorInfo.instrumentRoverSerial || '',
      loZone: workflowState?.projectInfo?.centralMeridian,
      fieldPoints: surveyPoints,
    };

    // Adopted beacons: carried from a previous approved survey, persisted in
    // project_adopted_beacons by the Import CSV step. They belong to the
    // Co-ordinate List only (ADOPTED BEACONS, after trig) -- without them the
    // whole ADOPTED BEACONS section silently disappears from this document.
    // Always log the outcome: a fetch skipped for a missing project id used
    // to fail silently, and the section simply did not print.
    const adoptedProjectId = workflowState?.projectInfo?.projectId;
    let adoptedBeacons: any[] = [];
    if (adoptedProjectId) {
      try {
        adoptedBeacons = await listAdoptedBeacons(adoptedProjectId);
      } catch (e: any) {
        console.warn('[MapLibre] ❌ failed to load adopted beacons:', e?.message);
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
      `[MapLibre] 📌 Adopted beacons: projectId=${adoptedProjectId ?? 'NONE'}, rows=${adoptedBeacons.length}`,
    );

    const result = await generator.generateWithTwoPass({
      projectInfo: coverPageInfo,
      surveyorInfo: surveyorInfo,
      fieldBookObservations: workflowState?.observations || [],
      // Optional: adds the calibration page to the field book when one was
      // imported at the CSV step; undefined leaves the document as before.
      siteCalibration: siteCalibrationFrom(workflowState),
      loZone: workflowState?.projectInfo?.centralMeridian,
      surveyPoints: surveyPoints,
      adjustedCoordinates: adjustedCoordinates,
      projectControlPoints: controlPoints,
      adoptedBeacons,
      duplicateAnalyses: workflowState?.duplicateAnalyses || [],
      parcels: computedParcels.map(p => ({
        id: p.id?.toString(),
        name: p.designation,
        coordinates: p.points.map(pt => ({ x: pt.x, y: pt.y })),
        area: (p.areaResult?.area?.display as any)?.hectares || (p.areaResult?.area?.abs_m2 ? p.areaResult.area.abs_m2 / 10000 : 0)
      })),
      beaconLabels: beaconLabels.value,
      reportData,
      reportOptions
    });
    
    console.log('[MapLibre] ✅ Comprehensive document generated with TWO-PASS approach');
    console.log('[MapLibre] 📊 Total pages:', result.totalPages);
    
    // ⭐ NEW: Display ACTUAL measurements (100% accurate)
    if (result.measurements) {
      console.log('[MapLibre] 📊 ACTUAL page numbers (from measurements):');
      // fieldBook.pages is the PHYSICAL count, which includes the unnumbered
      // cover page -- the E range itself is one shorter.
      console.log('[MapLibre] - Field Book: E1-E' + (result.measurements.fieldBook.pages - 1));
      console.log('[MapLibre] - Coordinate List:', result.measurements.coordinateList.startPage, '-', result.measurements.coordinateList.endPage);
      console.log('[MapLibre] - Calculations Part 1:', result.measurements.calculations.startPage, '-', result.measurements.calculations.endPage);
      console.log('[MapLibre] - Areas:', result.measurements.areas.startPage, '-', result.measurements.areas.endPage);
      console.log('[MapLibre] ✅ All cross-references are 100% accurate!');
    } else {
      // Fallback to old format (shouldn't happen with new method)
      console.log('[MapLibre] 📊 ACTUAL page numbers:');
      console.log('[MapLibre] - Coordinate List: 100 -', result.actualCoordListLastPage);
      console.log('[MapLibre] - Calculations Part 1:', result.actualCalcStartPage, '-', result.actualCalcLastPage);
      console.log('[MapLibre] - Area & Consistency will start at:', result.actualCalcLastPage + 1);
    }
    
    // ⭐ Use ACTUAL last page number from Calculations Part 1
    const lastDisplayedPageNumber = result.measurements 
      ? result.measurements.calculations.endPage 
      : result.actualCalcLastPage;
    
    // Continue with Area & Consistency section
    await generateComprehensivePDF(
      computedParcels,
      result.pdf,
      surveyorInfo.projectTitle,
      lastDisplayedPageNumber,
      result.sections,
      { reportData, narrativeOptions },
      { collected, savedSteps, checklist: { surveyOf: coverPageInfo.surveyType, district: coverPageInfo.district } }
    );
    
  } catch (error: any) {
    console.error('[MapLibre] ❌ Error generating comprehensive document:', error);
    notifyFailure('Failed to generate the PDF', error);
  }
}

/**
 * Generate comprehensive PDF with Calculations Part 1 + Area & Consistency
 * Uses shared composable for consistent PDF generation across the application
 * CUMULATIVE: Includes ALL parcels (both new and existing) in every PDF
 */
async function generateComprehensivePDF(
  computedParcels: Parcel[],
  calcPart1Blob: Blob,
  projectName: string,
  lastDisplayedPageNumber: number,
  twoPassSections?: { cover: Blob; fieldBook: Blob; coordinateList: Blob; calculations: Blob; beaconComparison?: Blob },
  reportInputs?: { reportData: ReportOnSurveyData | null; narrativeOptions: NarrativeReportOptions },
  { collected, savedSteps, checklist }: { collected: CollectedEnclosures; savedSteps: any; checklist?: { surveyOf: string; district?: string } } = { collected: { enclosures: [], replaced: [], problems: [] }, savedSteps: {} }
) {
  try {
    console.log('[MapLibre] 📄 Generating Cumulative Comprehensive PDF...');
    console.log('[MapLibre] 📊 Last displayed page number:', lastDisplayedPageNumber);
    console.log('[MapLibre] 📊 Total parcels in project:', computedParcels.length);
    
    // Track which parcels are NEW (for user notification only)
    const newParcels = computedParcels.filter(parcel => {
      const savedParcel = savedParcels.value.get(parcel.designation);
      const includedInPdf = savedParcel?.metadata?.included_in_pdf || false;
      return !includedInPdf;
    });
    
    const existingParcels = computedParcels.length - newParcels.length;
    
    console.log('[MapLibre] 📊 New parcels:', newParcels.length);
    console.log('[MapLibre] 📊 Existing parcels:', existingParcels);
    
    // Use shared composable to generate comprehensive PDF
    const { generateComprehensiveLatestPDF } = useComprehensivePDF();
    
    const workingDirectory = workflowState?.projectInfo?.workingDirectory;
    
    // Dispatch the Dispensation Certificate section from the persisted Servitudes
    // stage (servitudes + header + portion saved when the certificate was generated).
    const certParcels = [...savedParcels.value.values()].map((p) => ({
      id: p.id,
      stand: p.stand,
      designation: p.designation ?? p.stand,
      area_m2: p.area_m2 != null ? Number(p.area_m2) : undefined,
    }))
    const dispensation = dispensationFromWorkflow(savedSteps, certParcels, workflowState?.projectInfo as any)
    if (dispensation) {
      console.log('[MapLibre] 📑 Dispensation Certificate included:', dispensation.portion, dispensation.servitudes.length, 'servitudes');
    }

    // Dispatch the DSG Certificate (1/96) section from the persisted DSG
    // Certificate stage (certificate text saved when the certificate was generated).
    const dsgCertificate = dsgCertificateFromWorkflow(savedSteps)
    if (dsgCertificate) {
      console.log('[MapLibre] 📄 DSG Certificate (1/96) included');
    }

    const result = await generateComprehensiveLatestPDF({
      computedParcels,
      calcPart1Blob,
      projectName,
      projectId: workflowState?.projectInfo?.projectId,  // Added for coordinate point fetching
      lastDisplayedPageNumber,
      loZone: workflowState?.projectInfo?.centralMeridian,
      beaconLabels: beaconLabels.value.map((bl) => ({
        parcelId: bl.parcelId,
        label: bl.displayLabel,
        position: [bl.x, bl.y] as [number, number]
      })),
      workingDirectory,
      onNewParcels: async (parcels) => {
        await markParcelsAsIncludedInPdf(newParcels);
      },
      reportData: reportInputs?.reportData,
      narrativeOptions: reportInputs?.narrativeOptions,
      dispensation,
      dsg: dsgCertificate,
      enclosures: collected.enclosures,
      checklist,
    });
    
    if (!result.success) {
      if (result.error?.includes('No parcels')) {
        notifyWarning('No parcels to include in PDF.\n\nPlease digitize at least one parcel first.')
        console.log('[MapLibre] ℹ️ No parcels available - skipping PDF generation');
        return;
      }
      throw new Error(result.error || 'PDF generation failed');
    }
    
    // Handle success
    if (result.filePath) {
      console.log('[MapLibre] ✅ Saved to:', result.filePath);
      notifySuccess(`Saved as ${result.fileName ?? 'the Complete Survey Record'} in ${result.filePath}. It contains all parcels and replaces the previous version.`, {
        title: 'Comprehensive PDF generated',
        details: [
          `Total parcels in PDF: ${computedParcels.length}`,
          `New parcels: ${newParcels.length}`,
          `Existing parcels: ${existingParcels}`,
          ...(result.dispensationBlob ? ['Dispensation Certificate included'] : []),
          ...(result.dsgBlob ? ['DSG Certificate (1/96) included'] : []),
          ...collected.enclosures.map((e) => `${e.label}: ${e.name} (${e.pages} page${e.pages === 1 ? '' : 's'})`),
          ...(result.checklistNotes ?? []),
          ...collected.replaced.map((n) => `Left out, replaced by a later upload: ${n}`),
        ],
        sticky: true,
      });
    } else if (result.pdfBlob) {
      // Download fallback
      console.warn('[MapLibre] ⚠️ Downloading PDF instead');
      downloadPdfBlob(result.pdfBlob, result.fileName ?? 'Complete_Survey_Record.pdf');
      
      if (result.error) {
        notifyWarning('The PDF has been downloaded instead.', {
          title: 'PDF generated but not saved to the project folder',
          details: [String(result.error)],
          sticky: true,
        });
      }
    }
    
    // Save each section of the record as its own file for independent retrieval.
    const recordWorkingDirectory = workflowState?.projectInfo?.workingDirectory;
    if (recordWorkingDirectory && twoPassSections && result.areasOnlyBlob) {
      const calibration = siteCalibrationFrom(workflowState)
      let calibrationBlob: Blob | undefined
      if (calibration) {
        calibrationBlob = generateCalibrationReportPDF(calibration, {
          surveyorName: workflowState?.surveyorInfo?.landSurveyor || undefined,
          projectTitle: (workflowState?.projectInfo as any)?.surveyDescription || undefined,
        }).blob
      }
      const split = await saveSurveyRecordSections({
        workingDirectory: recordWorkingDirectory,
        sections: {
          fieldBook: twoPassSections.fieldBook,
          coordinateList: twoPassSections.coordinateList,
          calculations: twoPassSections.calculations,
          areas: result.areasOnlyBlob,
          beaconComparison: twoPassSections.beaconComparison,
          reportOnSurvey: result.narrativeBlob,
          dsgCertificate: result.dsgBlob,
          calibration: calibrationBlob,
        },
      });
      if (split.failed.length) {
        console.warn('[MapLibre] ⚠️ Some record sections did not save:',
          split.failed.map(f => `${f.label}: ${f.error}`).join('; '));
      }
    }

    console.log('[MapLibre] ✅ Comprehensive PDF generated successfully');
    console.log('[MapLibre] 📄 Saved as the Complete Survey Record');
    
  } catch (error: any) {
    console.error('[MapLibre] ❌ Error generating comprehensive PDF:', error);
    throw error;
  }
}

/**
 * Download PDF blob to user's downloads folder
 */
function downloadPdfBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Mark parcels as included in PDF by updating their metadata
 */
async function markParcelsAsIncludedInPdf(parcels: Parcel[]) {
  try {
    console.log('[MapLibre] 📝 Marking', parcels.length, 'parcels as included in PDF...');
    
    for (const parcel of parcels) {
      const savedParcel = savedParcels.value.get(parcel.designation);
      if (savedParcel) {
        // Update metadata to mark as included in PDF
        const updatedMetadata = {
          ...savedParcel.metadata,
          included_in_pdf: true,
          pdf_inclusion_date: new Date().toISOString()
        };
        
        await updateLandParcel(savedParcel.id, {
          metadata: updatedMetadata
        });
        
        // Update local cache
        savedParcel.metadata = updatedMetadata;
        savedParcels.value.set(parcel.designation, savedParcel);
        
        console.log(`[MapLibre] ✅ Marked ${parcel.designation} as included in PDF`);
      }
    }
    
    console.log('[MapLibre] ✅ All parcels marked as included in PDF');
  } catch (error) {
    console.error('[MapLibre] ❌ Error marking parcels as included in PDF:', error);
    // Don't throw - this is not critical
  }
}

/**
 * Generate PDF with optional Calculations Part 1 appending
 */
async function generatePDF(computedParcels: Parcel[], calculationsPart1PDF?: File) {
  const projectName = workflowState?.value?.projectInfo?.projectName || 'Survey Project';
  
  if (calculationsPart1PDF) {
    console.log('[MapLibre] 📄 Merging with Calculations Part 1 PDF:', calculationsPart1PDF.name);
  } else {
    console.log('[MapLibre] 📄 Generating standalone Area & Consistency PDF');
  }
  console.log('[MapLibre] Processing', computedParcels.length, 'parcel(s)');
  
  try {
    const result = await generateAreaConsistencyPDF(
      computedParcels, 
      projectName, 
      calculationsPart1PDF,
      undefined,  // lastDisplayedPageNumber (not used in this call)
      beaconLabels.value,  // ✅ Pass intelligent beacon labels for suffix display
      undefined,
      workflowState?.projectInfo?.centralMeridian,
    );
    
    // If merged PDF bytes returned, ask user what to do with it
    if (result && calculationsPart1PDF) {
      const action = await confirmDialog({
        title: 'Merged PDF generated',
        message: 'Download it, or save it to the project folder?',
        confirmLabel: 'Download',
        cancelLabel: 'Save to project folder',
      });
      
      if (action) {
        // Download to user's downloads folder
        downloadMergedPDF(result.merged, projectName);
      } else {
        // Save to project's working directory
        await saveMergedPDFToProject(result.merged, projectName);
      }
    } else if (calculationsPart1PDF) {
      console.log('[MapLibre] ✅ Merged PDF generated successfully');
    } else {
      console.log('[MapLibre] ✅ Standalone PDF generated successfully');
    }
  } catch (error) {
    console.error('[MapLibre] ❌ Error generating PDF:', error);
    notifyFailure('Failed to generate the PDF', error);
  }
}

/**
 * Download merged PDF to user's downloads folder
 */
function downloadMergedPDF(pdfBytes: Uint8Array, projectName: string) {
  console.log('[MapLibre] 💾 Downloading merged PDF...');
  
  const blob = new Blob([pdfBytes as unknown as BlobPart], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  
  const link = document.createElement('a');
  link.href = url;
  link.download = `Complete_Report_${projectName.replace(/\s+/g, '_')}_${Date.now()}.pdf`;
  link.click();
  
  URL.revokeObjectURL(url);
  
  console.log('[MapLibre] ✅ Downloaded:', link.download);
  notifySuccess(`Downloaded to your Downloads folder:\n\n${link.download}`)
}

/**
 * Save merged PDF to project's working directory using auto-save service
 */
async function saveMergedPDFToProject(pdfBytes: Uint8Array, projectName: string) {
  const workingDirectory = workflowState?.value?.projectInfo?.workingDirectory;
  
  if (!workingDirectory) {
    notifyError('No working directory set. Please download instead.')
    downloadMergedPDF(pdfBytes, projectName);
    return;
  }
  
  console.log('[MapLibre] 💾 Saving merged PDF to project:', workingDirectory);
  
  try {
    // Convert Uint8Array to Blob
    const pdfBlob = new Blob([pdfBytes as unknown as BlobPart], { type: 'application/pdf' });
    
    // Use auto-save service for consistent handling
    const results = await autoSaveStepProducts({
      workingDirectory,
      projectName,
      stepId: 'calculations_part2',
      products: {
        mergedPDF: pdfBlob
      }
    });
    
    console.log('[MapLibre] ✅ Auto-save completed');
    notifySuccess('Merged PDF saved to the project.');
  } catch (error: any) {
    console.error('[MapLibre] ❌ Error saving PDF to project:', error);
    const fallback = await confirmDialog({
      title: 'Could not save to the project folder',
      message: 'Download the PDF instead?',
      confirmLabel: 'Download',
      cancelLabel: 'No',
    });
    if (fallback) {
      downloadMergedPDF(pdfBytes, projectName);
    }
  }
}

/**
 * Handle keyboard events
 */
function handleKeyPress(e: KeyboardEvent) {
  // Coordinate capture is the topmost mode: the pick was opened from a dialog
  // and Escape hands that dialog back.
  if (e.key === 'Escape' && pickingCoordinates.value) {
    cancelCoordinatePick();
    return;
  }
  // Split mode owns the keyboard while active: Undo via Ctrl+Z.
  if (isSplitting.value && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    undoCut();
    return;
  }
  if (isSplitting.value && e.key === 'Escape') {
    cancelSplit();
    return;
  }
  if (e.key === 'Escape' && draggingVertexIndex.value !== null) {
    cancelVertexDrag();
    return;
  }
  if (e.key === 'Escape' && selectedParcelId.value !== null && !isDrawing.value) {
    selectedParcelId.value = null;
    return;
  }
  // Vertex editing owns Escape first: it also sets isDrawing, so falling through
  // to the drawing branch below would either discard the sketch-to-be or (with
  // >= 3 pre-loaded points) run completePolygon() and prompt to create a NEW
  // parcel from the geometry being edited, leaving the edit flags stuck on.
  if (e.key === 'Escape' && isEditingVertices.value) {
    cancelVertexEdit();
    return;
  }
  if (e.key === 'Escape' && isDrawing.value) {
    if (selectedPoints.value.length >= 3) {
      completePolygon();
    } else {
      cancelDrawing();
    }
  }
}

// Lifecycle
onMounted(async () => {
  console.log('='.repeat(80));
  console.log('[MapLibre] 🚀 Component mounted - starting initialization...');
  console.log('[MapLibre] Timestamp:', new Date().toISOString());
  console.log('[MapLibre] Coordinate points available:', coordinatePoints.value.length);
  console.log('[MapLibre] Adjusted coordinates from workflow:', workflowState?.adjustedCoordinates?.length || 0);
  console.log('[MapLibre] Workflow state:', workflowState);
  console.log('='.repeat(80));
  
  // If no coordinates available, show helpful message
  if (!coordinatePoints.value || coordinatePoints.value.length === 0) {
    console.warn('[MapLibre] ⚠️ No survey points available!');
    console.log('[MapLibre] 💡 Survey points should be loaded from Calculations Part 1');
    console.log('[MapLibre] 💡 If you just refreshed, the workflow state should load automatically');
    console.log('[MapLibre] 💡 If this persists, please complete Calculations Part 1 first');
  }
  
  try {
    // Reconcile adjustedCoordinates against live DB names BEFORE map renders,
    // so stale pointIds (from failed previous saves) are corrected before labels are drawn.
    await refreshDbPointNames().catch(() => {});

    // Fetch control points from API before initializing maps
    console.log('[MapLibre] 📡 Fetching control points...');
    await Promise.race([
      // adopted beacons too: the parcels loaded next may have corners among them
      Promise.all([fetchControlPoints(), loadAdoptedBeaconRows()]),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Control points fetch timeout')), 5000))
    ]).catch(error => {
      console.warn('[MapLibre] ⚠️ Control points fetch failed:', error);
      // Continue anyway - control points are optional
    });
    
    // Load existing parcels from database
    // Timeout raised to 60s — large projects (200+ parcels) with coordinate matching exceed 5s
    console.log('[MapLibre] 📦 Loading parcels from database...');
    await Promise.race([
      loadParcelsFromDatabase(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Parcel load timeout')), 60000))
    ]).catch(error => {
      console.warn('[MapLibre] ⚠️ Parcel load failed:', error);
      // Continue anyway - parcels are optional on first load
    });
    
    // Initialize map (critical - must succeed)
    console.log('[MapLibre] 🗺️ Initializing map...');
    await initializeMap();

    // The late-points watcher can build the map while the parcels above are still loading, and the map
    // draws only the parcels that are loaded at the moment it is built ("No saved parcels to render"),
    // so they were then in memory and in the database but never on the map. Draw them now if it missed them.
    const drawnOnMap = (parcelsSource as any)?._data?.features?.length ?? 0;
    if (map && parcelsSource && savedParcels.value.size > 0 && drawnOnMap === 0) {
      console.log('[MapLibre] 🔁 Map was built before the parcels loaded - drawing them now');
      await refreshParcelsFromDatabase();
    }

    // Initialize inset map if visible and has trig beacons
    if (showTrigInset.value && trigBeacons.value.length > 0) {
      console.log('[MapLibre] 🗺️ Initializing inset map...');
      await new Promise(resolve => setTimeout(resolve, 100));
      await initializeInsetMap().catch(error => {
        console.warn('[MapLibre] ⚠️ Inset map initialization failed:', error);
        // Continue anyway - inset map is optional
      });
    }
    
    // Add keyboard event listener for ESC key
    window.addEventListener('keydown', handleKeyPress);
    console.log('[MapLibre] ⌨️ Keyboard listener attached (ESC to complete/cancel)');
    console.log('[MapLibre] ✅ Component initialization complete!');
    
  } catch (error: any) {
    console.error('[MapLibre] ❌ Critical initialization error:', error);
    console.error('[MapLibre] Error stack:', error.stack);
    console.error('[MapLibre] Error message:', error.message);
    isLoading.value = false;
    
    // Show detailed error to user
    const errorMsg = error.message || 'Unknown error';
    notifyFailure('Failed to initialize Parcel Digitization & Areas', error);
  }
});

onBeforeUnmount(() => {
  // Remove keyboard event listener
  window.removeEventListener('keydown', handleKeyPress);
  
  // Clean up main map
  if (map) {
    map.remove();
    map = null;
  }
  
  // Clean up inset map
  destroyInsetMap();
});
</script>

<style scoped>
/* Ensure MapLibre canvas is visible */
:deep(.maplibregl-canvas) {
  position: absolute !important;
  width: 100% !important;
  height: 100% !important;
  top: 0 !important;
  left: 0 !important;
}

:deep(.maplibregl-canvas-container) {
  position: absolute !important;
  width: 100% !important;
  height: 100% !important;
  top: 0 !important;
  left: 0 !important;
}

:deep(.maplibregl-map) {
  position: absolute !important;
  width: 100% !important;
  height: 100% !important;
}

/* MapLibre overrides */
:deep(.maplibregl-popup-content) {
  border-radius: 0.5rem;
  box-shadow: 0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1);
}

:deep(.maplibregl-ctrl-group) {
  border-radius: 0.5rem;
  box-shadow: 0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1);
}
</style>
