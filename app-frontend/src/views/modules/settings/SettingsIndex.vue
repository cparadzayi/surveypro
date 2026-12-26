<template>
  <div class="settings-index">
    <div class="text-center py-12">
      <div aria-hidden="true" class="text-6xl mb-4">⚙️</div>
      <h2 class="text-2xl font-bold text-gray-900 mb-4">Settings & Management</h2>
      <p class="text-gray-600 mb-8">
        Manage surveyors, projects, and application settings
      </p>
      
      <div class="grid grid-cols-1 md:grid-cols-2 gap-6 max-w-4xl mx-auto">
        <router-link
          to="/modules/settings/surveyors"
          class="bg-white rounded-lg shadow-md hover:shadow-lg transition-shadow p-8 text-center"
        >
          <div aria-hidden="true" class="text-5xl mb-3">👤</div>
          <h3 class="text-lg font-semibold text-gray-900 mb-2">Surveyors</h3>
          <p class="text-sm text-gray-600">
            Manage surveyor profiles and license information
          </p>
        </router-link>

        <router-link
          to="/modules/settings/projects"
          class="bg-white rounded-lg shadow-md hover:shadow-lg transition-shadow p-8 text-center"
        >
          <div aria-hidden="true" class="text-5xl mb-3">📁</div>
          <h3 class="text-lg font-semibold text-gray-900 mb-2">Projects</h3>
          <p class="text-sm text-gray-600">
            Manage survey projects and link them to surveyors
          </p>
        </router-link>

        <router-link
          to="/modules/settings/letterhead"
          class="bg-white rounded-lg shadow-md hover:shadow-lg transition-shadow p-8 text-center"
        >
          <div aria-hidden="true" class="text-5xl mb-3">🏢</div>
          <h3 class="text-lg font-semibold text-gray-900 mb-2">Firm &amp; letterhead</h3>
          <p class="text-sm text-gray-600">
            Your firm name, contact details and logo for cover letters
          </p>
        </router-link>

        <router-link
          to="/modules/settings/cadastral-base"
          class="bg-white rounded-lg shadow-md hover:shadow-lg transition-shadow p-8 text-center"
        >
          <div aria-hidden="true" class="text-5xl mb-3">🗺️</div>
          <h3 class="text-lg font-semibold text-gray-900 mb-2">Cadastral base</h3>
          <p class="text-sm text-gray-600">
            Existing parcels from which abutting properties are derived
          </p>
        </router-link>

        <router-link
          to="/modules/settings/payments"
          class="bg-white rounded-lg shadow-md hover:shadow-lg transition-shadow p-8 text-center"
        >
          <div aria-hidden="true" class="text-5xl mb-3">🧾</div>
          <h3 class="text-lg font-semibold text-gray-900 mb-2">Payments &amp; receipts</h3>
          <p class="text-sm text-gray-600">
            Job fees, deposits and part payments, with numbered receipts and statements
          </p>
        </router-link>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
// Settings index page
</script>
