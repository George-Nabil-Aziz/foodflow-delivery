import { onUnmounted, ref } from 'vue';
import { orderApi } from '../services/api.js';
import { subscribeStream } from '../services/liveStream.js';
import { useLiveUpdates } from './useLiveUpdates.js';

/**
 * The map data for one of the customer's orders while it is out for delivery
 * (spec-20). A pushed `driver.location` moves the driver at once, without a
 * request; without the stream, polling the tracking endpoint shows the last
 * known position instead (FR-20.6).
 */
export function useDriverTracking(orderId) {
  const tracking = ref(null);

  const polling = useLiveUpdates(
    async () => {
      tracking.value = (await orderApi.tracking(orderId)).data;
      return tracking.value;
    },
    {
      events: ['order.status'],
      filter: (event) => event.orderId === orderId,
      shouldStop: (data) => data.status !== 'OUT_FOR_DELIVERY',
      immediate: true,
    },
  );

  let unsubscribe = null;

  function onLocation(event) {
    if (event.type !== 'driver.location' || event.orderId !== orderId || !tracking.value) return;
    tracking.value = {
      ...tracking.value,
      driver: { latitude: event.latitude, longitude: event.longitude, updatedAt: event.updatedAt },
    };
  }

  function start() {
    polling.start();
    if (!unsubscribe) unsubscribe = subscribeStream(['driver.location'], onLocation);
  }

  function stop() {
    polling.stop();
    if (unsubscribe) unsubscribe();
    unsubscribe = null;
  }

  onUnmounted(stop);

  return { tracking, start, stop };
}
