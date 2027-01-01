<template>
  <div class="max-w-4xl mx-auto p-6">
    <div class="bg-white shadow-lg rounded-lg p-8">
      <h1 class="text-2xl font-bold text-gray-900 mb-2">
        ⚙️ Project Setup & Configuration
      </h1>
      <p class="text-gray-600 mb-6">
        Complete one-time setup - all information will auto-populate throughout the workflow.
      </p>

      <!-- @input / @change fire for the user's own edits only, never for values loaded in code,
           so a form that fills itself in is not reported as "unsaved". -->
      <form @submit.prevent="completeSetup" class="space-y-6" @input="unsaved.mark()" @change="unsaved.mark()">
        <!-- SECTION 0: Surveyor & Project Selection -->
        <div class="border-b border-gray-200 pb-6">
          <h2 class="text-lg font-semibold text-gray-900 mb-4">
            👤 Surveyor & Project Selection
          </h2>
          
          <div class="space-y-4">
            <!-- Logged-in Surveyor Info (Read-only) -->
            <div class="bg-blue-50 border border-blue-200 rounded-lg p-4">
              <div class="flex items-start gap-3">
                <div aria-hidden="true" class="text-2xl">👤</div>
                <div class="flex-1">
                  <h3 class="text-sm font-semibold text-gray-900 mb-2">Logged-in Surveyor</h3>
                  <div v-if="selectedSurveyor" class="grid grid-cols-2 gap-3">
                    <div>
                      <label class="block text-xs font-medium text-gray-600 mb-1">Name</label>
                      <div class="text-sm font-semibold text-gray-900">{{ selectedSurveyor.name }}</div>
                    </div>
                    <div>
                      <label class="block text-xs font-medium text-gray-600 mb-1">Licence Number</label>
                      <div class="text-sm font-semibold text-gray-900">{{ selectedSurveyor.license_number }}</div>
                    </div>
                    <div>
                      <label class="block text-xs font-medium text-gray-600 mb-1">Firm</label>
                      <div class="text-sm text-gray-700">{{ selectedSurveyor.firm || 'N/A' }}</div>
                    </div>
                    <div>
                      <label class="block text-xs font-medium text-gray-600 mb-1">Address</label>
                      <div class="text-sm text-gray-700">{{ selectedSurveyor.address || 'N/A' }}</div>
                    </div>
                  </div>
                  <div v-else class="text-sm text-gray-500">
                    Loading surveyor information...
                  </div>
                </div>
              </div>
            </div>

            <!-- Project Selector -->
            <div>
              <label class="block text-sm font-medium text-gray-700 mb-2">
                Select Project *
              </label>
              <div class="flex gap-2">
                <select
                  v-model="setupData.projectId"
                  @change="onProjectChange"
                  :required="!showAddProjectForm"
                  :disabled="showAddProjectForm"
                  class="flex-1 px-4 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-blue-500 disabled:bg-gray-100 disabled:cursor-not-allowed"
                >
                  <option :value="null">-- Select project --</option>
                  <option v-for="project in filteredProjects" :key="project.id" :value="project.id">
                    {{ project.name }}
                  </option>
                </select>
                <button
                  type="button"
                  @click="toggleAddProjectForm"
                  class="px-4 py-2 bg-green-600 text-white rounded-md hover:bg-green-700 transition-colors flex items-center"
                  :title="showAddProjectForm ? 'Cancel' : 'Create New Project'"
                >
                  <span class="text-lg">{{ showAddProjectForm ? '×' : '+' }}</span>
                </button>
              </div>
              <p v-if="filteredProjects.length === 0 && !showAddProjectForm" class="mt-1 text-sm text-amber-600">
                ⚠️ No projects found. Create a new project.
              </p>
              <p v-else-if="setupData.projectId && !showAddProjectForm" class="mt-1 text-sm text-green-600">
                ✅ Project selected: {{ selectedProject?.name }}
              </p>
              
              <!-- Inline Add Project Name Input -->
              <div v-if="showAddProjectForm" class="mt-4 p-4 bg-green-50 border-2 border-green-200 rounded-lg">
                <h3 class="text-sm font-semibold text-gray-900 mb-3">📁 New Project Name</h3>
                <div class="space-y-3">
                  <div>
                    <label class="block text-xs font-medium text-gray-700 mb-1">
                      Project Name *
                    </label>
                    <input
                      v-model="newProjectName"
                      @input="onNewProjectNameInput"
                      type="text"
                      required
                      class="w-full px-3 py-2 text-sm border border-gray-300 rounded-md focus:ring-2 focus:ring-green-500 focus:border-green-500"
                      placeholder="e.g., Gweru Mining Lease"
                      @keyup.enter="addProjectToDropdown"
                    />
                  </div>
                  <div class="flex gap-2 pt-2">
                    <button
                      type="button"
                      @click="addProjectToDropdown"
                      :disabled="!newProjectName.trim()"
                      class="flex-1 px-4 py-2 text-sm font-medium text-white bg-green-600 rounded-md hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                    >
                      Add to List
                    </button>
                    <button
                      type="button"
                      @click="cancelAddProject"
                      class="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50 transition-colors"
                    >
                      Cancel
                    </button>
                  </div>
                  <p class="text-xs text-gray-500 mt-2">
                    💡 Project will be created when you click "Complete Setup & Start Workflow"
                  </p>
                </div>
              </div>
            </div>

          </div>
        </div>
        <!-- SECTION 1: Survey Information -->
        <div class="border-b border-gray-200 pb-6">
          <h2 class="text-lg font-semibold text-gray-900 mb-4">
            🗺️ Survey Information
          </h2>
          
          <div class="space-y-4">
            <!-- Survey Type -->
            <div>
              <label class="block text-sm font-medium text-gray-700 mb-2">
                Survey Type *
              </label>
              <select
                v-model="setupData.surveyType"
                required
                class="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              >
                <option value="">Select survey type...</option>
                <option v-for="t in SURVEY_TYPES" :key="t.value" :value="t.value">{{ t.label }}</option>
              </select>
              <p class="mt-1 text-sm text-gray-500">
                The purpose stated in the Report on Survey, and the templates of the later steps
              </p>
            </div>
            
            <!-- Township -->
            <div>
              <label class="block text-sm font-medium text-gray-700 mb-2">
                Township Name
              </label>
              <input
                ref="townshipInput"
                v-model="setupData.township"
                type="text"
                class="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                placeholder="e.g., Maglas Township, Widdicombe Township"
              />
              <p v-if="landHint" class="mt-2 rounded-md bg-amber-50 p-2 text-sm text-amber-900" role="status" data-testid="land-hint">{{ landHint }}</p>
              <p class="mt-1 text-sm text-gray-500">
                Appears in the General Plan title block: "[Township Name] Township comprising N stands".
                Leave it blank for land outside a township (a farm or a lot of a farm): the parent property below then names the land by itself, e.g. "Lot 7 of Testvale".
              </p>
            </div>

            <!-- Parent Property (only when the survey has an immediate parent) -->
            <div class="rounded-md border border-gray-200 p-4">
              <label class="flex items-center space-x-3 cursor-pointer">
                <input
                  id="hasParentProperty"
                  v-model="setupData.hasParentProperty"
                  type="checkbox"
                  class="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                />
                <span class="text-sm font-medium text-gray-700">
                  Does this survey have an immediate parent property?
                </span>
              </label>
              <p class="mt-1 text-sm text-gray-500">
                A whole-township survey has no parent — the designation then omits the "OF &lt;parent property&gt;" clause.
              </p>
              <div v-if="setupData.hasParentProperty" class="mt-3">
                <label class="block text-sm font-medium text-gray-700 mb-2">
                  Immediate Parent Property *
                </label>
                <input
                  v-model="setupData.parentProperty"
                  type="text"
                  required
                  class="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                  placeholder="e.g., Shabani Mine Surface Rights A, Subdivision A of Widdicombe"
                />
                <p class="mt-1 text-sm text-gray-500">
                  Appears as "OF [Parent Property]" — e.g. "STANDS 403 - 405 BRACKENHURST TOWNSHIP OF STAND 87 BRACKENHURST TOWNSHIP"
                </p>
              </div>
            </div>

            <!-- Immediate parent diagram (SI 727 single-stand Diagram reference grid) -->
            <h3 class="text-sm font-semibold text-gray-700 pt-2">Immediate Parent Diagram</h3>
            <div>
              <label class="block text-sm font-medium text-gray-700 mb-2">
                Immediate Parent Diagram No.
              </label>
              <input
                v-model="setupData.parentDiagramNo"
                type="text"
                class="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                placeholder="e.g. 8057/77"
              />
            </div>
            <div>
              <label class="block text-sm font-medium text-gray-700 mb-2">
                Type of Deed or Title
              </label>
              <select
                :value="deedTypeSelectValue(setupData.parentDiagramAnnexedTo, parentDeedTypeIsOther)"
                @change="onDeedTypeChange($event, 'parentDiagramAnnexedTo')"
                class="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              >
                <option value="">Select type...</option>
                <option value="Deed of Transfer">Deed of Transfer</option>
                <option value="Certificate of Registered Title">Certificate of Registered Title</option>
                <option value="Other">Other</option>
              </select>
              <input
                v-if="deedTypeSelectValue(setupData.parentDiagramAnnexedTo, parentDeedTypeIsOther) === 'Other'"
                v-model="setupData.parentDiagramAnnexedTo"
                type="text"
                class="mt-2 w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                placeholder="e.g. Deed of Grant"
              />
            </div>
            <div>
              <label class="block text-sm font-medium text-gray-700 mb-2">
                Deed / Certificate No.
              </label>
              <input
                v-model="setupData.deedOfTransferNo"
                type="text"
                class="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                placeholder="e.g. 1166/77"
              />
            </div>

            <!-- Original title diagram -->
            <h3 class="text-sm font-semibold text-gray-700 pt-2">Original Title Diagram</h3>
            <div>
              <label class="block text-sm font-medium text-gray-700 mb-2">
                Original Title Diagram No.
              </label>
              <input
                v-model="setupData.originalTitleDiagramNo"
                type="text"
                class="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              />
            </div>
            <div>
              <label class="block text-sm font-medium text-gray-700 mb-2">
                Type of Deed or Title
              </label>
              <select
                :value="deedTypeSelectValue(setupData.originalTitleAnnexedTo, originalTitleDeedTypeIsOther)"
                @change="onDeedTypeChange($event, 'originalTitleAnnexedTo')"
                class="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              >
                <option value="">Select type...</option>
                <option value="Deed of Transfer">Deed of Transfer</option>
                <option value="Certificate of Registered Title">Certificate of Registered Title</option>
                <option value="Other">Other</option>
              </select>
              <input
                v-if="deedTypeSelectValue(setupData.originalTitleAnnexedTo, originalTitleDeedTypeIsOther) === 'Other'"
                v-model="setupData.originalTitleAnnexedTo"
                type="text"
                class="mt-2 w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                placeholder="e.g. Deed of Grant"
              />
            </div>
            <div>
              <label class="block text-sm font-medium text-gray-700 mb-2">
                Deed / Certificate No.
              </label>
              <input
                v-model="setupData.originalTitleDeedNo"
                type="text"
                class="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                placeholder="e.g. 2201/64"
              />
            </div>

            <SearchNumbers v-if="searchesFor" :key="searchesFor.projectId" v-bind="searchesFor" :deed-no="setupData.deedOfTransferNo" @use="setupData.deedOfTransferNo = $event" @area="permitCheck?.takeDeedArea($event)" />

            <!-- The File, S.R., G.P. and Compilation numbers are given by the Surveyor-General after examination: they are entered once, on the Survey Plan screen. -->

            <!-- District -->
            <div>
              <label class="block text-sm font-medium text-gray-700 mb-2">
                District *
              </label>
              <input
                v-model="setupData.district"
                type="text"
                required
                class="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                placeholder="e.g., Gwelo"
              />
            </div>
            
            <!-- Whole / Remainder / Portion (SI 727 Seventh Schedule (b)) -->
            <div>
              <label class="block text-sm font-medium text-gray-700 mb-2">
                Survey covers *
              </label>
              <select
                v-model="setupData.wholePortion"
                required
                class="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              >
                <option value="the whole">The whole</option>
                <option value="the remainder">The remainder</option>
                <option value="a portion">A portion</option>
              </select>
              <p class="mt-1 text-sm text-gray-500">
                Used in the general plan figure description (SI 727 Seventh Schedule)
              </p>
            </div>

            <!-- Survey Date -->
            <div>
              <label class="block text-sm font-medium text-gray-700 mb-2">
                Survey Date *
              </label>
              <DateInputDDMMYYYY
                v-model="setupData.surveyDate"
                required
                class="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              />
              <label class="block text-sm font-medium text-gray-700 mt-3 mb-2">
                Survey completed (only if in a later month)
              </label>
              <DateInputDDMMYYYY
                v-model="setupData.surveyDateEnd"
                class="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              />
              <p class="mt-1 text-sm text-gray-500">
                The documents then state both months, for example "November and December 2026".
              </p>
            </div>
            
            <!-- Survey Of — derived from Township + Parent Property; not editable -->
            <div>
              <label class="block text-sm font-medium text-gray-700 mb-2">
                Survey Of (auto-composed)
              </label>
              <div class="w-full px-4 py-2 border border-gray-300 rounded-md bg-gray-50 text-gray-600">
                {{ composedSurveyOf || '— fill in the township or the parent property above —' }}
              </div>
              <p class="mt-1 text-sm text-gray-500">
                Derived from Township + Immediate Parent Property. Stand ranges are added
                automatically from the surveyed parcels on every plan, diagram and certificate.
              </p>
            </div>
            
            <!-- Assisted by -->
            <div>
              <label class="block text-sm font-medium text-gray-700 mb-2">
                Assisted by
              </label>
              <input
                v-model="setupData.assistedBy"
                type="text"
                class="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                placeholder="e.g., R. T. Mapamula"
              />
            </div>

            <!-- Instrument -->
            <div>
              <label class="block text-sm font-medium text-gray-700 mb-2">
                Instrument *
              </label>
              <input
                v-model="setupData.instrumentDescription"
                type="text"
                required
                class="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                placeholder="e.g., Trimble R6GNSS Set"
              />
            </div>

            <!-- Base serial number -->
            <div>
              <label class="block text-sm font-medium text-gray-700 mb-2">
                Base serial number
              </label>
              <input
                v-model="setupData.instrumentBaseSerial"
                type="text"
                class="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                placeholder="e.g., 5016424521"
              />
            </div>

            <!-- Rover serial number -->
            <div>
              <label class="block text-sm font-medium text-gray-700 mb-2">
                Rover serial number
              </label>
              <input
                v-model="setupData.instrumentRoverSerial"
                type="text"
                class="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                placeholder="e.g., 5146476624"
              />
            </div>
          </div>
        </div>

        <!-- SECTION 3: Coordinate System -->
        <div class="border-b border-gray-200 pb-6">
          <h2 class="text-lg font-semibold text-gray-900 mb-4">
            🌐 Coordinate System
          </h2>
          
          <div class="space-y-4">
            <!-- Lo Zone -->
            <div>
              <label class="block text-sm font-medium text-gray-700 mb-2">
                Lo Zone (Central Meridian) *
              </label>
              <select
                v-model="setupData.loZone"
                required
                class="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              >
                <option :value="null">-- Select Lo zone --</option>
                <option :value="25">Lo 25 (CM 25°E) - Western Zimbabwe</option>
                <option :value="27">Lo 27 (CM 27°E)</option>
                <option :value="29">Lo 29 (CM 29°E) - Central Zimbabwe</option>
                <option :value="31">Lo 31 (CM 31°E) - Eastern Zimbabwe</option>
                <option :value="33">Lo 33 (CM 33°E)</option>
              </select>
              <p class="mt-1 text-sm text-gray-500">
                Select based on project location
              </p>
            </div>
          </div>
        </div>

        <!-- SECTION 4: Working Directory -->
        <div>
          <h2 class="text-lg font-semibold text-gray-900 mb-4">
            📁 Working Directory
          </h2>
          <WorkingDirectorySelector
            v-model="setupData.workingDirectory"
            :project-name="selectedProject?.name || 'Project'"
            :district="setupData.district"
          />
        </div>

        <!-- SECTION 5: Permit / Instruction, Layout, Searches and Checklist (optional) -->
        <div>
          <h2 class="text-lg font-semibold text-gray-900 mb-2">
            📎 Permit, Layout, Searches and Checklist
          </h2>
          <SurveyPapersUpload
            :working-directory="setupData.workingDirectory"
            :project-name="selectedProject?.name || ''"
            :sr-number="selectedProject?.sr_no"
            @permit-uploaded="permitCheck?.readScan()"
          />
          <PermitCheck ref="permitCheck" class="mt-3" :project-id="Number(selectedProject?.id) || null" :working-directory="setupData.workingDirectory" @project-filled="takePermitFields" @correct-land="correctLand" />
        </div>

        <!-- Info Box -->
        <div class="bg-blue-50 border border-blue-200 rounded-lg p-4">
          <div class="flex">
            <div class="flex-shrink-0">
              <svg class="h-5 w-5 text-blue-400" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor">
                <path fill-rule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clip-rule="evenodd" />
              </svg>
            </div>
            <div class="ml-3">
              <h3 class="text-sm font-medium text-blue-800">🎯 One-Time Setup</h3>
              <div class="mt-2 text-sm text-blue-700">
                <p class="mb-2">
                  <strong>Complete this form once</strong> - all information will automatically populate throughout the workflow:
                </p>
                <ul class="list-disc list-inside space-y-1">
                  <li>Field Book generation</li>
                  <li>Calculations sheets</li>
                  <li>Coordinate List</li>
                  <li>Report on Survey</li>
                  <li>DSG Certificate</li>
                </ul>
                <p class="mt-2">
                  ✅ <strong>Benefits:</strong> Consistency, time savings, error prevention, better ML predictions
                </p>
              </div>
            </div>
          </div>
        </div>

        <!-- Submit Button -->
        <div class="flex justify-end space-x-4 pt-4">
          <button
            type="submit"
            :disabled="!isFormValid"
            :class="{
              'bg-blue-600 hover:bg-blue-700': isFormValid,
              'bg-gray-400 cursor-not-allowed': !isFormValid
            }"
            class="px-6 py-3 text-white rounded-md transition-colors font-medium"
          >
            ✅ Complete Setup & Start Workflow
          </button>
        </div>

        <!-- Validation Messages -->
        <div v-if="!isFormValid" class="bg-amber-50 border border-amber-200 rounded-lg p-4">
          <h3 class="text-sm font-medium text-amber-800 mb-2">⚠️ Required Fields Missing:</h3>
          <ul class="text-sm text-amber-700 space-y-1">
            <li v-if="!setupData.surveyorId">• Surveyor must be selected</li>
            <li v-if="!setupData.projectId">• Project must be selected</li>
            <li v-if="!setupData.surveyType">• Survey type is required</li>
            <li v-if="!composedSurveyOf.trim()">• A township or an immediate parent property is required</li>
            <li v-if="setupData.hasParentProperty && !setupData.parentProperty.trim()">• Immediate parent property is required</li>
            <li v-if="!setupData.district">• District is required</li>
            <li v-if="!setupData.surveyDate">• Survey date is required</li>
            <li v-if="!setupData.instrumentDescription">• Instrument is required</li>
            <li v-if="!setupData.loZone">• Lo zone must be selected</li>
            <li v-if="!setupData.workingDirectory">• Working directory must be set</li>
          </ul>
        </div>
      </form>
    </div>
  </div>
