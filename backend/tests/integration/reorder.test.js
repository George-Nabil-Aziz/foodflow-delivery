import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { app } from '../../src/app.js';
import { knex, resetDatabase } from '../helpers/db.js';
import {
  makeUser, makeAddress, makeStockedRestaurant, makeOrder, makeCart, authHeader,
} from '../helpers/factories.js';

beforeEach(async () => { await resetDatabase(); });

/** Olive Grill's main dish has a required Size and optional Extras. */
async function setup() {
  const customer = await makeUser({ role: 'CUSTOMER' });
  const address = await makeAddress(customer);
  const r = await makeStockedRestaurant({ name: 'Olive Grill' });
  const group = async (body) => (await request(app).post(`/api/restaurant/items/${r.main.id}/option-groups`)
    .set(authHeader(r.owner)).send(body)).body.data;
  const sizeGroup = await group({
    name: 'Size', minSelect: 1, maxSelect: 1,
    options: [{ name: 'Regular', priceDelta: '0.00' }, { name: 'Large', priceDelta: '12.50' }],
  });
  const extrasGroup = await group({
    name: 'Extras', minSelect: 0, maxSelect: 2, displayOrder: 1,
    options: [{ name: 'Cheese', priceDelta: '5.00' }, { name: 'Bacon', priceDelta: '7.25' }],
  });
  const ids = (g) => Object.fromEntries(g.options.map((o) => [o.name, o.id]));
  return { customer, address, ...r, sizeGroup, extrasGroup, size: ids(sizeGroup), extra: ids(extrasGroup) };
}

/**
 * A delivered order: 2 x main (Large + Cheese, "no onions") at 75.50, and
 * 1 x soup at 18.00. `withIds: false` is an order from before migration 018.
 */
async function pastOrder(ctx, { status = 'DELIVERED', withIds = true } = {}) {
  const order = await makeOrder({
    customer: ctx.customer, restaurant: ctx.restaurant, address: ctx.address, status,
    items: [
      { name: ctx.main.name, unitPrice: '75.50', quantity: 2, foodItemId: ctx.main.id },
      { name: ctx.soup.name, unitPrice: '18.00', quantity: 1, foodItemId: ctx.soup.id },
    ],
  });
  const lines = await knex('order_items').where({ order_id: order.id });
  const main = lines.find((l) => l.food_item_id === ctx.main.id);
  await knex('order_items').where({ id: main.id }).update({ notes: 'no onions' });
  await knex('order_item_options').insert([
    { order_item_id: main.id, group_name_snapshot: 'Size', option_name_snapshot: 'Large', price_delta: '12.50',
      option_id: withIds ? ctx.size.Large : null },
    { order_item_id: main.id, group_name_snapshot: 'Extras', option_name_snapshot: 'Cheese', price_delta: '5.00',
      option_id: withIds ? ctx.extra.Cheese : null },
  ]);
  return order;
}

const reorder = (customer, orderId, query = '') =>
  request(app).post(`/api/orders/${orderId}/reorder${query}`).set(authHeader(customer));

const optionNames = (line) => line.options.map((o) => o.name).sort();

