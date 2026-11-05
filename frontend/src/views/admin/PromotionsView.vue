<script setup>
import { onMounted, ref } from 'vue';
import { adminApi } from '../../services/api.js';
import { useUiStore } from '../../stores/ui.store.js';
import { formatMoney } from '../../utils/money.js';
import { PROMOTION_STATE_CLASS, PROMOTION_STATE_LABEL, promotionText } from '../../utils/promotions.js';
import { t } from '../../i18n/index.js';
import AppSpinner from '../../components/shared/AppSpinner.vue';
import EmptyState from '../../components/shared/EmptyState.vue';
import AppButton from '../../components/shared/AppButton.vue';
import AppPagination from '../../components/shared/AppPagination.vue';
import ConfirmDialog from '../../components/shared/ConfirmDialog.vue';
import PageTitle from '../../components/shared/PageTitle.vue';

/**
 * Every restaurant's promotions (spec-22). An admin can switch one off for
 * good, with a reason that is audited; the owner cannot switch it back on.
 */
const ui = useUiStore();

const promotions = ref([]);
const pagination = ref({ page: 1, totalPages: 1, total: 0 });
const loading = ref(true);
const busy = ref(null);
const state = ref('');
const dialog = ref({ open: false, config: {}, promotion: null });

const STATES = ['', 'ACTIVE', 'SCHEDULED', 'INACTIVE', 'EXPIRED', 'DISABLED'];

async function load(page = 1) {
  loading.value = true;
  try {
    const res = await adminApi.promotions({ page, limit: 20, ...(state.value ? { state: state.value } : {}) });
    promotions.value = res.data;
    pagination.value = res.meta.pagination ?? { page: 1, totalPages: 1, total: res.data.length };
  } catch (err) {
    ui.toastError(err.message);
  } finally {
    loading.value = false;
  }
}

function askDeactivate(promotion) {
  dialog.value = {
    open: true,
    promotion,
    config: {
      title: t('Switch off {name}?', { name: promotion.name }),
      message: 'Customers stop getting this promotion at once, and the restaurant cannot switch it back on. Orders already placed keep their discount.',
      confirmLabel: 'Switch off promotion',
      requireReason: true,
      variant: 'danger',
    },
  };
}

async function confirm({ reason }) {
  const { promotion } = dialog.value;
  dialog.value = { ...dialog.value, open: false };
  busy.value = promotion.id;
  try {
    await adminApi.deactivatePromotion(promotion.id, reason);
    ui.toastSuccess(t('{name} switched off', { name: promotion.name }));
    await load(pagination.value.page);
  } catch (err) {
    ui.toastError(err.details?.[0]?.issue ?? err.message);
  } finally {
    busy.value = null;
  }
}

onMounted(() => load());
</script>

<template>
  <div>
    <PageTitle :title="t('Promotions')" />
    <div class="mt-3">
      <label for="promo-state" class="field-label">{{ t('Status') }}</label>
      <select id="promo-state" v-model="state" class="field-input max-w-xs" @change="load(1)">
        <option v-for="s in STATES" :key="s" :value="s">
          {{ s ? t(PROMOTION_STATE_LABEL[s], null, 'status') : t('All statuses') }}
        </option>
      </select>
    </div>

    <AppSpinner v-if="loading" class="mt-4" label="Loading promotions" />
    <EmptyState v-else-if="promotions.length === 0" class="mt-4" title="No promotions" message="Restaurants have not created any." />
    <template v-else>
      <ul class="mt-4 space-y-3">
        <li v-for="promo in promotions" :key="promo.id" class="card p-4" data-testid="admin-promotion-row">
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p class="font-medium text-slate-900">{{ promo.name }} &middot; {{ promo.restaurant.name }}</p>
              <p class="text-sm text-slate-700">{{ promotionText(promo) }}</p>
              <p class="text-sm text-slate-600">
                {{ t('Used on {count} order(s), {amount} given away', {
                  count: promo.stats.usageCount, amount: formatMoney(promo.stats.totalDiscount),
                }) }}
              </p>
            </div>
            <div class="flex items-center gap-2">
              <span class="rounded-full border px-2 py-0.5 text-xs" :class="PROMOTION_STATE_CLASS[promo.state]">
                {{ t(PROMOTION_STATE_LABEL[promo.state] ?? promo.state, null, 'status') }}
              </span>
              <AppButton v-if="!promo.disabledByAdmin" variant="danger" size="sm" :loading="busy === promo.id"
                         @click="askDeactivate(promo)">
                {{ t('Switch off') }}
              </AppButton>
            </div>
          </div>
        </li>
      </ul>
      <AppPagination :pagination="pagination" @change="load" />
    </template>

    <ConfirmDialog :open="dialog.open" :config="dialog.config" @accept="confirm" @cancel="dialog.open = false" />
  </div>
</template>