</template>

<script setup lang="ts">
import { notifyFailure, notifyWarning } from '@/composables/useNotifications'
import { ref, computed, onMounted, watch } from 'vue'
import api from '../../../services/api'
import { surveyorInfoSource } from '@/utils/surveyorInfoSource'
import { toDateInputFormat } from '@/utils/dateFormat'
import { SURVEY_TYPES } from '@/utils/surveyTypes'
import { useUnsavedWork } from '@/composables/useUnsavedWork'
import DateInputDDMMYYYY from '@/components/DateInputDDMMYYYY.vue'
import PermitCheck from '../../../components/cadastral/PermitCheck.vue'
import { deedIsPermits } from '@/utils/recordCorrections'
import SearchNumbers from '@/components/cadastral/SearchNumbers.vue'
import { landForSetup, type PermitProjectFields } from '../../../utils/permitCheck'
import SurveyPapersUpload from '../../../components/cadastral/SurveyPapersUpload.vue'
import WorkingDirectorySelector from '../../../components/cadastral/WorkingDirectorySelector.vue'
import { useAuthStore } from '../../../stores/auth'
import { useProjectSelectionStore } from '../../../stores/projectSelection'
import { composeSurveySource } from '../../../utils/planDesignation'

const emit = defineEmits<{
  complete: [setupData: {
    /** True when the project was created by this form ("+" path), not an existing one. */
    isNewProject: boolean
    surveyorId: number
    projectId: number
    surveyType: string
    township?: string
    parentProperty?: string
    deedOfTransferNo?: string
    parentDiagramNo?: string
    parentDiagramAnnexedTo?: string
    originalTitleDiagramNo?: string
    originalTitleAnnexedTo?: string
    originalTitleDeedNo?: string
    district: string
    surveyDate: string
    surveyDateEnd?: string
    /** Composed from Township + Parent Property ("BRACKENHURST TOWNSHIP OF STAND 87 …").
     *  Stand ranges are added per-sheet from the surveyed parcels. */
    surveyOf: string
    instruments: string
    assistedBy: string
    instrumentDescription: string
    instrumentBaseSerial: string
    instrumentRoverSerial: string
    loZone: number
    workingDirectory: string
    wholePortion: string
  }]
}>()