describe('order again', () => {
  it('rebuilds the cart with the same items, quantities, options and notes', async () => {
    const ctx = await setup();
    const order = await pastOrder(ctx);
    const res = await reorder(ctx.customer, order.id);
    expect(res.status).toBe(200);
    const { cart, notAdded, priceChanges } = res.body.data;
    expect(notAdded).toEqual([]);
    expect(priceChanges).toEqual([]);
    expect(cart.restaurant.id).toBe(ctx.restaurant.id);
    const main = cart.items.find((i) => i.foodItemId === ctx.main.id);
    expect(main).toMatchObject({ quantity: 2, notes: 'no onions', unitPrice: '75.50' });
    expect(optionNames(main)).toEqual(['Cheese', 'Large']);
    expect(cart.items.find((i) => i.foodItemId === ctx.soup.id).quantity).toBe(1);
  });

  it('uses live prices and reports the change', async () => {
    const ctx = await setup();
    const order = await pastOrder(ctx);
    await knex('food_items').where({ id: ctx.main.id }).update({ price: '60.00' });
    const res = await reorder(ctx.customer, order.id);
    const main = res.body.data.cart.items.find((i) => i.foodItemId === ctx.main.id);
    expect(main.unitPrice).toBe('77.50');
    expect(res.body.data.priceChanges).toEqual([{ name: ctx.main.name, before: '75.50', now: '77.50' }]);
  });

  it('finds a renamed option by its stored id', async () => {
    const ctx = await setup();
    const order = await pastOrder(ctx);
    await knex('item_options').where({ id: ctx.size.Large }).update({ name: 'Big' });
    const res = await reorder(ctx.customer, order.id);
    const main = res.body.data.cart.items.find((i) => i.foodItemId === ctx.main.id);
    expect(optionNames(main)).toEqual(['Big', 'Cheese']);
  });

  it('matches an older order\'s options by name', async () => {
    const ctx = await setup();
    const order = await pastOrder(ctx, { withIds: false });
    const res = await reorder(ctx.customer, order.id);
    const main = res.body.data.cart.items.find((i) => i.foodItemId === ctx.main.id);
    expect(optionNames(main)).toEqual(['Cheese', 'Large']);
  });

  it('works for a cancelled order too', async () => {
    const ctx = await setup();
    const order = await pastOrder(ctx, { status: 'CANCELLED' });
    expect((await reorder(ctx.customer, order.id)).status).toBe(200);
  });

  it('records the chosen option ids on new orders', async () => {
    const ctx = await setup();
    await request(app).post('/api/cart/items').set(authHeader(ctx.customer))
      .send({ foodItemId: ctx.main.id, quantity: 1, optionIds: [ctx.size.Large] });
    const res = await request(app).post('/api/orders').set(authHeader(ctx.customer)).send({ addressId: ctx.address.id });
    expect(res.status).toBe(201);
    const [row] = await knex('order_item_options');
    expect(row.option_id).toBe(ctx.size.Large);
  });
});

describe('what cannot be added is reported, not dropped', () => {
  it('reports an unavailable item and adds the rest', async () => {
    const ctx = await setup();
    const order = await pastOrder(ctx);
    await knex('food_items').where({ id: ctx.soup.id }).update({ is_available: false });
    const res = await reorder(ctx.customer, order.id);
    expect(res.status).toBe(200);
    expect(res.body.data.notAdded).toEqual([{ name: ctx.soup.name, quantity: 1, reason: 'ITEM_UNAVAILABLE' }]);
    expect(res.body.data.cart.items).toHaveLength(1);
  });

  it('reports a deleted item', async () => {
    const ctx = await setup();
    const order = await pastOrder(ctx);
    await knex('food_items').where({ id: ctx.soup.id }).update({ deleted_at: knex.fn.now() });
    const res = await reorder(ctx.customer, order.id);
    expect(res.body.data.notAdded[0]).toMatchObject({ name: ctx.soup.name, reason: 'ITEM_REMOVED' });
  });

  it('reports a line whose option is switched off', async () => {
    const ctx = await setup();
    const order = await pastOrder(ctx);
    await knex('item_options').where({ id: ctx.extra.Cheese }).update({ is_available: false });
    const res = await reorder(ctx.customer, order.id);
    expect(res.body.data.notAdded[0]).toMatchObject({ name: ctx.main.name, quantity: 2, reason: 'OPTION_UNAVAILABLE' });
    expect(res.body.data.cart.items.map((i) => i.foodItemId)).toEqual([ctx.soup.id]);
  });

  it('reports a line whose option was deleted', async () => {
    const ctx = await setup();
    const order = await pastOrder(ctx);
    await knex('item_options').where({ id: ctx.extra.Cheese }).update({ deleted_at: knex.fn.now() });
    const res = await reorder(ctx.customer, order.id);
    expect(res.body.data.notAdded[0]).toMatchObject({ reason: 'OPTION_REMOVED', detail: 'Extras: Cheese' });
  });

  it('reports a line whose groups changed (a new required choice)', async () => {
    const ctx = await setup();
    const order = await pastOrder(ctx);
    await request(app).post(`/api/restaurant/items/${ctx.main.id}/option-groups`).set(authHeader(ctx.owner))
      .send({ name: 'Bread', minSelect: 1, maxSelect: 1, displayOrder: 2, options: [{ name: 'White', priceDelta: '0.00' }] });
    const res = await reorder(ctx.customer, order.id);
    expect(res.body.data.notAdded[0]).toMatchObject({ name: ctx.main.name, reason: 'OPTIONS_CHANGED' });
  });

  it('refuses with 422 when nothing can be added, and leaves the cart as it was', async () => {
    const ctx = await setup();
    const order = await pastOrder(ctx);
    await makeCart(ctx.customer, ctx.restaurant, [{ item: ctx.soup, quantity: 3 }]);
    await knex('food_items').where({ restaurant_id: ctx.restaurant.id }).update({ is_available: false });
    const res = await reorder(ctx.customer, order.id);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('NOTHING_TO_REORDER');
    expect(res.body.error.details).toHaveLength(2);
    const lines = await knex('cart_items');
    expect(lines).toHaveLength(1);
    expect(lines[0].quantity).toBe(3);
  });

  it('reports a closed restaurant but still rebuilds the cart', async () => {
    const ctx = await setup();
    const order = await pastOrder(ctx);
    await knex('restaurants').where({ id: ctx.restaurant.id }).update({ is_accepting_orders: false });
    const res = await reorder(ctx.customer, order.id);
    expect(res.status).toBe(200);
    expect(res.body.data.restaurant).toMatchObject({ isOrderable: false, unavailableReason: 'NOT_ACCEPTING' });
    expect(res.body.data.cart.canCheckout).toBe(false);
  });

  it('reports an address outside the zone', async () => {
    const ctx = await setup();
    const order = await pastOrder(ctx);
    await knex('customer_addresses').where({ id: ctx.address.id }).update({ latitude: 24.875 });
    const res = await reorder(ctx.customer, order.id);
    expect(res.body.data.restaurant.deliversToAddress).toBe(false);
    expect(res.body.data.restaurant.distanceKm).toBeGreaterThan(8);
  });

  it('refuses a deleted restaurant', async () => {
    const ctx = await setup();
    const order = await pastOrder(ctx);
    await knex('restaurants').where({ id: ctx.restaurant.id }).update({ deleted_at: knex.fn.now() });
    const res = await reorder(ctx.customer, order.id);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('RESTAURANT_UNAVAILABLE');
  });
});

