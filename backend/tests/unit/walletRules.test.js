import { describe, it, expect } from 'vitest';
import {
  pointsForOrder, redemptionProblem, creditForPoints, walletPortionProblem,
} from '../../src/modules/wallet/walletRules.js';

describe('pointsForOrder', () => {
  it('is one point per 10 EGP of food after discounts, rounded down', () => {
    expect(pointsForOrder({ subtotal: '134.00', discountAmount: '13.40' }, 10)).toBe(12);
    expect(pointsForOrder({ subtotal: '99.99', discountAmount: '0.00' }, 10)).toBe(9);
    expect(pointsForOrder({ subtotal: '9.99', discountAmount: '0.00' }, 10)).toBe(0);
  });

  it('follows the configured rate', () => {
    expect(pointsForOrder({ subtotal: '134.00', discountAmount: '0.00' }, 5)).toBe(26);
  });

  it('is zero for an order discounted to nothing', () => {
    expect(pointsForOrder({ subtotal: '50.00', discountAmount: '50.00' }, 10)).toBe(0);
  });
});

describe('redemptionProblem', () => {
  it('allows whole multiples of the step within the balance', () => {
    expect(redemptionProblem(200, 250, 100)).toBeNull();
  });

  it('refuses anything else', () => {
    expect(redemptionProblem(150, 250, 100)).toMatch(/multiple of 100/);
    expect(redemptionProblem(300, 250, 100)).toMatch(/more than you have/);
    expect(redemptionProblem(0, 250, 100)).toMatch(/positive/);
    expect(redemptionProblem(1.5, 250, 100)).toMatch(/whole/);
  });
});

describe('creditForPoints', () => {
  it('turns 100 points into 10.00 EGP', () => {
    expect(creditForPoints(100, 100, '10.00')).toBe('10.00');
    expect(creditForPoints(300, 100, '10.00')).toBe('30.00');
    expect(creditForPoints(200, 100, '12.50')).toBe('25.00');
  });
});

describe('walletPortionProblem', () => {
  it('allows up to the balance and the total', () => {
    expect(walletPortionProblem('50.00', { balance: '50.00', total: '80.00' })).toBeNull();
  });

  it('refuses more than the balance, then more than the total', () => {
    expect(walletPortionProblem('50.01', { balance: '50.00', total: '80.00' })).toBe('WALLET_INSUFFICIENT_BALANCE');
    expect(walletPortionProblem('90.00', { balance: '100.00', total: '80.00' })).toBe('WALLET_EXCEEDS_TOTAL');
  });
});