// Stores
const authStore = useAuthStore()
const projectSelectionStore = useProjectSelectionStore()

// State
/**
 * Every field that describes ONE project, blank. A new project starts from this, so none of the
 * previous project's details (township, parent property, instruments, working directory, ...) are
 * carried into it; the surveyor and the project selection are not project details and are kept apart.
 */
const blankProjectDetails = () => ({
  district: '',
  surveyType: '',
  township: '',
  hasParentProperty: false,
  parentProperty: '',
  deedOfTransferNo: '',
  parentDiagramNo: '',
  parentDiagramAnnexedTo: '',
  originalTitleDiagramNo: '',
  originalTitleAnnexedTo: '',
  originalTitleDeedNo: '',
  surveyDate: '',
  surveyDateEnd: '',
  surveyOf: '',
  instruments: '',
  assistedBy: '',
  instrumentDescription: '',
  instrumentBaseSerial: '',
  instrumentRoverSerial: '',
  loZone: null as number | null,
  workingDirectory: '',
  wholePortion: 'the whole'
})

const setupData = ref({
  surveyorId: null as number | null,
  projectId: null as number | null,
  ...blankProjectDetails(),
})

const surveyors = ref<any[]>([])
const projects = ref<any[]>([])
const surveyorsLoading = ref(false)
const surveyorsError = ref('')

