<template>
  <div class="report-on-survey-view" @input="unsaved.mark()" @change="unsaved.mark()">
    <!-- Header -->
    <div class="bg-white border-b border-gray-200 px-6 py-4">
      <h2 class="text-2xl font-bold text-gray-900">Report on Survey</h2>
      <p class="mt-1 text-sm text-gray-600">
        SI 727 of 1979 - Land Survey (General) Regulations
      </p>
    </div>

    <!-- Instructions -->
    <div class="px-6 py-4 bg-blue-50 border-b border-blue-100">
      <div class="flex items-start space-x-3">
        <svg class="w-5 h-5 text-blue-600 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path>
        </svg>
        <div class="flex-1">
          <h3 class="text-sm font-semibold text-blue-900">Report Instructions</h3>
          <p class="mt-1 text-sm text-blue-800">
            Complete the Report on Survey as required by SI 727. This report will be included in your final submission package.
          </p>
        </div>
      </div>
    </div>

    <!-- Form Content -->
    <div class="px-6 py-6 space-y-6 max-w-5xl mx-auto">
      
      <!-- What the permit says of the things this report states -->
      <div v-if="permitText || permitDiffers.length" class="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900" role="status" data-testid="permit-in-report">
        <h3 class="font-semibold">From the permit</h3>
        <p v-if="permitText">{{ permitText }}</p>
        <ul v-if="permitDiffers.length" class="mt-1 list-disc space-y-1 pl-5 text-amber-900">
          <li v-for="f in permitDiffers" :key="f.key"><strong>{{ f.topic }}.</strong> {{ f.text }}</li>
        </ul>
        <p v-if="permitDiffers.length" class="mt-1">The report takes these from Project Setup and the parcels: correct them there, or settle them in its Permit check.</p>
      </div>

      <!-- Format Selection -->
      <div class="bg-blue-50 rounded-lg border border-blue-200 p-6">
        <h3 class="text-lg font-semibold text-gray-900 mb-4">
          📄 Report Format
        </h3>
        
        <div class="space-y-3">
          <label class="flex items-start p-4 border-2 rounded-lg cursor-pointer transition-all"
                 :class="reportFormat === 'narrative' ? 'border-blue-600 bg-white' : 'border-gray-200 hover:border-blue-300 bg-white'">
            <input 
              type="radio" 
              v-model="reportFormat" 
              value="narrative"
              class="mt-1 h-4 w-4 text-blue-600 border-gray-300 focus:ring-blue-500"
            />
            <div class="ml-3">
              <div class="text-sm font-medium text-gray-900">
                📝 Narrative Format (Recommended)
              </div>
              <div class="text-sm text-gray-600 mt-1">
                Professional narrative style with label-value pairs. Example: "Survey of: Maligreen Mining Lease No.44"
              </div>
            </div>
          </label>
          
          <label class="flex items-start p-4 border-2 rounded-lg cursor-pointer transition-all"
                 :class="reportFormat === 'structured' ? 'border-blue-600 bg-white' : 'border-gray-200 hover:border-blue-300 bg-white'">
            <input 
              type="radio" 
              v-model="reportFormat" 
              value="structured"
              class="mt-1 h-4 w-4 text-blue-600 border-gray-300 focus:ring-blue-500"
            />
            <div class="ml-3">
              <div class="text-sm font-medium text-gray-900">
                📋 Structured Format
              </div>
              <div class="text-sm text-gray-600 mt-1">
                Traditional structured format with numbered sections and bullet points.
              </div>
            </div>
          </label>
        </div>
      </div>

      <!-- Additional Project Details -->
      <div class="bg-white rounded-lg shadow-sm border border-gray-200 p-6">
        <h3 class="text-lg font-semibold text-gray-900 mb-4">
          Project Details
        </h3>
        
        <div class="grid grid-cols-2 gap-4">
          <div>
            <label class="block text-sm font-medium text-gray-700 mb-2">
              District
            </label>
            <input
              v-model="projectDistrict"
              type="text"
              class="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-blue-500 focus:border-blue-500"
              placeholder="e.g., Que Que District"
            />
          </div>
          
          <div>
            <label class="block text-sm font-medium text-gray-700 mb-2">
              Assistant Surveyor
            </label>
            <input
              v-model="assistantSurveyor"
              type="text"
              class="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-blue-500 focus:border-blue-500"
              placeholder="As on the field book cover (blank for none)"
            />
          </div>
        </div>
      </div>
      
      <!-- Section 1: Purpose -->
      <div class="bg-white rounded-lg shadow-sm border border-gray-200 p-6">
        <div class="flex items-center justify-between mb-4">
          <h3 class="text-lg font-semibold text-gray-900">
            1. Purpose of Survey
          </h3>
          <div class="flex items-center space-x-2 text-xs text-gray-500">
            <span class="inline-flex items-center px-2 py-1 rounded-full bg-blue-50 text-blue-700">
              <svg class="w-3 h-3 mr-1" fill="currentColor" viewBox="0 0 20 20">
                <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
              </svg>
              AI Suggestions Available
            </span>
          </div>
        </div>
        
        <div class="space-y-4">
          <div>
            <label class="block text-sm font-medium text-gray-700 mb-2">
              Survey Type <span class="text-red-500">*</span>
            </label>
            <!-- Chosen in Project Setup and stated here as it is there (utils/surveyTypes.ts). Only a
                 project whose setup has no type of the list may choose one here. -->
            <div
              v-if="projectSurveyTypeSet"
              class="w-full px-3 py-2 border border-gray-200 bg-gray-50 rounded-md text-gray-900"
            >
              {{ surveyTypeLabel(reportData.purpose.type) }}
            </div>
            <select
              v-else
              v-model="reportData.purpose.type"
              @change="onSurveyTypeChange"
              class="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-blue-500 focus:border-blue-500"
            >
              <option value="">Select survey type...</option>
              <option v-for="t in SURVEY_TYPES" :key="t.value" :value="t.value">{{ t.label }}</option>
            </select>
            <p class="mt-1 text-xs text-gray-500">
              {{ projectSurveyTypeSet
                ? 'From Project Setup. To change it, change the survey type there.'
                : 'Project Setup has no survey type for this project: set it there so every document states the same.' }}
            </p>
          </div>
          
          <div>
            <label class="block text-sm font-medium text-gray-700 mb-2">
              {{ referenceLabel }} <span class="text-red-500">*</span>
            </label>
            <input
              v-model="reportData.purpose.reference"
              type="text"
              class="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-blue-500 focus:border-blue-500"
              placeholder="e.g., Permit No. 123/2025"
            />
            <p v-if="permitOffer" class="mt-1 text-sm text-amber-800" data-testid="permit-reference">
              The permit is {{ permitOffer.text }}.
              <button type="button" class="font-medium underline" @click="citePermit">Cite the permit</button>
            </p>
            <p v-else-if="permitFilled && reportData.purpose.reference === permitFilled" class="mt-1 text-sm text-blue-800" data-testid="permit-reference">
              Filled in from the permit. Save the draft to keep it.
            </p>
            <p class="mt-1 text-xs text-gray-500">
              For another authority, such as a Court Order, start with "in terms of" and it is printed as you type it.
            </p>
          </div>
          
          <!-- Purpose Description with Smart Suggestions -->
          <div class="relative">
            <div class="flex items-center justify-between mb-2">
              <label class="block text-sm font-medium text-gray-700">
                Purpose Description
              </label>
              <button
                v-if="reportData.purpose.type"
                @click="showPurposeSuggestions"
                type="button"
                class="inline-flex items-center px-3 py-1 text-xs font-medium text-blue-700 bg-blue-50 rounded-md hover:bg-blue-100 transition-colors"
              >
                <svg class="w-3 h-3 mr-1" fill="currentColor" viewBox="0 0 20 20">
                  <path d="M11 3a1 1 0 10-2 0v1a1 1 0 102 0V3zM15.657 5.757a1 1 0 00-1.414-1.414l-.707.707a1 1 0 001.414 1.414l.707-.707zM18 10a1 1 0 01-1 1h-1a1 1 0 110-2h1a1 1 0 011 1zM5.05 6.464A1 1 0 106.464 5.05l-.707-.707a1 1 0 00-1.414 1.414l.707.707zM5 10a1 1 0 01-1 1H3a1 1 0 110-2h1a1 1 0 011 1zM8 16v-1h4v1a2 2 0 11-4 0zM12 14c.015-.34.208-.646.477-.859a4 4 0 10-4.954 0c.27.213.462.519.476.859h4.002z" />
                </svg>
                Show Suggestions
              </button>
            </div>
            <textarea
              ref="purposeTextarea"
              v-model="purposeDescription"
              @focus="onPurposeFocus"
              @blur="onPurposeBlur"
              @keydown="handleKeyDown($event, 'purpose')"
              rows="3"
              class="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-blue-500 focus:border-blue-500"
              placeholder="Enter the purpose of the survey or click 'Show Suggestions' for templates..."
            ></textarea>
            
            <!-- Smart Suggestion Dropdown -->
            <SmartSuggestionDropdown
              :suggestions="purposeSuggestions"
              :show="showPurposeSuggestionsDropdown"
              :selectedIndex="selectedSuggestionIndex"
              @select="applyPurposeSuggestion"
              @close="hideSuggestions"
            />
          </div>
          
          <div v-if="reportData.purpose.type === 'other'">
            <label class="block text-sm font-medium text-gray-700 mb-2">
              Other Description <span class="text-red-500">*</span>
            </label>
            <textarea
              v-model="reportData.purpose.otherDescription"
              rows="2"
              class="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-blue-500 focus:border-blue-500"
              placeholder="Describe the purpose of the survey"
            ></textarea>
          </div>
        </div>
      </div>

      <!-- Section 2: Survey Based On -->
      <div class="bg-white rounded-lg shadow-sm border border-gray-200 p-6">
        <h3 class="text-lg font-semibold text-gray-900 mb-4">
          2. Survey Based On
        </h3>
        
        <div class="space-y-4">
          <!-- Trig Stations -->
          <label class="flex items-start p-3 border rounded-md cursor-pointer hover:bg-gray-50">
            <input 
              type="checkbox" 
              v-model="reportData.surveyBasis.trigStations"
              class="mt-1 h-4 w-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
            />
            <div class="ml-3 flex-1">
              <div class="text-sm font-medium text-gray-900">Trig Stations</div>
              <div v-if="reportData.surveyBasis.trigStations" class="mt-2">
                <input
                  v-model="trigStationNamesInput"
                  type="text"
                  class="w-full px-3 py-2 text-sm border border-gray-300 rounded-md"
                  placeholder="e.g., MGWANI, VOMGWE"
                  @input="updateTrigStationNames"
                />
                <p class="mt-1 text-xs text-gray-500">Comma-separated list of trig station names</p>
              </div>
            </div>
          </label>

          <!-- Town Survey Marks -->
          <label class="flex items-start p-3 border rounded-md cursor-pointer hover:bg-gray-50">
            <input 
              type="checkbox" 
              v-model="reportData.surveyBasis.townSurveyMarks"
              class="mt-1 h-4 w-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
            />
            <div class="ml-3 flex-1">
              <div class="text-sm font-medium text-gray-900">Town Survey Marks</div>
              <div v-if="reportData.surveyBasis.townSurveyMarks" class="mt-2">
                <input
                  v-model="townSurveyMarkNamesInput"
                  type="text"
                  class="w-full px-3 py-2 text-sm border border-gray-300 rounded-md"
                  placeholder="e.g., TSM1, TSM2"
                  @input="updateTownSurveyMarkNames"
                />
              </div>
            </div>
          </label>

          <!-- Official Control Points -->
          <label class="flex items-start p-3 border rounded-md cursor-pointer hover:bg-gray-50">
            <input 
              type="checkbox" 
              v-model="reportData.surveyBasis.officialControlPoints"
              class="mt-1 h-4 w-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
            />
            <div class="ml-3 flex-1">
              <div class="text-sm font-medium text-gray-900">Official Control Points</div>
              <div v-if="reportData.surveyBasis.officialControlPoints" class="mt-2">
                <input
                  v-model="controlPointNamesInput"
                  type="text"
                  class="w-full px-3 py-2 text-sm border border-gray-300 rounded-md"
                  placeholder="e.g., CP1, CP2"
                  @input="updateControlPointNames"
                />
              </div>
            </div>
          </label>

          <!-- Previous Survey -->
          <label class="flex items-start p-3 border rounded-md cursor-pointer hover:bg-gray-50">
            <input 
              type="checkbox" 
              v-model="reportData.surveyBasis.previousSurvey"
              class="mt-1 h-4 w-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
            />
            <div class="ml-3 flex-1">
              <div class="text-sm font-medium text-gray-900">Previous Survey</div>
              <div v-if="reportData.surveyBasis.previousSurvey" class="mt-2">
                <input
                  v-model="reportData.surveyBasis.previousSurveySRNumber"
                  type="text"
                  class="w-full px-3 py-2 text-sm border border-gray-300 rounded-md"
                  placeholder="e.g., S.R. 21/2016"
                />
              </div>
            </div>
          </label>

          <!-- Local System -->
          <label class="flex items-start p-3 border rounded-md cursor-pointer hover:bg-gray-50">
            <input 
              type="checkbox" 
              v-model="reportData.surveyBasis.localSystem"
              class="mt-1 h-4 w-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
            />
            <div class="ml-3 flex-1">
              <div class="text-sm font-medium text-gray-900">Local System</div>
              <div v-if="reportData.surveyBasis.localSystem" class="mt-2 space-y-2">
                <input
                  v-model="reportData.surveyBasis.localSystemDetails.baseMeasurementComparison"
                  type="text"
                  class="w-full px-3 py-2 text-sm border border-gray-300 rounded-md"
                  placeholder="Base measurement comparison"
                />
                <input
                  v-model="reportData.surveyBasis.localSystemDetails.trueNorthMethod"
                  type="text"
                  class="w-full px-3 py-2 text-sm border border-gray-300 rounded-md"
                  placeholder="Method of determining true north"
                />
              </div>
            </div>
          </label>
        </div>
      </div>

      <!-- Section 3 & 4: Beacons (Auto-populated) -->
      <div class="bg-white rounded-lg shadow-sm border border-gray-200 p-6">
        <h3 class="text-lg font-semibold text-gray-900 mb-4">
          3 & 4. Found and Replaced Beacons
        </h3>
        
        <div v-if="beaconCount > 0" class="bg-green-50 border border-green-200 rounded-md p-4">
          <div class="flex items-center space-x-2">
            <svg class="w-5 h-5 text-green-600" fill="currentColor" viewBox="0 0 20 20">
              <path fill-rule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clip-rule="evenodd" />
            </svg>
            <div class="text-sm text-green-800">
              <strong>{{ beaconCount }} beacon(s)</strong> automatically included from Found Beacons Assessment step.
            </div>
          </div>
        </div>
        
        <div v-else class="bg-amber-50 border border-amber-200 rounded-md p-4">
          <div class="flex items-center space-x-2">
            <svg class="w-5 h-5 text-amber-600" fill="currentColor" viewBox="0 0 20 20">
              <path fill-rule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clip-rule="evenodd" />
            </svg>
            <div class="text-sm text-amber-800">
              No beacons found. Complete the Found Beacons Assessment step first.
            </div>
          </div>
        </div>
      </div>

      <!-- Section 5: Curvilinear Boundaries -->
      <div class="bg-white rounded-lg shadow-sm border border-gray-200 p-6">
        <h3 class="text-lg font-semibold text-gray-900 mb-4">
          5. Curvilinear Boundaries
        </h3>
        
        <div class="space-y-4">
          <label class="flex items-center">
            <input 
              type="checkbox" 
              v-model="reportData.curvilinearBoundaries.applicable"
              class="h-4 w-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
            />
            <span class="ml-2 text-sm text-gray-700">This survey includes curvilinear boundaries</span>
          </label>
          
          <div v-if="reportData.curvilinearBoundaries.applicable" class="space-y-4 pl-6">
            <div>
              <label class="block text-sm font-medium text-gray-700 mb-2">Method</label>
              <select 
                v-model="reportData.curvilinearBoundaries.method"
                class="w-full px-3 py-2 border border-gray-300 rounded-md"
              >
                <option value="">Select method...</option>
                <option value="previous-survey">Previous Survey</option>
                <option value="taped-traverse">Taped Traverse</option>
                <option value="tacheometric-traverse">Tacheometric Traverse</option>
                <option value="aerial-photography">Aerial Photography</option>
                <option value="various">Various Methods</option>
              </select>
            </div>
            
            <div v-if="reportData.curvilinearBoundaries.method === 'previous-survey'">
              <label class="block text-sm font-medium text-gray-700 mb-2">Previous Survey S.R. Number</label>
              <input
                v-model="reportData.curvilinearBoundaries.previousSurveySRNumber"
                type="text"
                class="w-full px-3 py-2 border border-gray-300 rounded-md"
                placeholder="e.g., S.R. 21/2016"
              />
              
              <div class="mt-2">
                <label class="block text-sm font-medium text-gray-700 mb-2">
                  Letter Reference Permitting Adoption
                </label>
                <input
                  v-model="reportData.curvilinearBoundaries.previousSurveyReference"
                  type="text"
                  class="w-full px-3 py-2 border border-gray-300 rounded-md"
                  placeholder="e.g., SG/1/2024/501"
                />
              </div>
            </div>
            
            <div>
              <label class="block text-sm font-medium text-gray-700 mb-2">Details</label>
              <textarea
                v-model="reportData.curvilinearBoundaries.details"
                rows="3"
                class="w-full px-3 py-2 border border-gray-300 rounded-md"
                placeholder="Describe curve details (radius, arc length, etc.)"
              ></textarea>
            </div>
          </div>
        </div>
      </div>

      <!-- Section 6: Unusual Occurrences -->
      <div class="bg-white rounded-lg shadow-sm border border-gray-200 p-6">
        <h3 class="text-lg font-semibold text-gray-900 mb-4">
          6. Unusual Occurrences and Comments
        </h3>
        
        <textarea
          v-model="reportData.unusualOccurrences"
          rows="6"
          class="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-blue-500 focus:border-blue-500"
          placeholder="Describe any unusual occurrences, difficulties encountered, or additional comments..."
        ></textarea>
        
        <p class="mt-2 text-xs text-gray-500">
          Include any relevant information about the survey that doesn't fit in other sections.
        </p>

        <label for="placed-beacons-statement" class="block mt-6 mb-1 text-sm font-medium text-gray-700">
          Placed beacons statement (optional)
        </label>
        <textarea
          id="placed-beacons-statement"
          v-model="reportData.placedBeaconsStatement"
          rows="3"
          class="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-blue-500 focus:border-blue-500"
        ></textarea>
        <p class="mt-2 text-xs text-gray-500">
          Printed in place of the usual sentence, which says new beacons follow the approved subdivision layout plan.
          Leave blank to print the usual sentence.
        </p>
      </div>

      <!-- Actions -->
      <div class="flex items-center justify-between pt-6 border-t border-gray-200">
        <button
          @click="saveDraft"
          class="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          💾 Save Draft
        </button>
        
        <div class="flex items-center space-x-3">
          <button
            @click="goBack"
            class="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            ← Back
          </button>
          
          <button
            @click="previewReport"
            :disabled="!isFormValid || isGenerating"
            :class="[
              'px-4 py-2 text-sm font-medium rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500',
              isFormValid && !isGenerating
                ? 'text-blue-700 bg-blue-100 border border-blue-300 hover:bg-blue-200' 
                : 'text-gray-400 bg-gray-100 border border-gray-300 cursor-not-allowed'
            ]"
          >
            👁️ Preview Report
          </button>
          
          <button
            @click="generateReport"
            :disabled="!isFormValid || isGenerating"
            :class="[
              'px-6 py-2 text-sm font-medium text-white rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500',
              isFormValid && !isGenerating
                ? 'bg-blue-600 hover:bg-blue-700' 
                : 'bg-gray-400 cursor-not-allowed'
            ]"
          >
            <span v-if="isGenerating">⏳ Generating...</span>
            <span v-else>📄 Generate Report</span>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { notifyFailure, notifySuccess } from '@/composables/useNotifications'
