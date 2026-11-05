import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { app } from '../../src/app.js';
import { knex, resetDatabase } from '../helpers/db.js';
import {
  makeUser, makeAddress, makeStockedRestaurant, makeCart, makeOrder, makeDriver, authHeader,
} from '../helpers/factories.js';
import { transition } from '../../src/modules/orders/index.js';
import { subscribe } from '../../src/shared/events/index.js';

beforeEach(async () => { await resetDatabase(); });

// The factory restaurant sits at 24.695, 46.68. NEAR is ~0.56 km away, which is
// 2 minutes at 20 km/h, so travel = 2 + 3 handover = 5 minutes.
const NEAR = { latitude: 24.69, longitude: 46.68 };
const NEAR_TRAVEL = 5;
const BUFFER = 5;
// Default travel (20) + handover (3), used when a coordinate is missing.
const ROUGH_TRAVEL = 23;

/** Minutes from `since` to the order's estimate, to the nearest minute. */
const minutesUntil = (estimatedAt, since) => Math.round((new Date(estimatedAt) - since) / 60_000);

async function placed({ address = NEAR, prep = 30 } = {}) {
  const customer = await makeUser({ role: 'CUSTOMER' });
  const addressRow = await makeAddress(customer, address);
  const stocked = await makeStockedRestaurant();
  await knex('restaurants').where({ id: stocked.restaurant.id }).update({ avg_preparation_minutes: prep });
  await makeCart(customer, stocked.restaurant, [{ item: stocked.main, quantity: 1 }]);
  const since = Date.now();
  const res = await request(app).post('/api/orders').set(authHeader(customer))
    .send({ addressId: addressRow.id, paymentMethod: 'CASH_ON_DELIVERY' });
  expect(res.status).toBe(201);
  return { customer, address: addressRow, ...stocked, order: res.body.data, since };
}

const accept = (owner, orderId) =>
  request(app).post(`/api/restaurant/orders/${orderId}/accept`).set(authHeader(owner));

/** `count` delivered orders whose kitchen took `minutes` from accepted to ready. */
async function preparationHistory(restaurant, { count, minutes, daysAgo = 1 }) {
  const customer = await makeUser({ role: 'CUSTOMER' });
  for (let i = 0; i < count; i += 1) {
    const placedAt = new Date(Date.now() - daysAgo * 86_400_000);
    const order = await makeOrder({ customer, restaurant, status: 'DELIVERED', placedAt });
    const accepted = new Date(placedAt.getTime() + 60_000);
    await knex('order_status_events').insert([
      { order_id: order.id, from_status: 'PENDING', to_status: 'CONFIRMED', actor_role: 'RESTAURANT', created_at: accepted },
      { order_id: order.id, from_status: 'PREPARING', to_status: 'READY_FOR_PICKUP', actor_role: 'RESTAURANT',
        created_at: new Date(accepted.getTime() + minutes * 60_000) },
    ]);
  }
}

describe('the estimate at placement', () => {
  it('is preparation + pickup buffer + travel, shown as a window', async () => {
    const { order, since } = await placed();
    expect(order.eta.rough).toBe(false);
    expect(minutesUntil(order.eta.estimatedAt, since)).toBe(30 + BUFFER + NEAR_TRAVEL);
    // The window is wider than the estimate and lands on five-minute marks.
    expect(new Date(order.eta.earliest) < new Date(order.eta.estimatedAt)).toBe(true);
    expect(new Date(order.eta.latest) > new Date(order.eta.estimatedAt)).toBe(true);
    expect(new Date(order.eta.earliest).getUTCMinutes() % 5).toBe(0);
    expect(new Date(order.eta.latest).getUTCMinutes() % 5).toBe(0);

    const row = await knex('orders').where({ id: order.id }).first();
    expect(row.estimated_delivery_at).toBeInstanceOf(Date);
    expect(row.eta_is_rough).toBe(false);
  });

  it('is rough, from the default travel time, when the address has no coordinates', async () => {
    const { order, since } = await placed({ address: { latitude: null, longitude: null } });
    expect(order.eta.rough).toBe(true);
    expect(minutesUntil(order.eta.estimatedAt, since)).toBe(30 + BUFFER + ROUGH_TRAVEL);
    // A rough window is twice as wide (+-10 rather than +-5).
    const width = (new Date(order.eta.latest) - new Date(order.eta.earliest)) / 60_000;
    expect(width).toBeGreaterThanOrEqual(20);
  });

  it('is rough when the restaurant has no coordinates', async () => {
    const customer = await makeUser({ role: 'CUSTOMER' });
    const address = await makeAddress(customer, NEAR);
    const stocked = await makeStockedRestaurant();
    await knex('restaurants').where({ id: stocked.restaurant.id }).update({ latitude: null, longitude: null });
    await makeCart(customer, stocked.restaurant, [{ item: stocked.main, quantity: 1 }]);
    const res = await request(app).post('/api/orders').set(authHeader(customer))
      .send({ addressId: address.id });
    expect(res.body.data.eta.rough).toBe(true);
  });

  it('is set on an order an admin places too', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const customer = await makeUser({ role: 'CUSTOMER' });
    const address = await makeAddress(customer, NEAR);
    const { restaurant, main } = await makeStockedRestaurant();
    const res = await request(app).post('/api/admin/orders').set(authHeader(admin)).send({
      customerUserId: customer.id, restaurantId: restaurant.id, addressId: address.id,
      items: [{ foodItemId: main.id, quantity: 1 }],
    });
    expect(res.status).toBe(201);
    const row = await knex('orders').where({ id: res.body.data.id }).first();
    expect(row.estimated_delivery_at).not.toBeNull();
  });
});

