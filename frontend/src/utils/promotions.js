import { formatMoney } from './money.js';
import { t } from '../i18n/index.js';

/** Labels for a promotion's derived state (spec-22). Translated where shown. */
export const PROMOTION_STATE_LABEL = {
  ACTIVE: 'Active',
  INACTIVE: 'Inactive',
  EXPIRED: 'Expired',
  SCHEDULED: 'Scheduled',
  DISABLED: 'Disabled by FoodFlow',
};

export const PROMOTION_STATE_CLASS = {
  ACTIVE: 'border-emerald-300 bg-emerald-50 text-emerald-900',
  INACTIVE: 'border-slate-400 bg-slate-100 text-slate-800',
  EXPIRED: 'border-amber-300 bg-amber-50 text-amber-900',
  SCHEDULED: 'border-sky-300 bg-sky-50 text-sky-900',
  DISABLED: 'border-rose-300 bg-rose-50 text-rose-900',
};

export const PROMOTION_KIND_LABEL = {
  PERCENT: 'Percentage off',
  FIXED: 'Amount off',
  BUY_X_GET_Y: 'Buy X get Y free',
};

/** One line saying what a promotion gives: "10% off", "25.00 EGP off", "Buy 2 get 1 free". */
export function promotionText(p) {
  if (p.kind === 'BUY_X_GET_Y') return t('Buy {x} get {y} free', { x: p.buyQuantity, y: p.freeQuantity });
  if (p.kind === 'PERCENT') return t('{n}% off', { n: Number(p.value) });
  return t('{amount} off', { amount: formatMoney(p.value) });
}