// Add project form state
const showAddProjectForm = ref(false)
const newProjectName = ref('')
const permitCheck = ref<InstanceType<typeof PermitCheck> | null>(null)
// The permit check has saved these on the project: show them here too, so that saving the setup does not put the old ones back.
/** A saved project with one of the four numbers still to enter, or the permit's deed for the parent diagram's, as it was opened: its searches are read for them. */
const searchesFor = computed(() => {
  const p = projects.value.find((x) => x.id === setupData.value.projectId) as any
  if (!p?.working_directory) return null
  if (!deedIsPermits(p.deed_of_transfer_no, p.workflow_state?.step_data?.permit?.deedNo) && [p.parent_diagram_no, p.deed_of_transfer_no, p.original_title_diagram_no, p.original_title_deed_no].every((n) => String(n ?? '').trim())) return null
  return { projectId: Number(p.id), workingDirectory: String(p.working_directory), land: String(p.designation ?? '') }
})
function takePermitFields(fields: PermitProjectFields) {
  const project = projects.value.find((p) => p.id === setupData.value.projectId) as any
  if (fields.clientName && project) project.client_name = fields.clientName
  if (fields.deedOfTransferNo) {
    setupData.value.deedOfTransferNo = fields.deedOfTransferNo
    if (project) project.deed_of_transfer_no = fields.deedOfTransferNo
  }
}
// The land's name is kept in several places that saving the setup keeps in step, so it is corrected in the form, not behind it.
const townshipInput = ref<HTMLInputElement | null>(null)
const landHint = ref('')
function correctLand(wording: string | null) {
  if (wording) {
    const land = landForSetup(wording, setupData.value.township)
    setupData.value.township = land.township
    setupData.value.parentProperty = land.parentProperty
    setupData.value.hasParentProperty = true
    unsaved.mark()
  }
  landHint.value = `${wording ? "The permit's wording is filled in here. Check it against the title deed" : 'Type the name as the title deed or the parent diagram gives it, here and in the parent property below'}, then press "Complete Setup & Start Workflow" to save it.`
  townshipInput.value?.scrollIntoView({ block: 'center' })
  townshipInput.value?.focus({ preventScroll: true })
}
const pendingNewProject = ref<{ name: string; tempId: string } | null>(null)

