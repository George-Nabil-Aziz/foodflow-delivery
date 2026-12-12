import { locale } from '../i18n/index.js';

/**
 * Display-only formatting. The client never computes a monetary value: every
 * total comes from the server, because duplicating the arithmetic guarantees
 * the two eventually disagree - about money.
 */
const CURRENCY = 'EGP';
const CURRENCY_AR = 'ج.م';

export function formatMoney(amount) {
  const value = Number(amount ?? 0).toFixed(2);
  // Arabic puts the symbol after the figure; the digits stay Latin.
  return locale.value === 'ar' ? `${value} ${CURRENCY_AR}` : `${CURRENCY} ${value}`;
}

/**
 * An amount with its sign: "+75.00 ج.م" / "−20.00 ج.م", or "+EGP 75.00". In
 * Arabic the sign and digits are isolated as one left-to-right run, or the
 * bidi rules would move the sign behind the figure.
 */
export function formatSignedMoney(amount) {
  const n = Number(amount ?? 0);
  const sign = n > 0 ? '+' : n < 0 ? '−' : '';
  const value = Math.abs(n).toFixed(2);
  return locale.value === 'ar' ? `\u2066${sign}${value}\u2069 ${CURRENCY_AR}` : `${sign}${CURRENCY} ${value}`;
}

/** A whole number with its sign, kept in front of it in Arabic too. */
export const formatSignedCount = (n) => `\u2066${n > 0 ? `+${n}` : n}\u2069`;

export function formatMoneyShort(amount) {
  if (amount === null || amount === undefined) return '0.00';
  return Number(amount).toFixed(2);
}
