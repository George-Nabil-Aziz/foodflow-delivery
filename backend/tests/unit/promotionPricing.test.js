import { describe, it, expect } from 'vitest';
import {
  isLive, promotionAmount, bestPromotion, chooseDiscount,
} from '../../src/modules/promotions/promotionPricing.js';

const NOW = new Date('2026-11-05T12:00:00Z');
const promo = (overrides = {}) => ({
  id: 'p1', kind: 'PERCENT', value: '10.00', max_discount_amount: null, min_subtotal: '0.00',
  food_item_ids: [], category_ids: [], buy_item_id: null, buy_quantity: null, free_quantity: null,
  starts_at: null, ends_at: null, is_active: true, disabled_by_admin: false,
  created_at: '2026-11-01T00:00:00Z', ...overrides,
});

// 2 x grill (cat A) at 58.00 = 116.00, 1 x soup (cat B) at 18.00. Subtotal 134.00.
const lines = [
  { foodItemId: 'grill', categoryId: 'A', unitPrice: '58.00', quantity: 2 },
  { foodItemId: 'soup', categoryId: 'B', unitPrice: '18.00', quantity: 1 },
];
const SUBTOTAL = '134.00';

describe('isLive', () => {
  it('needs active, not disabled by an admin, and inside its dates', () => {
    expect(isLive(promo(), NOW)).toBe(true);
    expect(isLive(promo({ is_active: false }), NOW)).toBe(false);
    expect(isLive(promo({ disabled_by_admin: true }), NOW)).toBe(false);
    expect(isLive(promo({ starts_at: '2026-11-06T00:00:00Z' }), NOW)).toBe(false);
    expect(isLive(promo({ ends_at: '2026-11-05T12:00:00Z' }), NOW)).toBe(false);
    expect(isLive(promo({ starts_at: '2026-11-05T12:00:00Z', ends_at: '2026-11-05T12:00:01Z' }), NOW)).toBe(true);
  });
});

describe('promotionAmount', () => {
  it('takes a percentage of the whole subtotal, half-up', () => {
    expect(promotionAmount(promo({ value: '12.50' }), lines, SUBTOTAL)).toBe('16.75');
  });

  it('caps a percentage', () => {
    expect(promotionAmount(promo({ value: '50.00', max_discount_amount: '20.00' }), lines, SUBTOTAL)).toBe('20.00');
  });

  it('takes a fixed amount, never more than what it targets', () => {
    expect(promotionAmount(promo({ kind: 'FIXED', value: '25.00' }), lines, SUBTOTAL)).toBe('25.00');
    expect(promotionAmount(promo({ kind: 'FIXED', value: '25.00', food_item_ids: ['soup'] }), lines, SUBTOTAL)).toBe('18.00');
  });

  it('counts only targeted items or categories', () => {
    expect(promotionAmount(promo({ food_item_ids: ['soup'] }), lines, SUBTOTAL)).toBe('1.80');
    expect(promotionAmount(promo({ category_ids: ['A'] }), lines, SUBTOTAL)).toBe('11.60');
    expect(promotionAmount(promo({ food_item_ids: ['soup'], category_ids: ['A'] }), lines, SUBTOTAL)).toBe('13.40');
    expect(promotionAmount(promo({ food_item_ids: ['nothing'] }), lines, SUBTOTAL)).toBe('0.00');
  });

  it('needs the minimum subtotal', () => {
    expect(promotionAmount(promo({ min_subtotal: '134.01' }), lines, SUBTOTAL)).toBe('0.00');
    expect(promotionAmount(promo({ min_subtotal: '134.00' }), lines, SUBTOTAL)).toBe('13.40');
  });

  describe('buy X get Y', () => {
    const bxgy = (x, y, overrides = {}) => promo({
      kind: 'BUY_X_GET_Y', value: null, buy_item_id: 'grill', buy_quantity: x, free_quantity: y, ...overrides,
    });

    it('gives Y of every X + Y units free', () => {
      expect(promotionAmount(bxgy(1, 1), lines, SUBTOTAL)).toBe('58.00');
      expect(promotionAmount(bxgy(2, 1), lines, SUBTOTAL)).toBe('0.00');
    });

    it('frees the cheapest units first', () => {
      const mixed = [
        { foodItemId: 'grill', categoryId: 'A', unitPrice: '70.50', quantity: 2 },
        { foodItemId: 'grill', categoryId: 'A', unitPrice: '58.00', quantity: 2 },
      ];
      // 4 units, buy 1 get 1: two free, the two at 58.00.
      expect(promotionAmount(bxgy(1, 1), mixed, '257.00')).toBe('116.00');
      // Buy 2 get 1: one free, at 58.00.
      expect(promotionAmount(bxgy(2, 1), mixed, '257.00')).toBe('58.00');
    });

    it('does nothing for an item that was deleted', () => {
      expect(promotionAmount(bxgy(1, 1, { buy_item_id: null }), lines, SUBTOTAL)).toBe('0.00');
    });
  });

  it('is zero for an empty cart', () => {
    expect(promotionAmount(promo(), [], '0.00')).toBe('0.00');
  });
});

describe('bestPromotion', () => {
  it('picks the largest live amount', () => {
    const small = promo({ id: 'small', value: '5.00' });
    const big = promo({ id: 'big', kind: 'FIXED', value: '20.00' });
    const off = promo({ id: 'off', value: '90.00', is_active: false });
    expect(bestPromotion([small, big, off], lines, SUBTOTAL, NOW)).toEqual({ promotion: big, amount: '20.00' });
  });

  it('breaks a tie in favour of the older promotion', () => {
    const newer = promo({ id: 'newer', kind: 'FIXED', value: '13.40', created_at: '2026-11-03T00:00:00Z' });
    const older = promo({ id: 'older', created_at: '2026-11-02T00:00:00Z' });
    expect(bestPromotion([newer, older], lines, SUBTOTAL, NOW).promotion.id).toBe('older');
  });

  it('is null when nothing takes anything off', () => {
    expect(bestPromotion([promo({ food_item_ids: ['x'] })], lines, SUBTOTAL, NOW)).toBeNull();
    expect(bestPromotion([], lines, SUBTOTAL, NOW)).toBeNull();
  });
});

describe('chooseDiscount', () => {
  it('gives the better of promotion and code, never both', () => {
    expect(chooseDiscount('10.00', '9.99')).toBe('PROMOTION');
    expect(chooseDiscount('10.00', '10.01')).toBe('CODE');
    expect(chooseDiscount(null, '5.00')).toBe('CODE');
    expect(chooseDiscount('5.00', null)).toBe('PROMOTION');
  });

  it('keeps the code on a tie', () => {
    expect(chooseDiscount('10.00', '10.00')).toBe('PROMOTION');
  });

  it('is null with nothing to take off', () => {
    expect(chooseDiscount(null, null)).toBeNull();
    expect(chooseDiscount('0.00', '0.00')).toBeNull();
  });
});