describe('the estimate is recomputed at each stage', () => {
  it('counts preparation from the moment the restaurant accepts', async () => {
    const { owner, order } = await placed({ prep: 20 });
    const since = Date.now();
    const res = await accept(owner, order.id);
    expect(res.status).toBe(200);
    expect(minutesUntil(res.body.data.eta.estimatedAt, since)).toBe(20 + BUFFER + NEAR_TRAVEL);
  });

  it('uses the measured preparation time once there are enough measured orders', async () => {
    const { owner, restaurant, order } = await placed({ prep: 40 });
    await preparationHistory(restaurant, { count: 10, minutes: 12 });
    const since = Date.now();
    const res = await accept(owner, order.id);
    expect(minutesUntil(res.body.data.eta.estimatedAt, since)).toBe(12 + BUFFER + NEAR_TRAVEL);
  });

  it('keeps the declared time below the threshold', async () => {
    const { owner, restaurant, order } = await placed({ prep: 40 });
    await preparationHistory(restaurant, { count: 9, minutes: 12 });
    const since = Date.now();
    const res = await accept(owner, order.id);
    expect(minutesUntil(res.body.data.eta.estimatedAt, since)).toBe(40 + BUFFER + NEAR_TRAVEL);
  });

  it('ignores measurements older than the window', async () => {
    const { owner, restaurant, order } = await placed({ prep: 40 });
    await preparationHistory(restaurant, { count: 10, minutes: 12, daysAgo: 45 });
    const since = Date.now();
    const res = await accept(owner, order.id);
    expect(minutesUntil(res.body.data.eta.estimatedAt, since)).toBe(40 + BUFFER + NEAR_TRAVEL);
  });

  it('leaves the estimate alone when preparation starts', async () => {
    const { owner, order } = await placed();
    const accepted = (await accept(owner, order.id)).body.data;
    const res = await request(app).post(`/api/restaurant/orders/${order.id}/start-preparing`).set(authHeader(owner));
    expect(res.body.data.eta.estimatedAt).toBe(accepted.eta.estimatedAt);
  });

  it('drops preparation when the order is ready', async () => {
    const { owner, order } = await placed();
    await accept(owner, order.id);
    await request(app).post(`/api/restaurant/orders/${order.id}/start-preparing`).set(authHeader(owner));
    const since = Date.now();
    const res = await request(app).post(`/api/restaurant/orders/${order.id}/ready`).set(authHeader(owner));
    expect(minutesUntil(res.body.data.eta.estimatedAt, since)).toBe(BUFFER + NEAR_TRAVEL);
  });

  async function readyWithDriver(driverPosition) {
    const ctx = await placed();
    await accept(ctx.owner, ctx.order.id);
    await request(app).post(`/api/restaurant/orders/${ctx.order.id}/start-preparing`).set(authHeader(ctx.owner));
    await request(app).post(`/api/restaurant/orders/${ctx.order.id}/ready`).set(authHeader(ctx.owner));
    const driver = await makeDriver(driverPosition);
    await knex('orders').where({ id: ctx.order.id }).update({ driver_user_id: driver.user.id, dispatch_state: 'ASSIGNED' });
    return { ...ctx, driver };
  }

  it('is the driver\'s remaining travel once out for delivery', async () => {
    // 0.09 degrees north of the address is 10.01 km: 30.02 minutes at 20 km/h,
    // rounded up to 31, plus the 3-minute handover.
    const { order, driver } = await readyWithDriver({ latitude: 24.78, longitude: 46.68 });
    const since = Date.now();
    const updated = await transition(order.id, 'OUT_FOR_DELIVERY', { id: driver.user.id, role: 'DRIVER' });
    expect(minutesUntil(updated.estimated_delivery_at, since)).toBe(31 + 3);
    expect(updated.eta_is_rough).toBe(false);
  });

  it('falls back to the restaurant\'s distance when the driver\'s position is stale', async () => {
    const { order, driver } = await readyWithDriver({ latitude: 24.78, longitude: 46.68 });
    await knex('driver_profiles').where({ user_id: driver.user.id })
      .update({ location_updated_at: new Date(Date.now() - 10 * 60_000) });
    const since = Date.now();
    const updated = await transition(order.id, 'OUT_FOR_DELIVERY', { id: driver.user.id, role: 'DRIVER' });
    expect(minutesUntil(updated.estimated_delivery_at, since)).toBe(NEAR_TRAVEL);
  });

  it('pushes the new estimate with the status event', async () => {
    const { owner, order } = await placed();
    const seen = [];
    const unsubscribe = subscribe((event) => seen.push(event));
    try {
      await accept(owner, order.id);
      await new Promise((r) => setTimeout(r, 50));
    } finally {
      unsubscribe();
    }
    const event = seen.find((e) => e.type === 'order.status' && e.data.orderId === order.id);
    expect(event.data.status).toBe('CONFIRMED');
    const row = await knex('orders').where({ id: order.id }).first();
    expect(new Date(event.data.estimatedDeliveryAt).toISOString()).toBe(row.estimated_delivery_at.toISOString());
  });
});

