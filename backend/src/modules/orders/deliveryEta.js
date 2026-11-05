/**
 * Delivery ETA (spec-19). Pure, so every figure is checkable by hand:
 *
 *   travel      = ceil(distance_km / city_speed x 60) + handover
 *                 (default_travel + handover when the distance is unknown)
 *   PLACED,
 *   CONFIRMED   = now + preparation + pickup_buffer + travel
 *   READY       = now + pickup_buffer + travel          (preparation is done)
 *   OUT_FOR_DEL = now + travel from where the driver is  (BR-ETA3)
 *
 * PREPARING is not a stage here: preparation was already counted from the
 * moment the order was accepted, so starting it changes nothing (BR-ETA2).
 */
export const ETA_STAGES = Object.freeze(['PLACED', 'CONFIRMED', 'READY_FOR_PICKUP', 'OUT_FOR_DELIVERY']);

/** Statuses that recompute the estimate when an order reaches them. */
export const ETA_RECOMPUTE_STATUSES = Object.freeze(['CONFIRMED', 'READY_FOR_PICKUP', 'OUT_FOR_DELIVERY']);

const MINUTE_MS = 60_000;

/** Minutes on the road for a distance, or the default when it is unknown. */
export function travelMinutes(distanceKm, settings) {
  if (distanceKm === null || distanceKm === undefined || !Number.isFinite(Number(distanceKm))) {
    return settings.defaultTravelMinutes + settings.handoverMinutes;
  }
  return Math.ceil((Number(distanceKm) / settings.citySpeedKmh) * 60) + settings.handoverMinutes;
}

/**
 * The preparation time to plan with (BR-ETA4): the restaurant's measured
 * average once at least `minOrders` orders were measured, else its declared
 * `avg_preparation_minutes`. Measured minutes are rounded up: a kitchen that
 * averages 17.2 minutes is planned at 18.
 */
export function choosePreparationMinutes({ declared, measured = null, minOrders }) {
  if (measured && measured.sampleSize >= minOrders && Number.isFinite(Number(measured.averageMinutes))) {
    return { minutes: Math.max(1, Math.ceil(Number(measured.averageMinutes))), source: 'MEASURED' };
  }
  return { minutes: Number(declared), source: 'DECLARED' };
}

/**
 * The estimate for an order at a stage. `distanceKm` is from the restaurant to
 * the address (or, out for delivery, from the driver to the address); null
 * means it could not be measured, and the estimate is then marked rough.
 */
export function estimateDelivery({ stage, now = new Date(), preparationMinutes, distanceKm, settings }) {
  if (!ETA_STAGES.includes(stage)) throw new TypeError(`estimateDelivery: unknown stage "${stage}"`);
  const travel = travelMinutes(distanceKm, settings);
  let minutes = travel;
  if (stage === 'PLACED' || stage === 'CONFIRMED') minutes += preparationMinutes + settings.pickupBufferMinutes;
  if (stage === 'READY_FOR_PICKUP') minutes += settings.pickupBufferMinutes;
  const rough = distanceKm === null || distanceKm === undefined;
  return { estimatedAt: new Date(now.getTime() + minutes * MINUTE_MS), minutes, rough };
}

const FIVE_MINUTES_MS = 5 * MINUTE_MS;
const floorTo5 = (ms) => Math.floor(ms / FIVE_MINUTES_MS) * FIVE_MINUTES_MS;
const ceilTo5 = (ms) => Math.ceil(ms / FIVE_MINUTES_MS) * FIVE_MINUTES_MS;

/**
 * The window shown to people instead of a falsely precise minute (BR-ETA5):
 * the estimate +-5 minutes, or +-10 when it is rough, widened outwards to
 * whole five-minute marks. 21:13 shows as 21:05-21:20.
 */
export function etaWindow(estimatedAt, rough = false) {
  if (!estimatedAt) return null;
  const at = new Date(estimatedAt).getTime();
  const half = (rough ? 10 : 5) * MINUTE_MS;
  return {
    earliest: new Date(floorTo5(at - half)).toISOString(),
    latest: new Date(ceilTo5(at + half)).toISOString(),
  };
}