import { ref, computed, onMounted, watch, nextTick } from 'vue'
import { reportAssistant } from '../../../utils/reportOnSurveyNarrativeGenerator'
import api from '../../../services/api'
import { useCadastralWorkflow } from '../../../composables/useCadastralWorkflow'
import { useUnsavedWork } from '@/composables/useUnsavedWork'
import { useSmartSuggestions } from '../../../composables/useSmartSuggestions'
import SmartSuggestionDropdown from '../../../components/SmartSuggestionDropdown.vue'
import type { ReportOnSurveyData } from '../../../types/cadastral'
import { resolveSurveyDesignation } from '../../../utils/surveyDesignation'
import { surveyDateForPrint } from '../../../utils/surveyDate'
import { displayTrigName } from '../../../../../app-shared/trigName'
import { loadPermitCheck, readUploadedPermit } from '../../../services/permitCheck'
import { blankPermit, checkPermit, permitReference, type PermitDetails, type SurveyFacts } from '../../../utils/permitCheck'
import { purposeReferenceFieldLabel } from '../../../utils/reportPurpose'
import { localControlFrom } from '../../../utils/siteCalibration'
import { officialControlKindByName } from '../../../utils/beaconStatus'
import { mergeControlNames, type ControlName } from '../../../utils/reportControl'
import { issuedSrNumber, withIssuedSrNumber, srFileStem } from '../../../utils/srNumber'
import { SURVEY_TYPES, surveyTypeLabel, isSurveyType, reportSurveyType } from '../../../utils/surveyTypes'

