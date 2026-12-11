<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { t } from '../../i18n/index.js';

/**
 * Restaurant, destination and driver on an OpenStreetMap map (spec-20).
 *
 * Leaflet is imported when the map first mounts, so pages without a map never
 * download it. Markers are plain circles: no marker image files to bundle,
 * and the colour legend below says which is which.
 */
const props = defineProps({
  restaurant: { type: Object, default: null }, // { latitude, longitude }
  destination: { type: Object, default: null },
  driver: { type: Object, default: null },
  destinationLabel: { type: String, default: 'Your address' },
});

const el = ref(null);
const failed = ref(false);
let L = null;
let map = null;
const markers = {};
// Framed once, as soon as there is something to frame; after that the user's
// pan and zoom are theirs.
let fitted = false;

const STYLE = {
  restaurant: { color: '#b45309', fillColor: '#f59e0b' },
  destination: { color: '#047857', fillColor: '#10b981' },
  driver: { color: '#1d4ed8', fillColor: '#3b82f6' },
};

const valid = (p) => p && Number.isFinite(p.latitude) && Number.isFinite(p.longitude);

function place(key, position) {
  if (!map) return;
  if (!valid(position)) {
    markers[key]?.remove();
    delete markers[key];
    return;
  }
  const latLng = [position.latitude, position.longitude];
  if (markers[key]) markers[key].setLatLng(latLng);
  else markers[key] = L.circleMarker(latLng, { radius: key === 'driver' ? 9 : 7, weight: 2, fillOpacity: 0.9, ...STYLE[key] }).addTo(map);
}

function render({ fit = false } = {}) {
  place('restaurant', props.restaurant);
  place('destination', props.destination);
  place('driver', props.driver);
  const points = Object.values(markers).map((m) => m.getLatLng());
  if (fit && points.length) {
    map.fitBounds(L.latLngBounds(points), { padding: [24, 24], maxZoom: 16 });
    fitted = true;
  }
}

onMounted(async () => {
  try {
    L = (await import('leaflet')).default;
    await import('leaflet/dist/leaflet.css');
    map = L.map(el.value, { zoomControl: true, attributionControl: true });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map);
    map.setView([30.0444, 31.2357], 12); // Cairo, until the markers say otherwise.
    render({ fit: true });
  } catch {
    failed.value = true;
  }
});

// The driver moves; the map follows only the markers, not the user's zoom.
// The positions often arrive after the map mounts, so the first ones frame it.
watch(() => [props.driver, props.restaurant, props.destination], () => render({ fit: !fitted }), { deep: true });

onBeforeUnmount(() => {
  map?.remove();
  map = null;
});
</script>

<template>
  <div>
    <p v-if="failed" class="text-sm text-slate-600">{{ t('The map could not be loaded.') }}</p>
    <div v-else ref="el" class="h-64 w-full overflow-hidden rounded-lg border border-slate-200"
         role="img" :aria-label="t('Map showing the driver, the restaurant and the delivery address')" />
    <ul class="mt-2 flex flex-wrap gap-4 text-xs text-slate-700">
      <li><span class="me-1 inline-block h-2.5 w-2.5 rounded-full bg-blue-500" aria-hidden="true" />{{ t('Driver') }}</li>
      <li><span class="me-1 inline-block h-2.5 w-2.5 rounded-full bg-amber-500" aria-hidden="true" />{{ t('Restaurant') }}</li>
      <li><span class="me-1 inline-block h-2.5 w-2.5 rounded-full bg-emerald-500" aria-hidden="true" />{{ t(destinationLabel) }}</li>
    </ul>
    <p v-if="!driver" class="mt-1 text-xs text-slate-600">{{ t('Waiting for the driver\'s location.') }}</p>
  </div>
</template>
