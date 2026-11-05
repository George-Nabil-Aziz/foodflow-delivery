<script setup>
import { ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { complaintApi } from '../../services/api.js';
import { useUiStore } from '../../stores/ui.store.js';
import { useFocusTrap } from '../../composables/useFocusTrap.js';
import { COMPLAINT_CATEGORY_LABEL } from '../../utils/complaints.js';
import { t } from '../../i18n/index.js';
import AppButton from '../shared/AppButton.vue';

/**
 * "Report a problem" on a finished order (spec-25): what went wrong, in the
 * customer's words, and optionally which lines. The server decides whether
 * the order may still be complained about.
 */
const props = defineProps({
  open: { type: Boolean, default: false },
  order: { type: Object, default: null },
});
const emit = defineEmits(['close']);

const router = useRouter();
const ui = useUiStore();
const category = ref('MISSING_ITEM');
const description = ref('');
const itemIds = ref([]);
const sending = ref(false);
const error = ref(null);
const dialogRef = ref(null);

useFocusTrap(dialogRef, () => props.open, () => emit('close'));

watch(() => props.open, (isOpen) => {
  if (!isOpen) return;
  category.value = 'MISSING_ITEM';
  description.value = '';
  itemIds.value = [];
  error.value = null;
});

const MESSAGES = {
  COMPLAINT_ALREADY_EXISTS: 'You have already reported a problem with this order.',
  COMPLAINT_WINDOW_CLOSED: 'Complaints can be made up to 72 hours after delivery or cancellation.',
  COMPLAINT_NOT_ALLOWED: 'You can complain about an order once it is delivered or cancelled.',
};

async function send() {
  sending.value = true;
  error.value = null;
  try {
    await complaintApi.open({
      orderId: props.order.id, category: category.value, description: description.value.trim(), orderItemIds: itemIds.value,
    });
    ui.toastSuccess(t('Thank you. We will look into it and reply here.'));
    emit('close');
    router.push({ name: 'complaints' });
  } catch (err) {
    error.value = t(MESSAGES[err.code] ?? err.details?.[0]?.issue ?? err.message);
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <div v-if="open" class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" @click.self="emit('close')">
    <div ref="dialogRef" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="complaint-title"
         class="max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-surface p-5 shadow-2xl">
      <h2 id="complaint-title" class="text-lg font-semibold text-slate-900">{{ t('Report a problem') }}</h2>
      <form class="mt-3 space-y-3" @submit.prevent="send">
        <div>
          <label for="complaint-category" class="field-label">{{ t('What went wrong?') }}</label>
          <select id="complaint-category" v-model="category" class="field-input">
            <option v-for="(label, value) in COMPLAINT_CATEGORY_LABEL" :key="value" :value="value">{{ t(label) }}</option>
          </select>
        </div>
        <fieldset v-if="order?.items?.length">
          <legend class="field-label">{{ t('Which items? (optional)') }}</legend>
          <label v-for="item in order.items" :key="item.id" class="flex items-center gap-2 text-sm">
            <input v-model="itemIds" type="checkbox" :value="item.id"> {{ item.quantity }} &times; {{ item.name }}
          </label>
        </fieldset>
        <div>
          <label for="complaint-description" class="field-label">{{ t('Tell us what happened') }}</label>
          <textarea id="complaint-description" v-model="description" rows="4" maxlength="2000" class="field-input" />
          <p class="mt-1 text-xs text-slate-500">{{ t('At least 10 characters.') }}</p>
        </div>
        <p v-if="error" class="text-sm text-rose-700" role="alert">{{ error }}</p>
        <div class="flex justify-end gap-2">
          <AppButton variant="secondary" type="button" @click="emit('close')">{{ t('Cancel') }}</AppButton>
          <AppButton type="submit" :loading="sending" :disabled="description.trim().length < 10">{{ t('Send') }}</AppButton>
        </div>
      </form>
    </div>
  </div>
</template>
