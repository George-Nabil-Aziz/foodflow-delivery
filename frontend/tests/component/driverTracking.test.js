import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { defineComponent, h } from 'vue';
import { driverApi, orderApi } from '@/services/api.js';
import { STREAM_EVENT_TYPES } from '@/services/liveStream.js';
import { useLocationSharing, SHARE_INTERVAL_MS } from '@/composables/useLocationSharing.js';
import DriverTrackingCard from '@/components/customer/DriverTrackingCard.vue';
import { setLocale } from '@/i18n/index.js';

// Leaflet needs a real layout engine; the map itself is not what is under test.
vi.mock('leaflet', () => {
  const layer = () => ({ addTo: () => layer(), setLatLng: vi.fn(), remove: vi.fn(), getLatLng: () => [0, 0] });
  return {
    default: {
      map: () => ({ setView: vi.fn(), fitBounds: vi.fn(), remove: vi.fn() }),
      tileLayer: () => layer(),
      circleMarker: () => layer(),
      latLngBounds: () => ({}),
    },
  };
});
vi.mock('leaflet/dist/leaflet.css', () => ({}));

beforeEach(() => {
  vi.restoreAllMocks();
  setLocale('en');
});
afterEach(() => { vi.useRealTimers(); });

/** A geolocation stand-in whose fixes the test pushes by hand. */
function fakeGeolocation({ deny = false } = {}) {
  const geo = { onFix: null, onError: null, cleared: false };
  Object.defineProperty(globalThis.navigator, 'geolocation', {
    configurable: true,
    value: {
      watchPosition: (ok, fail) => {
        geo.onFix = ok;
        geo.onError = fail;
        if (deny) fail({ code: 1 });
        return 7;
      },
      clearWatch: () => { geo.cleared = true; },
    },
  });
  return geo;
}

const fix = (latitude, longitude) => ({ coords: { latitude, longitude } });

function withSharing() {
  let api;
  const Host = defineComponent({ setup() { api = useLocationSharing(); return () => h('div'); } });
  const wrapper = mount(Host);
  return { api, wrapper };
}

describe('the driver shares their location (spec-20)', () => {
  it('sends the first fix at once and then one per interval', async () => {
    vi.useFakeTimers();
    const geo = fakeGeolocation();
    const send = vi.spyOn(driverApi, 'shareLocation').mockResolvedValue({ data: {} });
    const { api } = withSharing();

    api.start('o1');
    geo.onFix(fix(30.05, 31.23));
    await flushPromises();
    expect(send).toHaveBeenCalledWith('o1', { latitude: 30.05, longitude: 31.23 });
    expect(api.state.value).toBe('sharing');

    // Several fixes inside one interval: only the latest goes out.
    geo.onFix(fix(30.06, 31.24));
    geo.onFix(fix(30.07, 31.25));
    await vi.advanceTimersByTimeAsync(SHARE_INTERVAL_MS);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenLastCalledWith('o1', { latitude: 30.07, longitude: 31.25 });

    // No new fix: nothing is resent.
    await vi.advanceTimersByTimeAsync(SHARE_INTERVAL_MS);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('stops once the order is no longer out for delivery', async () => {
    const geo = fakeGeolocation();
    vi.spyOn(driverApi, 'shareLocation').mockRejectedValue({ status: 409 });
    const { api } = withSharing();
    api.start('o1');
    geo.onFix(fix(30.05, 31.23));
    await flushPromises();
    expect(geo.cleared).toBe(true);
    expect(api.state.value).toBe('idle');
  });

  it('reports a refused permission', () => {
    fakeGeolocation({ deny: true });
    const { api } = withSharing();
    api.start('o1');
    expect(api.state.value).toBe('denied');
  });

  it('stops watching when the view goes away', () => {
    const geo = fakeGeolocation();
    const { api, wrapper } = withSharing();
    api.start('o1');
    wrapper.unmount();
    expect(geo.cleared).toBe(true);
  });
});

describe('the customer follows the driver (spec-20)', () => {
  it('listens for driver.location on the stream', () => {
    expect(STREAM_EVENT_TYPES).toContain('driver.location');
  });

  it('loads the map data and says when the position was updated', async () => {
    vi.spyOn(orderApi, 'tracking').mockResolvedValue({
      data: {
        orderId: 'o1', status: 'OUT_FOR_DELIVERY', eta: null,
        restaurant: { name: 'Olive Grill', position: { latitude: 30.05, longitude: 31.23 } },
        destination: { latitude: 30.06, longitude: 31.24 },
        driver: { latitude: 30.055, longitude: 31.235, updatedAt: '2026-11-05T19:00:00Z' },
      },
    });
    const wrapper = mount(DriverTrackingCard, { props: { orderId: 'o1' } });
    await flushPromises();
    expect(orderApi.tracking).toHaveBeenCalledWith('o1');
    expect(wrapper.text()).toContain('Track your driver');
    expect(wrapper.text()).toContain('Location updated');
    expect(wrapper.text()).not.toContain("Waiting for the driver's location.");
    wrapper.unmount();
  });

  it('waits for the driver when no position is known yet, in Arabic too', async () => {
    setLocale('ar');
    vi.spyOn(orderApi, 'tracking').mockResolvedValue({
      data: { orderId: 'o1', status: 'OUT_FOR_DELIVERY', eta: null,
        restaurant: { name: 'x', position: null }, destination: null, driver: null },
    });
    const wrapper = mount(DriverTrackingCard, { props: { orderId: 'o1' } });
    await flushPromises();
    expect(wrapper.text()).toContain('تتبّع السائق');
    expect(wrapper.text()).toContain('في انتظار موقع السائق');
    wrapper.unmount();
  });
});
