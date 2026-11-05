<script setup>
import { onMounted } from 'vue';
import { useDriverTracking } from '../../composables/useDriverTracking.js';
import { formatTime } from '../../utils/datetime.js';
import { t } from '../../i18n/index.js';
import DeliveryMap from '../shared/DeliveryMap.vue';

/** Live map for an order out for delivery (spec-20). Mounted only in that state. */
const props = defineProps({
  orderId: { type: String, required: true },
});

const { tracking, start } = useDriverTracking(props.orderId);
onMounted(start);
</script>

<template>
  <section class="card p-4" aria-labelledby="tracking-heading">
    <h2 id="tracking-heading" class="font-semibold text-slate-900">{{ t('Track your driver') }}</h2>
    <div class="mt-3">
      <DeliveryMap :restaurant="tracking?.restaurant?.position ?? null"
                   :destination="tracking?.destination ?? null"
                   :driver="tracking?.driver ?? null" />
    </div>
    <p v-if="tracking?.driver?.updatedAt" class="mt-1 text-xs text-slate-600">
      {{ t('Location updated {time}', { time: formatTime(tracking.driver.updatedAt) }) }}
    </p>
  </section>
</template>
