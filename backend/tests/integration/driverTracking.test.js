import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { app } from '../../src/app.js';
import { knex, resetDatabase } from '../helpers/db.js';
import {
  makeUser, makeAddress, makeStockedRestaurant, makeOrder, makeDriver, authHeader,
} from '../helpers/factories.js';
import { subscribe } from '../../src/shared/events/index.js';

beforeEach(async () => { await resetDatabase(); });

const HERE = { latitude: 24.70, longitude: 46.68 };

/** An order out for delivery with its driver, whose last ping is old enough to accept a new one. */
async function outForDelivery({ status = 'OUT_FOR_DELIVERY' } = {}) {
  const customer = await makeUser({ role: 'CUSTOMER' });
  const address = await makeAddress(customer);
  const r = await makeStockedRestaurant();
  const driver = await makeDriver({ availability: 'ON_DELIVERY' });
  await knex('driver_profiles').where({ user_id: driver.user.id })
    .update({ location_updated_at: new Date(Date.now() - 60_000) });
  const order = await makeOrder({ customer, restaurant: r.restaurant, address, driver: driver.user, status });
  // The factory snapshot has no coordinates; give it the address's.
  await knex('orders').where({ id: order.id }).update({
    delivery_address_snapshot: JSON.stringify({ line1: address.line1, city: address.city, latitude: 24.69, longitude: 46.68 }),
  });
  return { customer, address, order, driver, ...r };
}

const ping = (driverUser, orderId, body = HERE) =>
  request(app).post(`/api/driver/deliveries/${orderId}/location`).set(authHeader(driverUser)).send(body);

const settle = () => new Promise((r) => setTimeout(r, 50));

