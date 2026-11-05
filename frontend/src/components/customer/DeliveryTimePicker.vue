<script setup>
import { computed, ref, watch } from 'vue';
import { cartApi } from '../../services/api.js';
import { intlLocale, locale, t } from '../../i18n/index.js';
import { formatTime } from '../../utils/datetime.js';

/**
 * "As soon as possible" or "Deliver later" (spec-23). Later offers the slots
 * the server lists for the cart's restaurant - 15-minute marks inside its
 * opening hours, from 45 minutes to 7 days ahead - as a day and a time. The
 * server checks the chosen slot again at checkout.
 *
 * v-model is the chosen slot (an ISO string), or null for "now".
 */
const props = defineProps({
  modelValue: { type: String, default: null },
  canNow: { type: Boolean, default: true },
  canSchedule: { type: Boolean, default: true },
});
const emit = defineEmits(['update:modelValue']);

const mode = ref(props.modelValue ? 'LATER' : 'NOW');
const slots = ref([]);
const loading = ref(false);
const failed = ref(false);
const day = ref('');

const dayKey = (iso) => new Date(iso).toLocaleDateString('en-CA');
const dayLabel = (key) => new Date(`${key}T12:00:00`).toLocaleDateString(locale.value === 'ar' ? intlLocale.value : undefined, {
  weekday: 'long', day: 'numeric', month: 'short',
});

const days = computed(() => [...new Set(slots.value.map(dayKey))]);
const times = computed(() => slots.value.filter((s) => dayKey(s) === day.value));

async function loadSlots() {
  loading.value = true;
  failed.value = false;
  try {
    slots.value = (await cartApi.slots()).data.slots;
    day.value = days.value[0] ?? '';
    emit('update:modelValue', times.value[0] ?? null);
  } catch {
    failed.value = true;
  } finally {
    loading.value = false;
  }
}

watch(mode, (value) => {
  if (value === 'LATER') loadSlots();
  else emit('update:modelValue', null);
});

watch(day, () => {
  if (mode.value === 'LATER' && !times.value.includes(props.modelValue)) {
    emit('update:modelValue', times.value[0] ?? null);
  }
});
</script>

<template>
  <div>
    <div class="space-y-2">
      <label class="flex cursor-pointer items-start gap-3 rounded-lg border p-3"
             :class="mode === 'NOW' ? 'border-brand-500 bg-brand-50' : 'border-slate-200'">
        <input v-model="mode" type="radio" value="NOW" class="mt-1" :disabled="!canNow">
        <span class="text-sm">
          <span class="font-medium text-slate-900">{{ t('As soon as possible') }}</span>
          <span v-if="!canNow" class="block text-slate-600">{{ t('The restaurant is closed now. You can still order for later.') }}</span>
        </span>
      </label>
      <label class="flex cursor-pointer items-start gap-3 rounded-lg border p-3"
             :class="mode === 'LATER' ? 'border-brand-500 bg-brand-50' : 'border-slate-200'">
        <input v-model="mode" type="radio" value="LATER" class="mt-1" :disabled="!canSchedule"
               data-testid="deliver-later">
        <span class="text-sm">
          <span class="font-medium text-slate-900">{{ t('Deliver later') }}</span>
          <span class="block text-slate-600">{{ t('Choose a time up to 7 days ahead. You can cancel until the restaurant starts on it.') }}</span>
        </span>
      </label>
    </div>

    <div v-if="mode === 'LATER'" class="mt-3">
      <p v-if="loading" class="text-sm text-slate-600">{{ t('Loading times…') }}</p>
      <p v-else-if="failed" class="text-sm text-rose-700" role="alert">{{ t('The delivery times could not be loaded.') }}</p>
      <p v-else-if="slots.length === 0" class="text-sm text-slate-700" role="status">
        {{ t('This restaurant has no delivery times in the next 7 days.') }}
      </p>
      <div v-else class="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label for="slot-day" class="field-label">{{ t('Day') }}</label>
          <select id="slot-day" v-model="day" class="field-input">
            <option v-for="d in days" :key="d" :value="d">{{ dayLabel(d) }}</option>
          </select>
        </div>
        <div>
          <label for="slot-time" class="field-label">{{ t('Time') }}</label>
          <select id="slot-time" :value="modelValue" class="field-input" data-testid="slot-time"
                  @change="emit('update:modelValue', $event.target.value)">
            <option v-for="s in times" :key="s" :value="s">{{ formatTime(s) }}</option>
          </select>
        </div>
      </div>
    </div>
  </div>
</template>
