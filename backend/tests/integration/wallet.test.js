import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { app } from '../../src/app.js';
import { knex, resetDatabase } from '../helpers/db.js';
import {
  makeUser, makeAddress, makeStockedRestaurant, makeCart, makeDriver, makeAssignment, authHeader,
} from '../helpers/factories.js';
import { transition } from '../../src/modules/orders/index.js';

beforeEach(async () => { await resetDatabase(); });

// 2 x main at 58.00 = 116.00; fee 12.00; tax 14% of 116.00 = 16.24; total 144.24.
const TOTAL = '144.24';

async function setup({ credit } = {}) {
  const customer = await makeUser({ role: 'CUSTOMER' });
  const address = await makeAddress(customer);
  const admin = await makeUser({ role: 'ADMIN' });
  const r = await makeStockedRestaurant();
  await makeCart(customer, r.restaurant, [{ item: r.main, quantity: 2 }]);
  if (credit) await grant(admin, customer, credit);
  return { customer, address, admin, ...r };
}

const grant = (admin, customer, amount, reason = 'Late delivery goodwill') =>
  request(app).post(`/api/admin/users/${customer.id}/wallet/credits`).set(authHeader(admin)).send({ amount, reason });
const summary = async (customer) => (await request(app).get('/api/wallet').set(authHeader(customer))).body.data;
const checkout = (customer, address, body = {}) =>
  request(app).post('/api/orders').set(authHeader(customer)).send({ addressId: address.id, ...body });

describe('admins credit a customer\'s wallet', () => {
  it('adds the credit to the balance and the ledger, audited with its reason', async () => {
    const { admin, customer } = await setup();
    const res = await grant(admin, customer, '50.00');
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ balance: '50.00', points: 0 });
    expect(res.body.data.entries[0]).toMatchObject({ kind: 'ADMIN_CREDIT', amount: '50.00', balanceAfter: '50.00', reason: 'Late delivery goodwill' });
    const [log] = await knex('admin_audit_logs').where({ action: 'WALLET_CREDITED' });
    expect(log).toMatchObject({ admin_user_id: admin.id, entity_id: customer.id });

    const view = await request(app).get(`/api/admin/users/${customer.id}/wallet`).set(authHeader(admin));
    expect(view.body.data.balance).toBe('50.00');
  });

  it.each([
    [{ amount: '0', reason: 'Goodwill credit' }],
    [{ amount: '-5', reason: 'Goodwill credit' }],
    [{ amount: '10.00' }],
    [{ amount: '10.00', reason: 'abc' }],
    [{ amount: '6000.00', reason: 'Goodwill credit' }],
  ])('refuses %o', async (body) => {
    const { admin, customer } = await setup();
    const res = await request(app).post(`/api/admin/users/${customer.id}/wallet/credits`).set(authHeader(admin)).send(body);
    expect(res.status).toBe(422);
    expect(await knex('wallet_entries')).toHaveLength(0);
  });

  it('is 404 for a driver, a restaurant owner or an unknown user, and 403 for non-admins', async () => {
    const { admin, customer, owner } = await setup();
    const driver = await makeDriver();
    expect((await grant(admin, driver.user, '10.00')).status).toBe(404);
    expect((await grant(admin, owner, '10.00')).status).toBe(404);
    expect((await grant(admin, { id: '11111111-1111-1111-1111-111111111111' }, '10.00')).status).toBe(404);
    expect((await grant(customer, customer, '10.00')).status).toBe(403);
  });
});

describe('the customer\'s wallet page', () => {
  it('shows the balance, points, rates and history of their own wallet only', async () => {
    const { customer } = await setup({ credit: '25.00' });
    expect(await summary(customer)).toEqual({
      balance: '25.00', points: 0, redeemablePoints: 0, rates: { egpPerPoint: 10, redeemPoints: 100, redeemValue: '10.00' },
    });
    const entries = await request(app).get('/api/wallet/entries').set(authHeader(customer));
    expect(entries.body.data).toHaveLength(1);

    const other = await makeUser({ role: 'CUSTOMER' });
    expect(await summary(other)).toMatchObject({ balance: '0.00', points: 0 });
    expect((await request(app).get('/api/wallet/entries').set(authHeader(other))).body.data).toEqual([]);
  });

  it('is customers only', async () => {
    const { owner } = await setup();
    expect((await request(app).get('/api/wallet').set(authHeader(owner))).status).toBe(403);
  });
});

