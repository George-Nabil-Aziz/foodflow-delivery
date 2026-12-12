<script setup>
import { onMounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { restaurantApi } from '../../services/api.js';
import { useUiStore } from '../../stores/ui.store.js';
import { formatMoney } from '../../utils/money.js';
import { formatDateTime } from '../../utils/datetime.js';
import { PROMOTION_STATE_CLASS, PROMOTION_STATE_LABEL, promotionText } from '../../utils/promotions.js';
import { t } from '../../i18n/index.js';
import AppSpinner from '../../components/shared/AppSpinner.vue';
import EmptyState from '../../components/shared/EmptyState.vue';
import ErrorState from '../../components/shared/ErrorState.vue';
import AppButton from '../../components/shared/AppButton.vue';
import AppPagination from '../../components/shared/AppPagination.vue';

/**
 * The owner's promotions (spec-22): what each gives, when it runs, how often it
 * was used and what it gave away. They apply automatically; there is no code.
 */
const ui = useUiStore();

const promotions = ref([]);
const pagination = ref({ page: 1, totalPages: 1, total: 0 });
const loading = ref(true);
const error = ref(null);
const busy = ref(null);

async function load(page = 1) {
  loading.value = true;
  error.value = null;
  try {
    const res = await restaurantApi.promotions({ page, limit: 20 });
    promotions.value = res.data;
    pagination.value = res.meta.pagination ?? { page: 1, totalPages: 1, total: res.data.length };
  } catch (err) {
    error.value = err;
  } finally {
    loading.value = false;
  }
}

async function toggle(promo) {
  busy.value = promo.id;
  try {
    await restaurantApi.setPromotionActive(promo.id, !promo.isActive);
    ui.toastSuccess(promo.isActive ? t('Promotion switched off') : t('Promotion switched on'));
    await load(pagination.value.page);
  } catch (err) {
    ui.toastError(err.details?.[0]?.issue ?? err.message);
  } finally {
    busy.value = null;
  }
}

const window = (p) => {
  if (!p.startsAt && !p.endsAt) return t('Always');
  return [p.startsAt ? formatDateTime(p.startsAt) : '…', p.endsAt ? formatDateTime(p.endsAt) : '…'].join(' – ');
};

onMounted(() => load());
</script>

<template>
  <div>
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h1 class="text-xl font-semibold text-slate-900">{{ t('Promotions') }}</h1>
      <RouterLink :to="{ name: 'restaurant-promotion-new' }" class="btn-primary">{{ t('New promotion') }}</RouterLink>
    </div>
    <p class="mt-1 text-sm text-slate-600">
      {{ t('Promotions apply automatically. When a customer also has a discount code, they get whichever saves more, never both.') }}
    </p>

    <AppSpinner v-if="loading" class="mt-4" label="Loading promotions" />
    <ErrorState v-else-if="error" class="mt-4" :message="error.message" @retry="load" />
    <EmptyState v-else-if="promotions.length === 0" class="mt-4" title="No promotions yet"
                message="Create one to offer a discount on your menu." />

    <template v-else>
      <ul class="mt-4 space-y-3">
        <li v-for="promo in promotions" :key="promo.id" class="card p-4" data-testid="promotion-row">
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p class="font-medium text-slate-900">{{ promo.name }}</p>
              <p class="text-sm text-slate-700">{{ promotionText(promo) }}</p>
              <p class="text-xs text-slate-600">{{ window(promo) }}</p>
            </div>
            <span class="rounded-full border px-2 py-0.5 text-xs" :class="PROMOTION_STATE_CLASS[promo.state]">
              {{ t(PROMOTION_STATE_LABEL[promo.state] ?? promo.state, null, 'status') }}
            </span>
          </div>
          <p class="mt-2 text-sm text-slate-600">
            {{ t('Used on {count} order(s), {amount} given away', {
              count: promo.stats.usageCount, amount: formatMoney(promo.stats.totalDiscount),
            }) }}
          </p>
          <div class="mt-3 flex flex-wrap gap-2">
            <RouterLink :to="{ name: 'restaurant-promotion-edit', params: { id: promo.id } }" class="btn-secondary">
              {{ t('Edit') }}
            </RouterLink>
            <AppButton v-if="!promo.disabledByAdmin" variant="secondary" size="sm" :loading="busy === promo.id"
                       @click="toggle(promo)">
              {{ promo.isActive ? t('Switch off') : t('Switch on') }}
            </AppButton>
            <p v-else class="text-sm text-rose-800">
              {{ t('FoodFlow switched this promotion off.') }}
              <span v-if="promo.disabledReason" class="block">{{ t('Reason: {reason}', { reason: promo.disabledReason }) }}</span>
            </p>
          </div>
        </li>
      </ul>
      <AppPagination :pagination="pagination" @change="load" />
    </template>
  </div>
</template>
