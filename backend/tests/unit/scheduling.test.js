import { describe, it, expect } from 'vitest';
import { slotProblems, availableSlots, releaseAt } from '../../src/modules/orders/scheduling.js';
import { minutesOfDay } from '../../src/modules/restaurants/orderability.js';

// Cairo is UTC+2 in November. Tuesday 10 November 2026, 10:00 in Cairo.
const NOW = new Date('2026-11-10T08:00:00Z');
const cairo = (date, time) => new Date(`${date}T${time}:00+02:00`);

// Open 10:00-22:00 every day except Friday (day 5), which is closed.
const HOURS = Array.from({ length: 7 }, (_, day) => (day === 5
  ? { day_of_week: day, is_closed: true, opens_at: null, closes_at: null }
  : { day_of_week: day, is_closed: false, opens_at: '10:00:00', closes_at: '22:00:00' }));
const opts = { now: NOW, hoursRows: HOURS, preparationMinutes: 30 };

describe('slotProblems', () => {
  it('accepts a slot on a 15-minute mark, in the window, inside the hours', () => {
    expect(slotProblems(cairo('2026-11-10', '13:00'), opts)).toEqual([]);
    expect(slotProblems(cairo('2026-11-10', '22:00'), opts)).toEqual([]);
  });

  it('refuses a slot off the 15-minute steps', () => {
    expect(slotProblems(cairo('2026-11-10', '13:07'), opts)).toContain('NOT_ON_STEP');
    expect(slotProblems(new Date(cairo('2026-11-10', '13:00').getTime() + 1000), opts)).toContain('NOT_ON_STEP');
  });

  it('needs at least 45 minutes', () => {
    expect(slotProblems(cairo('2026-11-10', '10:30'), opts)).toContain('TOO_SOON');
    expect(slotProblems(cairo('2026-11-10', '10:45'), opts)).not.toContain('TOO_SOON');
  });

  it('allows at most 7 days ahead', () => {
    expect(slotProblems(cairo('2026-11-17', '10:00'), opts)).not.toContain('TOO_FAR');
    expect(slotProblems(cairo('2026-11-17', '10:15'), opts)).toContain('TOO_FAR');
  });

  it('needs the kitchen open for the whole preparation and the slot by closing time', () => {
    // Opens at 10:00 with 30 minutes to cook: 10:30 is the earliest slot.
    expect(slotProblems(cairo('2026-11-11', '10:15'), opts)).toContain('OUTSIDE_HOURS');
    expect(slotProblems(cairo('2026-11-11', '10:30'), opts)).toEqual([]);
    expect(slotProblems(cairo('2026-11-11', '22:15'), opts)).toContain('OUTSIDE_HOURS');
  });

  it('refuses a closed day, and a day with no hours', () => {
    expect(slotProblems(cairo('2026-11-13', '13:00'), opts)).toContain('OUTSIDE_HOURS');
    expect(slotProblems(cairo('2026-11-11', '13:00'), { ...opts, hoursRows: [] })).toContain('OUTSIDE_HOURS');
  });
});

describe('availableSlots', () => {
  const slots = availableSlots(opts);

  it('starts at the first mark 45 minutes ahead and steps by 15', () => {
    expect(slots[0]).toBe(cairo('2026-11-10', '10:45').toISOString());
    expect(new Date(slots[1]) - new Date(slots[0])).toBe(15 * 60_000);
  });

  it('only offers slots inside the hours and none on the closed day', () => {
    for (const slot of slots) expect(slotProblems(new Date(slot), opts)).toEqual([]);
    expect(slots.some((s) => s.startsWith('2026-11-13'))).toBe(false);
    expect(slots.every((s) => minutesOfDay(new Date(s)) % 15 === 0)).toBe(true);
  });

  it('ends within 7 days', () => {
    expect(new Date(slots.at(-1)).getTime()).toBeLessThanOrEqual(NOW.getTime() + 7 * 86_400_000);
  });
});

describe('releaseAt', () => {
  it('is the slot minus the lead time', () => {
    expect(releaseAt(cairo('2026-11-11', '13:00'), 40, HOURS)).toEqual(cairo('2026-11-11', '12:20'));
  });

  it('is never before that day\'s opening time', () => {
    expect(releaseAt(cairo('2026-11-11', '10:45'), 60, HOURS)).toEqual(cairo('2026-11-11', '10:00'));
  });
});
