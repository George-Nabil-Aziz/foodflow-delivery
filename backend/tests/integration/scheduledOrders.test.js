import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { app } from '../../src/app.js';
import { knex, resetDatabase } from '../helpers/db.js';
import {
  makeUser, makeAddress, makeStockedRestaurant, makeCart, authHeader,
} from '../helpers/factories.js';
import { scheduledReleaseJob } from '../../src/jobs/scheduledRelease.job.js';
import { orderTimeoutJob } from '../../src/jobs/orderTimeout.job.js';
import { paymentTimeoutJob } from '../../src/jobs/paymentTimeout.job.js';
import { dayOfWeek, minutesOfDay } from '../../src/modules/restaurants/index.js';
import { fakeControls } from '../../src/modules/payments/providers/index.js';
import { subscribe } from '../../src/shared/events/index.js';

beforeEach(async () => {
  await resetDatabase();
  fakeControls.reset();
});

const STEP = 15 * 60_000;
/** A slot on a 15-minute mark at least `minutes` ahead (the factory restaurant is open 00:00-23:59). */
function slotIn(minutes) {
  let at = new Date(Math.ceil((Date.now() + minutes * 60_000) / STEP) * STEP);
  // Keep the 30-minute preparation inside the day and the slot before 23:59.
  if (minutesOfDay(at) < 60) at = new Date(at.getTime() + 60 * 60_000);
  if (minutesOfDay(at) > 23 * 60 + 45) at = new Date(at.getTime() + 2 * 60 * 60_000);
  return at;
}

async function setup() {
  const customer = await makeUser({ role: 'CUSTOMER' });
  const address = await makeAddress(customer);
  const r = await makeStockedRestaurant();
  await makeCart(customer, r.restaurant, [{ item: r.main, quantity: 2 }]);
  return { customer, address, ...r };
}

const checkout = (customer, address, body = {}) =>
  request(app).post('/api/orders').set(authHeader(customer)).send({ addressId: address.id, ...body });

async function scheduled(body = {}) {
  const ctx = await setup();
  const slot = slotIn(120);
  const res = await checkout(ctx.customer, ctx.address, { scheduledFor: slot.toISOString(), ...body });
  expect(res.status).toBe(201);
  return { ...ctx, slot, order: res.body.data };
}

const notificationsFor = (orderId) => knex('notifications').whereRaw("payload->>'orderId' = ?", [orderId]);

const dueNow = (orderId) => knex('orders').where({ id: orderId })
  .update({ release_at: knex.raw("now() - interval '1 minute'") });