/** The S.R. number saved with the project (office numbers), read fresh; '' when none or unreadable. */
async function savedProjectSrNumber(): Promise<string> {
  const id = (workflowState?.projectInfo as any)?.projectId
  if (!id) return ''
  try {
    return String((await api.get(`/survey-projects/${id}`)).data?.project?.sr_no ?? '')
  } catch {
    return ''
  }
}

const { workflowState, saveStepData } = useCadastralWorkflow()
// Typed into the report and not yet saved to the project (Save Draft and Generate both save it).
const unsaved = useUnsavedWork('report-on-survey', 'Report on Survey text')

// Emit the generated report so the parent can open it in the in-app preview
// modal — the Report on Survey preview must show the report, not the DSG
// certificate it precedes.
const emit = defineEmits<{
  (e: 'preview-report', payload: { blob: Blob; pageCount: number; fileName: string }): void
}>()

// Smart Suggestions
const {
  getPurposeSuggestions,
  getSurveyBasisSuggestions,
  getPlacedBeaconsSuggestions,
  getCommentSuggestions
} = useSmartSuggestions()

// Report format selection
const reportFormat = ref<'narrative' | 'structured'>('narrative')

// Additional project details
const projectDistrict = ref(workflowState.projectInfo.district || '')
// The field book cover's "Assisted by", so the report names the same assistant.
const assistantSurveyor = ref(workflowState.surveyorInfo?.assistedBy || '')
// The project's details may arrive after the screen opens: take the assistant then, unless one was typed here.
watch(() => workflowState.surveyorInfo?.assistedBy, (name) => {
  if (name && !reportAssistant(assistantSurveyor.value)) assistantSurveyor.value = name
})

