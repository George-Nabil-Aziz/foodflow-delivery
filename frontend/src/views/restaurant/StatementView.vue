<script setup>
import { onMounted, ref } from 'vue';
import { restaurantApi } from '../../services/api.js';
import { useUiStore } from '../../stores/ui.store.js';
import { formatMoney } from '../../utils/money.js';
import { formatDateTime } from '../../utils/datetime.js';
import { monthToDate, saveBlob } from '../../utils/download.js';
import { locale, t } from '../../i18n/index.js';
import AppSpinner from '../../components/shared/AppSpinner.vue';
import AppButton from '../../components/shared/AppButton.vue';
import PeriodPicker from '../../components/shared/PeriodPicker.vue';

/**
 * The restaurant's own statement (spec-26): its food sales, its promotions,
 * the commission and what it is owed, order by order. The same figures as its
 * row in FoodFlow's report.
 */
const ui = useUiStore();

const period = ref({ ...monthToDate(), groupBy: 'day' });
const statement = ref(null);
const loading = ref(false);
const exporting = ref(false);

async function load() {
  loading.value = true;
  try {
    statement.value = (await restaurantApi.statement(period.value)).data;
  } catch (err) {
    ui.toastError(err.details?.[0]?.issue ?? err.message);
  } finally {
    loading.value = false;
  }
}

async function exportCsv() {
  exporting.value = true;
  try {
    saveBlob(
      await restaurantApi.statementExport({ ...period.value, lang: locale.value }),
      `statement-${period.value.from}-to-${period.value.to}.csv`,
    );
  } catch (err) {
    ui.toastError(err.message);
  } finally {
    exporting.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div>
    <h1 class="text-xl font-semibold text-slate-900">{{ t('Statement') }}</h1>
    <PeriodPicker v-model="period" class="mt-3" @apply="load" />

    <AppSpinner v-if="loading" class="mt-4" label="Loading the statement" />
    <template v-else-if="statement">
      <dl class="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5" data-testid="statement-totals">
        <div class="card p-3"><dt class="text-xs text-slate-600">{{ t('Delivered orders') }}</dt><dd class="font-semibold">{{ statement.totals.orders }}</dd></div>
        <div class="card p-3"><dt class="text-xs text-slate-600">{{ t('Gross food sales') }}</dt><dd class="font-semibold">{{ formatMoney(statement.totals.grossFood) }}</dd></div>
        <div class="card p-3"><dt class="text-xs text-slate-600">{{ t('Your promotions') }}</dt><dd class="font-semibold">{{ formatMoney(statement.totals.restaurantPromotions) }}</dd></div>
        <div class="card p-3">
          <dt class="text-xs text-slate-600">{{ t('Commission ({rate}%)', { rate: Math.round(statement.settings.commissionRate * 1000) / 10 }) }}</dt>
          <dd class="font-semibold">{{ formatMoney(statement.totals.commission) }}</dd>
        </div>
        <div class="card p-3"><dt class="text-xs text-slate-600">{{ t('Net payable') }}</dt><dd class="font-semibold">{{ formatMoney(statement.totals.netPayable) }}</dd></div>
      </dl>

      <section class="card mt-4 overflow-x-auto p-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="font-semibold text-slate-900">{{ t('Orders') }}</h2>
          <AppButton size="sm" variant="secondary" :loading="exporting" @click="exportCsv">{{ t('Export CSV') }}</AppButton>
        </div>
        <p v-if="statement.orders.length === 0" class="mt-2 text-sm text-slate-600">{{ t('No delivered orders in this period.') }}</p>
        <table v-else class="mt-3 w-full text-sm">
          <thead>
            <tr class="text-slate-600">
              <th class="py-1 text-start">{{ t('Order') }}</th><th>{{ t('Delivered') }}</th><th>{{ t('Gross food sales') }}</th>
              <th>{{ t('Promotions') }}</th><th>{{ t('Commission') }}</th><th>{{ t('Net payable') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="o in statement.orders" :key="o.orderId" class="border-t border-slate-100" data-testid="statement-order">
              <td class="py-1">{{ o.orderNumber }}</td><td>{{ formatDateTime(o.deliveredAt) }}</td>
              <td class="text-end">{{ formatMoney(o.grossFood) }}</td><td class="text-end">{{ formatMoney(o.restaurantPromotions) }}</td>
              <td class="text-end">{{ formatMoney(o.commission) }}</td><td class="text-end font-medium">{{ formatMoney(o.netPayable) }}</td>
            </tr>
          </tbody>
        </table>
      </section>
    </template>
  </div>
</template>
