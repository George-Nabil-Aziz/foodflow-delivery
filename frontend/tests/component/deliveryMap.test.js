import { describe, it, expect, beforeEach, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import DeliveryMap from '@/components/shared/DeliveryMap.vue';
import { setLocale } from '@/i18n/index.js';

// Leaflet needs a real layout engine; this stand-in records how the map is framed.
const leaflet = vi.hoisted(() => ({ map: null }));
vi.mock('leaflet', () => {
  const layer = (latLng) => {
    const l = { latLng, addTo: () => l, setLatLng: (x) => { l.latLng = x; }, remove: () => {}, getLatLng: () => l.latLng };
    return l;
  };
  return {
    default: {
      map: () => {
        leaflet.map = { setView: vi.fn(), fitBounds: vi.fn(), remove: vi.fn() };
        return leaflet.map;
      },
      tileLayer: () => layer(),
      circleMarker: (latLng) => layer(latLng),
      latLngBounds: (points) => ({ points }),
    },
  };
});
vi.mock('leaflet/dist/leaflet.css', () => ({}));

beforeEach(() => { setLocale('en'); });

const at = (latitude, longitude) => ({ latitude, longitude });

/** spec-20: the customer's card mounts the map before its positions load. */
describe('framing the delivery map', () => {
  it('frames the markers when the positions arrive after mounting, and only once', async () => {
    const wrapper = mount(DeliveryMap, { props: {} });
    await flushPromises();
    expect(leaflet.map.fitBounds).not.toHaveBeenCalled();

    await wrapper.setProps({ restaurant: at(31.2, 29.9), destination: at(31.21, 29.95), driver: at(31.205, 29.92) });
    await flushPromises();
    expect(leaflet.map.fitBounds).toHaveBeenCalledTimes(1);
    expect(leaflet.map.fitBounds.mock.calls[0][0].points).toHaveLength(3);

    // The driver moving does not undo the user's pan and zoom.
    await wrapper.setProps({ driver: at(31.207, 29.93) });
    await flushPromises();
    expect(leaflet.map.fitBounds).toHaveBeenCalledTimes(1);
  });

  it('frames at once when the positions are there on mount', async () => {
    mount(DeliveryMap, { props: { restaurant: at(30.05, 31.23), destination: at(30.06, 31.24) } });
    await flushPromises();
    expect(leaflet.map.fitBounds).toHaveBeenCalledTimes(1);
  });
});
