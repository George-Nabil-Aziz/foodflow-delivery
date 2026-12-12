<script setup>
import { onMounted, ref } from 'vue';
import { adminApi } from '../../services/api.js';
import { useUiStore } from '../../stores/ui.store.js';
import { formatMoney } from '../../utils/money.js';
import { monthToDate, saveBlob } from '../../utils/download.js';
import { locale, t } from '../../i18n/index.js';
import AppSpinner from '../../components/shared/AppSpinner.vue';
import AppButton from '../../components/shared/AppButton.vue';
import PageTitle from '../../components/shared/PageTitle.vue';
import PeriodPicker from '../../components/shared/PeriodPicker.vue';

/**
 * Financial report (spec-26): platform totals, the series, what each
 * restaurant is owed and each driver earned, for a period. Every figure is
 * the server's, summed from the orders' stored snapshots; CSV exports carry
 * the same numbers.
 */
const ui = useUiStore();

const period = ref({ ...monthToDate(), groupBy: 'day' });
const report = ref(null);
const loading = ref(false);
const exporting = ref(null);

async function load() {
  loading.value = true;
  try {
    report.value = (await adminApi.financeReport(period.value)).data;
  } catch (err) {
    ui.toastError(err.details?.[0]?.issue ?? err.message);
  } finally {
    loading.value = false;
  }
}

async function exportCsv(section) {
  exporting.value = section;
  try {
    // Column names in the reader's language (spec-26 FR-26.7).
    const blob = await adminApi.financeExport({ ...period.value, section, lang: locale.value });
    saveBlob(blob, `foodflow-${section}-${period.value.from}-to-${period.value.to}.csv`);
  } catch (err) {
    ui.toastError(err.message);
  } finally {
    exporting.value = null;
  }
}

const TOTALS = [
  ['orders', 'Delivered orders', false],
  ['gmv', 'GMV (what customers paid)', true],
  ['grossFood', 'Gross food sales', true],
  ['restaurantPromotions', 'Promotions (restaurant-funded)', true],
  ['platformDiscounts', 'Discount codes (platform-funded)', true],
  ['commission', 'Commission', true],
  ['netPayable', 'Payable to restaurants', true],
  ['deliveryFee', 'Delivery fees', true],
  ['driverEarning', 'Driver earnings', true],
  ['tax', 'Tax collected', true],
  ['walletUsed', 'Paid from wallets', true],
  ['cardRefunds', 'Card refunds', true],
  ['walletRefunds', 'Complaint refunds to wallets', true],
  ['walletGoodwill', 'Goodwill credits to wallets', true],
  ['walletOutstanding', 'Wallet credit outstanding (today)', true],
];

onMounted(load);
</script>

<template>
  <div>
    <PageTitle :title="t('Finance')" />
    <PeriodPicker v-model="period" class="mt-3" @apply="load" />

    <AppSpinner v-if="loading" class="mt-4" label="Loading the report" />
    <template v-else-if="report">
      <p class="mt-3 text-sm text-slate-600">
        {{ t('Commission {rate}% of food sales after restaurant promotions. Drivers are paid {mode}.', {
          rate: Math.round(report.settings.commissionRate * 1000) / 10,
          mode: report.settings.driverPayMode === 'DELIVERY_FEE'
            ? t('each order\'s delivery fee')
            : t('{amount} per delivery', { amount: formatMoney(report.settings.driverPerDeliveryRate) }),
        }) }}
      </p>

      <dl class="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" data-testid="finance-totals">
        <div v-for="[key, label, isMoney] in TOTALS" :key="key" class="card p-3">
          <dt class="text-xs text-slate-600">{{ t(label) }}</dt>
          <dd class="mt-1 font-semibold text-slate-900">{{ isMoney ? formatMoney(report.totals[key]) : report.totals[key] }}</dd>
        </div>
      </dl>

      <section class="card mt-6 overflow-x-auto p-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="font-semibold text-slate-900">{{ t('Restaurants') }}</h2>
          <AppButton size="sm" variant="secondary" :loading="exporting === 'restaurants'" @click="exportCsv('restaurants')">
            {{ t('Export CSV') }}
          </AppButton>
        </div>
        <table class="mt-3 w-full text-sm">
          <thead>
            <tr class="text-start text-slate-600">
              <th class="py-1 text-start">{{ t('Restaurant') }}</th><th>{{ t('Orders') }}</th><th>{{ t('Gross food sales') }}</th>
              <th>{{ t('Promotions') }}</th><th>{{ t('Commission') }}</th><th>{{ t('Net payable') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in report.restaurants" :key="r.restaurantId" class="border-t border-slate-100" data-testid="finance-restaurant">
              <td class="py-1">{{ r.name }}</td><td class="text-center">{{ r.orders }}</td>
              <td class="text-end">{{ formatMoney(r.grossFood) }}</td><td class="text-end">{{ formatMoney(r.restaurantPromotions) }}</td>
              <td class="text-end">{{ formatMoney(r.commission) }}</td><td class="text-end font-medium">{{ formatMoney(r.netPayable) }}</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section class="card mt-4 overflow-x-auto p-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="font-semibold text-slate-900">{{ t('Drivers') }}</h2>
          <AppButton size="sm" variant="secondary" :loading="exporting === 'drivers'" @click="exportCsv('drivers')">
            {{ t('Export CSV') }}
          </AppButton>
        </div>
        <table class="mt-3 w-full text-sm">
          <thead>
            <tr class="text-slate-600"><th class="py-1 text-start">{{ t('Driver') }}</th><th>{{ t('Deliveries') }}</th><th>{{ t('Earnings') }}</th></tr>
          </thead>
          <tbody>
            <tr v-for="d in report.drivers" :key="d.driverUserId" class="border-t border-slate-100">
              <td class="py-1">{{ d.name }}</td><td class="text-center">{{ d.deliveries }}</td><td class="text-end">{{ formatMoney(d.earnings) }}</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section class="card mt-4 overflow-x-auto p-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="font-semibold text-slate-900">{{ t('By period') }}</h2>
          <div class="flex gap-2">
            <AppButton size="sm" variant="secondary" :loading="exporting === 'series'" @click="exportCsv('series')">{{ t('Export CSV') }}</AppButton>
            <AppButton size="sm" variant="secondary" :loading="exporting === 'orders'" @click="exportCsv('orders')">{{ t('Export orders') }}</AppButton>
          </div>
        </div>
        <table class="mt-3 w-full text-sm">
          <thead>
            <tr class="text-slate-600"><th class="py-1 text-start">{{ t('Period') }}</th><th>{{ t('Orders') }}</th><th>{{ t('GMV') }}</th><th>{{ t('Commission') }}</th></tr>
          </thead>
          <tbody>
            <tr v-for="s in report.series" :key="s.period" class="border-t border-slate-100">
              <td class="py-1">{{ s.period }}</td><td class="text-center">{{ s.orders }}</td>
              <td class="text-end">{{ formatMoney(s.gmv) }}</td><td class="text-end">{{ formatMoney(s.commission) }}</td>
            </tr>
          </tbody>
        </table>
      </section>
    </template>
  </div>
</template>
