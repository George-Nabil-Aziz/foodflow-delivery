import { t } from '../i18n/index.js';

/** What each wallet ledger entry was for, as the customer and the admin read it (spec-24). */
export const WALLET_ENTRY_LABEL = {
  ADMIN_CREDIT: 'Credit from FoodFlow',
  COMPLAINT_REFUND: 'Complaint refund',
  ORDER_PAYMENT: 'Paid for an order',
  ORDER_RETURN: 'Returned from a cancelled order',
  POINTS_REDEMPTION: 'Points redeemed',
};

export const walletEntryLabel = (entry) => t(WALLET_ENTRY_LABEL[entry.kind] ?? entry.kind);

/**
 * The reason under an entry. A redemption's reason is written by the server as
 * "200 points"; it is shown translated. Every other reason is free text typed by
 * a person, shown as written.
 */
export function walletEntryReason(entry) {
  if (!entry.reason) return null;
  const redeemed = entry.kind === 'POINTS_REDEMPTION' && /^(\d+) points$/.exec(entry.reason);
  return redeemed ? t('{points} points', { points: Number(redeemed[1]) }) : entry.reason;
}
