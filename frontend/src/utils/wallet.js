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
 * The reason under an entry. The server writes two of them itself, "200 points"
 * and "Complaint about order FF-…"; those are shown translated. Every other reason is free text typed by
 * a person, shown as written.
 */
export function walletEntryReason(entry) {
  if (!entry.reason) return null;
  const redeemed = entry.kind === 'POINTS_REDEMPTION' && /^(\d+) points$/.exec(entry.reason);
  if (redeemed) return t('{points} points', { points: Number(redeemed[1]) });
  const complaint = entry.kind === 'COMPLAINT_REFUND' && /^Complaint about order (\S+)$/.exec(entry.reason);
  // The order number is isolated so Arabic text does not reorder its dashes.
  if (complaint) return t('Complaint about order {number}', { number: `\u2066${complaint[1]}\u2069` });
  return entry.reason;
}
