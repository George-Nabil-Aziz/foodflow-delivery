import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { app } from '../../src/app.js';
import { knex, resetDatabase } from '../helpers/db.js';
import {
  makeUser, makeStockedRestaurant, makeOrder, authHeader,
} from '../helpers/factories.js';

beforeEach(async () => { await resetDatabase(); });

/** A customer with a delivered order (2 x grill 58.00 + 1 x soup 18.00; total 164.76). */
async function setup({ status = 'DELIVERED', deliveredAt } = {}) {
  const customer = await makeUser({ role: 'CUSTOMER', fullName: 'Mona Adel' });
  const admin = await makeUser({ role: 'ADMIN' });
  const r = await makeStockedRestaurant();
  const order = await makeOrder({
    customer, restaurant: r.restaurant, status, deliveredAt,
    items: [{ name: 'Mixed Grill', unitPrice: '58.00', quantity: 2 }, { name: 'Lentil Soup', unitPrice: '18.00', quantity: 1 }],
  });
  const lines = await knex('order_items').where({ order_id: order.id }).orderBy('item_name_snapshot');
  return { customer, admin, order, lines, ...r };
}

const open = (customer, body) => request(app).post('/api/complaints').set(authHeader(customer)).send(body);
const complain = (ctx, extra = {}) => open(ctx.customer, {
  orderId: ctx.order.id, category: 'MISSING_ITEM', description: 'The soup was not in the bag.',
  orderItemIds: [ctx.lines.find((l) => l.item_name_snapshot === 'Lentil Soup').id], ...extra,
});
const admin = (ctx, path, body = {}) => request(app).post(`/api/admin/complaints/${path}`).set(authHeader(ctx.admin)).send(body);

describe('a customer opens a complaint', () => {
  it('on their delivered order, naming the lines it concerns', async () => {
    const ctx = await setup();
    const before = await request(app).get(`/api/orders/${ctx.order.id}`).set(authHeader(ctx.customer));
    expect(before.body.data.hasComplaint).toBe(false);
    const res = await complain(ctx);
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      category: 'MISSING_ITEM', status: 'OPEN', reply: null, refundAmount: '0.00',
      order: { id: ctx.order.id }, items: [{ name: 'Lentil Soup', quantity: 1 }],
    });
    const mine = await request(app).get('/api/complaints').set(authHeader(ctx.customer));
    expect(mine.body.data).toHaveLength(1);
    // The order page then says it was sent instead of offering another (spec-25).
    const after = await request(app).get(`/api/orders/${ctx.order.id}`).set(authHeader(ctx.customer));
    expect(after.body.data.hasComplaint).toBe(true);
  });

  it('on a cancelled order too', async () => {
    const ctx = await setup({ status: 'CANCELLED' });
    expect((await complain(ctx, { orderItemIds: [], category: 'OTHER' })).status).toBe(201);
  });

  it('not after 72 hours', async () => {
    const ctx = await setup({ deliveredAt: new Date(Date.now() - 73 * 3_600_000) });
    const res = await complain(ctx);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('COMPLAINT_WINDOW_CLOSED');
  });

  it('not while the order is in progress', async () => {
    const ctx = await setup({ status: 'PREPARING' });
    const res = await complain(ctx, { orderItemIds: [] });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('COMPLAINT_NOT_ALLOWED');
  });

  it('once per order', async () => {
    const ctx = await setup();
    await complain(ctx).expect(201);
    const again = await complain(ctx, { category: 'QUALITY' });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('COMPLAINT_ALREADY_EXISTS');
  });

  it('not naming a line from another order', async () => {
    const ctx = await setup();
    const other = await setup();
    const res = await complain(ctx, { orderItemIds: [other.lines[0].id] });
    expect(res.status).toBe(422);
    expect(await knex('complaints')).toHaveLength(0);
  });

  it.each([
    [{ category: 'RUDE' }],
    [{ description: 'Too short' }],
    [{ orderItemIds: ['not-a-uuid'] }],
  ])('rejects %o', async (extra) => {
    const ctx = await setup();
    expect((await complain(ctx, extra)).status).toBe(422);
  });

  it('is 404 on another customer\'s order or complaint, and 403 for other roles', async () => {
    const ctx = await setup();
    const stranger = await makeUser({ role: 'CUSTOMER' });
    expect((await open(stranger, { orderId: ctx.order.id, category: 'OTHER', description: 'Not my order at all.' })).status).toBe(404);
    const mine = (await complain(ctx)).body.data;
    expect((await request(app).get(`/api/complaints/${mine.id}`).set(authHeader(stranger))).status).toBe(404);
    expect((await request(app).get('/api/complaints').set(authHeader(ctx.owner))).status).toBe(403);
  });
});

