import { config } from '../../src/config/index.js';

/**
 * Demo data for the features of specs 19-26, so every new screen has
 * something to show on a fresh clone:
 *
 *  - ETA (spec-19): an estimate on Sara's active orders.
 *  - Live tracking (spec-20): an order out for delivery with Karim on the map.
 *  - Scheduled orders (spec-23): one of Sara's orders for tomorrow.
 *  - Promotions (spec-22): live, scheduled, expired and admin-disabled ones,
 *    and a few past orders priced with one (they feed the finance report).
 *  - Wallet and points (spec-24): points on every delivered past order, an
 *    admin goodwill credit, a complaint refund.
 *  - Complaints (spec-25): one in each state.
 *
 * Reorder (spec-21) and the financial reports (spec-26) need no rows of their
 * own: they work on the delivered history.
 *
 * The seed bypasses the services, so the money rules are applied here by hand:
 * an order's total is always subtotal - discount + fee + tax, and every ledger
 * entry carries the balance it leaves.
 */
const money = (n) => (Math.round(n * 100) / 100).toFixed(2);
const MINUTE = 60_000;

export async function seedRoadmap(knex, { byEmail, bySlug, item, makeOrder, delivered, deliveredUnreviewed, deliveredHistory }) {
  const sara = byEmail['sara.idris@gmail.com'];
  const admin = byEmail[config.seed.adminEmail];
  const olive = bySlug['olive-grill'];
  const pasta = bySlug['pasta-house'];
  const now = Date.now();

  /* --------------------------------------------------------------- ETA */

  // Sara's active orders, each with what is left before it arrives.
  await knex.raw(`
    UPDATE orders SET estimated_delivery_at = now() + CASE status
        WHEN 'PENDING' THEN interval '45 minutes'
        WHEN 'CONFIRMED' THEN interval '40 minutes'
        WHEN 'PREPARING' THEN interval '28 minutes'
        WHEN 'READY_FOR_PICKUP' THEN interval '12 minutes'
      END
    WHERE customer_user_id = ? AND status IN ('PENDING','CONFIRMED','PREPARING','READY_FOR_PICKUP')
  `, [sara.id]);

  /* ---------------------------------------------------- live tracking */

  // Karim is carrying one of Sara's orders and has just reported his position,
  // about a kilometre from her home in Zamalek.
  // Not Bilal: he is the documented AVAILABLE second driver for dispatch races.
  const karim = byEmail['karim.road@foodflow.com'];
  const onTheWay = await makeOrder({
    status: 'OUT_FOR_DELIVERY',
    lines: [{ name: 'Mixed Grill', price: '385.00', qty: 1 }],
    extra: {
      driver_user_id: karim.id, dispatch_state: 'ASSIGNED',
      confirmed_at: knex.raw("now() - interval '35 minutes'"), preparing_at: knex.raw("now() - interval '33 minutes'"),
      ready_at: knex.raw("now() - interval '12 minutes'"), picked_up_at: knex.raw("now() - interval '8 minutes'"),
      estimated_delivery_at: knex.raw("now() + interval '9 minutes'"),
    },
  });
  await knex('delivery_assignments').insert({
    order_id: onTheWay.id, driver_user_id: karim.id, status: 'ACCEPTED', distance_km: '1.10',
    expires_at: knex.raw("now() - interval '10 minutes'"), responded_at: knex.raw("now() - interval '11 minutes'"),
  });
  await knex('driver_profiles').where({ user_id: karim.id }).update({
    availability: 'ON_DELIVERY', current_latitude: 30.0570, current_longitude: 31.2160, location_updated_at: knex.fn.now(),
  });

  /* ------------------------------------------------- scheduled orders */

  // Tomorrow around lunch, on a quarter-hour mark; released 50 minutes before.
  const tomorrow = new Intl.DateTimeFormat('en-CA', { timeZone: config.platformTimezone })
    .format(new Date(now + 24 * 60 * MINUTE));
  const slot = new Date(`${tomorrow}T11:00:00Z`);
  const scheduled = await makeOrder({
    status: 'SCHEDULED',
    lines: [{ name: 'Lentil Soup', price: '75.00', qty: 2 }],
    extra: {
      scheduled_for: slot, release_at: new Date(slot.getTime() - 50 * MINUTE), estimated_delivery_at: slot,
      customer_note: 'For lunch tomorrow, please.',
    },
  });

  /* ------------------------------------------------------- promotions */

  const day = 24 * 60 * MINUTE;
  const [weekend, , , disabled] = await knex('promotions').insert([
    { restaurant_id: olive.id, name: 'Weekend 10%', description: '10% off every order, up to 100 EGP.',
      kind: 'PERCENT', value: '10.00', max_discount_amount: '100.00', min_subtotal: '150.00' },
    { restaurant_id: pasta.id, name: 'Pasta 2 + 1', description: 'Buy two Truffle Pasta, the third is on us.',
      kind: 'BUY_X_GET_Y', buy_item_id: item('Truffle Pasta')?.id ?? null, buy_quantity: 2, free_quantity: 1 },
    { restaurant_id: olive.id, name: 'Eid special', description: 'Starts next week.',
      kind: 'FIXED', value: '50.00', min_subtotal: '300.00', starts_at: new Date(now + 7 * day), ends_at: new Date(now + 10 * day) },
    { restaurant_id: pasta.id, name: '70% off everything', description: 'Entered by mistake.',
      kind: 'PERCENT', value: '70.00', is_active: false, disabled_by_admin: true },
    { restaurant_id: pasta.id, name: 'Summer deal', description: 'Last summer.',
      kind: 'PERCENT', value: '15.00', starts_at: new Date('2026-06-01T00:00:00Z'), ends_at: new Date('2026-08-31T00:00:00Z') },
  ]).returning('*');
  await knex('admin_audit_logs').insert({
    admin_user_id: admin.id, action: 'PROMOTION_DEACTIVATED', entity_type: 'promotion', entity_id: disabled.id,
    metadata: JSON.stringify({ name: disabled.name, restaurantId: pasta.id, reason: 'Below cost price, entered by mistake.' }),
  });

  // Olive Grill's past orders of 150 EGP or more were priced with "Weekend 10%":
  // the discount comes off before tax, and the total follows (BR-PR6).
  const promoted = deliveredHistory.filter(({ row }) => row.restaurant_id === olive.id && Number(row.subtotal) >= 150);
  for (const { row } of promoted) {
    const discount = Math.min(Number(row.subtotal) * 0.1, 100);
    const taxable = Number(row.subtotal) - discount;
    const tax = Math.round(taxable * config.taxRate * 100) / 100;
    const total = taxable + Number(row.delivery_fee) + tax;
    Object.assign(row, { discount_amount: money(discount), tax_amount: money(tax), total_amount: money(total) });
    await knex('orders').where({ id: row.id }).update({
      discount_amount: row.discount_amount, tax_amount: row.tax_amount, total_amount: row.total_amount,
    });
  }
  if (promoted.length) {
    await knex('order_promotions').insert(promoted.map(({ row }) => ({
      order_id: row.id, promotion_id: weekend.id, name_snapshot: weekend.name, kind: weekend.kind,
      amount: row.discount_amount, funded_by: 'RESTAURANT', created_at: row.placed_at,
    })));
  }

  /* ------------------------------------------------- wallet and points */

  const wallets = new Map(); // userId -> { balance, points }
  const walletOf = (id) => {
    if (!wallets.has(id)) wallets.set(id, { balance: 0, points: 0 });
    return wallets.get(id);
  };
  const walletEntries = [];
  const pointsEntries = [];
  const credit = (userId, { kind, amount, orderId = null, reason = null, createdBy = null, at }) => {
    const w = walletOf(userId);
    w.balance += amount;
    walletEntries.push({ user_id: userId, kind, amount: money(amount), balance_after: money(w.balance),
      order_id: orderId, reason, created_by: createdBy, created_at: at });
  };
  const earn = (userId, order, at) => {
    const pounds = Math.floor(Number(order.subtotal) - Number(order.discount_amount ?? 0));
    const points = Math.floor(pounds / config.loyalty.egpPerPoint);
    if (points <= 0) return;
    const w = walletOf(userId);
    w.points += points;
    pointsEntries.push({ user_id: userId, kind: 'EARNED', points, balance_after: w.points, order_id: order.id, created_at: at });
  };

  // Points for every delivered order, in the order they were delivered.
  const deliveredRows = [...deliveredHistory.map((h) => h.row), delivered, deliveredUnreviewed]
    .sort((a, b) => new Date(a.delivered_at ?? now) - new Date(b.delivered_at ?? now));
  for (const row of deliveredRows) earn(row.customer_user_id, row, row.delivered_at ?? new Date(now));

  // Some loyal customers turned 100 points into 10 EGP.
  for (const [userId, w] of wallets) {
    if (w.points < 200) continue;
    w.points -= 100;
    pointsEntries.push({ user_id: userId, kind: 'REDEEMED', points: -100, balance_after: w.points, created_at: new Date(now - day) });
    credit(userId, { kind: 'POINTS_REDEMPTION', amount: Number(config.loyalty.redeemValue), reason: '100 points', at: new Date(now - day) });
  }

  // Goodwill from support for Sara, audited like the real thing.
  credit(sara.id, { kind: 'ADMIN_CREDIT', amount: 100, reason: 'Sorry about the late delivery last week.',
    createdBy: admin.id, at: new Date(now - 2 * day) });
  await knex('admin_audit_logs').insert({
    admin_user_id: admin.id, action: 'WALLET_CREDITED', entity_type: 'user', entity_id: sara.id,
    metadata: JSON.stringify({ amount: '100.00', reason: 'Sorry about the late delivery last week.' }),
    created_at: new Date(now - 2 * day),
  });

  /* ------------------------------------------------------- complaints */

  const soupLine = await knex('order_items').where({ order_id: deliveredUnreviewed.id }).first();
  const recent = deliveredHistory.slice(-3).map((h) => h.row);
  const complaintRows = [
    // Resolved with a refund to Sara's wallet.
    { order: deliveredUnreviewed, category: 'MISSING_ITEM', status: 'RESOLVED',
      description: 'One of the two soups was missing from the bag.', items: [soupLine.id],
      reply: 'Sorry about that - we have refunded the missing soup to your wallet.', refund: 75 },
    // Waiting in the queue.
    { order: delivered, category: 'QUALITY', status: 'OPEN',
      description: 'The grill was lukewarm when it arrived, though it tasted good.' },
    ...(recent[0] ? [{ order: recent[0], category: 'LATE', status: 'IN_REVIEW',
      description: 'The order arrived almost an hour after the estimate.' }] : []),
    ...(recent[1] ? [{ order: recent[1], category: 'WRONG_ITEM', status: 'REJECTED',
      description: 'I received a different dish from the one I ordered.',
      reply: 'The restaurant confirmed the dish sent matches your order; we could not uphold this.' }] : []),
  ];
  for (const c of complaintRows) {
    const createdAt = new Date(now - 30 * MINUTE);
    const answered = ['RESOLVED', 'REJECTED'].includes(c.status);
    const [row] = await knex('complaints').insert({
      order_id: c.order.id, customer_user_id: c.order.customer_user_id, restaurant_id: c.order.restaurant_id,
      category: c.category, description: c.description, status: c.status,
      admin_reply: c.reply ?? null, refund_amount: money(c.refund ?? 0),
      handled_by: c.status === 'OPEN' ? null : admin.id,
      reviewed_at: c.status === 'OPEN' ? null : new Date(now - 20 * MINUTE),
      answered_at: answered ? new Date(now - 10 * MINUTE) : null,
      created_at: createdAt, updated_at: createdAt,
    }).returning('*');
    if (c.items?.length) await knex('complaint_items').insert(c.items.map((id) => ({ complaint_id: row.id, order_item_id: id })));
    if (c.refund) {
      credit(c.order.customer_user_id, { kind: 'COMPLAINT_REFUND', amount: c.refund, orderId: c.order.id,
        reason: `Complaint about order ${c.order.order_number}`, createdBy: admin.id, at: new Date(now - 10 * MINUTE) });
    }
    if (c.status !== 'OPEN') {
      const steps = ['COMPLAINT_IN_REVIEW', ...(answered ? [`COMPLAINT_${c.status}`] : [])];
      await knex('admin_audit_logs').insert(steps.map((action) => ({
        admin_user_id: admin.id, action, entity_type: 'complaint', entity_id: row.id,
        metadata: JSON.stringify({ orderId: c.order.id, status: c.status, refundAmount: money(c.refund ?? 0) }),
      })));
    }
  }

  // The wallets last: each balance equals the last entry written for it.
  if (wallets.size) {
    await knex('wallets').insert([...wallets].map(([userId, w]) => ({
      user_id: userId, balance: money(w.balance), points: w.points,
    })));
  }
  if (walletEntries.length) await knex('wallet_entries').insert(walletEntries);
  if (pointsEntries.length) await knex('loyalty_entries').insert(pointsEntries);

  return {
    onTheWay: onTheWay.order_number,
    scheduled: scheduled.order_number,
    promotions: 5,
    promotedOrders: promoted.length,
    wallets: wallets.size,
    complaints: complaintRows.length,
    saraBalance: money(walletOf(sara.id).balance),
  };
}
