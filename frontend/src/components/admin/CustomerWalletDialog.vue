<script setup>
import { ref, watch } from 'vue';
import { adminApi } from '../../services/api.js';
import { useUiStore } from '../../stores/ui.store.js';
import { useFocusTrap } from '../../composables/useFocusTrap.js';
import { formatMoney, formatSignedMoney } from '../../utils/money.js';
import { formatDateTime } from '../../utils/datetime.js';
import { t } from '../../i18n/index.js';
import { walletEntryLabel, walletEntryReason } from '../../utils/wallet.js';
import AppButton from '../shared/AppButton.vue';

/**
 * One customer's wallet for an admin (spec-24): balance, points, the latest
 * entries, and a goodwill credit that needs a reason (it is audited).
 */
const props = defineProps({
  open: { type: Boolean, default: false },
  user: { type: Object, default: null },
});
const emit = defineEmits(['close']);

const ui = useUiStore();
const wallet = ref(null);
const loading = ref(false);
const saving = ref(false);
const amount = ref('');
const reason = ref('');
const dialogRef = ref(null);

useFocusTrap(dialogRef, () => props.open, () => emit('close'));

watch(() => [props.open, props.user?.id], async ([open, id]) => {
  if (!open || !id) return;
  wallet.value = null;
  amount.value = '';
  reason.value = '';
  loading.value = true;
  try {
    wallet.value = (await adminApi.customerWallet(id)).data;
  } catch (err) {
    ui.toastError(err.message);
  } finally {
    loading.value = false;
  }
});

const canCredit = () => Number(amount.value) > 0 && reason.value.trim().length >= 5;

async function credit() {
  saving.value = true;
  try {
    wallet.value = (await adminApi.creditWallet(props.user.id, { amount: String(amount.value), reason: reason.value.trim() })).data;
    ui.toastSuccess(t('Credit added'));
    amount.value = '';
    reason.value = '';
  } catch (err) {
    ui.toastError(err.details?.[0]?.issue ?? err.message);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div v-if="open" class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" @click.self="emit('close')">
    <div ref="dialogRef" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="wallet-title"
         class="max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-surface p-5 shadow-2xl">
      <h2 id="wallet-title" class="text-lg font-semibold text-slate-900">{{ t('Wallet of {name}', { name: user?.fullName ?? '' }) }}</h2>
      <p v-if="loading" class="mt-3 text-sm text-slate-600">{{ t('Loading…') }}</p>
      <template v-else-if="wallet">
        <dl class="mt-3 grid grid-cols-2 gap-3 text-sm">
          <div><dt class="text-slate-600">{{ t('Balance') }}</dt><dd class="font-semibold" data-testid="admin-wallet-balance">{{ formatMoney(wallet.balance) }}</dd></div>
          <div><dt class="text-slate-600">{{ t('Loyalty points') }}</dt><dd class="font-semibold">{{ wallet.points }}</dd></div>
        </dl>

        <form class="mt-4 space-y-3" @submit.prevent="credit">
          <h3 class="text-sm font-semibold text-slate-900">{{ t('Add credit') }}</h3>
          <div>
            <label for="credit-amount" class="field-label">{{ t('Amount (EGP)') }}</label>
            <input id="credit-amount" v-model="amount" type="number" min="0.01" max="5000" step="0.01" class="field-input">
          </div>
          <div>
            <label for="credit-reason" class="field-label">{{ t('Reason (recorded in the audit log)') }}</label>
            <textarea id="credit-reason" v-model="reason" rows="2" maxlength="300" class="field-input" />
          </div>
          <AppButton type="submit" size="sm" :loading="saving" :disabled="!canCredit()">{{ t('Add credit') }}</AppButton>
        </form>

        <h3 class="mt-5 text-sm font-semibold text-slate-900">{{ t('Wallet history') }}</h3>
        <ul class="mt-2 divide-y divide-slate-100 text-sm">
          <li v-for="entry in wallet.entries" :key="entry.id" class="flex justify-between gap-3 py-1.5">
            <span>{{ walletEntryLabel(entry) }}<span v-if="entry.reason" class="block text-slate-600">{{ walletEntryReason(entry) }}</span>
              <span class="block text-xs text-slate-500">{{ formatDateTime(entry.createdAt) }}</span></span>
            <span class="whitespace-nowrap">{{ formatSignedMoney(entry.amount) }}</span>
          </li>
        </ul>
      </template>
      <div class="mt-5 flex justify-end">
        <AppButton variant="secondary" @click="emit('close')">{{ t('Close') }}</AppButton>
      </div>
    </div>
  </div>
</template>