// Smart Suggestions State
const purposeDescription = ref('')
const purposeSuggestions = ref<any[]>([])
const showPurposeSuggestionsDropdown = ref(false)
const selectedSuggestionIndex = ref(-1)
const purposeTextarea = ref<HTMLTextAreaElement | null>(null)

// Initialize report data
const reportData = ref<ReportOnSurveyData>({
  srNumber: issuedSrNumber((workflowState.projectInfo as any).srNo, workflowState.projectInfo.srNumber),
  purpose: {
    type: '',
    reference: ''
  },
  surveyBasis: {
    trigStations: false,
    townSurveyMarks: false,
    officialControlPoints: false,
    previousSurvey: false,
    localSystem: false,
    localSystemDetails: {
      baseMeasurementComparison: '',
      trueNorthMethod: ''
    }
  },
  beacons: workflowState.reportOnSurvey?.beacons || [],
  beaconComparison: workflowState.reportOnSurvey?.beaconComparison,
  curvilinearBoundaries: {
    applicable: false
  },
  unusualOccurrences: ''
})

// Input fields for comma-separated lists
const trigStationNamesInput = ref('')
const townSurveyMarkNamesInput = ref('')
const controlPointNamesInput = ref('')

// Update arrays from comma-separated input
const updateTrigStationNames = () => {
  reportData.value.surveyBasis.trigStationNames = trigStationNamesInput.value
    .split(',')
    .map(s => s.trim())
    .filter(s => s.length > 0)
}

