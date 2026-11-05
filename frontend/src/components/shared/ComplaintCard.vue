<script setup>
import { formatMoney } from '../../utils/money.js';
import { formatDateTime } from '../../utils/datetime.js';
import { COMPLAINT_CATEGORY_LABEL, COMPLAINT_STATUS_CLASS, COMPLAINT_STATUS_LABEL } from '../../utils/complaints.js';
import { t } from '../../i18n/index.js';

/** One complaint as the customer, the restaurant and support all read it (spec-25). */
defineProps({
  complaint: { type: Object, required: true },
  showCustomer: { type: Boolean, default: false },
});
</script>

<template>
  <article class="card p-4" data-testid="complaint">
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div>
        <p class="font-medium text-slate-900">
          {{ t(COMPLAINT_CATEGORY_LABEL[complaint.category] ?? complaint.category) }}
          &middot; {{ complaint.order.orderNumber }}
        </p>
        <p class="text-sm text-slate-600">
          {{ complaint.restaurant.name }}
          <template v-if="showCustomer && complaint.customer">
            &middot; {{ complaint.customer.fullName ?? complaint.customer.firstName }}
          </template>
          &middot; {{ formatDateTime(complaint.createdAt) }}
        </p>
      </div>
      <span class="rounded-full border px-2 py-0.5 text-xs" :class="COMPLAINT_STATUS_CLASS[complaint.status]">
        {{ t(COMPLAINT_STATUS_LABEL[complaint.status] ?? complaint.status) }}
      </span>
    </div>
    <p class="mt-2 whitespace-pre-line text-sm text-slate-800">{{ complaint.description }}</p>
    <p v-if="complaint.items.length" class="mt-1 text-sm text-slate-600">
      {{ t('Items:') }} {{ complaint.items.map((i) => `${i.quantity} × ${i.name}`).join(', ') }}
    </p>
    <div v-if="complaint.reply" class="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
      <p class="font-medium text-slate-900">{{ t('Reply from FoodFlow') }}</p>
      <p class="mt-1 whitespace-pre-line text-slate-800">{{ complaint.reply }}</p>
      <p v-if="Number(complaint.refundAmount) > 0" class="mt-1 text-emerald-800">
        {{ t('{amount} was added to the wallet.', { amount: formatMoney(complaint.refundAmount) }) }}
      </p>
    </div>
    <slot />
  </article>
</template>