// Computed
const selectedSurveyor = computed(() => {
  return surveyors.value.find(s => s.id === setupData.value.surveyorId)
})

const selectedProject = computed(() => {
  if (!Array.isArray(projects.value)) return null
  return projects.value.find(p => p.id === setupData.value.projectId)
})

const filteredProjects = computed(() => {
  // With schema-per-surveyor, all projects from API already belong to logged-in user
  // No need to filter by surveyor_profile_id (column doesn't exist in surveyor schemas)
  if (!Array.isArray(projects.value)) return []
  return projects.value
})

// Check if we have a pending new project
const hasPendingProject = computed(() => {
  return pendingNewProject.value !== null
})

// Form validation
const isFormValid = computed(() => {
  return (
    setupData.value.surveyorId !== null &&
    setupData.value.projectId !== null &&
    setupData.value.district.trim() !== '' &&
    setupData.value.surveyType.trim() !== '' &&
    // A township, a parent property, or both: land outside a township has none.
    composedSurveyOf.value.trim() !== '' &&
    (!setupData.value.hasParentProperty || setupData.value.parentProperty.trim() !== '') &&
    setupData.value.surveyDate.trim() !== '' &&
    setupData.value.instrumentDescription.trim() !== '' &&
    setupData.value.loZone !== null &&
    setupData.value.workingDirectory.trim() !== ''
  )
})

