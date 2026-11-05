import { onUnmounted, ref } from 'vue';
import { driverApi } from '../services/api.js';

/** How often a position is sent (spec-20 FR-20.1). The server refuses faster than 5 s. */
export const SHARE_INTERVAL_MS = 10_000;

/**
 * Sends the driver's position for one order while it is out for delivery.
 *
 * The browser's Geolocation API reports positions as often as it likes; the
 * latest one is kept and sent on a fixed 10-second beat, so a moving phone
 * never floods the server. `state` is what the driver is told:
 * idle | sharing | denied | unsupported | error.
 */
export function useLocationSharing() {
  const state = ref('idle');
  let watchId = null;
  let timer = null;
  let latest = null;
  let orderId = null;

  async function send() {
    if (!latest || !orderId) return;
    const position = latest;
    latest = null; // Never send the same fix twice.
    try {
      await driverApi.shareLocation(orderId, position);
      state.value = 'sharing';
    } catch (err) {
      // The order left OUT_FOR_DELIVERY (delivered, cancelled): nothing more to share.
      if (err.status === 409 || err.status === 404) stop();
      else if (err.status !== 429) state.value = 'error';
    }
  }

  function start(id) {
    if (orderId === id && watchId !== null) return;
    stop();
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      state.value = 'unsupported';
      return;
    }
    orderId = id;
    watchId = navigator.geolocation.watchPosition(
      (pos) => {
        latest = { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
        if (state.value === 'idle') send(); // The first fix goes out at once.
      },
      (err) => { state.value = err.code === 1 ? 'denied' : 'error'; },
      { enableHighAccuracy: true, maximumAge: 5_000, timeout: 20_000 },
    );
    timer = setInterval(send, SHARE_INTERVAL_MS);
  }

  function stop() {
    if (watchId !== null && typeof navigator !== 'undefined') navigator.geolocation?.clearWatch(watchId);
    if (timer) clearInterval(timer);
    watchId = null;
    timer = null;
    latest = null;
    orderId = null;
    state.value = 'idle';
  }

  onUnmounted(stop);

  return { state, start, stop };
}
