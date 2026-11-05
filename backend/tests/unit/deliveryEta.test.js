import { describe, it, expect } from 'vitest';
import {
  travelMinutes, choosePreparationMinutes, estimateDelivery, etaWindow,
} from '../../src/modules/orders/deliveryEta.js';
import { toEtaDto } from '../../src/modules/orders/orders.mapper.js';

const settings = {
  citySpeedKmh: 20, pickupBufferMinutes: 5, handoverMinutes: 3, defaultTravelMinutes: 20,
};
const NOW = new Date('2026-11-05T19:00:00.000Z');
const minutesAfterNow = (date) => (date.getTime() - NOW.getTime()) / 60_000;

describe('travelMinutes', () => {
  it('is distance at city speed, rounded up, plus the handover', () => {
    // 5 km at 20 km/h = 15 min.
    expect(travelMinutes(5, settings)).toBe(18);
    // 2.1 km = 6.3 min -> 7.
    expect(travelMinutes(2.1, settings)).toBe(10);
    expect(travelMinutes(0, settings)).toBe(3);
  });

  it('uses the default travel time when the distance is unknown', () => {
    expect(travelMinutes(null, settings)).toBe(23);
    expect(travelMinutes(undefined, settings)).toBe(23);
  });
});

describe('choosePreparationMinutes', () => {
  it('uses the declared time without enough measured orders', () => {
    expect(choosePreparationMinutes({ declared: 30, measured: { averageMinutes: 12, sampleSize: 9 }, minOrders: 10 }))
      .toEqual({ minutes: 30, source: 'DECLARED' });
    expect(choosePreparationMinutes({ declared: 30, measured: null, minOrders: 10 }))
      .toEqual({ minutes: 30, source: 'DECLARED' });
    expect(choosePreparationMinutes({ declared: 30, measured: { averageMinutes: null, sampleSize: 0 }, minOrders: 10 }))
      .toEqual({ minutes: 30, source: 'DECLARED' });
  });

  it('uses the measured average, rounded up, at the threshold', () => {
    expect(choosePreparationMinutes({ declared: 30, measured: { averageMinutes: 17.2, sampleSize: 10 }, minOrders: 10 }))
      .toEqual({ minutes: 18, source: 'MEASURED' });
  });

  it('never plans less than a minute', () => {
    expect(choosePreparationMinutes({ declared: 30, measured: { averageMinutes: 0, sampleSize: 50 }, minOrders: 10 }).minutes)
      .toBe(1);
  });
});

describe('estimateDelivery', () => {
  it('counts preparation, pickup buffer and travel when placed or confirmed', () => {
    for (const stage of ['PLACED', 'CONFIRMED']) {
      const eta = estimateDelivery({ stage, now: NOW, preparationMinutes: 25, distanceKm: 5, settings });
      expect(minutesAfterNow(eta.estimatedAt)).toBe(25 + 5 + 18);
      expect(eta.rough).toBe(false);
    }
  });

  it('drops preparation once the order is ready', () => {
    const eta = estimateDelivery({ stage: 'READY_FOR_PICKUP', now: NOW, preparationMinutes: 25, distanceKm: 5, settings });
    expect(minutesAfterNow(eta.estimatedAt)).toBe(5 + 18);
  });

  it('is travel only once out for delivery', () => {
    const eta = estimateDelivery({ stage: 'OUT_FOR_DELIVERY', now: NOW, preparationMinutes: 25, distanceKm: 1, settings });
    expect(minutesAfterNow(eta.estimatedAt)).toBe(3 + 3);
  });

  it('marks the estimate rough when the distance is unknown', () => {
    const eta = estimateDelivery({ stage: 'CONFIRMED', now: NOW, preparationMinutes: 30, distanceKm: null, settings });
    expect(minutesAfterNow(eta.estimatedAt)).toBe(30 + 5 + 23);
    expect(eta.rough).toBe(true);
  });

  it('refuses a stage it does not know', () => {
    expect(() => estimateDelivery({ stage: 'PREPARING', now: NOW, preparationMinutes: 1, distanceKm: 1, settings }))
      .toThrow(TypeError);
  });
});

describe('etaWindow', () => {
  it('is +-5 minutes widened to five-minute marks', () => {
    expect(etaWindow('2026-11-05T19:13:00.000Z')).toEqual({
      earliest: '2026-11-05T19:05:00.000Z', latest: '2026-11-05T19:20:00.000Z',
    });
  });

  it('keeps an estimate already on a mark at +-5', () => {
    expect(etaWindow('2026-11-05T19:15:00.000Z')).toEqual({
      earliest: '2026-11-05T19:10:00.000Z', latest: '2026-11-05T19:20:00.000Z',
    });
  });

  it('is +-10 minutes when rough', () => {
    expect(etaWindow('2026-11-05T19:13:00.000Z', true)).toEqual({
      earliest: '2026-11-05T19:00:00.000Z', latest: '2026-11-05T19:25:00.000Z',
    });
  });

  it('is null without an estimate', () => {
    expect(etaWindow(null)).toBeNull();
  });
});

describe('toEtaDto', () => {
  const row = { status: 'PREPARING', estimated_delivery_at: new Date('2026-11-05T19:13:00Z'), eta_is_rough: false };

  it('shows the estimate and its window for an active order', () => {
    expect(toEtaDto(row)).toEqual({
      estimatedAt: '2026-11-05T19:13:00.000Z',
      earliest: '2026-11-05T19:05:00.000Z',
      latest: '2026-11-05T19:20:00.000Z',
      rough: false,
    });
  });

  it('shows nothing once the order is finished or when there is no estimate', () => {
    expect(toEtaDto({ ...row, status: 'DELIVERED' })).toBeNull();
    expect(toEtaDto({ ...row, status: 'CANCELLED' })).toBeNull();
    expect(toEtaDto({ ...row, estimated_delivery_at: null })).toBeNull();
  });
});