const updateTownSurveyMarkNames = () => {
  reportData.value.surveyBasis.townSurveyMarkNames = townSurveyMarkNamesInput.value
    .split(',')
    .map(s => s.trim())
    .filter(s => s.length > 0)
}

const updateControlPointNames = () => {
  reportData.value.surveyBasis.controlPointNames = controlPointNamesInput.value
    .split(',')
    .map(s => s.trim())
    .filter(s => s.length > 0)
}

// Computed properties
const beaconCount = computed(() => reportData.value.beacons?.length || 0)

// The reference input is labelled per the statutory purpose subcategory
// (letter of instruction reference, planning authority approval reference).
const referenceLabel = computed(() => purposeReferenceFieldLabel(reportData.value.purpose.type))

// The survey type is Project Setup's: the report states it and does not keep its own choice (utils/surveyTypes.ts).
const projectSurveyTypeSet = computed(() => isSurveyType(workflowState.projectInfo?.surveyType))
function takeProjectSurveyType() {
  const type = reportSurveyType(workflowState.projectInfo?.surveyType, reportData.value.purpose?.type)
  if (!reportData.value.purpose) reportData.value.purpose = { type, reference: '' }
  else reportData.value.purpose.type = type
}
// The project's details may arrive after the screen opens.
watch(() => workflowState.projectInfo?.surveyType, takeProjectSurveyType)

