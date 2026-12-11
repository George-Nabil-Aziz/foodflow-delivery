<script setup>
import { computed } from 'vue';
import { useCartStore } from '../../stores/cart.store.js';
import { formatMoney } from '../../utils/money.js';
import { UNAVAILABLE_REASON_LABEL } from '../../utils/orderStatus.js';
import { locale, t } from '../../i18n/index.js';

/**
 * What "order again" could not do as asked (spec-21): lines not re-added and
 * why, prices that changed, and a restaurant that is closed or does not reach
 * the customer's address. Nothing is dropped without being said here.
 */
const cart = useCartStore();
const report = computed(() => cart.reorderReport);

const REASON_TEXT = {
  ITEM_REMOVED: 'No longer on the menu',
  ITEM_UNAVAILABLE: 'Currently unavailable',
  OPTION_REMOVED: 'An option you chose is no longer offered',
  OPTION_UNAVAILABLE: 'An option you chose is unavailable',
  OPTIONS_CHANGED: 'Its choices have changed; add it again from the menu',
};

const hasNews = computed(() => {
  const r = report.value;
  if (!r) return false;
  return r.notAdded.length > 0 || r.priceChanges.length > 0
    || r.restaurant?.isOrderable === false || r.restaurant?.deliversToAddress === false;
});
</script>

<template>
  <section v-if="hasNews" class="card mt-4 border-amber-300 bg-amber-50 p-4 text-sm text-amber-900"
           role="status" aria-labelledby="reorder-heading" data-testid="reorder-report">
    <div class="flex items-start justify-between gap-3">
      <h2 id="reorder-heading" class="font-semibold">{{ t('About your repeated order') }}</h2>
      <button type="button" class="text-amber-900 underline" @click="cart.dismissReorderReport()">
        {{ t('Dismiss') }}
      </button>
    </div>

    <p v-if="report.restaurant?.isOrderable === false" class="mt-2">
      {{ t('{name} is not taking orders right now:', { name: report.restaurant.name }) }}
      {{ t(UNAVAILABLE_REASON_LABEL[report.restaurant.unavailableReason] ?? '') }}
    </p>
    <p v-if="report.restaurant?.deliversToAddress === false" class="mt-2">
      {{ t('This restaurant delivers within {radius} km, and this address is {distance} km away. Choose another address.', {
        radius: report.restaurant.radiusKm, distance: report.restaurant.distanceKm,
      }) }}
    </p>

    <template v-if="report.notAdded.length">
      <p class="mt-2 font-medium">{{ t('Not added to your cart:') }}</p>
      <ul class="mt-1 list-disc space-y-1 ps-5">
        <li v-for="(line, index) in report.notAdded" :key="index">
          {{ line.quantity }} &times; {{ line.name }} &mdash; {{ t(REASON_TEXT[line.reason] ?? line.reason) }}
          <!-- The server's detail is English prose; the reason above already says it in Arabic. -->
          <span v-if="line.detail && locale === 'en'" class="text-amber-800">({{ line.detail }})</span>
        </li>
      </ul>
    </template>

    <template v-if="report.priceChanges.length">
      <p class="mt-2 font-medium">{{ t('Prices have changed since your order:') }}</p>
      <ul class="mt-1 list-disc space-y-1 ps-5">
        <li v-for="(change, index) in report.priceChanges" :key="index">
          {{ t('{name}: {before} → {now}', { name: change.name, before: formatMoney(change.before), now: formatMoney(change.now) }) }}
        </li>
      </ul>
    </template>
  </section>
</template>