describe('the restaurant reads complaints about its orders', () => {
  it('sees its own, with the customer\'s first name only, and cannot act', async () => {
    const ctx = await setup();
    const c = (await complain(ctx)).body.data;
    const list = await request(app).get('/api/restaurant/complaints').set(authHeader(ctx.owner));
    expect(list.body.data[0]).toMatchObject({ id: c.id, customer: { firstName: 'Mona' } });
    expect(list.body.data[0].customer.email).toBeUndefined();
    const other = await makeStockedRestaurant();
    expect((await request(app).get(`/api/restaurant/complaints/${c.id}`).set(authHeader(other.owner))).status).toBe(404);
    expect((await request(app).get('/api/restaurant/complaints').set(authHeader(other.owner))).body.data).toEqual([]);
    expect((await request(app).post(`/api/admin/complaints/${c.id}/review`).set(authHeader(ctx.owner))).status).toBe(403);
  });
});

describe('support works the queue', () => {
  it('reviews, then resolves with a reply and a refund to the wallet, audited and notified', async () => {
    const ctx = await setup();
    const c = (await complain(ctx)).body.data;

    const queue = await request(app).get('/api/admin/complaints?status=OPEN').set(authHeader(ctx.admin));
    expect(queue.body.data.map((x) => x.id)).toEqual([c.id]);

    expect((await admin(ctx, `${c.id}/review`)).body.data.status).toBe('IN_REVIEW');
    const res = await admin(ctx, `${c.id}/resolve`, { reply: 'Sorry about the soup - refunded.', refundAmount: '18.00' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'RESOLVED', reply: 'Sorry about the soup - refunded.', refundAmount: '18.00' });

    const [entry] = await knex('wallet_entries').where({ user_id: ctx.customer.id });
    expect(entry).toMatchObject({ kind: 'COMPLAINT_REFUND', amount: '18.00', order_id: ctx.order.id, created_by: ctx.admin.id });
    const actions = (await knex('admin_audit_logs').where({ entity_id: c.id }).orderBy('created_at')).map((l) => l.action);
    expect(actions).toEqual(['COMPLAINT_IN_REVIEW', 'COMPLAINT_RESOLVED']);
    const notes = await knex('notifications').where({ template: 'COMPLAINT_ANSWERED' }).whereRaw("payload->>'orderId' = ?", [ctx.order.id]);
    expect(notes.length).toBeGreaterThan(0);

    const seen = await request(app).get(`/api/complaints/${c.id}`).set(authHeader(ctx.customer));
    expect(seen.body.data.reply).toBe('Sorry about the soup - refunded.');
  });

  it('rejects with a reply and no refund', async () => {
    const ctx = await setup();
    const c = (await complain(ctx)).body.data;
    await admin(ctx, `${c.id}/review`).expect(200);
    const res = await admin(ctx, `${c.id}/reject`, { reply: 'The driver photo shows the soup delivered.' });
    expect(res.body.data).toMatchObject({ status: 'REJECTED', refundAmount: '0.00' });
    expect(await knex('wallet_entries')).toHaveLength(0);
  });

  it('never refunds more than the order total', async () => {
    const ctx = await setup();
    const c = (await complain(ctx)).body.data;
    await admin(ctx, `${c.id}/review`).expect(200);
    const res = await admin(ctx, `${c.id}/resolve`, { reply: 'Here is a full refund plus.', refundAmount: '164.77' });
    expect(res.status).toBe(422);
    expect(await knex('wallet_entries')).toHaveLength(0);
    expect((await knex('complaints').first()).status).toBe('IN_REVIEW');
    expect((await admin(ctx, `${c.id}/resolve`, { reply: 'Full refund.', refundAmount: '164.76' })).status).toBe(200);
  });

  // Owner's decision (December 2026): no second refund of money already returned.
  it('refunds nothing on a cancelled card order already refunded to the card', async () => {
    const ctx = await setup({ status: 'CANCELLED' });
    await knex('orders').where({ id: ctx.order.id }).update({ payment_method: 'CARD' });
    await knex('payments').insert({
      order_id: ctx.order.id, customer_user_id: ctx.customer.id, provider: 'fake', amount: '164.76', currency: 'EGP',
      status: 'REFUNDED', refunded_amount: '164.76', paid_at: new Date(), refunded_at: new Date(),
    });
    const c = (await complain(ctx)).body.data;
    const queue = await request(app).get('/api/admin/complaints').query({ status: 'OPEN' }).set(authHeader(ctx.admin));
    expect(queue.body.data[0].order).toMatchObject({ totalAmount: '164.76', refundable: '0.00' });
    await admin(ctx, `${c.id}/review`).expect(200);
    const res = await admin(ctx, `${c.id}/resolve`, { reply: 'Sorry.', refundAmount: '10.00' });
    expect(res.status).toBe(422);
    expect(res.body.error.details[0]).toMatchObject({ field: 'refundAmount', max: '0.00' });
    expect(await knex('wallet_entries')).toHaveLength(0);
    // Answering with no refund is still fine.
    expect((await admin(ctx, `${c.id}/resolve`, { reply: 'Your card was refunded already.' })).status).toBe(200);
  });

  it('refunds only what was paid and not returned on a cancelled cash order', async () => {
    const ctx = await setup({ status: 'CANCELLED' });
    // 40.00 came from the wallet and went back to it on cancellation; the cash was never paid.
    await knex('orders').where({ id: ctx.order.id }).update({ wallet_amount: '40.00' });
    await knex('wallets').insert({ user_id: ctx.customer.id, balance: '40.00' }).onConflict('user_id').merge();
    await knex('wallet_entries').insert({
      user_id: ctx.customer.id, kind: 'ORDER_RETURN', amount: '40.00', balance_after: '40.00', order_id: ctx.order.id,
    });
    const c = (await complain(ctx)).body.data;
    await admin(ctx, `${c.id}/review`).expect(200);
    expect((await admin(ctx, `${c.id}/resolve`, { reply: 'Sorry.', refundAmount: '0.01' })).status).toBe(422);
  });

  it('keeps to the workflow and needs a reply', async () => {
    const ctx = await setup();
    const c = (await complain(ctx)).body.data;
    const early = await admin(ctx, `${c.id}/resolve`, { reply: 'Done without review.' });
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe('INVALID_COMPLAINT_TRANSITION');
    await admin(ctx, `${c.id}/review`).expect(200);
    expect((await admin(ctx, `${c.id}/review`)).status).toBe(409);
    expect((await admin(ctx, `${c.id}/reject`, {})).status).toBe(422);
    await admin(ctx, `${c.id}/reject`, { reply: 'Not upheld after review.' }).expect(200);
    expect((await admin(ctx, `${c.id}/resolve`, { reply: 'Changed my mind.' })).status).toBe(409);
  });

  it('filters the queue and is 404 for an unknown complaint', async () => {
    const ctx = await setup();
    await complain(ctx);
    expect((await request(app).get('/api/admin/complaints?category=LATE').set(authHeader(ctx.admin))).body.data).toEqual([]);
    expect((await request(app).get('/api/admin/complaints?category=MISSING_ITEM').set(authHeader(ctx.admin))).body.data).toHaveLength(1);
    expect((await admin(ctx, '11111111-1111-1111-1111-111111111111/review')).status).toBe(404);
  });
});