describe('placing an order for later', () => {
  it('stores it as SCHEDULED with its slot, release time and estimate', async () => {
    const { order, slot } = await scheduled();
    expect(order).toMatchObject({ status: 'SCHEDULED', scheduledFor: slot.toISOString() });
    expect(order.eta.estimatedAt).toBe(slot.toISOString());

    const row = await knex('orders').where({ id: order.id }).first();
    expect(row.release_at < row.scheduled_for).toBe(true);
    // Released the lead time before the slot: 30 prep + 5 pickup + 5 travel (0.6 km).
    expect(Math.round((row.scheduled_for - row.release_at) / 60_000)).toBe(40);
    // The first event says SCHEDULED, not PENDING.
    const [first] = await knex('order_status_events').where({ order_id: order.id }).orderBy('created_at');
    expect(first).toMatchObject({ from_status: null, to_status: 'SCHEDULED' });
  });

  it('is hidden from the restaurant until released, and the restaurant cannot act on it', async () => {
    const { order, owner } = await scheduled();
    const list = await request(app).get('/api/restaurant/orders').set(authHeader(owner));
    expect(list.body.data).toEqual([]);
    expect((await request(app).get(`/api/restaurant/orders/${order.id}`).set(authHeader(owner))).status).toBe(404);
    expect((await request(app).post(`/api/restaurant/orders/${order.id}/accept`).set(authHeader(owner))).status).toBe(404);
  });

  it('only tells the customer at placement, not the restaurant', async () => {
    const { order } = await scheduled();
    const templates = (await notificationsFor(order.id)).map((n) => n.template);
    expect(templates).toContain('ORDER_PLACED');
    expect(templates).not.toContain('NEW_ORDER');
  });

  it('shows among the customer\'s active orders', async () => {
    const { order, customer } = await scheduled();
    const res = await request(app).get('/api/orders?scope=active').set(authHeader(customer));
    expect(res.body.data[0]).toMatchObject({ id: order.id, status: 'SCHEDULED' });
  });

  it.each([
    ['off the 15-minute steps', () => new Date(slotIn(120).getTime() + 7 * 60_000), 'NOT_ON_STEP'],
    ['under 45 minutes ahead', () => slotIn(0), 'TOO_SOON'],
    ['over 7 days ahead', () => slotIn(8 * 24 * 60), 'TOO_FAR'],
  ])('refuses a slot %s and writes nothing', async (_label, slot, code) => {
    const { customer, address } = await setup();
    const res = await checkout(customer, address, { scheduledFor: slot().toISOString() });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('SLOT_UNAVAILABLE');
    expect(res.body.error.details[0].codes).toContain(code);
    expect(await knex('orders')).toHaveLength(0);
    expect((await knex('carts').first()).status).toBe('ACTIVE');
  });

  it('refuses a slot outside the opening hours', async () => {
    const { customer, address, restaurant } = await setup();
    const slot = slotIn(24 * 60);
    await knex('restaurant_hours').where({ restaurant_id: restaurant.id, day_of_week: dayOfWeek(slot) })
      .update({ is_closed: true, opens_at: null, closes_at: null });
    const res = await checkout(customer, address, { scheduledFor: slot.toISOString() });
    expect(res.status).toBe(422);
    expect(res.body.error.details[0].codes).toContain('OUTSIDE_HOURS');
  });

  it('accepts an order for tomorrow while the restaurant is closed today', async () => {
    const { customer, address, restaurant } = await setup();
    await knex('restaurant_hours').where({ restaurant_id: restaurant.id, day_of_week: dayOfWeek(new Date()) })
      .update({ is_closed: true, opens_at: null, closes_at: null });
    // Ordering now is refused, scheduling for tomorrow is not.
    expect((await checkout(customer, address)).body.error.code).toBe('RESTAURANT_UNAVAILABLE');
    let slot = slotIn(24 * 60);
    if (dayOfWeek(slot) === dayOfWeek(new Date())) slot = new Date(slot.getTime() + 24 * 60 * 60_000);
    const res = await checkout(customer, address, { scheduledFor: slot.toISOString() });
    expect(res.status).toBe(201);
  });

  it('refuses a restaurant that is not taking orders at all', async () => {
    const { customer, address, restaurant } = await setup();
    await knex('restaurants').where({ id: restaurant.id }).update({ is_accepting_orders: false });
    const res = await checkout(customer, address, { scheduledFor: slotIn(120).toISOString() });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('RESTAURANT_UNAVAILABLE');
  });
});

describe('the cart offers the slots', () => {
  it('lists 15-minute slots from 45 minutes ahead', async () => {
    const { customer } = await setup();
    const res = await request(app).get('/api/cart/slots').set(authHeader(customer));
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ stepMinutes: 15, minLeadMinutes: 45, maxDaysAhead: 7 });
    const first = new Date(res.body.data.slots[0]);
    expect(first.getTime()).toBeGreaterThanOrEqual(Date.now() + 45 * 60_000 - 1000);
    expect(minutesOfDay(first) % 15).toBe(0);
  });

  it('has none for an empty cart, and says whether the cart can be scheduled', async () => {
    const lonely = await makeUser({ role: 'CUSTOMER' });
    expect((await request(app).get('/api/cart/slots').set(authHeader(lonely))).body.data.slots).toEqual([]);
    const { customer } = await setup();
    expect((await request(app).get('/api/cart').set(authHeader(customer))).body.data.canSchedule).toBe(true);
  });
});