describe('paying with the wallet', () => {
  it('takes part of the total, and the rest is due on delivery', async () => {
    const { customer, address } = await setup({ credit: '50.00' });
    const res = await checkout(customer, address, { walletAmount: '40.00' });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ totalAmount: TOTAL, walletAmount: '40.00', amountDue: '104.24' });
    expect((await summary(customer)).balance).toBe('10.00');
    const [entry] = await knex('wallet_entries').where({ kind: 'ORDER_PAYMENT' });
    expect(entry).toMatchObject({ amount: '-40.00', balance_after: '10.00', order_id: res.body.data.id });
  });

  it('can cover the whole total of a cash order, leaving nothing to collect', async () => {
    const { customer, address } = await setup({ credit: '200.00' });
    const res = await checkout(customer, address, { walletAmount: TOTAL });
    expect(res.body.data.amountDue).toBe('0.00');
  });

  it('charges the card only what the wallet did not pay', async () => {
    const { customer, address } = await setup({ credit: '50.00' });
    const res = await checkout(customer, address, { walletAmount: '50.00', paymentMethod: 'CARD' });
    expect(res.status).toBe(201);
    expect((await knex('payments').first()).amount).toBe('94.24');
  });

  it('refuses a card when the wallet covers everything (nothing to charge)', async () => {
    const { customer, address } = await setup({ credit: '200.00' });
    const res = await checkout(customer, address, { walletAmount: TOTAL, paymentMethod: 'CARD' });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('UNPROCESSABLE');
    expect((await summary(customer)).balance).toBe('200.00');
  });

  it('refuses more than the balance, and writes nothing', async () => {
    const { customer, address } = await setup({ credit: '20.00' });
    const res = await checkout(customer, address, { walletAmount: '20.01' });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('WALLET_INSUFFICIENT_BALANCE');
    expect(await knex('orders')).toHaveLength(0);
    expect((await summary(customer)).balance).toBe('20.00');
    expect((await knex('carts').first()).status).toBe('ACTIVE');
  });

  it('refuses more than the total', async () => {
    const { customer, address } = await setup({ credit: '500.00' });
    const res = await checkout(customer, address, { walletAmount: '144.25' });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('WALLET_EXCEEDS_TOTAL');
  });

  it('gives the wallet part back when the order is cancelled, once', async () => {
    const { customer, address } = await setup({ credit: '50.00' });
    const order = (await checkout(customer, address, { walletAmount: '30.00' })).body.data;
    await request(app).post(`/api/orders/${order.id}/cancel`).set(authHeader(customer)).send({}).expect(200);
    expect((await summary(customer)).balance).toBe('50.00');
    expect(await knex('wallet_entries').where({ kind: 'ORDER_RETURN', order_id: order.id })).toHaveLength(1);
    expect((await request(app).post(`/api/orders/${order.id}/cancel`).set(authHeader(customer)).send({})).status).toBe(409);
    expect(await knex('wallet_entries').where({ kind: 'ORDER_RETURN' })).toHaveLength(1);
  });

  it('tells the driver what to collect', async () => {
    const { customer, address } = await setup({ credit: '50.00' });
    const order = (await checkout(customer, address, { walletAmount: '40.00' })).body.data;
    const driver = await makeDriver();
    await knex('orders').where({ id: order.id }).update({ status: 'READY_FOR_PICKUP', driver_user_id: driver.user.id });
    await makeAssignment({ id: order.id }, driver.user, { status: 'ACCEPTED' });
    const res = await request(app).get(`/api/driver/deliveries/${order.id}`).set(authHeader(driver.user));
    expect(res.body.data).toMatchObject({ totalAmount: TOTAL, amountDue: '104.24' });
  });

  it('tells the driver there is nothing to collect on a card order', async () => {
    const { customer, address } = await setup({ credit: '50.00' });
    const order = (await checkout(customer, address, { walletAmount: '40.00', paymentMethod: 'CARD' })).body.data;
    expect(order).toMatchObject({ paymentMethod: 'CARD', amountDue: '104.24' });
    const driver = await makeDriver();
    await knex('orders').where({ id: order.id }).update({ status: 'READY_FOR_PICKUP', driver_user_id: driver.user.id });
    await makeAssignment({ id: order.id }, driver.user, { status: 'ACCEPTED' });
    const res = await request(app).get(`/api/driver/deliveries/${order.id}`).set(authHeader(driver.user));
    expect(res.body.data).toMatchObject({ totalAmount: TOTAL, paymentMethod: 'CARD', amountDue: '0.00' });
  });
});