// The report learns from the permit: from Project Setup's permit check, or, when that is not saved yet, from the uploaded
// scan itself. The reference is filled in while empty and offered while it cites something else; what the surveyor wrote
// is never replaced without the button. The land and stands are Project Setup's, so a difference is only pointed out.
const permit = ref<PermitDetails | null>(null)
const permitSurvey = ref<SurveyFacts | null>(null)
const permitText = ref('')
const permitDiffers = computed(() => (permit.value && permitSurvey.value
  ? checkPermit(permit.value, permitSurvey.value).filter((f) => f.level === 'differs' && !f.settled && ['Name of the land', 'Lots', 'Dates'].includes(f.topic))
  : []))
const permitFilled = ref('')
const permitOffer = computed(() => permitReference(permit.value, reportData.value.purpose?.reference ?? ''))
function citePermit() {
  const text = permitOffer.value?.text
  if (!text) return
  // A new object: the loaded report shares its `purpose` with the workflow, which holds what is saved.
  reportData.value.purpose = { ...reportData.value.purpose, reference: text }
  permitFilled.value = text
  unsaved.mark()
}
async function learnFromPermit() {
  const id = Number((workflowState.projectInfo as any)?.projectId)
  if (!id) return
  try {
    const got = await loadPermitCheck(id)
    permitSurvey.value = got.survey
    permit.value = got.permit
    if (!got.permit) {
      const dir = workflowState.projectInfo.workingDirectory || got.workingDirectory
      if (!dir) return
      permitText.value = 'Looking for the uploaded permit. Reading one takes about 20 seconds; you can carry on.'
      const scan = await readUploadedPermit(dir)
      if (!scan) { permitText.value = ''; return }
      if (!Object.keys(scan.reading.found).length) { permitText.value = `Nothing could be read from ${scan.file}.`; return }
      permit.value = { ...blankPermit(), ...scan.reading.found }
      permitText.value = [`Read from the scan ${scan.file}, which can be misread: check it against the paper, and save it in Project Setup > Permit check.`, ...scan.reading.doubts.filter((d) => !d.startsWith('Not found'))].join(' ')
    }
    if (permitOffer.value?.fill) citePermit()
  } catch (e) {
    console.warn('[ReportOnSurvey] The permit could not be read:', e)
    permitText.value = permitText.value && 'The uploaded permit could not be read.'
  }
}

const isFormValid = computed(() => {
  return (
    reportData.value.purpose.type !== '' &&
    reportData.value.purpose.reference !== '' &&
    (reportData.value.purpose.type !== 'other' || reportData.value.purpose.otherDescription) &&
    (reportData.value.surveyBasis.trigStations ||
     reportData.value.surveyBasis.townSurveyMarks ||
     reportData.value.surveyBasis.officialControlPoints ||
     reportData.value.surveyBasis.previousSurvey ||
     reportData.value.surveyBasis.localSystem)
  )
})

// Load existing data on mount
onMounted(async () => {
  if (workflowState.reportOnSurvey) {
    reportData.value = { ...workflowState.reportOnSurvey }
    
    // Populate input fields
    if (reportData.value.surveyBasis.trigStationNames) {
      trigStationNamesInput.value = reportData.value.surveyBasis.trigStationNames.join(', ')
    }
    if (reportData.value.surveyBasis.townSurveyMarkNames) {
      townSurveyMarkNamesInput.value = reportData.value.surveyBasis.townSurveyMarkNames.join(', ')
    }
    if (reportData.value.surveyBasis.controlPointNames) {
      controlPointNamesInput.value = reportData.value.surveyBasis.controlPointNames.join(', ')
    }
  }
  takeProjectSurveyType()
  void learnFromPermit()

  // Merge the selected control into "Survey Based On" (trig stations and official control points), keeping
  // what is already written: "Trigonometrical beacons 176/P (Kenyani) ..." without retyping the numbers.
  await mergeControlIntoReport()
  
  console.log('[ReportOnSurvey] Loaded with', beaconCount.value, 'beacons')
})

// Smart Suggestions Event Handlers

// Survey type change - auto-show suggestions
function onSurveyTypeChange() {
  if (reportData.value.purpose.type && !purposeDescription.value) {
    nextTick(() => {
      showPurposeSuggestions()
    })
  }
}

// Show purpose suggestions
function showPurposeSuggestions() {
  if (!reportData.value.purpose.type) return
  
  purposeSuggestions.value = getPurposeSuggestions(
    reportData.value.purpose.type,
    reportData.value.purpose.reference,
    workflowState.surveyorInfo.surveyDate
  )
  
  showPurposeSuggestionsDropdown.value = true
  selectedSuggestionIndex.value = 0
}

// Purpose field focus
function onPurposeFocus() {
  if (reportData.value.purpose.type && purposeSuggestions.value.length === 0) {
    showPurposeSuggestions()
  }
}

// Purpose field blur (with delay to allow click on suggestion)
let blurTimeout: number | null = null
function onPurposeBlur() {
  blurTimeout = window.setTimeout(() => {
    showPurposeSuggestionsDropdown.value = false
  }, 200)
}