describe('the release job', () => {
  it('hands the order to the restaurant when its time comes, with a notification and an event', async () => {
    const { order, owner } = await scheduled();
    expect((await scheduledReleaseJob()).released).toBe(0);

    await dueNow(order.id);
    const seen = [];
    const unsubscribe = subscribe((e) => seen.push(e));
    try {
      expect((await scheduledReleaseJob()).released).toBe(1);
      await new Promise((r) => setTimeout(r, 50));
    } finally {
      unsubscribe();
    }
    const row = await knex('orders').where({ id: order.id }).first();
    expect(row.status).toBe('PENDING');
    expect(row.released_at).not.toBeNull();
    expect(seen.some((e) => e.type === 'order.created' && e.audience.restaurantIds?.includes(row.restaurant_id))).toBe(true);
    const event = await knex('order_status_events').where({ order_id: order.id, to_status: 'PENDING', from_status: 'SCHEDULED' }).first();
    expect(event.actor_role).toBe('SYSTEM');
    expect((await notificationsFor(order.id).where({ template: 'NEW_ORDER' })).length).toBeGreaterThan(0);

    const list = await request(app).get('/api/restaurant/orders').set(authHeader(owner));
    expect(list.body.data.map((o) => o.id)).toEqual([order.id]);
  });

  it('starts the accept timeout at the release, not at placement', async () => {
    const { order } = await scheduled();
    await knex('orders').where({ id: order.id }).update({ placed_at: knex.raw("now() - interval '3 hours'") });
    await dueNow(order.id);
    await scheduledReleaseJob();
    await orderTimeoutJob();
    expect((await knex('orders').where({ id: order.id }).first()).status).toBe('PENDING');
  });

  it('never times out a scheduled order before its release', async () => {
    const { order } = await scheduled();
    await knex('orders').where({ id: order.id }).update({ placed_at: knex.raw("now() - interval '3 hours'") });
    await orderTimeoutJob();
    expect((await knex('orders').where({ id: order.id }).first()).status).toBe('SCHEDULED');
  });

  it('cancels instead when the restaurant can no longer take it', async () => {
    const { order, restaurant } = await scheduled();
    await knex('restaurants').where({ id: restaurant.id }).update({ is_accepting_orders: false });
    await dueNow(order.id);
    await scheduledReleaseJob();
    const row = await knex('orders').where({ id: order.id }).first();
    expect(row).toMatchObject({ status: 'CANCELLED', cancelled_by: 'SYSTEM', cancellation_reason: 'RESTAURANT_CLOSED' });
  });

  it('releases a card order only once it is paid; an unpaid one times out', async () => {
    const { order } = await scheduled({ paymentMethod: 'CARD' });
    await dueNow(order.id);
    expect((await scheduledReleaseJob()).considered).toBe(0);

    await knex('payments').where({ order_id: order.id }).update({ created_at: knex.raw("now() - interval '1 hour'") });
    await paymentTimeoutJob();
    expect((await knex('orders').where({ id: order.id }).first()).cancellation_reason).toBe('PAYMENT_TIMEOUT');
  });

  it('releases a paid card order', async () => {
    const { order } = await scheduled({ paymentMethod: 'CARD' });
    await knex('payments').where({ order_id: order.id }).update({ status: 'PAID', paid_at: knex.fn.now() });
    await dueNow(order.id);
    expect((await scheduledReleaseJob()).released).toBe(1);
  });
});

describe('cancelling before release', () => {
  it('lets the customer cancel freely', async () => {
    const { order, customer } = await scheduled();
    const res = await request(app).post(`/api/orders/${order.id}/cancel`).set(authHeader(customer)).send({});
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('CANCELLED');
    expect((await scheduledReleaseJob()).considered).toBe(0);
  });

  it('refunds a paid card order through the existing refund path', async () => {
    const { order, customer } = await scheduled({ paymentMethod: 'CARD' });
    const payment = await knex('payments').where({ order_id: order.id }).first();
    const gatewayId = fakeControls.seedPayment({
      id: `pay_${payment.id}`, amount: payment.amount, currency: 'EGP', status: 'paid', reference: payment.id,
    });
    await request(app).post(`/api/orders/${order.id}/payment/confirm`).set(authHeader(customer))
      .send({ providerPaymentId: gatewayId }).expect(200);
    // Paying a scheduled order does not announce it to the restaurant.
    expect((await knex('orders').where({ id: order.id }).first()).status).toBe('SCHEDULED');

    await request(app).post(`/api/orders/${order.id}/cancel`).set(authHeader(customer)).send({}).expect(200);
    expect((await knex('payments').where({ id: payment.id }).first()).status).toBe('REFUNDED');
  });

  it('lets an admin cancel with a reason, and refuses another customer', async () => {
    const { order } = await scheduled();
    const admin = await makeUser({ role: 'ADMIN' });
    const stranger = await makeUser({ role: 'CUSTOMER' });
    expect((await request(app).post(`/api/orders/${order.id}/cancel`).set(authHeader(stranger)).send({})).status).toBe(404);
    const res = await request(app).post(`/api/admin/orders/${order.id}/force-cancel`).set(authHeader(admin))
      .send({ reason: 'ADMIN_INTERVENTION', note: 'Customer asked by phone' });
    expect(res.status).toBe(200);
    expect((await knex('orders').where({ id: order.id }).first()).status).toBe('CANCELLED');
  });
});
