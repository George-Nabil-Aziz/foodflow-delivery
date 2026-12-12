<script setup>
import { onMounted, ref } from 'vue';
import { adminApi } from '../../services/api.js';
import { useUiStore } from '../../stores/ui.store.js';
import { COMPLAINT_CATEGORY_LABEL, COMPLAINT_STATUS_LABEL } from '../../utils/complaints.js';
import { formatMoney } from '../../utils/money.js';
import { t } from '../../i18n/index.js';
import AppSpinner from '../../components/shared/AppSpinner.vue';
import EmptyState from '../../components/shared/EmptyState.vue';
import AppButton from '../../components/shared/AppButton.vue';
import AppPagination from '../../components/shared/AppPagination.vue';
import PageTitle from '../../components/shared/PageTitle.vue';
import ComplaintCard from '../../components/shared/ComplaintCard.vue';
import FilterSearch from '../../components/shared/FilterSearch.vue';

/**
 * The complaints queue (spec-25): OPEN -> IN_REVIEW -> RESOLVED | REJECTED.
 * Answering needs a reply the customer reads; resolving may refund to the
 * customer's wallet, up to the order total. Every step is audited.
 */
const ui = useUiStore();

const complaints = ref([]);
const pagination = ref({ page: 1, totalPages: 1, total: 0 });
const loading = ref(true);
const busy = ref(null);
// q finds an order number, a restaurant or a customer (FR-25.5).
const filters = ref({ status: 'OPEN', category: '', q: '' });
// The complaint being answered, and how.
const answer = ref({ id: null, outcome: null, reply: '', refundAmount: '', max: null });

async function load(page = 1) {
  loading.value = true;
  try {
    const params = { page, limit: 20 };
    if (filters.value.status) params.status = filters.value.status;
    if (filters.value.category) params.category = filters.value.category;
    if (filters.value.q.trim()) params.q = filters.value.q.trim();
    const res = await adminApi.complaints(params);
    // The last item of the last page was just answered: show the page before it.
    if (res.data.length === 0 && page > 1) {
      await load(page - 1);
      return;
    }
    complaints.value = res.data;
    pagination.value = res.meta.pagination ?? { page: 1, totalPages: 1, total: res.data.length };
  } catch (err) {
    ui.toastError(err.message);
  } finally {
    loading.value = false;
  }
}

async function review(c) {
  busy.value = c.id;
  try {
    await adminApi.reviewComplaint(c.id);
    await load(pagination.value.page);
  } catch (err) {
    ui.toastError(err.details?.[0]?.issue ?? err.message);
  } finally {
    busy.value = null;
  }
}

function startAnswer(c, outcome) {
  // What the customer paid and has not had back (BR-CP5); the total if the server did not say.
  answer.value = { id: c.id, outcome, reply: '', refundAmount: '', max: c.order.refundable ?? c.order.totalAmount };
}

async function sendAnswer() {
  const a = answer.value;
  busy.value = a.id;
  try {
    if (a.outcome === 'RESOLVED') {
      await adminApi.resolveComplaint(a.id, {
        reply: a.reply.trim(), ...(a.refundAmount ? { refundAmount: String(a.refundAmount) } : {}),
      });
    } else {
      await adminApi.rejectComplaint(a.id, { reply: a.reply.trim() });
    }
    ui.toastSuccess(t('Answer sent to the customer'));
    answer.value = { id: null };
    await load(pagination.value.page);
  } catch (err) {
    ui.toastError(refundProblem(err) ?? err.details?.[0]?.issue ?? err.message);
  } finally {
    busy.value = null;
  }
}

/** A refund the server refused, said in the admin's language. */
function refundProblem(err) {
  const d = err.details?.[0];
  if (d?.field !== 'refundAmount' || d.max === undefined) return null;
  return Number(d.max) === 0
    ? t('Nothing left to refund: this order\'s money was already returned.')
    : t('You can refund at most {max}.', { max: formatMoney(d.max) });
}

onMounted(() => load());
</script>

<template>
  <div>
    <PageTitle :title="t('Complaints')" />
    <div class="mt-3 flex flex-wrap items-end gap-3">
      <FilterSearch id="complaint-search" v-model="filters.q" :placeholder="t('Search by order, restaurant or customer')"
                    @update:model-value="load(1)" />
      <div>
        <label for="complaint-status" class="field-label">{{ t('Status') }}</label>
        <select id="complaint-status" v-model="filters.status" class="field-input" @change="load(1)">
          <option value="">{{ t('All statuses') }}</option>
          <option v-for="(label, value) in COMPLAINT_STATUS_LABEL" :key="value" :value="value">{{ t(label) }}</option>
        </select>
      </div>
      <div>
        <label for="complaint-category-filter" class="field-label">{{ t('Category') }}</label>
        <select id="complaint-category-filter" v-model="filters.category" class="field-input" @change="load(1)">
          <option value="">{{ t('All categories') }}</option>
          <option v-for="(label, value) in COMPLAINT_CATEGORY_LABEL" :key="value" :value="value">{{ t(label) }}</option>
        </select>
      </div>
    </div>

    <AppSpinner v-if="loading" class="mt-4" label="Loading complaints" />
    <EmptyState v-else-if="complaints.length === 0" class="mt-4" title="No complaints" message="Nothing matches these filters." />
    <template v-else>
      <div class="mt-4 space-y-3">
        <ComplaintCard v-for="c in complaints" :key="c.id" :complaint="c" show-customer>
          <div v-if="c.status === 'OPEN'" class="mt-3">
            <AppButton size="sm" :loading="busy === c.id" @click="review(c)">{{ t('Start review') }}</AppButton>
          </div>
          <div v-else-if="c.status === 'IN_REVIEW'" class="mt-3">
            <div v-if="answer.id !== c.id" class="flex gap-2">
              <AppButton size="sm" @click="startAnswer(c, 'RESOLVED')">{{ t('Resolve') }}</AppButton>
              <AppButton size="sm" variant="secondary" @click="startAnswer(c, 'REJECTED')">{{ t('Reject') }}</AppButton>
            </div>
            <form v-else class="space-y-2" data-testid="complaint-answer" @submit.prevent="sendAnswer">
              <label :for="`reply-${c.id}`" class="field-label">{{ t('Reply to the customer') }}</label>
              <textarea :id="`reply-${c.id}`" v-model="answer.reply" rows="3" maxlength="2000" class="field-input" />
              <p v-if="answer.outcome === 'RESOLVED' && Number(answer.max) === 0" class="text-sm text-slate-600">
                {{ t('Nothing left to refund: this order\'s money was already returned.') }}
              </p>
              <div v-else-if="answer.outcome === 'RESOLVED'">
                <label :for="`refund-${c.id}`" class="field-label">
                  {{ t('Refund to the wallet (optional, up to {max})', { max: formatMoney(answer.max) }) }}
                </label>
                <input :id="`refund-${c.id}`" v-model="answer.refundAmount" type="number" min="0" :max="answer.max"
                       step="0.01" class="field-input max-w-xs">
              </div>
              <div class="flex gap-2">
                <AppButton type="submit" size="sm" :loading="busy === c.id" :disabled="answer.reply.trim().length < 5">
                  {{ answer.outcome === 'RESOLVED' ? t('Resolve') : t('Reject') }}
                </AppButton>
                <AppButton type="button" size="sm" variant="secondary" @click="answer = { id: null }">{{ t('Cancel') }}</AppButton>
              </div>
            </form>
          </div>
        </ComplaintCard>
      </div>
      <AppPagination :pagination="pagination" @change="load" />
    </template>
  </div>
</template>