// Apply purpose suggestion
function applyPurposeSuggestion(suggestion: any) {
  if (blurTimeout) {
    clearTimeout(blurTimeout)
    blurTimeout = null
  }
  
  purposeDescription.value = suggestion.text
  showPurposeSuggestionsDropdown.value = false
  
  // Focus back on textarea
  nextTick(() => {
    purposeTextarea.value?.focus()
  })
}

// Hide suggestions
function hideSuggestions() {
  showPurposeSuggestionsDropdown.value = false
  selectedSuggestionIndex.value = -1
}

// Keyboard navigation
function handleKeyDown(event: KeyboardEvent, field: string) {
  if (field === 'purpose' && showPurposeSuggestionsDropdown.value) {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      selectedSuggestionIndex.value = Math.min(
        selectedSuggestionIndex.value + 1,
        purposeSuggestions.value.length - 1
      )
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      selectedSuggestionIndex.value = Math.max(selectedSuggestionIndex.value - 1, 0)
    } else if (event.key === 'Enter' && selectedSuggestionIndex.value >= 0) {
      event.preventDefault()
      applyPurposeSuggestion(purposeSuggestions.value[selectedSuggestionIndex.value])
    } else if (event.key === 'Escape') {
      event.preventDefault()
      hideSuggestions()
    }
  }
}

// Save draft
const saveDraft = async () => {
  workflowState.reportOnSurvey = { ...reportData.value }
  await saveStepData('report-on-survey', { report_data: workflowState.reportOnSurvey })
  unsaved.clear()
  console.log('[ReportOnSurvey] Draft saved')
  notifySuccess('Draft saved successfully!')
}

// Go back to previous step
const goBack = () => {
  workflowState.currentStep = 'area-computation'
}

// Generate report
const isGenerating = ref(false)

// The control the survey was tied to, merged into "Survey Based On".
//
// It used to fill the trig list once, and only while it was empty: a report saved before the control
// selection was finished (or before the calibration was loaded) kept its one name for ever, and the
// stations selected afterwards never reached it. Now every selected control point -- the registry's and the
// ones carried from the site calibration -- is merged in each time the report is opened and whenever the
// selection changes. What the surveyor has written is kept; only what is missing is added, so it is safe to
// run again and again.
//
// The two kinds go where the report puts them: trigonometrical stations in the trig list, official control
// points (OCP, the "6091/V" series) in the official-control list. A name already in either is not added twice.
async function selectedControlForReport(): Promise<ControlName[]> {
  const project = workflowState.projectInfo
  const found: ControlName[] = []

  // carried from the site calibration: the report's own designation and kind
  for (const c of localControlFrom(workflowState)) {
    found.push({ label: c.name, ocp: c.type === 'OCP' || officialControlKindByName(c.name) === 'OCP' })
  }

  // the registry's: monument number with its monument name, "176/P (Kenyani)"
  for (const id of project.controlPointIds ?? []) {
    let cp: any
    try {
      // Shared client: the raw fetch() here sent no Authorization header. A 404/403 skips this point
      // rather than aborting the loop.
      cp = (await api.get(`/control-points/${id}`)).data
    } catch {
      continue
    }
    if (!cp) continue
    const ocp = String(cp.type ?? '').toUpperCase() === 'OCP' || officialControlKindByName(cp.monu_num) === 'OCP'
    if (cp.monu_num) found.push({ label: cp.monu_name ? `${cp.monu_num} (${displayTrigName(cp.monu_name)})` : cp.monu_num, ocp })
    else if (cp.monu_name) found.push({ label: displayTrigName(cp.monu_name), ocp })
  }
  return found
}

let mergingControl = false
async function mergeControlIntoReport(): Promise<void> {
  if (mergingControl) return
  mergingControl = true
  try {
    const found = await selectedControlForReport()
    if (found.length === 0) return
    const basis = reportData.value.surveyBasis
    if (!basis) return

    const { trig, ocp, addedTrig, addedOcp } = mergeControlNames(
      { trig: basis.trigStationNames, ocp: basis.controlPointNames },
      found,
    )

    if (addedTrig > 0) {
      basis.trigStationNames = trig
      basis.trigStations = true
      trigStationNamesInput.value = trig.join(', ')
    }
    if (addedOcp > 0) {
      basis.controlPointNames = ocp
      basis.officialControlPoints = true
      controlPointNamesInput.value = ocp.join(', ')
    }
  } catch (error) {
    console.warn('[ReportOnSurvey] Failed to merge the selected control into the report:', error)
  } finally {
    mergingControl = false
  }
}

// A selection made or changed while the report is open reaches it too.
watch(
  () => [workflowState.projectInfo.controlPointIds, workflowState.projectInfo.localControlPoints],
  () => { void mergeControlIntoReport() },
  { deep: true },
)

