<script setup>
import { computed, onMounted, ref } from 'vue';
import { walletApi } from '../../services/api.js';
import { useUiStore } from '../../stores/ui.store.js';
import { formatMoney } from '../../utils/money.js';
import { formatDateTime } from '../../utils/datetime.js';
import { t } from '../../i18n/index.js';
import AppSpinner from '../../components/shared/AppSpinner.vue';
import ErrorState from '../../components/shared/ErrorState.vue';
import AppButton from '../../components/shared/AppButton.vue';

/**
 * The customer's wallet and loyalty points (spec-24): balance, points, how
 * they are earned and redeemed, and both histories. Every figure is the
 * server's; redeeming asks the server, which checks the balance again.
 */
const ui = useUiStore();

const summary = ref(null);
const entries = ref([]);
const points = ref([]);
const loading = ref(true);
const error = ref(null);
const redeeming = ref(false);

const ENTRY_LABEL = {
  ADMIN_CREDIT: 'Credit from FoodFlow',
  COMPLAINT_REFUND: 'Complaint refund',
  ORDER_PAYMENT: 'Paid for an order',
  ORDER_RETURN: 'Returned from a cancelled order',
  POINTS_REDEMPTION: 'Points redeemed',
};
const POINTS_LABEL = { EARNED: 'Earned on an order', REDEEMED: 'Redeemed for credit' };

async function load() {
  loading.value = true;
  error.value = null;
  try {
    const [s, e, p] = await Promise.all([walletApi.summary(), walletApi.entries({ limit: 50 }), walletApi.points({ limit: 50 })]);
    summary.value = s.data;
    entries.value = e.data;
    points.value = p.data;
  } catch (err) {
    error.value = err;
  } finally {
    loading.value = false;
  }
}

const redeemValue = computed(() => {
  const s = summary.value;
  if (!s || !s.redeemablePoints) return null;
  return (Number(s.rates.redeemValue) * (s.redeemablePoints / s.rates.redeemPoints)).toFixed(2);
});

async function redeem() {
  redeeming.value = true;
  try {
    summary.value = (await walletApi.redeem(summary.value.redeemablePoints)).data;
    ui.toastSuccess(t('Points redeemed'));
    await load();
  } catch (err) {
    ui.toastError(err.details?.[0]?.issue ?? err.message);
  } finally {
    redeeming.value = false;
  }
}

const signed = (amount) => (Number(amount) > 0 ? `+${formatMoney(amount)}` : `−${formatMoney(String(amount).replace('-', ''))}`);

onMounted(load);
</script>

<template>
  <div>
    <h1 class="text-xl font-semibold text-slate-900">{{ t('Wallet') }}</h1>

    <AppSpinner v-if="loading" class="mt-4" label="Loading your wallet" />
    <ErrorState v-else-if="error" class="mt-4" :message="error.message" @retry="load" />

    <template v-else-if="summary">
      <div class="mt-4 grid gap-4 sm:grid-cols-2">
        <section class="card p-4" aria-labelledby="balance-heading">
          <h2 id="balance-heading" class="text-sm text-slate-600">{{ t('Balance') }}</h2>
          <p class="mt-1 text-2xl font-semibold text-slate-900" data-testid="wallet-balance">{{ formatMoney(summary.balance) }}</p>
          <p class="mt-1 text-sm text-slate-600">{{ t('Use it at checkout for part or all of an order.') }}</p>
        </section>
        <section class="card p-4" aria-labelledby="points-heading">
          <h2 id="points-heading" class="text-sm text-slate-600">{{ t('Loyalty points') }}</h2>
          <p class="mt-1 text-2xl font-semibold text-slate-900" data-testid="wallet-points">{{ summary.points }}</p>
          <p class="mt-1 text-sm text-slate-600">
            {{ t('You earn 1 point for every {n} EGP of food on a delivered order. {points} points = {value}.', {
              n: summary.rates.egpPerPoint, points: summary.rates.redeemPoints, value: formatMoney(summary.rates.redeemValue),
            }) }}
          </p>
          <AppButton v-if="redeemValue" class="mt-3" size="sm" :loading="redeeming" @click="redeem">
            {{ t('Redeem {points} points for {value}', { points: summary.redeemablePoints, value: formatMoney(redeemValue) }) }}
          </AppButton>
        </section>
      </div>

      <section class="card mt-4 p-4">
        <h2 class="font-semibold text-slate-900">{{ t('Wallet history') }}</h2>
        <p v-if="entries.length === 0" class="mt-2 text-sm text-slate-600">{{ t('No wallet activity yet.') }}</p>
        <ul v-else class="mt-2 divide-y divide-slate-100 text-sm">
          <li v-for="entry in entries" :key="entry.id" class="flex justify-between gap-3 py-2">
            <span>
              <span class="text-slate-900">{{ t(ENTRY_LABEL[entry.kind] ?? entry.kind) }}</span>
              <span v-if="entry.reason" class="block text-slate-600">{{ entry.reason }}</span>
              <span class="block text-xs text-slate-500">{{ formatDateTime(entry.createdAt) }}</span>
            </span>
            <span :class="Number(entry.amount) > 0 ? 'text-emerald-800' : 'text-slate-800'">{{ signed(entry.amount) }}</span>
          </li>
        </ul>
      </section>

      <section class="card mt-4 p-4">
        <h2 class="font-semibold text-slate-900">{{ t('Points history') }}</h2>
        <p v-if="points.length === 0" class="mt-2 text-sm text-slate-600">{{ t('No points yet.') }}</p>
        <ul v-else class="mt-2 divide-y divide-slate-100 text-sm">
          <li v-for="entry in points" :key="entry.id" class="flex justify-between gap-3 py-2">
            <span>
              <span class="text-slate-900">{{ t(POINTS_LABEL[entry.kind] ?? entry.kind) }}</span>
              <span class="block text-xs text-slate-500">{{ formatDateTime(entry.createdAt) }}</span>
            </span>
            <span>{{ entry.points > 0 ? `+${entry.points}` : entry.points }}</span>
          </li>
        </ul>
      </section>
    </template>
  </div>
</template>