// The designation phrase derived from the structured township + parent fields.
// Stand ranges are added per-sheet on every plan; this is the standing "SURVEY OF"
// description persisted to the project.
const composedSurveyOf = computed(() =>
  composeSurveySource(
    setupData.value.township,
    setupData.value.hasParentProperty ? setupData.value.parentProperty : '',
  )
)

// Event handlers
function onSurveyorChange() {
  console.log('[ProjectSetup] Surveyor changed:', setupData.value.surveyorId)
  // Reset project when surveyor changes
  setupData.value.projectId = null
}

// Helper function to format date for HTML5 date input (yyyy-MM-dd)
function formatDateForInput(dateString: string | null | undefined): string {
  if (!dateString) return ''
  try {
    const date = new Date(dateString)
    if (isNaN(date.getTime())) return ''
    // Format as yyyy-MM-dd
    const year = date.getFullYear()
    const month = String(date.getMonth() + 1).padStart(2, '0')
    const day = String(date.getDate()).padStart(2, '0')
    return `${year}-${month}-${day}`
  } catch (error) {
    console.error('[ProjectSetup] Error formatting date:', error)
    return ''
  }
}

/** The completion date is kept with the surveyor's details in the workflow, not on the project record. */
async function loadSurveyDateEnd(projectId: number) {
  setupData.value.surveyDateEnd = ''
  try {
    const { data } = await api.get(`/survey-projects/${projectId}/workflow`)
    const end = surveyorInfoSource(data?.workflow_state?.step_data)?.surveyDateEnd
    if (end && Number(setupData.value.projectId) === projectId && !setupData.value.surveyDateEnd) setupData.value.surveyDateEnd = end
  } catch (error) {
    console.warn('[ProjectSetup] Completion date not loaded:', error)
  }
}

const DEED_TYPE_PRESETS = ['Deed of Transfer', 'Certificate of Registered Title']

// Tracks an in-progress "Other" selection whose text field is still empty, so the
// dropdown can distinguish "nothing chosen yet" from "user picked Other and hasn't
// typed a custom value yet" — both states share an empty setupData field.
const parentDeedTypeIsOther = ref(false)
const originalTitleDeedTypeIsOther = ref(false)

function deedTypeSelectValue(current: string, otherChosen: boolean): string {
  if (current === '') return otherChosen ? 'Other' : ''
  if (DEED_TYPE_PRESETS.includes(current)) return current
  return 'Other'
}

function onDeedTypeChange(event: Event, field: 'parentDiagramAnnexedTo' | 'originalTitleAnnexedTo') {
  const value = (event.target as HTMLSelectElement).value
  setupData.value[field] = value === 'Other' ? '' : value
  const flag = field === 'parentDiagramAnnexedTo' ? parentDeedTypeIsOther : originalTitleDeedTypeIsOther
  flag.value = value === 'Other'
}