describe('who sees the estimate', () => {
  it('is on the customer detail, status and list, the restaurant detail and list, and the admin detail', async () => {
    const { customer, owner, order } = await placed();
    const admin = await makeUser({ role: 'ADMIN' });
    const responses = await Promise.all([
      request(app).get(`/api/orders/${order.id}`).set(authHeader(customer)),
      request(app).get(`/api/orders/${order.id}/status`).set(authHeader(customer)),
      request(app).get(`/api/restaurant/orders/${order.id}`).set(authHeader(owner)),
      request(app).get(`/api/admin/orders/${order.id}`).set(authHeader(admin)),
    ]);
    for (const res of responses) {
      expect(res.status).toBe(200);
      expect(res.body.data.eta).toMatchObject({ rough: false });
      expect(res.body.data.eta.estimatedAt).toBe(order.eta.estimatedAt);
    }
    const mine = await request(app).get('/api/orders').set(authHeader(customer));
    expect(mine.body.data[0].eta.estimatedAt).toBe(order.eta.estimatedAt);
    const incoming = await request(app).get('/api/restaurant/orders').set(authHeader(owner));
    expect(incoming.body.data[0].eta.estimatedAt).toBe(order.eta.estimatedAt);
  });

  it('is not shown once the order is delivered or cancelled', async () => {
    const { customer, order } = await placed();
    const cancelled = await request(app).post(`/api/orders/${order.id}/cancel`).set(authHeader(customer)).send({});
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.data.eta).toBeNull();
  });

  it('is null for an order placed before the feature', async () => {
    const customer = await makeUser({ role: 'CUSTOMER' });
    const { restaurant } = await makeStockedRestaurant();
    const order = await makeOrder({ customer, restaurant });
    const res = await request(app).get(`/api/orders/${order.id}`).set(authHeader(customer));
    expect(res.body.data.eta).toBeNull();
  });

  it('is not readable through another customer or another restaurant', async () => {
    const { order } = await placed();
    const stranger = await makeUser({ role: 'CUSTOMER' });
    const { owner: otherOwner } = await makeStockedRestaurant();
    expect((await request(app).get(`/api/orders/${order.id}`).set(authHeader(stranger))).status).toBe(404);
    expect((await request(app).get(`/api/orders/${order.id}/status`).set(authHeader(stranger))).status).toBe(404);
    expect((await request(app).get(`/api/restaurant/orders/${order.id}`).set(authHeader(otherOwner))).status).toBe(404);
  });
});
