import { dayOfWeek, minutesOfDay } from '../restaurants/index.js';

/**
 * Scheduled orders (spec-23), the pure part: which delivery slots exist and
 * when an order for a slot is released to the restaurant.
 *
 *  - a slot is a delivery time on a 15-minute mark (platform time zone);
 *  - at least 45 minutes and at most 7 days ahead (BR-SO1);
 *  - inside that day's opening hours: the kitchen must be open for the whole
 *    preparation, so opens <= slot - preparation and slot <= closes (BR-SO2);
 *  - released at slot - lead time (preparation + pickup + travel), but never
 *    before that day's opening time (BR-SO4).
 */
export const SLOT_STEP_MINUTES = 15;
export const MIN_LEAD_MINUTES = 45;
export const MAX_DAYS_AHEAD = 7;

const MINUTE_MS = 60_000;

const toMinutes = (time) => {
  if (!time) return null;
  const [h, m] = String(time).split(':');
  return Number(h) * 60 + Number(m);
};

/** The opening hours row of the day a moment falls on. */
const hoursOn = (hoursRows, date) => hoursRows.find((h) => h.day_of_week === dayOfWeek(date));

/**
 * Problems with a requested slot, empty when it is acceptable.
 * Codes: NOT_ON_STEP, TOO_SOON, TOO_FAR, OUTSIDE_HOURS.
 */
export function slotProblems(slot, { now = new Date(), hoursRows = [], preparationMinutes = 0 } = {}) {
  const at = new Date(slot);
  const problems = [];
  if (Number.isNaN(at.getTime())) return ['NOT_ON_STEP'];
  if (at.getUTCSeconds() !== 0 || at.getUTCMilliseconds() !== 0 || minutesOfDay(at) % SLOT_STEP_MINUTES !== 0) {
    problems.push('NOT_ON_STEP');
  }
  if (at.getTime() < now.getTime() + MIN_LEAD_MINUTES * MINUTE_MS) problems.push('TOO_SOON');
  if (at.getTime() > now.getTime() + MAX_DAYS_AHEAD * 24 * 60 * MINUTE_MS) problems.push('TOO_FAR');

  const day = hoursOn(hoursRows, at);
  const opens = toMinutes(day?.opens_at);
  const closes = toMinutes(day?.closes_at);
  const minute = minutesOfDay(at);
  if (!day || day.is_closed || opens === null || closes === null
    || minute - preparationMinutes < opens || minute > closes) {
    problems.push('OUTSIDE_HOURS');
  }
  return problems;
}

/** Every acceptable slot from now on, in order, for the slot picker. */
export function availableSlots({ now = new Date(), hoursRows = [], preparationMinutes = 0 } = {}) {
  const step = SLOT_STEP_MINUTES * MINUTE_MS;
  const first = Math.ceil((now.getTime() + MIN_LEAD_MINUTES * MINUTE_MS) / step) * step;
  const last = now.getTime() + MAX_DAYS_AHEAD * 24 * 60 * MINUTE_MS;
  const slots = [];
  for (let t = first; t <= last; t += step) {
    const at = new Date(t);
    if (slotProblems(at, { now, hoursRows, preparationMinutes }).length === 0) slots.push(at.toISOString());
  }
  return slots;
}

/**
 * When the order for `slot` goes to the restaurant: slot - leadMinutes, but
 * not before that day's opening time, when nobody would be there to accept it.
 */
export function releaseAt(slot, leadMinutes, hoursRows) {
  const at = new Date(slot);
  const release = new Date(at.getTime() - leadMinutes * MINUTE_MS);
  const opens = toMinutes(hoursOn(hoursRows, at)?.opens_at);
  if (opens === null) return release;
  const opening = new Date(at.getTime() - (minutesOfDay(at) - opens) * MINUTE_MS);
  return release < opening ? opening : release;
}
