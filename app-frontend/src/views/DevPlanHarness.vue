<template>
  <div class="dev-plan">
    <p class="dev-note">Dev only: opens the Working Plan for project {{ projectId }} without walking the workflow.</p>
    <p v-if="error" class="dev-error">{{ error }}</p>
    <WorkingPlanView v-else-if="info" :project-id="projectId" :project-info="info" :workflow-state="{ projectInfo: info }" />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import api from '@/services/api'
import WorkingPlanView from './modules/cadastral-standard/WorkingPlanView.vue'

const route = useRoute()
const projectId = computed(() => Number(route.params.projectId))
const info = ref<any>(null)
const error = ref('')

onMounted(async () => {
  try {
    const { data } = await api.get(`/survey-projects/${projectId.value}`)
    const p = data.project
    // The project's own land fields, as the workflow fills them (CadastralStandardView, onProjectChange and the
    // Project Setup step): without them the working plan's title named no land ("WORKING PLAN OF / GWELO
    // DISTRICT"), the record's DSG check composed "LOTS 1-4 OF WALKTHROUGH" from a placeholder township, and
    // the diagrams printed Lo 31° on a Lo 29 project (the meridian is the project's central_meridian).
    const designation = p.designation ?? ''
    info.value = {
      name: p.name,
      designation,
      surveyOf: designation,
      township: p.township ?? '',
      parentProperty: p.parent_property ?? p.parentProperty ?? '',
      wholePortion: p.whole_portion ?? p.wholePortion ?? 'the whole',
      district: p.district,
      surveyType: p.survey_type ?? p.surveyType,
      surveyDate: p.survey_date ?? p.surveyDate,
      srNo: p.sr_no ?? p.srNo,
      workingDirectory: p.working_directory ?? p.workingDirectory,
      centralMeridian: Number(p.central_meridian ?? p.centralMeridian ?? p.control_points?.meridian ?? p.controlPoints?.meridian ?? 31),
    }
  } catch (e: any) {
    error.value = e?.response?.data?.error ?? e?.message ?? 'Could not load the project'
  }
})
</script>