describe('a cart from another restaurant', () => {
  it('is a conflict unless replaced, and is untouched by the refusal', async () => {
    const ctx = await setup();
    const order = await pastOrder(ctx);
    const other = await makeStockedRestaurant({ name: 'Koshary Corner' });
    await makeCart(ctx.customer, other.restaurant, [{ item: other.main, quantity: 1 }]);

    const res = await reorder(ctx.customer, order.id);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CART_RESTAURANT_MISMATCH');
    expect(res.body.error.details[0].currentRestaurant.name).toBe('Koshary Corner');
    expect((await knex('cart_items')).map((l) => l.food_item_id)).toEqual([other.main.id]);

    const replaced = await reorder(ctx.customer, order.id, '?replace=true');
    expect(replaced.status).toBe(200);
    expect(replaced.body.data.cart.restaurant.id).toBe(ctx.restaurant.id);
    expect(replaced.body.data.cart.items.some((i) => i.foodItemId === other.main.id)).toBe(false);
  });

  it('merges with lines of the same restaurant already in the cart', async () => {
    const ctx = await setup();
    const order = await pastOrder(ctx);
    await makeCart(ctx.customer, ctx.restaurant, [{ item: ctx.soup, quantity: 2 }]);
    const res = await reorder(ctx.customer, order.id);
    expect(res.body.data.cart.items.find((i) => i.foodItemId === ctx.soup.id).quantity).toBe(3);
  });
});

describe('who may order again', () => {
  it('refuses an order still in progress', async () => {
    const ctx = await setup();
    const order = await pastOrder(ctx, { status: 'PREPARING' });
    const res = await reorder(ctx.customer, order.id);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ORDER_NOT_REORDERABLE');
  });

  it('is 404 for another customer\'s order and 403 for other roles', async () => {
    const ctx = await setup();
    const order = await pastOrder(ctx);
    const stranger = await makeUser({ role: 'CUSTOMER' });
    expect((await reorder(stranger, order.id)).status).toBe(404);
    expect((await knex('carts').where({ customer_user_id: stranger.id })).every((c) => c.restaurant_id === null)).toBe(true);
    expect((await reorder(ctx.owner, order.id)).status).toBe(403);
  });
});