function onProjectChange() {
  landHint.value = ''
  console.log('[ProjectSetup] Project changed:', setupData.value.projectId)
  
  // Auto-populate ALL fields from project if available
  if (selectedProject.value) {
    const project = selectedProject.value
    
    console.log('[ProjectSetup] 🔄 Auto-loading project data:', project.name)
    console.log('[ProjectSetup] Project data:', project)
    
    // Survey Information
    setupData.value.surveyType = project.survey_type || ''
    setupData.value.township = project.township || ''
    // survey_projects has no parent_property or whole_portion column: they are kept with the workflow's Project
    // Setup step, so a project opened again had lost its parent property (Testvale's "Lot 7 of Testvale").
    const savedSetup = (project as any).workflow_state?.step_data?.['project-setup'] ?? {}
    const parentProp = project.parent_property || savedSetup.parent_property || ''
    setupData.value.parentProperty = parentProp
    setupData.value.hasParentProperty = parentProp.trim() !== ''
    setupData.value.deedOfTransferNo = project.deed_of_transfer_no || ''
    setupData.value.parentDiagramNo = project.parent_diagram_no || ''
    setupData.value.parentDiagramAnnexedTo = project.parent_diagram_annexed_to || ''
    setupData.value.originalTitleDiagramNo = project.original_title_diagram_no || ''
    setupData.value.originalTitleAnnexedTo = project.original_title_annexed_to || ''
    parentDeedTypeIsOther.value = false
    originalTitleDeedTypeIsOther.value = false
    setupData.value.originalTitleDeedNo = project.original_title_deed_no || ''
    setupData.value.district = project.district || ''
    // The step's own copy first: a column added late (migration 116) holds its default, not what was chosen.
    setupData.value.wholePortion = savedSetup.whole_portion || project.whole_portion || 'the whole'
    setupData.value.surveyDate = formatDateForInput(project.survey_date)
    void loadSurveyDateEnd(project.id)
    setupData.value.surveyOf = project.designation || ''
    setupData.value.instruments = project.instruments || ''
    setupData.value.assistedBy = project.assisted_by || ''
    setupData.value.instrumentDescription = project.instrument_description || ''
    setupData.value.instrumentBaseSerial = project.instrument_base_serial || ''
    setupData.value.instrumentRoverSerial = project.instrument_rover_serial || ''

    // Coordinate System
    setupData.value.loZone = project.central_meridian || null
    setupData.value.workingDirectory = project.working_directory || ''
    
    console.log('[ProjectSetup] ✅ Auto-populated all fields:')
    console.log('[ProjectSetup]   - Survey Type:', setupData.value.surveyType)
    console.log('[ProjectSetup]   - Township:', setupData.value.township)
    console.log('[ProjectSetup]   - District:', setupData.value.district)
    console.log('[ProjectSetup]   - Survey Date:', setupData.value.surveyDate)
    console.log('[ProjectSetup]   - Survey Of:', setupData.value.surveyOf)
    console.log('[ProjectSetup]   - Instruments:', setupData.value.instruments)
    console.log('[ProjectSetup]   - Lo Zone:', setupData.value.loZone)
    console.log('[ProjectSetup]   - Working Directory:', setupData.value.workingDirectory)
  } else {
    parentDeedTypeIsOther.value = false
    originalTitleDeedTypeIsOther.value = false
  }
}

function toggleAddProjectForm() {
  showAddProjectForm.value = !showAddProjectForm.value
  if (showAddProjectForm.value) {
    // Reset form when opening
    newProjectName.value = ''
  }
}

function onNewProjectNameInput() {
  // Real-time feedback as user types
  console.log('[ProjectSetup] New project name:', newProjectName.value)
}

function cancelAddProject() {
  showAddProjectForm.value = false
  newProjectName.value = ''
}

function addProjectToDropdown() {
  if (!newProjectName.value.trim()) return
  
  console.log('[ProjectSetup] Adding project to dropdown:', newProjectName.value)
  
  // Create a temporary project object with a temp ID
  const tempId = `temp_${Date.now()}`
  pendingNewProject.value = {
    name: newProjectName.value.trim(),
    tempId: tempId
  }
  
  // Add to projects list as a temporary entry
  projects.value.push({
    id: tempId as any, // Temporary ID until project is created
    name: newProjectName.value.trim(),
    type: 'pending',
    is_temporary: true
  } as any)
  
  // A new project starts blank: the details of the project that was open are not its own. Selecting
  // it programmatically does not fire the dropdown's change handler, so they must be cleared here.
  Object.assign(setupData.value, blankProjectDetails())
  parentDeedTypeIsOther.value = false
  originalTitleDeedTypeIsOther.value = false

  // Auto-select the new project
  setupData.value.projectId = tempId as any
  
  // Close the form
  showAddProjectForm.value = false
  newProjectName.value = ''
  
  console.log('[ProjectSetup] ✅ Project added to dropdown (will be created on Complete Setup)')
}

async function createPendingProject() {
  if (!pendingNewProject.value) return null
  
  try {
    console.log('[ProjectSetup] Creating pending project:', pendingNewProject.value.name)
    
    // Shared client: hand-rolled Authorization header + hardcoded '/api' path.
    const response = await api.post('/survey-projects', {
      name: pendingNewProject.value.name,
      surveyor_profile_id: setupData.value.surveyorId,
      type: setupData.value.surveyType || 'Cadastral',
      district: setupData.value.district,
      survey_date: setupData.value.surveyDate
    })

    const data = response.data
    console.log('[ProjectSetup] ✅ Project created:', data)
    
    // Remove temporary project from list
    projects.value = projects.value.filter(p => p.id !== pendingNewProject.value?.tempId)
    
    // Add real project to list
    if (data.project) {
      projects.value.push(data.project)
      // Update setupData with real project ID
      setupData.value.projectId = data.project.id
    }
    
    // Clear pending project
    const createdProjectId = data.project?.id
    pendingNewProject.value = null
    
    return createdProjectId
  } catch (error) {
    console.error('[ProjectSetup] Error creating project:', error)
    throw error
  }
}

// Load data
async function loadSurveyors() {
  surveyorsLoading.value = true
  surveyorsError.value = ''
  
  try {
    // Shared client: hand-rolled Authorization header + hardcoded '/api' path.
    const response = await api.get('/surveyors')
    const data = response.data
    // Backend returns { ok: true, surveyors: [...] }
    surveyors.value = Array.isArray(data.surveyors) ? data.surveyors : (Array.isArray(data) ? data : [])
    console.log('[ProjectSetup] Loaded surveyors:', surveyors.value.length)
    
    // Auto-select logged-in user's surveyor profile
    if (authStore.profile?.profile?.id) {
      setupData.value.surveyorId = authStore.profile.profile.id
      await loadProjects()
    }
  } catch (error) {
    console.error('[ProjectSetup] Error loading surveyors:', error)
    surveyorsError.value = 'Failed to load surveyors'
    surveyors.value = [] // Ensure it's always an array
  } finally {
    surveyorsLoading.value = false
  }
}