describe('loyalty points', () => {
  async function deliveredOrder() {
    const ctx = await setup();
    const order = (await checkout(ctx.customer, ctx.address)).body.data;
    const driver = await makeDriver();
    await knex('orders').where({ id: order.id }).update({ status: 'OUT_FOR_DELIVERY', driver_user_id: driver.user.id });
    await transition(order.id, 'DELIVERED', { id: driver.user.id, role: 'DRIVER' });
    return { ...ctx, order };
  }

  it('earns 1 point per 10 EGP of food when the order is delivered', async () => {
    const { customer, order } = await deliveredOrder();
    expect((await summary(customer)).points).toBe(11);
    const res = await request(app).get('/api/wallet/points').set(authHeader(customer));
    expect(res.body.data[0]).toMatchObject({ kind: 'EARNED', points: 11, balanceAfter: 11, orderId: order.id });
  });

  it('earns nothing for a cancelled order', async () => {
    const { customer, address } = await setup();
    const order = (await checkout(customer, address)).body.data;
    await request(app).post(`/api/orders/${order.id}/cancel`).set(authHeader(customer)).send({});
    expect((await summary(customer)).points).toBe(0);
  });

  async function withPoints(points) {
    const ctx = await setup();
    await knex('wallets').insert({ user_id: ctx.customer.id, points });
    await knex('loyalty_entries').insert({ user_id: ctx.customer.id, kind: 'EARNED', points, balance_after: points });
    return ctx;
  }

  it('redeems 100 points for 10 EGP of wallet credit, in both ledgers', async () => {
    const { customer } = await withPoints(250);
    const res = await request(app).post('/api/wallet/redeem').set(authHeader(customer)).send({ points: 200 });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ balance: '20.00', points: 50, redeemablePoints: 0 });
    expect(await knex('loyalty_entries').where({ kind: 'REDEEMED' }).first()).toMatchObject({ points: -200, balance_after: 50 });
    expect(await knex('wallet_entries').where({ kind: 'POINTS_REDEMPTION' }).first()).toMatchObject({ amount: '20.00', balance_after: '20.00' });
  });

  it.each([150, 300, 0, -100])('refuses to redeem %s of 250 points', async (points) => {
    const { customer } = await withPoints(250);
    const res = await request(app).post('/api/wallet/redeem').set(authHeader(customer)).send({ points });
    expect(res.status).toBe(422);
    expect((await summary(customer)).points).toBe(250);
  });
});

describe('the ledger', () => {
  it('cannot be edited or deleted, even directly', async () => {
    const { customer } = await setup({ credit: '50.00' });
    await expect(knex('wallet_entries').where({ user_id: customer.id }).update({ amount: '5000.00' })).rejects.toThrow(/append-only/);
    await expect(knex('wallet_entries').where({ user_id: customer.id }).del()).rejects.toThrow(/append-only/);
  });

  it('never lets the balance go negative', async () => {
    const { customer } = await setup();
    await knex('wallets').insert({ user_id: customer.id });
    await expect(knex('wallets').where({ user_id: customer.id }).update({ balance: '-1.00' })).rejects.toThrow();
  });
});