describe('the driver shares their position', () => {
  it('stores the latest position on the profile and keeps no trail', async () => {
    const { driver, order } = await outForDelivery();
    const res = await ping(driver.user, order.id);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ orderId: order.id, latitude: 24.7, longitude: 46.68 });

    const profile = await knex('driver_profiles').where({ user_id: driver.user.id }).first();
    expect(Number(profile.current_latitude)).toBe(24.7);
    expect(Date.now() - new Date(profile.location_updated_at).getTime()).toBeLessThan(5_000);
  });

  it('refreshes the delivery estimate from the new position', async () => {
    const { driver, order } = await outForDelivery();
    // About 10 km from the address.
    await ping(driver.user, order.id, { latitude: 24.78, longitude: 46.68 });
    const row = await knex('orders').where({ id: order.id }).first();
    const minutes = Math.round((row.estimated_delivery_at - Date.now()) / 60_000);
    expect(minutes).toBe(34);
  });

  it('sends the position to the order\'s customer only', async () => {
    const { driver, order, customer } = await outForDelivery();
    const seen = [];
    const unsubscribe = subscribe((e) => seen.push(e));
    try {
      await ping(driver.user, order.id);
      await settle();
    } finally {
      unsubscribe();
    }
    const event = seen.find((e) => e.type === 'driver.location');
    expect(event.audience).toEqual({ userIds: [customer.id] });
    expect(event.data).toMatchObject({ orderId: order.id, latitude: 24.7, longitude: 46.68 });
    expect(Object.keys(event.data).sort())
      .toEqual(['estimatedDeliveryAt', 'latitude', 'longitude', 'orderId', 'updatedAt']);
  });

  it('refuses pings faster than every 5 seconds', async () => {
    const { driver, order } = await outForDelivery();
    expect((await ping(driver.user, order.id)).status).toBe(200);
    const second = await ping(driver.user, order.id);
    expect(second.status).toBe(429);
    expect(second.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
  });

  it.each(['READY_FOR_PICKUP', 'DELIVERED', 'CANCELLED'])('refuses an order that is %s', async (status) => {
    const { driver, order } = await outForDelivery({ status });
    const res = await ping(driver.user, order.id);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('TRACKING_NOT_ACTIVE');
  });

  it('is 404 for another driver\'s order and for an unknown order', async () => {
    const { order } = await outForDelivery();
    const other = await makeDriver();
    expect((await ping(other.user, order.id)).status).toBe(404);
    expect((await ping(other.user, '11111111-1111-1111-1111-111111111111')).status).toBe(404);
  });

  it.each([
    { latitude: 91, longitude: 0 },
    { latitude: 0, longitude: -181 },
    { latitude: '', longitude: '' },
    { latitude: '24.7', longitude: '46.68' },
    { latitude: 24.7 },
  ])('rejects invalid coordinates %o', async (body) => {
    const { driver, order } = await outForDelivery();
    const res = await ping(driver.user, order.id, body);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('refuses a suspended driver and other roles', async () => {
    const { driver, order, customer, owner } = await outForDelivery();
    await knex('driver_profiles').where({ user_id: driver.user.id }).update({ status: 'SUSPENDED' });
    expect((await ping(driver.user, order.id)).status).toBe(403);
    expect((await ping(customer, order.id)).status).toBe(403);
    expect((await ping(owner, order.id)).status).toBe(403);
  });
});

describe('who sees the position', () => {
  it('shows the customer the driver, the restaurant and their address while out for delivery', async () => {
    const { driver, order, customer } = await outForDelivery();
    await ping(driver.user, order.id);
    const res = await request(app).get(`/api/orders/${order.id}/tracking`).set(authHeader(customer));
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      orderId: order.id,
      status: 'OUT_FOR_DELIVERY',
      driver: { latitude: 24.7, longitude: 46.68 },
      restaurant: { position: { latitude: 24.695, longitude: 46.68 } },
      destination: { latitude: 24.69, longitude: 46.68 },
    });
    expect(res.body.data.eta).not.toBeNull();
  });

  it.each(['CONFIRMED', 'READY_FOR_PICKUP', 'DELIVERED', 'CANCELLED'])(
    'hides the driver from the customer when the order is %s',
    async (status) => {
      const { order, customer } = await outForDelivery({ status });
      const res = await request(app).get(`/api/orders/${order.id}/tracking`).set(authHeader(customer));
      expect(res.status).toBe(200);
      expect(res.body.data.driver).toBeNull();
    },
  );

  it('waits for this delivery\'s first ping rather than show the previous drop-off', async () => {
    const { driver, order, customer } = await outForDelivery();
    // The profile still holds where the last delivery ended, a minute before this pickup.
    await knex('driver_profiles').where({ user_id: driver.user.id })
      .update({ current_latitude: 24.9, current_longitude: 46.9, location_updated_at: new Date(Date.now() - 60_000) });
    await knex('orders').where({ id: order.id }).update({ picked_up_at: new Date(Date.now() - 10_000) });

    const before = await request(app).get(`/api/orders/${order.id}/tracking`).set(authHeader(customer));
    expect(before.body.data.driver).toBeNull();

    await ping(driver.user, order.id);
    const after = await request(app).get(`/api/orders/${order.id}/tracking`).set(authHeader(customer));
    expect(after.body.data.driver).toMatchObject(HERE);
  });

  it('is 404 for another customer', async () => {
    const { order } = await outForDelivery();
    const stranger = await makeUser({ role: 'CUSTOMER' });
    const res = await request(app).get(`/api/orders/${order.id}/tracking`).set(authHeader(stranger));
    expect(res.status).toBe(404);
  });

  it('lets an admin see it for an active order, but not after delivery', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const active = await outForDelivery({ status: 'READY_FOR_PICKUP' });
    const res = await request(app).get(`/api/admin/orders/${active.order.id}/tracking`).set(authHeader(admin));
    expect(res.status).toBe(200);
    expect(res.body.data.driver).not.toBeNull();

    const done = await outForDelivery({ status: 'DELIVERED' });
    const after = await request(app).get(`/api/admin/orders/${done.order.id}/tracking`).set(authHeader(admin));
    expect(after.body.data.driver).toBeNull();
  });

  it('is not reachable by the restaurant or the driver through the customer route', async () => {
    const { order, owner, driver } = await outForDelivery();
    expect((await request(app).get(`/api/orders/${order.id}/tracking`).set(authHeader(owner))).status).toBe(403);
    expect((await request(app).get(`/api/orders/${order.id}/tracking`).set(authHeader(driver.user))).status).toBe(403);
  });
});