async function loadProjects() {
  try {
    // Shared client: hand-rolled Authorization header + hardcoded '/api' path.
    const response = await api.get('/survey-projects')
    const data = response.data
    // Backend returns { ok: true, projects: [...] }
    projects.value = Array.isArray(data.projects) ? data.projects : (Array.isArray(data) ? data : [])
    console.log('[ProjectSetup] Loaded projects:', projects.value.length)
  } catch (error) {
    console.error('[ProjectSetup] Error loading projects:', error)
    projects.value = [] // Ensure it's always an array
  }
}

// Unsaved until the parent has saved the setup (it clears this on success, and it clears itself
// if the surveyor leaves the step).
const unsaved = useUnsavedWork('project-setup', 'Project setup details')

async function completeSetup() {
  // Validate all required fields
  if (!isFormValid.value) {
    notifyWarning('Please fill in all required fields')
    return
  }
  
  try {
    // If there's a pending new project, create it first
    let finalProjectId = setupData.value.projectId
    let createdNewProject = false
    
    if (pendingNewProject.value) {
      console.log('[ProjectSetup] 🔄 Creating pending project before completing setup...')
      createdNewProject = true
      finalProjectId = await createPendingProject()
      
      if (!finalProjectId) {
        throw new Error('Failed to create project')
      }
    }
    
    console.log('✅ Project setup complete:', setupData.value)
    console.log('📋 Survey Type:', setupData.value.surveyType)
    console.log('📝 Survey Of:', setupData.value.surveyOf)
    console.log('🌐 Lo Zone:', setupData.value.loZone)
    
    // Emit completion event with all data
    emit('complete', {
      isNewProject: createdNewProject,
      surveyorId: setupData.value.surveyorId!,
      projectId: finalProjectId!,
      surveyType: setupData.value.surveyType,
      // '' (not undefined) so a township cleared for land outside a township is saved as cleared.
      township: setupData.value.township.trim(),
      parentProperty: setupData.value.parentProperty || undefined,
      deedOfTransferNo: setupData.value.deedOfTransferNo || undefined,
      parentDiagramNo: setupData.value.parentDiagramNo || undefined,
      parentDiagramAnnexedTo: setupData.value.parentDiagramAnnexedTo || undefined,
      originalTitleDiagramNo: setupData.value.originalTitleDiagramNo || undefined,
      originalTitleAnnexedTo: setupData.value.originalTitleAnnexedTo || undefined,
      originalTitleDeedNo: setupData.value.originalTitleDeedNo || undefined,
      district: setupData.value.district,
      surveyDate: setupData.value.surveyDate,
      surveyDateEnd: setupData.value.surveyDateEnd || '',
      surveyOf: composedSurveyOf.value || setupData.value.surveyOf,
      instruments: setupData.value.instruments,
      assistedBy: setupData.value.assistedBy,
      instrumentDescription: setupData.value.instrumentDescription,
      instrumentBaseSerial: setupData.value.instrumentBaseSerial,
      instrumentRoverSerial: setupData.value.instrumentRoverSerial,
      loZone: setupData.value.loZone!,
      workingDirectory: setupData.value.workingDirectory,
      wholePortion: setupData.value.wholePortion
    })
  } catch (error) {
    console.error('[ProjectSetup] Error completing setup:', error)
    notifyFailure('Error creating project', error)
  }
}

// Initialize
onMounted(async () => {
  console.log('[ProjectSetup] Component mounted')
  
  // Load surveyors (which also calls loadProjects internally after setting surveyorId)
  await loadSurveyors()
  
  // ✅ NEW: Check for pre-selected project from Dashboard or previous session
  console.log('[ProjectSetup] Checking for pre-selected project...')
  
  // First, try to load from Pinia store (most recent)
  if (projectSelectionStore.selectedProject) {
    console.log('[ProjectSetup] ✅ Found project in Pinia store:', projectSelectionStore.selectedProject.name)
    setupData.value.projectId = projectSelectionStore.selectedProject.id
    // Trigger full field population from the loaded projects list
    onProjectChange()
    console.log('[ProjectSetup] ✅ Auto-selected project from store')
  } else {
    // Fallback: Try to load from localStorage
    const loaded = projectSelectionStore.loadFromLocalStorage()
    if (loaded && projectSelectionStore.selectedProject) {
      console.log('[ProjectSetup] ✅ Found project in localStorage:', projectSelectionStore.selectedProject.name)
      setupData.value.projectId = projectSelectionStore.selectedProject.id
      // Trigger full field population from the loaded projects list
      onProjectChange()
      console.log('[ProjectSetup] ✅ Auto-selected project from localStorage')
    } else {
      console.log('[ProjectSetup] ℹ️ No pre-selected project found')
    }
  }
})
</script>
