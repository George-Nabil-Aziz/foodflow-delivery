<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { formatTime } from '../../utils/datetime.js';
import { t } from '../../i18n/index.js';

/**
 * The delivery estimate (spec-19) as a window, never a single minute. The
 * server sends `eta` only while the order is active; null renders nothing.
 */
const props = defineProps({
  eta: { type: Object, default: null },
});

// A window already behind us is said plainly rather than shown as the future.
// The clock ticks on its own, so a page left open turns late without a new payload.
const now = ref(Date.now());
let timer = null;
onMounted(() => { timer = setInterval(() => { now.value = Date.now(); }, 30_000); });
onBeforeUnmount(() => clearInterval(timer));
const late = computed(() => props.eta && new Date(props.eta.latest).getTime() < now.value);
</script>

<template>
  <p v-if="eta" class="text-sm text-slate-700" role="status" data-testid="delivery-eta">
    <span class="font-medium text-slate-900">
      <template v-if="late">{{ t('Running late, expected soon') }}</template>
      <template v-else>
        {{ t('Arrives around {from}–{to}', { from: formatTime(eta.earliest), to: formatTime(eta.latest) }) }}
      </template>
    </span>
    <span v-if="eta.rough" class="ms-1 text-slate-600">{{ t('(rough estimate)') }}</span>
  </p>
</template>