const generateReport = async () => {
  if (!isFormValid.value) {
    notifySuccess('Please complete all required fields before generating the report.')
    return
  }
  
  if (isGenerating.value) return
  
  try {
    isGenerating.value = true
    
    // Save to workflow state (and persist for the collated document)
    workflowState.reportOnSurvey = { ...reportData.value }
    await saveStepData('report-on-survey', { report_data: workflowState.reportOnSurvey })
    unsaved.clear()

    console.log('[ReportOnSurvey] Generating PDF...', reportData.value, 'Format:', reportFormat.value)

    const { pdf, pageCount } = await buildReportPdf()
    
    console.log('[ReportOnSurvey] PDF generated:', pageCount, 'pages')
    
    // Save to workflow state
    workflowState.documents.reportOnSurvey = {
      pdf,
      pageCount
    }
    
    // Save to file system if working directory is set
    if (workflowState.projectInfo.workingDirectory) {
      try {
        const { saveDocument } = await import('../../../services/documentStorage')
        const fileName = `${srFileStem(reportData.value.srNumber, 'Report')}_ReportOnSurvey.pdf`
        
        const result = await saveDocument({
          workingDirectory: workflowState.projectInfo.workingDirectory,
          documentType: 'report-on-survey',
          fileName,
          pdfBlob: pdf,
          // Auto-save of the latest report for this SR number — regenerating must
          // replace the previous one rather than 409 on the overwrite gate.
          overwrite: true
        })
        
        if (result.success) {
          console.log('[ReportOnSurvey] PDF saved to:', result.filePath)
        } else {
          console.warn('[ReportOnSurvey] Failed to save PDF:', result.error)
        }
      } catch (saveError) {
        console.error('[ReportOnSurvey] Error saving PDF:', saveError)
        // Continue even if save fails
      }
    }
    
    // Preview the generated report so the user sees the Report on Survey
    // itself — not the DSG Certificate that follows this step. The preview
    // modal is owned by CadastralStandardView.
    const previewFileName = `${srFileStem(reportData.value.srNumber, 'Report')}_ReportOnSurvey.pdf`
    emit('preview-report', { blob: pdf, pageCount, fileName: previewFileName })
    
    notifySuccess(`Report on Survey generated successfully! (${pageCount} pages)`)
    
    // Move to next step
    workflowState.currentStep = 'dsg-certificate'
    
  } catch (error) {
    console.error('[ReportOnSurvey] Error generating report:', error)
    notifyFailure('Could not generate the report', error)
  } finally {
    isGenerating.value = false
  }
}

// Build the report PDF from the current form data and chosen format.
const buildReportPdf = async () => {
  // The "Survey of" description is composed in one place — resolveSurveyDesignation
  // — from the surveyed parcels' stands + township + parent property captured in
  // Project Setup, matching the practitioner report (e.g. "Stand 403-405
  // Brackenhurst Township of Stand 87 Brackenhurst Township"). The composition
  // falls back to the authored designation when the parcels cannot be loaded.
  const designation = await resolveSurveyDesignation(workflowState)

  // Prepare generation options
  const options = {
    surveyorName: workflowState.surveyorInfo.landSurveyor,
    licenseNumber: workflowState.surveyorInfo.licenseNumber,
    firm: workflowState.surveyorInfo.firm,
    address: workflowState.surveyorInfo.address,
    surveyDate: surveyDateForPrint(workflowState.surveyorInfo),
    surveyOf: designation.surveyOf,
    district: projectDistrict.value,
    assistant: assistantSurveyor.value,
    township: designation.township,
    parentProperty: designation.parentProperty,
    wholePortion: designation.wholePortion,
    standNames: designation.standNames,
    instrumentDescription: workflowState.surveyorInfo.instrumentDescription || '',
    instrumentBaseSerial: workflowState.surveyorInfo.instrumentBaseSerial || '',
    instrumentRoverSerial: workflowState.surveyorInfo.instrumentRoverSerial || '',
    loZone: (workflowState.projectInfo as any)?.centralMeridian,
  }

  // The S.R. number the office issued, as saved with the project, wins over whatever this report holds
  // (utils/srNumber.ts); until one is issued the report prints ".... / <year>".
  const data = withIssuedSrNumber(reportData.value,
    issuedSrNumber(await savedProjectSrNumber(), (workflowState.projectInfo as any).srNo, reportData.value.srNumber))

  // Generate PDF based on selected format
  if (reportFormat.value === 'narrative') {
    const { generateNarrativeReportOnSurveyPDF } = await import('../../../utils/reportOnSurveyNarrativeGenerator')
    return await generateNarrativeReportOnSurveyPDF(data, options)
  }
  const { generateReportOnSurveyPDF } = await import('../../../utils/reportOnSurveyGenerator')
  return await generateReportOnSurveyPDF(data, options)
}

// Preview the report in the parent's document preview modal without saving or
// advancing the workflow.
const previewReport = async () => {
  if (!isFormValid.value) {
    notifySuccess('Please complete all required fields before previewing the report.')
    return
  }
  
  if (isGenerating.value) return
  
  try {
    isGenerating.value = true
    
    const { pdf, pageCount } = await buildReportPdf()
    const fileName = `${srFileStem(reportData.value.srNumber, 'Report')}_ReportOnSurvey_Preview.pdf`
    
    emit('preview-report', { blob: pdf, pageCount, fileName })
  } catch (error) {
    console.error('[ReportOnSurvey] Error previewing report:', error)
    notifyFailure('Could not preview the report', error)
  } finally {
    isGenerating.value = false
  }
}
</script>

<style scoped>
.report-on-survey-view {
  @apply min-h-screen bg-gray-50;
}
</style>
