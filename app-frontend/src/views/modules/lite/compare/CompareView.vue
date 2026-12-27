<template>
  <!-- ─────────────────────────────────────────────────────────────────────── -->
  <!-- Lite • Compare — Beacon Coordinate Comparison & Least Squares Adjustment -->
  <!-- Section 67(5): 4-param Helmert · iterative data snooping · W-test · χ²    -->
  <!-- ─────────────────────────────────────────────────────────────────────── -->
  <component :is="embedded ? 'div' : ModuleScaffold" v-bind="scaffoldProps" @action="runRibbonAction">
    <div class="space-y-4">

      <!-- CONFIGURATION ────────────────────────────────────────────────────── -->
      <div class="bg-white rounded-lg border border-gray-200">
        <div class="px-4 py-2.5 border-b border-gray-200 text-xs font-medium text-[#1a3a5c]">
          Configuration
        </div>

        <!-- Comparison check selector: three independent SI 727 comparison methods -->
        <div class="px-4 py-3 border-b border-gray-100">
          <label class="block text-xs text-gray-500 mb-1.5">Comparison check — select one</label>
          <div class="flex flex-wrap gap-2">
            <button
              v-for="m in CHECK_METHODS"
              :key="m.id"
              type="button"
              @click="setCheckMethod(m.id)"
              :class="[
                'px-3 py-1.5 text-xs rounded border transition-colors',
                checkMethod === m.id
                  ? 'bg-[#1a3a5c] text-white border-[#1a3a5c] font-medium'
                  : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50',
              ]"
            >{{ m.label }}</button>
          </div>
          <p class="text-xs text-gray-500 mt-1.5">{{ checkMethodHint }}</p>
        </div>

        <div class="flex flex-wrap gap-4 items-end px-4 py-3">

          <div>
            <label class="block text-xs text-gray-500 mb-1">SI 727 class</label>
            <select
              :value="surveyClass"
              @change="store.setSurveyClass($event.target.value)"
              class="px-2 py-1.5 border border-gray-300 rounded text-sm
                     focus:outline-none focus:ring-1 focus:ring-[#1a3a5c]"
            >
              <option value="B">Class B</option>
              <option value="C">Class C</option>
            </select>
            <p class="text-xs text-gray-500 mt-0.5">
              <template v-if="checkMethod === 'coords'">→ Second Schedule para 7(5) on the lines between beacons</template>
              <template v-else-if="checkMethod === 'edges'">→ Second Schedule para 7(5), line by line, along and across</template>
            </p>
          </div>

          <div v-if="checkMethod !== 'wtest'">
            <label class="block text-xs text-gray-500 mb-1">Original survey's distances</label>
            <select
              v-model="originalBasis"
              @change="result = null"
              class="px-2 py-1.5 border border-gray-300 rounded text-sm
                     focus:outline-none focus:ring-1 focus:ring-[#1a3a5c]"
            >
              <option value="grid">Lo grid (compare as they are)</option>
              <option value="ground">Ground (local system)</option>
            </select>
            <p class="text-xs text-gray-500 mt-0.5">
              <template v-if="originalBasis === 'ground'">→ the survey's grid distances are reduced to ground before para 7(5)</template>
              <template v-else>→ no reduction</template>
            </p>
          </div>

          <div v-if="checkMethod !== 'wtest' && originalBasis === 'ground'">
            <label class="block text-xs text-gray-500 mb-1">Height of the site (m above sea level)</label>
            <input
              type="number" step="1"
              v-model.number="siteHeight"
              @input="result = null"
              class="w-28 px-2 py-1.5 border border-gray-300 rounded text-sm
                     focus:outline-none focus:ring-1 focus:ring-[#1a3a5c]"
            />
          </div>

          <div v-if="checkMethod === 'wtest'">
            <label class="block text-xs text-gray-500 mb-1">A priori σ₀ (metres)</label>
            <input
              type="number" step="0.001" min="0.001"
              :value="sigma0"
              @input="store.setSigma0($event.target.value)"
              class="w-28 px-2 py-1.5 border border-gray-300 rounded text-sm
                     focus:outline-none focus:ring-1 focus:ring-[#1a3a5c]"
            />
            <p class="text-xs text-gray-500 mt-0.5">{{ sigma0Note }}</p>
          </div>

          <div v-if="checkMethod === 'wtest'">
            <label class="block text-xs text-gray-500 mb-1">Confidence level</label>
            <select
              :value="critW"
              @change="critW = parseFloat($event.target.value)"
              class="px-2 py-1.5 border border-gray-300 rounded text-sm
                     focus:outline-none focus:ring-1 focus:ring-[#1a3a5c]"
            >
              <option value="1.960">95 % (W &gt; 1.960)</option>
              <option value="2.576">99 % (W &gt; 2.576)</option>
              <option value="3.291">99.9 % (W &gt; 3.291)</option>
            </select>
          </div>

          <div class="flex flex-wrap gap-2 ml-auto items-center">
            <button
              @click="downloadTemplate"
              class="px-3 py-1.5 text-xs border border-gray-300 rounded
                     hover:bg-gray-50 transition-colors"
              title="Download a CSV template pre-filled with the sample data"
            >
              ⬇ Template
            </button>
            <label
              class="px-3 py-1.5 text-xs border border-gray-300 rounded cursor-pointer
                     hover:bg-gray-50 transition-colors"
            >
              ⬆ Upload CSV
              <input
                ref="csvFileInput"
                type="file" accept=".csv,text/csv"
                class="hidden"
                @change="handleUpload"
              />
            </label>
            <span class="w-px h-5 bg-gray-200 mx-1"></span>
            <button
              @click="store.loadSample()"
              class="px-3 py-1.5 text-xs border border-gray-300 rounded
                     hover:bg-gray-50 transition-colors"
            >
              Load sample data
            </button>
            <button
              @click="store.addPoint()"
              class="px-3 py-1.5 text-xs border border-gray-300 rounded
                     hover:bg-gray-50 transition-colors"
            >
              + Add beacon
            </button>
            <button
              @click="store.compute()"
              class="px-4 py-1.5 text-xs font-medium bg-[#1a3a5c] text-white
                     rounded hover:bg-[#0f2540] transition-colors"
            >
              ▶ Compute
            </button>
            <button
              @click="downloadReport"
              :disabled="!result"
              class="px-3 py-1.5 text-xs font-medium border border-[#1a3a5c] text-[#1a3a5c]
                     rounded hover:bg-[#1a3a5c] hover:text-white transition-colors
                     disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:text-[#1a3a5c]"
              title="Generate the SI 727 §67(5) examination report (PDF)"
            >
              📄 Examination Report (PDF)
            </button>
          </div>
        </div>

        <!-- CSV format hint + import status -->
        <div class="px-4 pb-3 -mt-1 space-y-1">
          <p class="text-xs text-gray-500">
            CSV columns:
            <code class="bg-gray-100 px-1 rounded">Beacon, Hist_Y, Hist_X, Survey_Y, Survey_X</code>
            — Cape Lo <b>Y = Westing</b>, <b>X = Southing</b>. Download the template for a worked example, then replace the rows with your data.
          </p>
          <p
            v-if="importMsg"
            class="text-xs"
            :class="importMsg.ok ? 'text-green-600' : 'text-red-600'"
          >
            {{ importMsg.ok ? '✓' : '⚠' }} {{ importMsg.text }}
          </p>
        </div>

        <!-- Examination details (for the SG report header) -->
        <div class="px-4 pb-3 border-t border-gray-100 pt-3">
          <div class="text-xs font-medium text-[#1a3a5c] mb-2">Examination details (for PDF report)</div>
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            <input v-model="surveyorName" placeholder="Surveyor name"
                   class="px-2 py-1.5 border border-gray-300 rounded text-xs focus:outline-none focus:ring-1 focus:ring-[#1a3a5c]" />
            <input v-model="plsNumber" placeholder="PLS no."
                   class="px-2 py-1.5 border border-gray-300 rounded text-xs focus:outline-none focus:ring-1 focus:ring-[#1a3a5c]" />
            <input v-model="location" placeholder="Location / description"
                   class="px-2 py-1.5 border border-gray-300 rounded text-xs focus:outline-none focus:ring-1 focus:ring-[#1a3a5c]" />
            <input v-model="priorSurvey" placeholder="Prior survey / Diagram-GP no."
                   class="px-2 py-1.5 border border-gray-300 rounded text-xs focus:outline-none focus:ring-1 focus:ring-[#1a3a5c]" />
          </div>
        </div>
      </div>

      <!-- INPUT TABLE ──────────────────────────────────────────────────────── -->
      <div class="bg-white rounded-lg border border-gray-200">
        <div class="px-4 py-2.5 border-b border-gray-200 flex justify-between items-center">
          <span class="text-xs font-medium text-[#1a3a5c]">Input data</span>
          <span class="text-xs text-gray-500">Co-ordinates to 2 dp (banker's rounding) · Minimum 3 beacons required</span>
        </div>
        <!-- This survey's co-ordinates are the project's Co-ordinate List's (see alignToCoordinateList). -->
        <p v-if="listMsg" class="px-4 py-2 text-xs border-b border-gray-100"
           :class="listMsg.changed ? 'text-amber-700 bg-amber-50' : 'text-gray-600'">
          {{ listMsg.text }}
        </p>
        <div class="overflow-x-auto">
          <table class="min-w-full text-xs">
            <thead>
              <tr>
                <th class="text-left px-3 py-2 font-medium text-gray-600 bg-gray-50 w-28">
                  Beacon
                </th>
                <!-- Original data columns — BLACK per Sec 67(5) -->
                <th class="text-right px-3 py-2 font-medium text-gray-900 bg-gray-100">
                  Hist. Y · Westing (m)
                </th>
                <th class="text-right px-3 py-2 font-medium text-gray-900 bg-gray-100">
                  Hist. X · Southing (m)
                </th>
                <!-- Survey data columns — RED per Sec 67(5) -->
                <th class="text-right px-3 py-2 font-medium text-red-600 bg-red-50">
                  Survey Y · Westing (m)
                </th>
                <th class="text-right px-3 py-2 font-medium text-red-600 bg-red-50">
                  Survey X · Southing (m)
                </th>
                <th class="w-8 bg-gray-50"></th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="(p, idx) in points"
                :key="p.id"
                :class="idx % 2 === 0 ? 'bg-white' : 'bg-gray-50/60'"
                class="border-t border-gray-100"
              >
                <td class="px-3 py-1.5">
                  <input
                    :value="p.name"
                    @input="store.updatePoint(p.id, 'name', $event.target.value)"
                    class="w-full bg-transparent text-left text-xs focus:outline-none"
                  />
                </td>
                <td class="px-3 py-1.5 bg-gray-50/40">
                  <input
                    type="number" step="0.01"
                    :value="p.yH"
                    @change="store.updatePoint(p.id, 'yH', parseFloat($event.target.value))"
                    class="w-full bg-transparent text-right text-xs text-gray-900
                           font-medium focus:outline-none"
                  />
                </td>
                <td class="px-3 py-1.5 bg-gray-50/40">
                  <input
                    type="number" step="0.01"
                    :value="p.xH"
                    @change="store.updatePoint(p.id, 'xH', parseFloat($event.target.value))"
                    class="w-full bg-transparent text-right text-xs text-gray-900
                           font-medium focus:outline-none"
                  />
                </td>
                <td class="px-3 py-1.5 bg-red-50/20">
                  <input
                    type="number" step="0.01"
                    :value="p.yS"
                    @change="store.updatePoint(p.id, 'yS', parseFloat($event.target.value))"
                    class="w-full bg-transparent text-right text-xs text-red-600
                           font-medium focus:outline-none"
                  />
                </td>
                <td class="px-3 py-1.5 bg-red-50/20">
                  <input
                    type="number" step="0.01"
                    :value="p.xS"
                    @change="store.updatePoint(p.id, 'xS', parseFloat($event.target.value))"
                    class="w-full bg-transparent text-right text-xs text-red-600
                           font-medium focus:outline-none"
                  />
                </td>
                <td class="px-1 py-1.5 text-center">
                  <button
                    @click="store.removePoint(p.id)"
                    class="text-red-400 hover:text-red-600 text-base leading-none"
                  >×</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <!-- Colour legend per Section 67(5) -->
        <div class="flex flex-wrap gap-4 px-4 py-2 text-xs text-gray-500 border-t border-gray-100">
          <span><b class="text-gray-900">■ BLACK</b> — original (historical) data</span>
          <span><b class="text-red-600">■ RED</b> — survey data</span>
          <span><b class="text-blue-700">■ BLUE</b> — computed / other data (not green)</span>
        </div>
      </div>

      <!-- ERROR BANNER ──────────────────────────────────────────────────────── -->
      <div
        v-if="error"
        class="bg-red-50 border border-red-200 rounded-lg px-4 py-3 text-xs text-red-700"
      >
        ⚠ {{ error }}
      </div>

      <!-- RESULTS ──────────────────────────────────────────────────────────── -->
      <div v-if="result" class="bg-white rounded-lg border border-gray-200">

        <!-- Tab bar -->
        <div class="flex border-b border-gray-200 overflow-x-auto">
          <button
            v-for="tab in TABS" :key="tab.id"
            @click="activeTab = tab.id"
            :class="[
              'flex-shrink-0 px-4 py-2.5 text-xs border-b-2 -mb-px transition-colors whitespace-nowrap',
              activeTab === tab.id
                ? 'border-[#c8a84b] text-[#1a3a5c] font-medium'
                : 'border-transparent text-gray-500 hover:text-gray-700',
            ]"
          >{{ tab.label }}</button>
        </div>

        <!-- ── SCHEDULE TAB ───────────────────────────────────────────────── -->
        <div v-show="activeTab === 'schedule'" class="p-4">
          <div class="flex flex-wrap justify-between items-center mb-3 gap-2 text-xs text-gray-500">
            <span>
              <template v-if="checkMethod === 'wtest'">σ₀ = {{ sigma0.toFixed(3) }} m · Critical W = {{ critW }} ·</template>
              <template v-else-if="checkMethod === 'coords' || checkMethod === 'edges'">SI 727 class {{ surveyClass }} · para 7(5): <template v-if="result.comparison67">{{ result.comparison67.lines.length - result.comparison67.linesFailing }} of {{ result.comparison67.lines.length }} lines within the limit · <template v-if="result.comparison67.networkWide"><b class="text-red-600">disagreement runs through the network: no beacon singled out</b> · </template><template v-if="result.comparison67.otherSystem">original data in another co-ordinate system ·</template><template v-else>shift {{ f4s(result.comparison67.shift.dY) }} / {{ f4s(result.comparison67.shift.dX) }} m · swing {{ formatSwing(Math.abs(result.comparison67.swingSec)).replace(/^\+/, '') }} ·</template></template></template>
              <template v-else>SI 727 class {{ surveyClass }} · Second Schedule limits (paras 7(1), 8) ·</template>
              <b class="text-blue-600">{{ acceptedCount }} Accepted</b>
              <template v-if="rejectedCount > 0">
                · <b class="text-red-600">{{ rejectedCount }} Rejected</b>
              </template>
              <template v-if="unresolvedCount > 0">
                · <b class="text-amber-600">{{ unresolvedCount }} Unresolved</b>
              </template>
            </span>
          </div>

          <div class="overflow-x-auto">
            <table class="min-w-full text-xs border-collapse">
              <thead>
                <tr>
                  <th rowspan="2" class="text-left px-2 py-1.5 font-medium text-gray-600
                                         border-b-2 border-gray-300 bg-white align-bottom
                                         whitespace-nowrap">Beacon</th>
                  <th colspan="2" class="text-center px-2 py-1 font-medium text-gray-900
                                         bg-gray-100 border-b border-gray-300">Original data</th>
                  <th colspan="2" class="text-center px-2 py-1 font-medium text-red-600
                                         bg-red-50 border-b border-gray-300">Survey data</th>
                  <th colspan="2" class="text-center px-2 py-1 font-medium text-blue-700
                                         bg-blue-50 border-b border-gray-300">Raw diff.</th>
                  <template v-if="checkMethod === 'wtest'">
                    <th colspan="2" class="text-center px-2 py-1 font-medium text-blue-700
                                           bg-blue-50 border-b border-gray-300">Residuals</th>
                    <th colspan="2" class="text-center px-2 py-1 font-medium text-blue-700
                                           bg-blue-50 border-b border-gray-300">Pos. residual</th>
                    <th rowspan="2" class="text-right px-2 py-1 font-medium text-blue-700
                                           bg-blue-50 border-b-2 border-gray-300 align-bottom
                                           whitespace-nowrap">W-max</th>
                  </template>
                  <th v-if="checkMethod === 'coords'" rowspan="2" class="text-center px-2 py-1 font-medium text-blue-700
                                         bg-blue-50 border-b-2 border-gray-300 align-bottom
                                         whitespace-nowrap" title="Difference after the common shift and swing; failed para 7(5) lines of the beacon">Residual · failed lines</th>
                  <th rowspan="2" class="text-center px-2 py-1 font-medium text-gray-600
                                         bg-white border-b-2 border-gray-300 align-bottom">Status</th>
                </tr>
                <tr>
                  <th class="text-right px-2 py-1 font-medium text-gray-900 bg-gray-100 border-b border-gray-200 whitespace-nowrap">Y (m)</th>
                  <th class="text-right px-2 py-1 font-medium text-gray-900 bg-gray-100 border-b border-gray-200 whitespace-nowrap">X (m)</th>
                  <th class="text-right px-2 py-1 font-medium text-red-600 bg-red-50 border-b border-gray-200 whitespace-nowrap">Y (m)</th>
                  <th class="text-right px-2 py-1 font-medium text-red-600 bg-red-50 border-b border-gray-200 whitespace-nowrap">X (m)</th>
                  <th class="text-right px-2 py-1 font-medium text-blue-700 bg-blue-50 border-b border-gray-200 whitespace-nowrap">ΔY (m)</th>
                  <th class="text-right px-2 py-1 font-medium text-blue-700 bg-blue-50 border-b border-gray-200 whitespace-nowrap">ΔX (m)</th>
                  <template v-if="checkMethod === 'wtest'">
                    <th class="text-right px-2 py-1 font-medium text-blue-700 bg-blue-50 border-b border-gray-200 whitespace-nowrap">vY (m)</th>
                    <th class="text-right px-2 py-1 font-medium text-blue-700 bg-blue-50 border-b border-gray-200 whitespace-nowrap">vX (m)</th>
                    <th class="text-right px-2 py-1 font-medium text-blue-700 bg-blue-50 border-b border-gray-200 whitespace-nowrap">Dist (m)</th>
                    <th class="text-right px-2 py-1 font-medium text-blue-700 bg-blue-50 border-b border-gray-200 whitespace-nowrap">Brg (S)</th>
                  </template>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="(p, idx) in result.pts"
                  :key="p.id"
                  :class="[
                    'border-t border-gray-100',
                    p.finalStatus === 'REJECT' ? 'bg-red-50'
                    : idx % 2 === 0 ? 'bg-white' : 'bg-gray-50/60',
                  ]"
                >
                  <td class="px-2 py-1.5 font-medium text-left whitespace-nowrap">
                    {{ p.name }}
                    <span v-if="p.finalStatus === 'REJECT'" class="text-red-500 ml-1">⊗</span>
                  </td>
                  <td class="px-2 py-1.5 text-right text-gray-900 font-medium whitespace-nowrap">{{ formatComparisonCoordinate(p.yH) }}</td>
                  <td class="px-2 py-1.5 text-right text-gray-900 font-medium whitespace-nowrap">{{ formatComparisonCoordinate(p.xH) }}</td>
                  <td class="px-2 py-1.5 text-right text-red-600 font-medium whitespace-nowrap">{{ formatComparisonCoordinate(p.yS) }}</td>
                  <td class="px-2 py-1.5 text-right text-red-600 font-medium whitespace-nowrap">{{ formatComparisonCoordinate(p.xS) }}</td>
                  <td class="px-2 py-1.5 text-right text-blue-700 whitespace-nowrap">{{ f4s(p.dY) }}</td>
                  <td class="px-2 py-1.5 text-right text-blue-700 whitespace-nowrap">{{ f4s(p.dX) }}</td>
                  <template v-if="checkMethod === 'coords'">
                    <td class="px-2 py-1.5 text-right whitespace-nowrap"
                        :class="(p.failedLines ?? 0) > 0 ? 'text-red-600 font-medium' : 'text-gray-500'">
                      {{ (p.residual ?? 0).toFixed(3) }} · {{ p.failedLines ?? 0 }}/{{ p.linesChecked ?? 0 }}
                    </td>
                  </template>
                  <template v-if="checkMethod === 'wtest'">
                    <td class="px-2 py-1.5 text-right whitespace-nowrap"
                        :class="p.finalStatus === 'REJECT' ? 'text-red-600' : 'text-blue-700'">
                      {{ f4s(p.vY) }}
                    </td>
                    <td class="px-2 py-1.5 text-right whitespace-nowrap"
                        :class="p.finalStatus === 'REJECT' ? 'text-red-600' : 'text-blue-700'">
                      {{ f4s(p.vX) }}
                    </td>
                    <td class="px-2 py-1.5 text-right whitespace-nowrap font-medium"
                        :class="p.finalStatus === 'REJECT' ? 'text-red-600' : 'text-blue-700'">
                      {{ f4(p.resDist) }}
                    </td>
                    <td class="px-2 py-1.5 text-right text-blue-700 whitespace-nowrap">{{ formatDMS(p.resBrg) }}</td>
                    <td class="px-2 py-1.5 text-right whitespace-nowrap font-medium"
                        :class="wColour(p)">
                      {{ p.wMax != null ? p.wMax.toFixed(2) : '—' }}
                    </td>
                  </template>
                  <td class="px-2 py-1.5 text-center whitespace-nowrap">
                    <span
                      :class="[
                        'inline-block px-2 py-0.5 rounded text-[10px] font-medium text-white',
                        p.finalStatus === 'REJECT' ? 'bg-red-600' : p.finalStatus === 'UNRESOLVED' ? 'bg-amber-600' : 'bg-blue-600',
                      ]"
                    >{{ p.finalStatus || '—' }}</span>
                    <span
                      v-if="p.finalStatus === 'REJECT' && p.rejIter !== null"
                      class="text-xs text-gray-500 ml-1"
                    >{{ p.rejSource === 'danish' ? 'pre-filter' : 'iter ' + p.rejIter }}</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div class="flex flex-wrap gap-4 mt-3 text-xs text-gray-500">
            <span><b class="text-gray-900">BLACK</b>: Original (historical) data</span>
            <span><b class="text-red-600">RED</b>: Survey data</span>
            <span><b class="text-blue-700">BLUE</b>: Computed data (not green — Sec. 67(5))</span>
            <template v-if="checkMethod === 'wtest'">
              <span>W-test critical value: {{ critW }} · Residuals after Helmert transformation · Bearings South-oriented (0°=S, 90°=W)</span>
            </template>
            <template v-else-if="checkMethod === 'coords' || checkMethod === 'edges'">
              <span>Acceptance: Second Schedule para 7(5) on every line between the beacons — a beacon is set aside when lines to it fail while lines among the others pass. Section 67(5) sets no co-ordinate limit; the residual after the common shift and swing is for information.</span>
            </template>
          </div>
        </div>

        <!-- ── TRANSFORMATION TAB ─────────────────────────────────────────── -->
        <div v-if="activeTab === 'trans' && checkMethod === 'wtest'" class="p-4">
          <h2 class="text-xs font-medium text-[#1a3a5c] mb-3">
            Helmert 4-parameter similarity transformation
          </h2>
          <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            <div
              v-for="param in transformParams"
              :key="param.label"
              class="bg-gray-50 rounded-lg p-3 border-l-2 border-[#1a3a5c]"
            >
              <div class="text-xs text-gray-500 mb-1">{{ param.label }}</div>
              <div class="text-sm font-medium text-blue-800 break-all">{{ param.value }}</div>
              <div class="text-xs text-gray-500 mt-1">{{ param.note }}</div>
            </div>
          </div>
          <div class="mt-4 bg-blue-50 rounded-lg p-3 text-xs text-blue-800 leading-relaxed">
            <b>Model (Cape Lo P(Y,X)):</b>
            Y<sub>survey</sub> = T<sub>Y</sub> + a·Y<sub>hist</sub> − b·X<sub>hist</sub>
            &nbsp;|&nbsp;
            X<sub>survey</sub> = T<sub>X</sub> + b·Y<sub>hist</sub> + a·X<sub>hist</sub>
            <br><span class="mt-1 block">{{ transformInterpretation }}</span>
            <span class="mt-1 block text-xs text-blue-600">
              Translation is reported at the network centroid (Y<sub>c</sub> = {{ result?.adj?.params ? f3(result.adj.params.yc) : '—' }}, X<sub>c</sub> = {{ result?.adj?.params ? f3(result.adj.params.xc) : '—' }}).
            </span>
          </div>
        </div>

        <!-- ── STATISTICS TAB ─────────────────────────────────────────────── -->
        <div v-if="activeTab === 'stats' && checkMethod === 'wtest'" class="p-4">
          <div class="grid grid-cols-1 md:grid-cols-2 gap-6">

            <!-- Summary cards -->
            <div>
              <h2 class="text-xs font-medium text-[#1a3a5c] mb-3">Overall statistics</h2>
              <div class="grid grid-cols-2 gap-2 mb-3">
                <div
                  v-for="s in statCards"
                  :key="s.label"
                  class="bg-gray-50 rounded-lg p-2.5"
                >
                  <div class="text-xs text-gray-500">{{ s.label }}</div>
                  <div class="text-sm font-medium text-blue-800 mt-1">{{ s.value }}</div>
                </div>
              </div>

              <!-- Chi-square test result -->
              <div
                :class="[
                  'rounded-lg p-3 text-xs leading-relaxed',
                  chi2Passes
                    ? 'bg-green-50 text-green-800 border border-green-200'
                    : 'bg-amber-50 text-amber-800 border border-amber-200',
                ]"
              >
                <b>Chi-square test (95 % CI):</b><br>
                χ² = {{ result?.adj?.stats?.chi2?.toFixed(4) }} must fall in
                [{{ result?.adj?.stats?.chi2L?.toFixed(2) }},
                {{ result?.adj?.stats?.chi2U?.toFixed(2) }}]
                for DOF = {{ result?.adj?.stats?.DOF }}<br>
                <b>{{
                  chi2Passes
                    ? '✓ Test PASSES — variance consistent with a priori accuracy'
                    : '✗ Test FAILS — review a priori σ₀ or check for remaining blunders'
                }}</b>
              </div>
            </div>

            <!-- Iteration log -->
            <div>
              <h2 class="text-xs font-medium text-[#1a3a5c] mb-3">
                Iteration log (data snooping)
              </h2>
              <table class="min-w-full text-xs">
                <thead>
                  <tr class="bg-gray-50">
                    <th class="text-left px-2 py-1.5 font-medium text-gray-600">Iter</th>
                    <th class="text-right px-2 py-1.5 font-medium text-gray-600">Active pts</th>
                    <th class="text-right px-2 py-1.5 font-medium text-gray-600">σ₀ (m)</th>
                    <th class="text-right px-2 py-1.5 font-medium text-gray-600">χ²</th>
                    <th class="text-right px-2 py-1.5 font-medium text-gray-600">χ² bounds</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="entry in result.log"
                    :key="entry.iter"
                    class="border-t border-gray-100"
                  >
                    <td class="px-2 py-1.5">{{ entry.iter }}</td>
                    <td class="px-2 py-1.5 text-right">{{ entry.n }}</td>
                    <td class="px-2 py-1.5 text-right">{{ entry.s0.toFixed(5) }}</td>
                    <td class="px-2 py-1.5 text-right">{{ entry.chi2.toFixed(4) }}</td>
                    <td class="px-2 py-1.5 text-right text-gray-500">
                      [{{ entry.chi2L.toFixed(2) }}, {{ entry.chi2U.toFixed(2) }}]
                    </td>
                  </tr>
                </tbody>
              </table>

              <div
                v-if="result?.converged"
                class="mt-3 bg-green-50 border border-green-200 rounded px-3 py-2
                       text-xs text-green-700"
              >
                ✓ Converged in {{ result?.log?.length }} iteration(s).
                {{ rejectedCount }} beacon(s) rejected.
              </div>
            </div>
          </div>
        </div>

        <!-- ── DISPLACEMENT PLOT TAB ──────────────────────────────────────── -->
        <div v-show="activeTab === 'plot'" class="p-4">
          <p class="text-xs text-gray-500 mb-3">
            Conventional map orientation (North up, East right) derived from Cape Lo (Y,X).
            Arrows scaled ×{{ plotData?.arrowScale ?? 1 }} for visibility.
            ● Black = historical position ·
            <span class="text-red-600">● Red = survey position</span> ·
            <span class="text-red-600 font-medium">Red arrow = rejected beacon</span>
            <span class="text-amber-600 font-medium">Amber arrow = unresolved</span>
          </p>

          <svg
            v-if="plotData"
            :viewBox="`0 0 ${plotData.W} ${plotData.H}`"
            class="w-full rounded border border-gray-200 bg-gray-50"
          >
            <!-- Grid -->
            <line
              v-for="i in 5" :key="`gx${i}`"
              :x1="plotData.pad + (i - 1) * (plotData.W - 2 * plotData.pad) / 4"
              :y1="plotData.pad"
              :x2="plotData.pad + (i - 1) * (plotData.W - 2 * plotData.pad) / 4"
              :y2="plotData.H - plotData.pad"
              stroke="#e5e7eb" stroke-width="0.5"
            />
            <line
              v-for="i in 5" :key="`gy${i}`"
              :x1="plotData.pad"
              :y1="plotData.pad + (i - 1) * (plotData.H - 2 * plotData.pad) / 4"
              :x2="plotData.W - plotData.pad"
              :y2="plotData.pad + (i - 1) * (plotData.H - 2 * plotData.pad) / 4"
              stroke="#e5e7eb" stroke-width="0.5"
            />
            <!-- Axis labels -->
            <text
              :x="plotData.W / 2" :y="plotData.H - 8"
              text-anchor="middle" font-size="10" fill="#6b7280"
            >Easting (m)</text>
            <text
              x="12" :y="plotData.H / 2"
              text-anchor="middle" font-size="10" fill="#6b7280"
              :transform="`rotate(-90, 12, ${plotData.H / 2})`"
            >Northing (m)</text>

            <!-- Per-beacon elements -->
            <template v-for="pt in plotData.pointData" :key="pt.id">
              <!-- Displacement arrow -->
              <line
                :x1="pt.x1" :y1="pt.y1" :x2="pt.x2" :y2="pt.y2"
                :stroke="pt.isRej ? '#dc3545' : pt.isUnresolved ? '#d97706' : '#9ca3af'"
                :stroke-width="pt.isRej ? 2 : 1"
              />
              <!-- Arrowhead polygon -->
              <polygon
                v-if="pt.hasArrow"
                :points="pt.arrowPoints"
                :fill="pt.isRej ? '#dc3545' : pt.isUnresolved ? '#d97706' : '#9ca3af'"
              />
              <!-- Historical position (black) -->
              <circle :cx="pt.x1" :cy="pt.y1" r="4" fill="#1f2937" opacity="0.85" />
              <!-- Survey position (red) -->
              <circle
                :cx="pt.x2" :cy="pt.y2" r="3"
                :fill="pt.isRej ? '#dc3545' : '#c0392b'"
              />
              <!-- Beacon name label -->
              <text
                :x="pt.x1 + 6" :y="pt.y1 - 5"
                font-size="9"
                :fill="pt.isRej ? '#dc3545' : '#6b7280'"
                :font-weight="pt.isRej ? 500 : 400"
              >{{ pt.name }}</text>
            </template>
          </svg>

          <p v-if="rejectedNames.length" class="mt-2 text-xs text-red-600 font-medium">
            Rejected: {{ rejectedNames.join(', ') }}
          </p>
          <p class="mt-1 text-xs text-gray-500">
            Arrow lengths are scaled for visualisation only — they do not represent true distances.
          </p>
        </div>

        <!-- ── EDGE COMPLIANCE TAB ────────────────────────────────────────── -->
        <div v-show="activeTab === 'edges'" class="p-4">
          <div v-if="!result?.edges?.rows?.length" class="text-xs text-gray-500">
            No edges to compare.
          </div>
          <template v-else>
            <div class="text-xs text-gray-500 mb-2">
              SI 727 Class {{ result.surveyClass }} · all pairs among accepted beacons ·
              <b class="text-blue-700">{{ result.edges.summary.distPass }}</b> of
              {{ result.edges.summary.totalLines }} lines within Second Schedule para 7(5)
              · directions for judgement (SI 727 sets no limit on them) ·
              SI 727 mean scale {{ result.edges.summary.meanScale != null ? result.edges.summary.meanScale.toFixed(8) : '—' }},
              common swing ω̂ =
              {{ result.edges.summary.networkSwingSec != null ? formatSwing(result.edges.summary.networkSwingSec) : '—' }}
              (of the beacons kept)
              <template v-if="result.reduction"> · survey distances reduced to ground ×{{ result.reduction.gridToGround.toFixed(8) }} (point scale {{ result.reduction.pointScale.toFixed(8) }}, height {{ result.reduction.heightM }} m)</template>
            </div>
            <div class="overflow-x-auto">
              <table class="min-w-full text-xs border-collapse">
                <thead>
                  <tr class="bg-gray-50 text-gray-600">
                    <th class="text-left px-2 py-1.5">Line</th>
                    <th class="text-right px-2 py-1.5">d Hist (m)</th>
                    <th class="text-right px-2 py-1.5">d Surv (m)</th>
                    <th class="text-right px-2 py-1.5">Δd (m)</th>
                    <th class="text-right px-2 py-1.5">dist tol (m)</th>
                    <th class="text-center px-2 py-1.5">dist</th>
                    <th class="text-right px-2 py-1.5">Hist dir (S)</th>
                    <th class="text-right px-2 py-1.5">Survey dir (S)</th>
                    <th class="text-right px-2 py-1.5">swing</th>
                    <th class="text-right px-2 py-1.5">swing − ω̂</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="(e, idx) in result.edges.rows"
                    :key="idx + '|' + e.from + '|' + e.to"
                    :class="[!e.distOk ? 'bg-red-50' : idx % 2 === 0 ? 'bg-white' : 'bg-gray-50/60', 'border-t border-gray-100']"
                  >
                    <td class="px-2 py-1.5 whitespace-nowrap">{{ e.from }} – {{ e.to }}</td>
                    <td class="px-2 py-1.5 text-right">{{ f3(e.dH) }}</td>
                    <td class="px-2 py-1.5 text-right">{{ f3(e.dS) }}</td>
                    <td class="px-2 py-1.5 text-right">{{ f4s(e.dDiff) }}</td>
                    <td class="px-2 py-1.5 text-right text-gray-500">{{ f4(e.dAllow) }}</td>
                    <td class="px-2 py-1.5 text-center" :class="e.distOk ? 'text-blue-600' : 'text-red-600 font-medium'">{{ e.distOk ? '✓' : '✗' }}</td>
                    <td class="px-2 py-1.5 text-right whitespace-nowrap text-gray-900">{{ formatDirectionWhole(e.brgH) }}</td>
                    <td class="px-2 py-1.5 text-right whitespace-nowrap text-red-600">{{ formatDirectionWhole(e.brgS) }}</td>
                    <td class="px-2 py-1.5 text-right">{{ formatSwing(printedSwingSec(e.brgH, e.brgS)) }}</td>
                    <td class="px-2 py-1.5 text-right">{{ formatSwing(e.swingResidSec) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p class="text-xs text-gray-500 mt-2">
              dist tol = K·√(0,075f + 0,000 15f²) m, K = 0,01 / 0,04 / 0,06 for class A / B / C, f = the distance in metres
              (Second Schedule para 7(5)). Swing = Survey − Hist direction; swing − ω̂ is that after the common swing ω̂ of the beacons
              kept (a rigid fit of them, so a beacon set aside cannot pull it). Sideways = how far one end moved across the line
              relative to the other once ω̂ is out; a line passes when it is within dist tol along the line and across it. SI 727 states
              para 7(5) along the line only: holding its tolerance across the line is this check's extension, because a beacon's error
              has no preferred direction. A whole network swung against the original is not a fault.
            </p>
          </template>
        </div>

        <!-- ── RELIABILITY & VALIDATION TAB ───────────────────────────────── -->
        <div v-if="activeTab === 'reliability' && checkMethod === 'wtest'" class="p-4">
          <div class="text-xs text-gray-500 mb-2">
            Redundancy numbers (Σ = DOF {{ result?.adj?.stats?.DOF }}): r→1 well controlled, r→0 poorly controlled ·
            Leave-one-out validation —
            <b class="text-blue-700">RMS {{ result.loo && result.loo.rmsLoo != null ? result.loo.rmsLoo.toFixed(4) + ' m' : '—' }}</b>,
            max {{ result.loo && result.loo.maxLoo != null ? result.loo.maxLoo.toFixed(4) + ' m' : '—' }}
            {{ result.loo && result.loo.note ? '(' + result.loo.note + ')' : '' }}
          </div>
          <div class="overflow-x-auto">
            <table class="min-w-full text-xs border-collapse">
              <thead>
                <tr class="bg-gray-50 text-gray-600">
                  <th class="text-left px-2 py-1.5">Beacon</th>
                  <th class="text-right px-2 py-1.5">Redund rY</th>
                  <th class="text-right px-2 py-1.5">Redund rX</th>
                  <th class="text-right px-2 py-1.5">LOO ΔY (m)</th>
                  <th class="text-right px-2 py-1.5">LOO ΔX (m)</th>
                  <th class="text-right px-2 py-1.5">LOO dist (m)</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="(p, idx) in result.pts.filter(b => b.finalStatus === 'ACCEPT')"
                  :key="p.id"
                  :class="idx % 2 === 0 ? 'bg-white' : 'bg-gray-50/60'"
                  class="border-t border-gray-100"
                >
                  <td class="px-2 py-1.5 whitespace-nowrap">{{ p.name }}</td>
                  <td class="px-2 py-1.5 text-right">{{ p.rY != null ? p.rY.toFixed(3) : '—' }}</td>
                  <td class="px-2 py-1.5 text-right">{{ p.rX != null ? p.rX.toFixed(3) : '—' }}</td>
                  <td class="px-2 py-1.5 text-right">{{ looFor(p.id) ? f4s(looFor(p.id).looY) : '—' }}</td>
                  <td class="px-2 py-1.5 text-right">{{ looFor(p.id) ? f4s(looFor(p.id).looX) : '—' }}</td>
                  <td class="px-2 py-1.5 text-right font-medium text-blue-700">{{ looFor(p.id) ? f4(looFor(p.id).looDist) : '—' }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="text-xs text-gray-500 mt-2">
            LOO = leave-one-out cross-validation: each beacon predicted from a fit that excludes it — an independent,
            out-of-sample accuracy check (no held-out points needed).
          </p>
        </div>

      </div><!-- /results -->
    </div>
  </component>
</template>

<script setup>
import { ref, computed, watch, onMounted } from 'vue'
import { storeToRefs } from 'pinia'
import ModuleScaffold from '@/components/scaffold/ModuleScaffold.vue'
import { group, btn } from '@/components/ribbon/types'
import { useSurveyAdjustmentStore } from '@/stores/surveyAdjustmentStore'
import { useProjectSelectionStore } from '@/stores/projectSelection'
import { useLiteWorkingPointsStore } from '@/stores/liteWorkingPoints'
import { f3, f4, f4s, formatDMS, SAMPLE_DATA } from '@/utils/surveyMath'
import { roundComparisonRow, alignSurveyToCoordinateList, formatComparisonCoordinate } from '@/utils/comparisonPrecision'
import { listCoordinatePoints } from '@/services/spatial'
import { formatSwing, formatDirectionWhole, printedSwingSec } from '@/utils/dms'
import { listAdoptedBeacons } from '@/services/adoptedBeacons'
import { withAdoptedPoints } from '@/utils/adoptedPoints'
import { generateBeaconAdjustmentReport } from '@/utils/beaconAdjustmentReport'
import { medianPairwiseDistance } from '@/utils/si727'
import { parseBeaconCsv, CSV_HEADER } from '@/utils/beaconComparisonCsv'
import { formatDateDDMMYYYY } from '@/utils/dateFormat'
import {
  saveBeaconComparisonPoints,
  loadBeaconComparisonPoints,
} from '@/services/beaconComparisonPersistence'

const props = defineProps({
  embedded: { type: Boolean, default: false },
  projectId: { type: Number, default: null },
})

const scaffoldProps = computed(() =>
  props.embedded
    ? {}
    : {
        title: 'Beacon Comparison & Adjustment',
        description:
          'Section 67(5) — Cape Lo P(Y,X), South-oriented. 4-parameter Helmert least-squares with iterative data snooping (W-test, chi-square).',
        breadcrumbs: [
          { label: 'Lite', to: '/modules/lite' },
          { label: 'Transform' },
          { label: 'Beacon Comparison' },
        ],
        tabs: ribbonTabs.value,
      },
)

// ── STORE ─────────────────────────────────────────────────────────────────────
const store = useSurveyAdjustmentStore()
const { points, sigma0, critW, surveyClass, sigma0Auto, method: checkMethod, result, error, originalBasis, siteHeight } = storeToRefs(store)

// ── LOCAL UI STATE ────────────────────────────────────────────────────────────
const activeTab = ref('schedule')
const CHECK_METHODS = [
  { id: 'coords', label: 'Co-ordinates — §67(5)' },
  { id: 'edges',  label: 'Edge compliance — SI 727 classes' },
  { id: 'wtest',  label: 'Iterative Baarda W-test' },
]
const checkMethodHint = computed(() => {
  const hints = {
    coords: 'Sets each beacon’s survey co-ordinates beside the historical record per §67(5) and checks every line between the beacons against Second Schedule para 7(5); a beacon is set aside when lines to it fail while the others pass. No co-ordinate limit (the regulations set none), no Helmert, no W-test.',
    edges: 'Lists every line between the beacons against Second Schedule para 7(5) on its distance, with its directions, its swing and its swing less the common swing of the beacons kept for your judgement (SI 727 sets no limit on directions, so none rejects a beacon), and decides as the co-ordinate comparison does: a beacon is set aside when lines to it fail while the lines among the others pass; failures running through the network leave every beacon unresolved. No adjustment.',
    wtest: '4-parameter Helmert least-squares with iterative Baarda W-test data snooping and χ² consistency checking.',
  }
  return hints[checkMethod.value]
})
function setCheckMethod(id) {
  store.setCheckMethod(id)
  activeTab.value = TABS.value?.[0]?.id ?? 'schedule'
}
const sigma0Note = computed(() => {
  if (!sigma0Auto.value) return 'manual override'
  const L = medianPairwiseDistance(points.value, false)
  return L > 0
    ? `SI 727 class ${surveyClass.value} @ L≈${L.toFixed(0)} m`
    : `SI 727 class ${surveyClass.value}`
})
const importMsg = ref(null)   // { ok: boolean, text: string } | null

// ── RIBBON CONFIG ─────────────────────────────────────────────────────────────
const csvFileInput = ref(null)
function triggerUpload() {
  if (csvFileInput.value) csvFileInput.value.click()
}

const ribbonTabs = computed(() => [
  {
    id: 'data',
    label: 'Data',
    icon: '🗂️',
    groups: [
      group('Input', [
        btn({ id: 'cmp-upload', icon: '📂', label: 'Upload CSV' }),
        btn({ id: 'cmp-sample', icon: '🎲', label: 'Sample', title: 'Load the sample beacon network' }),
        btn({ id: 'cmp-add', icon: '➕', label: 'Beacon', title: 'Insert a new beacon row' }),
        btn({ id: 'cmp-template', icon: '⬇️', label: 'Template', title: 'Download a CSV template pre-filled with sample data' }),
      ], `${points.value.length} beacons · minimum 3 required.`),
      group('Run', [
        btn({ id: 'cmp-compute', icon: '🧮', label: 'Compute', tone: 'primary', disabled: points.value.length < 3 }),
        btn({ id: 'cmp-report', icon: '📄', label: 'Report', tone: 'success', disabled: !result.value || points.value.length < 3 }),
      ]),
    ],
  },
  {
    id: 'method',
    label: 'Method',
    icon: '⚖️',
    groups: [
      group('Comparison check', [
        btn({ id: 'cmp-method-coords', icon: '⚖️', label: 'Co-ordinates', active: checkMethod.value === 'coords', title: '§67(5) co-ordinate comparison' }),
        btn({ id: 'cmp-method-edges', icon: '📐', label: 'Edge compliance', active: checkMethod.value === 'edges', title: 'SI 727 edge compliance with network swing' }),
        btn({ id: 'cmp-method-wtest', icon: '📊', label: 'Baarda W-test', active: checkMethod.value === 'wtest', title: '4-parameter Helmert with iterative W-test' }),
      ], checkMethodHint.value),
    ],
  },
])

function runRibbonAction(id) {
  if (id === 'cmp-upload') triggerUpload()
  else if (id === 'cmp-sample') store.loadSample()
  else if (id === 'cmp-add') store.addPoint()
  else if (id === 'cmp-template') downloadTemplate()
  else if (id === 'cmp-compute') store.compute()
  else if (id === 'cmp-report') downloadReport()
  else if (id === 'cmp-method-coords') setCheckMethod('coords')
  else if (id === 'cmp-method-edges') setCheckMethod('edges')
  else if (id === 'cmp-method-wtest') setCheckMethod('wtest')
}

// ── DB PERSISTENCE ───────────────────────────────────────────────────────────
// The loaded beacon-comparison CSV is saved to the active project (workflow
// state step_data['beacon-comparison']) so it survives navigation across the
// App. Auto-saves on upload and on point edits (debounced, snapshot-deduped);
// standalone entry with a selected project restores the saved network.
const projectSelection = useProjectSelectionStore()
const activeProjectId = computed(() =>
  props.projectId ?? projectSelection.selectedProjectId,
)
let lastSavedSnapshot = ''   // JSON of the network last persisted to the DB
let saveTimer = null

function normalizeRows(list) {
  return list.map((p) => ({
    name: String(p?.name ?? '').trim(),
    yH: Number(p?.yH ?? 0),
    xH: Number(p?.xH ?? 0),
    yS: Number(p?.yS ?? 0),
    xS: Number(p?.xS ?? 0),
  }))
}

function isSampleNetwork(rows) {
  return JSON.stringify(rows) === JSON.stringify(normalizeRows(SAMPLE_DATA.map((p) => roundComparisonRow({ ...p }))))
}

async function persistNetwork() {
  const pid = activeProjectId.value
  const rows = normalizeRows(points.value)
  if (!pid || rows.length < 3 || isSampleNetwork(rows)) return   // sample is placeholder data
  const snap = JSON.stringify(rows)
  if (snap === lastSavedSnapshot) return
  try {
    await saveBeaconComparisonPoints(pid, rows)
    lastSavedSnapshot = snap
  } catch (err) {
    // Non-fatal: the in-memory network and report generation still work offline.
    console.warn('[BeaconComparison] DB save failed:', err?.message ?? err)
  }
}

function schedulePersist() {
  if (!activeProjectId.value) return
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(persistNetwork, 600)
}

watch(points, schedulePersist, { deep: true })

// The network's beacons are offered to the other Lite modules (Join, Polar, Intersections, Areas v2) as working
// points: this survey's position under the beacon's name, the historical one as "<name> (hist)". The sample
// network is placeholder data and is not offered.
const liteWorkingPoints = useLiteWorkingPointsStore()
let shareTimer = null
function shareWithLite() {
  const rows = normalizeRows(points.value)
  if (isSampleNetwork(rows)) return
  liteWorkingPoints.syncComparison(rows)
}
watch(points, () => {
  if (shareTimer) clearTimeout(shareTimer)
  shareTimer = setTimeout(shareWithLite, 300)
}, { deep: true, immediate: true })

onMounted(async () => {
  if (props.embedded) return   // workflow reloads via its own existing-beacons path
  // A network handed over by another module (Cape to Lo) is the one to compare: it is saved to the project in
  // place of the earlier one, not replaced by it.
  const handed = store.takeHandoff()
  if (handed) {
    importMsg.value = { ok: true, text: `Loaded ${handed.count} beacons from ${handed.from}.` }
    if (activeProjectId.value) {
      await persistNetwork()
      if (lastSavedSnapshot) importMsg.value.text += ' Saved to project database.'
    }
    return
  }
  const pid = activeProjectId.value
  if (!pid) return
  try {
    const rows = await loadBeaconComparisonPoints(pid)
    if (rows && rows.length >= 3) {
      store.setPoints(rows.map((r) => ({ name: r.name, yH: r.yH, xH: r.xH, yS: r.yS, xS: r.xS })))
      lastSavedSnapshot = JSON.stringify(normalizeRows(points.value))
      importMsg.value = { ok: true, text: `Restored ${rows.length} beacons saved to the project.` }
    }
  } catch (err) {
    console.warn('[BeaconComparison] DB load failed:', err?.message ?? err)
  }
})

// ── THIS SURVEY'S CO-ORDINATES ARE THE CO-ORDINATE LIST'S ──────────────────────
// With a project open, each compared beacon on the project's Co-ordinate List takes the list's co-ordinates (2 dp,
// banker's), so the comparison's survey figures are the ones the record's Co-ordinate List prints. A beacon not on
// the list keeps the figures it was given, rounded to 2 dp. Re-applied whenever the network changes, so a figure
// typed over a listed beacon's survey co-ordinate goes back to the list's.
const listMsg = ref(null)   // { text, changed } | null
let listCache = { pid: null, points: null }
async function projectCoordinateList(pid) {
  if (listCache.pid !== pid) {
    // The Co-ordinate List prints the survey's points and, after them, the beacons adopted from an earlier survey
    // (SR 237's 97Z and DB, adopted from SR 236); a survey point of the same name wins, as everywhere else.
    const [own, adopted] = await Promise.all([
      listCoordinatePoints(pid),
      listAdoptedBeacons(pid).catch(() => []),
    ])
    listCache = { pid, points: withAdoptedPoints(own, adopted) }
  }
  return listCache.points
}
async function alignToCoordinateList() {
  const pid = activeProjectId.value
  const rows = points.value
  if (!pid || !rows.length || isSampleNetwork(normalizeRows(rows))) { listMsg.value = null; return }
  let list
  try { list = await projectCoordinateList(pid) } catch (err) {
    console.warn('[BeaconComparison] Co-ordinate List load failed:', err?.message ?? err)
    return
  }
  const { changed, notListed } = alignSurveyToCoordinateList(rows, list)
  for (const c of changed) {
    const p = points.value.find((q) => q.name === c.name)
    if (!p) continue
    store.updatePoint(p.id, 'yS', c.to.y)
    store.updatePoint(p.id, 'xS', c.to.x)
  }
  const listed = rows.length - notListed.length
  const parts = []
  if (listed) parts.push(`Survey co-ordinates of ${listed} beacon${listed === 1 ? '' : 's'} are the project's Co-ordinate List's (2 dp).`)
  if (changed.length) {
    parts.push(`Replaced: ${changed.map((c) => `${c.name} (${c.from.y.toFixed(2)}, ${c.from.x.toFixed(2)} -> ${c.to.y.toFixed(2)}, ${c.to.x.toFixed(2)})`).join('; ')}.`)
  }
  if (notListed.length) parts.push(`Not on the Co-ordinate List, kept as given: ${notListed.join(', ')}.`)
  listMsg.value = parts.length ? { text: parts.join(' '), changed: changed.length > 0 } : null
}
let alignTimer = null
watch(
  () => [activeProjectId.value, points.value.map((p) => `${p.name}|${p.yS}|${p.xS}`).join(';')],
  () => {
    if (alignTimer) clearTimeout(alignTimer)
    alignTimer = setTimeout(alignToCoordinateList, 250)
  },
  { immediate: true },
)

// ── EXAMINATION REPORT METADATA ───────────────────────────────────────────────
const surveyorName = ref('')
const plsNumber    = ref('')
const location     = ref('')
const priorSurvey  = ref('')

function downloadReport() {
  if (!result.value) return
  generateBeaconAdjustmentReport(result.value, {
    surveyorName: surveyorName.value,
    plsNumber: plsNumber.value,
    location: location.value,
    priorSurvey: priorSurvey.value,
    sigma0: sigma0.value,
    critW: critW.value,
    date: formatDateDDMMYYYY(new Date()),
  })
}

// ── CSV TEMPLATE DOWNLOAD ─────────────────────────────────────────────────────

/** Build & download a CSV template pre-filled with the sample beacons.
 *  Y = Westing, X = Southing (Cape Lo). */
function downloadTemplate() {
  const rows = SAMPLE_DATA.map(p =>
    [p.name, ...[p.yH, p.xH, p.yS, p.xS].map(formatComparisonCoordinate)].join(','),
  )
  const csv = [CSV_HEADER, ...rows].join('\r\n') + '\r\n'
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const url  = URL.createObjectURL(blob)
  const a    = document.createElement('a')
  a.href = url
  a.download = 'beacon-comparison-template.csv'
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

// ── CSV UPLOAD / PARSE ────────────────────────────────────────────────────────

async function handleUpload(event) {
  const input = event.target
  const file  = input.files?.[0]
  if (!file) return
  try {
    const rows = parseBeaconCsv(await file.text())
    store.setPoints(rows)
    importMsg.value = { ok: true, text: `Loaded ${rows.length} beacons from "${file.name}".` }
    if (activeProjectId.value) {
      await persistNetwork()
      if (lastSavedSnapshot) importMsg.value.text += ' Saved to project database.'
    }
  } catch (err) {
    importMsg.value = { ok: false, text: err.message || 'Could not read the CSV file.' }
  } finally {
    input.value = ''   // allow re-uploading the same filename
  }
}

const TABS = computed(() => {
  if (checkMethod.value === 'coords') {
    return [
      { id: 'schedule', label: 'Computation schedule' },
      { id: 'plot',     label: 'Displacement plot' },
    ]
  }
  if (checkMethod.value === 'edges') {
    return [
      { id: 'schedule', label: 'Computation schedule' },
      { id: 'edges',    label: 'Edge compliance' },
      { id: 'plot',     label: 'Displacement plot' },
    ]
  }
  return [
    { id: 'schedule',    label: 'Computation schedule' },
    { id: 'trans',       label: 'Transformation'        },
    { id: 'stats',       label: 'Statistics'             },
    { id: 'plot',        label: 'Displacement plot'      },
    { id: 'reliability', label: 'Reliability'            },
  ]
})

// ── COMPUTED — SCHEDULE ───────────────────────────────────────────────────────
const acceptedCount = computed(
  () => result.value?.pts.filter(p => p.finalStatus === 'ACCEPT').length ?? 0,
)
const rejectedCount = computed(
  () => result.value?.pts.filter(p => p.finalStatus === 'REJECT').length ?? 0,
)
const unresolvedCount = computed(
  () => result.value?.pts.filter(p => p.finalStatus === 'UNRESOLVED').length ?? 0,
)
const rejectedNames = computed(
  () => result.value?.pts.filter(p => p.finalStatus === 'REJECT').map(p => p.name) ?? [],
)

/** Tailwind colour class for the W-max cell */
function wColour(p) {
  if (p.wMax == null) return 'text-blue-700'
  if (p.wMax > critW.value)         return 'text-red-600'
  if (p.wMax > critW.value * 0.8)   return 'text-amber-600'
  return 'text-blue-700'
}

// ── COMPUTED — TRANSFORMATION TAB ─────────────────────────────────────────────
const transformParams = computed(() => {
  if (!result.value?.adj?.params) return []
  const p = result.value.adj.params
  const se = p.se
  return [
    { label: 'Translation ΔY (Westing)',  value: f4(p.TY) + ' m' + (se ? ' ± ' + f4(se.TY) : ''),  note: 'datum shift @ centroid' },
    { label: 'Translation ΔX (Southing)', value: f4(p.TX) + ' m' + (se ? ' ± ' + f4(se.TX) : ''),  note: 'datum shift @ centroid' },
    { label: 'Scale factor',               value: p.scale.toFixed(8) + (se ? ' ± ' + se.scale.toExponential(2) : ''), note: 'Ratio survey / historical' },
    { label: 'Scale (ppm)',                value: p.ppm.toFixed(2) + ' ppm' + (se ? ' ± ' + se.ppm.toFixed(2) : ''), note: '(scale − 1) × 10⁶' },
    { label: 'Rotation θ',                 value: formatDMS(p.rotDeg) + (se ? ' ± ' + se.rotSec.toFixed(1) + '″' : ''), note: p.rotDeg.toFixed(6) + '° (Y→X +)' },
    { label: 'Coefficient a',              value: p.a.toFixed(8),      note: 'scale · cos θ'             },
    { label: 'Coefficient b',              value: p.b.toFixed(8),      note: 'scale · sin θ'             },
  ]
})

const transformInterpretation = computed(() => {
  if (!result.value?.adj?.params) return ''
  const { TY, TX, ppm, rotDeg } = result.value.adj.params
  const sameSystem = Math.abs(ppm) < 1 && Math.abs(rotDeg) < 0.001
  return `Translation (${f4(TY)} m Y/Westing, ${f4(TX)} m X/Southing) is the systematic datum shift between ` +
    (sameSystem
      ? 'both surveys, which are confirmed to be in essentially the same coordinate system.'
      : 'the two coordinate systems — a significant difference is present.')
})

// ── COMPUTED — STATISTICS TAB ─────────────────────────────────────────────────
const chi2Passes = computed(() => {
  if (!result.value?.adj?.stats) return false
  const { chi2, chi2L, chi2U } = result.value.adj.stats
  return chi2 >= chi2L && chi2 <= chi2U
})

const statCards = computed(() => {
  if (!result.value?.adj?.stats) return []
  const s = result.value.adj.stats
  return [
    { label: 'Active pts (n)',       value: s.n                               },
    { label: 'DOF (2n − 4)',         value: s.DOF                             },
    { label: 'σ₀ a posteriori',      value: s.s0.toFixed(5)  + ' m'          },
    { label: 'σ₀ a priori',          value: s.sig0?.toFixed(5) + ' m'        },
    { label: 'σ₀ ratio (post/prior)',value: (s.s0 / (s.sig0 || 1)).toFixed(4)},
    { label: 'Chi-square χ²',        value: s.chi2?.toFixed(4)               },
  ]
})

// ── COMPUTED — DISPLACEMENT PLOT ──────────────────────────────────────────────
const plotData = computed(() => {
  if (!result.value) return null

  const pts  = result.value.pts
  // Map Cape Lo (Y=Westing, X=Southing) to a conventional N-up / E-right view:
  //   East  = −Y  (west is left)      North = −X  (south is down)
  const eAll = pts.flatMap(p => [-p.yH, -p.yS])
  const nAll = pts.flatMap(p => [-p.xH, -p.xS])
  const minE = Math.min(...eAll), maxE = Math.max(...eAll)
  const minN = Math.min(...nAll), maxN = Math.max(...nAll)

  const W = 560, H = 300, pad = 50
  const sc = Math.min(
    (W - 2 * pad) / ((maxE - minE) || 1),
    (H - 2 * pad) / ((maxN - minN) || 1),
  )
  const px = e => pad + (e - minE) * sc
  const py = n => H - pad - (n - minN) * sc

  const maxRaw    = Math.max(...pts.map(p => Math.hypot(p.yS - p.yH, p.xS - p.xH)))
  const asc       = maxRaw > 0 ? Math.min(200 / maxRaw, 1000) : 1
  const arrowScale = Math.round(asc)

  const pointData = pts.map(p => {
    const eH = -p.yH, nH = -p.xH, eS = -p.yS, nS = -p.xS
    const x1 = px(eH), y1 = py(nH)
    const x2 = x1 + (eS - eH) * asc
    const y2 = y1 - (nS - nH) * asc
    const isRej = p.finalStatus === 'REJECT'
    const isUnresolved = p.finalStatus === 'UNRESOLVED'

    const dx = x2 - x1, dy = y2 - y1
    const len = Math.sqrt(dx * dx + dy * dy)
    const hasArrow = len > 2

    let arrowPoints = ''
    if (hasArrow) {
      const ux = dx / len, uy = dy / len
      const hx = x2 - ux * 5, hy = y2 - uy * 5
      arrowPoints =
        `${x2},${y2} ${hx - uy * 2.5},${hy + ux * 2.5} ${hx + uy * 2.5},${hy - ux * 2.5}`
    }
    return { id: p.id, name: p.name, x1, y1, x2, y2, isRej, isUnresolved, hasArrow, arrowPoints }
  })

  return { W, H, pad, pointData, arrowScale }
})

// ── RELIABILITY TAB HELPER ────────────────────────────────────────────────────
function looFor(id) {
  const rows = result.value?.loo?.rows
  return rows ? rows.find(r => r.id === id) : null
}
</script>
