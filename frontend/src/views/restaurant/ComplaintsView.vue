<script setup>
import { onMounted, ref } from 'vue';
import { restaurantApi } from '../../services/api.js';
import { t } from '../../i18n/index.js';
import { COMPLAINT_STATUS_LABEL } from '../../utils/complaints.js';
import AppSpinner from '../../components/shared/AppSpinner.vue';
import EmptyState from '../../components/shared/EmptyState.vue';
import ErrorState from '../../components/shared/ErrorState.vue';
import AppPagination from '../../components/shared/AppPagination.vue';
import ComplaintCard from '../../components/shared/ComplaintCard.vue';

/** Complaints about this restaurant's orders (spec-25): read-only; support answers them. */
const complaints = ref([]);
const pagination = ref({ page: 1, totalPages: 1, total: 0 });
const loading = ref(true);
const error = ref(null);
const status = ref('');

async function load(page = 1) {
  loading.value = true;
  error.value = null;
  try {
    const res = await restaurantApi.complaints({ page, limit: 20, ...(status.value ? { status: status.value } : {}) });
    complaints.value = res.data;
    pagination.value = res.meta.pagination ?? { page: 1, totalPages: 1, total: res.data.length };
  } catch (err) {
    error.value = err;
  } finally {
    loading.value = false;
  }
}

onMounted(() => load());
</script>

<template>
  <div>
    <h1 class="text-xl font-semibold text-slate-900">{{ t('Complaints') }}</h1>
    <div class="mt-3">
      <label for="restaurant-complaint-status" class="field-label">{{ t('Status') }}</label>
      <select id="restaurant-complaint-status" v-model="status" class="field-input max-w-xs" @change="load(1)">
        <option value="">{{ t('All statuses') }}</option>
        <option v-for="(label, value) in COMPLAINT_STATUS_LABEL" :key="value" :value="value">{{ t(label) }}</option>
      </select>
    </div>
    <AppSpinner v-if="loading" class="mt-4" label="Loading complaints" />
    <ErrorState v-else-if="error" class="mt-4" :message="error.message" @retry="load" />
    <EmptyState v-else-if="complaints.length === 0" class="mt-4" title="No complaints"
                message="Customers have not complained about any of your orders." />
    <template v-else>
      <div class="mt-4 space-y-3">
        <ComplaintCard v-for="c in complaints" :key="c.id" :complaint="c" show-customer />
      </div>
      <AppPagination :pagination="pagination" @change="load" />
    </template>
  </div>
</template>
