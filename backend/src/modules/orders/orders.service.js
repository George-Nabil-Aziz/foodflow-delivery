import { config } from '../../config/index.js';
import { money } from '../../shared/money.js';
import { withTransaction } from '../../shared/db/transaction.js';
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../../shared/errors/AppError.js';
import { toLimitOffset, paginationMeta } from '../../shared/http/pagination.js';
import { logger } from '../../shared/logger.js';
import * as repo from './orders.repository.js';
import {
  assertTransition,
  STATUS_TIMESTAMP_COLUMN,
  allowedTransitions,
} from './orderStateMachine.js';
import { computeTotals, discountAmountFor, meetsMinimum, shortfall } from './orderPricing.js';
import { generateOrderNumber } from './orderNumber.js';
import {
  toCustomerOrderDto,
  toRestaurantOrderDto,
  toAdminOrderDto,
  toOrderStatusDto,
  toOrderSummaryDto,
  toTrackingDto,
} from './orders.mapper.js';
import * as cart from '../cart/index.js';
import * as restaurants from '../restaurants/index.js';
import * as menu from '../menu/index.js';
import * as users from '../users/index.js';
import * as delivery from '../delivery/index.js';
import * as payments from '../payments/index.js';
import * as discounts from '../discounts/index.js';
import * as analytics from '../analytics/index.js';
import * as promotions from '../promotions/index.js';
import * as wallet from '../wallet/index.js';
import { notify } from '../../shared/notifications.js';
import { haversineKm } from '../../shared/geo.js';
import { publishAfterCommit, EVENT_TYPES } from '../../shared/events/index.js';
import { choosePreparationMinutes, estimateDelivery, ETA_RECOMPUTE_STATUSES } from './deliveryEta.js';
import { slotProblems, releaseAt } from './scheduling.js';

/**
 * Live-update push for an order row (spec-14). Queued on the transaction, so
 * it goes out only if and when the owner of that transaction commits. The
 * payload is ids plus the new status; clients refetch through the normal,
 * authorised endpoints.
 */
export function publishOrderEvent(trx, order, type = EVENT_TYPES.ORDER_STATUS) {
  publishAfterCommit(trx, {
    type,
    audience: {
      userIds: [order.customer_user_id, order.driver_user_id].filter(Boolean),
      restaurantIds: [order.restaurant_id],
    },
    data: { orderId: order.id, status: order.status, estimatedDeliveryAt: order.estimated_delivery_at ?? null },
  });
}

/**
 * The best promotion for priced lines, with each line's category looked up so
 * category-wide promotions can match (spec-22). Shared by the cart, through
 * the module index, and by insertOrder.
 */
export async function bestPromotionFor(restaurantId, lines, subtotal, trx) {
  const items = await menu.getItemsByIds([...new Set(lines.map((l) => l.foodItemId).filter(Boolean))], trx);
  const categoryOf = new Map(items.map((i) => [i.id, i.category_id]));
  return promotions.bestForLines(
    restaurantId,
    lines.map((l) => ({ foodItemId: l.foodItemId, categoryId: categoryOf.get(l.foodItemId) ?? null, unitPrice: l.unitPrice, quantity: l.quantity })),
    subtotal,
    trx,
  );
}

/** A driver position older than this is not trusted for the ETA (spec-19 BR-ETA3). */
export const DRIVER_POSITION_FRESH_MS = 5 * 60_000;

/**
 * The ETA columns for an order reaching `stage` (spec-19). Preparation is the
 * restaurant's measured average when there is enough history, else its
 * declared one; distance is restaurant to address, or, out for delivery, the
 * driver's fresh position to the address. Missing coordinates give a rough
 * estimate from the default travel time rather than none.
 */
async function etaPatch(order, stage, trx, { restaurant, now = new Date() } = {}) {
  const settings = config.eta;
  const home = restaurant ?? await restaurants.getRestaurantById(order.restaurant_id, trx);
  // A deleted restaurant has no live data to estimate from: keep what is stored.
  if (!home) return {};
  const address = typeof order.delivery_address_snapshot === 'string'
    ? JSON.parse(order.delivery_address_snapshot)
    : order.delivery_address_snapshot;

  let distanceKm = restaurants.distanceToRestaurantKm(home, address);
  if (stage === 'OUT_FOR_DELIVERY' && order.driver_user_id) {
    const driver = await delivery.findProfile(order.driver_user_id, trx);
    const fresh = driver?.location_updated_at
      && now.getTime() - new Date(driver.location_updated_at).getTime() <= DRIVER_POSITION_FRESH_MS;
    const fromDriver = fresh
      ? haversineKm(driver.current_latitude, driver.current_longitude, address?.latitude, address?.longitude)
      : null;
    if (fromDriver !== null) distanceKm = fromDriver;
  }

  let preparationMinutes = 0;
  if (stage === 'PLACED' || stage === 'CONFIRMED') {
    const measured = await analytics.measuredPreparation(home.id, settings.measuredWindowDays, trx);
    preparationMinutes = choosePreparationMinutes({
      declared: home.avg_preparation_minutes, measured, minOrders: settings.measuredMinOrders,
    }).minutes;
  }

  const eta = estimateDelivery({ stage, now, preparationMinutes, distanceKm, settings });
  return { estimated_delivery_at: eta.estimatedAt, eta_is_rough: eta.rough };
}

/** The code printed on an order's detail views, from its redemption snapshot. */
async function discountCodeOf(orderId) {
  return (await discounts.getOrderDiscount(orderId))?.code ?? null;
}

/** The promotion an order was priced with, from its snapshot (spec-22). */
const promotionOf = (orderId) => promotions.getOrderPromotion(orderId);

/* ------------------------------------------------------------------ checkout */

/**
 * Converts the active cart into an immutable order. One transaction: any
 * failure leaves no order, no items, no events and an untouched cart (NFR-7).
 *
 * Note what the input does NOT contain: prices. The client sends an address and
 * a note; every monetary figure is computed here (BR-O5).
 */
export async function checkout(customerUserId, { addressId, customerNote, paymentMethod, scheduledFor, walletAmount }) {
  const isCard = paymentMethod === 'CARD';
  if (isCard) payments.assertCardEnabled();

  const order = await withTransaction(async (trx) => {
    const activeCart = await cart.getActiveCartForCheckout(customerUserId, trx);

    if (!activeCart || activeCart.items.length === 0) {
      throw new ValidationError('CART_EMPTY');
    }

    // Re-validate the restaurant and every line against live data. The cart may
    // have been built minutes ago; the world moves underneath it.
    // A scheduled order needs a restaurant that takes orders, not one that is
    // open now: its slot is checked against that day's hours (spec-23).
    let restaurant;
    let schedule = null;
    if (scheduledFor) {
      const { restaurant: r, hours } = await restaurants.assertSchedulable(activeCart.restaurantId, trx);
      restaurant = r;
      schedule = { scheduledFor, hours };
    } else {
      restaurant = await restaurants.assertOrderable(activeCart.restaurantId, trx);
    }

    const liveItems = await cart.revalidateLines(activeCart, trx);
    const issues = liveItems.filter((l) => l.issues.length > 0);
    if (issues.length) {
      throw new ValidationError('CART_HAS_ISSUES', {
        details: issues.map((l) => ({
          field: 'items',
          issue: `"${l.name}" needs attention: ${l.issues.join(', ')}.`,
          foodItemId: l.foodItemId,
          codes: l.issues,
        })),
      });
    }

    const created = await insertOrder(
      { customerUserId, restaurant, addressId, customerNote, paymentMethod,
        lines: liveItems.map((l) => ({
          foodItemId: l.foodItemId, name: l.name, description: l.description,
          basePrice: l.basePrice, quantity: l.quantity, notes: l.notes, optionIds: l.optionIds,
        })),
        discountCode: activeCart.discountCode, schedule, walletAmount },
      { id: customerUserId, role: 'CUSTOMER' },
      trx,
    );
    // The amount comes from the total just computed, never from the request.
    if (isCard) {
      // A discount can bring the total to zero, and a gateway cannot take a
      // zero payment: that order would only sit unpaid until it timed out.
      // The same holds when the wallet covers the whole total (spec-24 BR-WL6).
      const due = money.subtract(created.total_amount, created.wallet_amount);
      if (money.isZero(due)) {
        throw new ValidationError('UNPROCESSABLE', {
          details: [{ field: 'paymentMethod', issue: 'There is nothing to pay by card. Choose cash on delivery.' }],
        });
      }
      // The card pays what the wallet did not.
      await payments.initiate(
        { orderId: created.id, customerUserId, amount: due }, trx,
      );
    }
    await cart.markConverted(activeCart.id, trx);
    return created;
  });

  // A card order is not announced to the restaurant until it is paid; the
  // payment listener below does that (BR-P4).
  // A scheduled order reaches the restaurant when it is released, not now.
  if (order.status === 'SCHEDULED') await notifyScheduled(order);
  else if (!isCard) await notifyNewOrder(order);
  return getCustomerOrder(customerUserId, order.id);
}

/**
 * The customer's browser reports the gateway payment it just made. The gateway
 * is asked whether it is paid and for what amount; the order is then returned
 * with its payment state, whatever that turned out to be.
 */
export async function confirmPayment(customerUserId, orderId, providerPaymentId) {
  const payment = await payments.getForCustomerOrder(orderId, customerUserId);
  await payments.confirm(payment, providerPaymentId);
  return getCustomerOrder(customerUserId, orderId);
}

/** Development stand-in for paying on the gateway's page (fake provider only). */
export async function simulatePayment(customerUserId, orderId) {
  const payment = await payments.getForCustomerOrder(orderId, customerUserId);
  return payments.simulatePayment(payment);
}

/**
 * Runs once per payment that becomes PAID (see `payments.onPaid`). A payment
 * for a live order announces it to the restaurant; one that arrives after the
 * order was cancelled (a late 3-D Secure, say) is refunded straight away.
 */
payments.onPaid(async (payment) => {
  const order = await repo.findById(payment.order_id);
  if (!order) return;
  if (order.status === 'CANCELLED') await settleCancelled(order);
  else if (order.status === 'PENDING') {
    // The restaurant could not see this order until now, and its screen does
    // not poll while the live stream is open: tell it the order has arrived.
    publishOrderEvent(null, order, EVENT_TYPES.ORDER_CREATED);
    await notifyNewOrder(order);
  }
});

/**
 * Post-commit follow-up to a cancellation, shared by every path that cancels
 * (`transition` and the admin force-cancel): refunds a PAID card payment.
 * External I/O, so it runs after the status change has committed, and it never
 * throws - a failed refund is recorded on the payment for an admin to retry
 * (BR-P5), it does not undo the cancellation.
 */
export async function settleCancelled(order) {
  if (order.payment_method !== 'CARD') return;
  try {
    await payments.refundForOrder(order.id);
  } catch (err) {
    logger.error({ err, orderId: order.id }, 'refund after cancellation crashed');
  }
}

/**
 * An admin places an order for a customer, from items picked on the admin
 * page rather than the customer's cart, which is left untouched. The same
 * checks as checkout apply: an orderable restaurant, orderable items from that
 * restaurant only, the minimum order, and an address of the customer's own.
 * Prices are still computed here, never taken from the request.
 *
 * Runs in the caller's transaction when given one, so the admin audit row
 * commits with the order; the caller then sends the notification.
 */
export async function adminPlaceOrder(adminUserId, input, trx) {
  const run = async (t) => {
    const { customerUserId, restaurantId, addressId, items, customerNote } = input;
    const restaurant = await restaurants.assertOrderable(restaurantId, t);

    const lines = [];
    for (const { foodItemId, quantity, notes, optionIds } of items) {
      const item = await menu.assertItemOrderable(foodItemId, t);
      // An item of another restaurant is as unknown here as a missing one.
      if (item.restaurant_id !== restaurant.id) throw new NotFoundError('RESOURCE_NOT_FOUND');
      lines.push({
        foodItemId: item.id, name: item.name, description: item.description,
        basePrice: item.price, quantity, notes, optionIds,
      });
    }

    return insertOrder(
      { customerUserId, restaurant, lines, addressId, customerNote, paymentMethod: 'CASH_ON_DELIVERY',
        discountCode: input.discountCode },
      { id: adminUserId, role: 'ADMIN' },
      t,
    );
  };
  return trx ? run(trx) : withTransaction(run);
}

/**
 * Tells the restaurant owner (SMS + email) and the customer (email) that an
 * order was placed. Recipients are resolved from the order itself.
 */
export async function notifyNewOrder(order) {
  // Outside the transaction: a failing notification must not roll back a
  // placed order, and a transaction must not wait on I/O it does not control.
  const payload = {
    orderId: order.id,
    orderNumber: order.order_number,
    restaurantId: order.restaurant_id,
    total: order.total_amount,
  };
  await notify({ template: 'NEW_ORDER', payload });
  await notify({ template: 'ORDER_PLACED', payload });
}

/** A scheduled order: only the customer hears about it now (spec-23). */
export async function notifyScheduled(order) {
  await notify({
    template: 'ORDER_PLACED',
    payload: { orderId: order.id, orderNumber: order.order_number, restaurantId: order.restaurant_id, total: order.total_amount },
  });
}

/** Customer-facing status messages, sent after the status change committed. */
export async function notifyStatusChange(order, toStatus) {
  const template = { OUT_FOR_DELIVERY: 'ORDER_OUT_FOR_DELIVERY', CANCELLED: 'ORDER_CANCELLED' }[toStatus];
  if (!template) return;
  await notify({
    template,
    payload: { orderId: order.id, orderNumber: order.order_number, reason: order.cancellation_reason },
  });
}

/** Prices, checks the minimum and writes the order, its lines and first event. */
async function insertOrder(
  { customerUserId, restaurant, lines, addressId, customerNote, paymentMethod, discountCode, schedule = null, walletAmount = null },
  actor,
  trx,
) {
  // The one place option rules are enforced for every way an order is made:
  // checkout and admin placement both end here, so neither can order an item
  // without its required choices, with an unavailable option or with a price
  // of its own (BR-IO3..IO5). The unit price is base + chosen deltas.
  const selections = await menu.resolveSelections(
    lines.map((l) => ({ foodItemId: l.foodItemId, name: l.name, basePrice: l.basePrice, optionIds: l.optionIds })),
    trx,
  );

  const pricing = {
    lines: lines.map((l, i) => ({
      foodItemId: l.foodItemId,
      name: l.name,
      description: l.description,
      unitPrice: selections[i].unitPrice,
      options: selections[i].options,
      quantity: l.quantity,
      notes: l.notes,
    })),
    deliveryFee: restaurant.delivery_fee,
    taxRate: config.taxRate,
  };
  let totals = computeTotals(pricing);

  if (!meetsMinimum(totals.subtotal, restaurant.minimum_order_amount)) {
    throw new ValidationError('BELOW_MINIMUM_ORDER', {
      details: [{
        field: 'subtotal',
        issue: `This restaurant has a minimum order of ${restaurant.minimum_order_amount}.`,
        required: restaurant.minimum_order_amount,
        actual: totals.subtotal,
        shortfall: shortfall(totals.subtotal, restaurant.minimum_order_amount),
      }],
    });
  }

  // The delivery zone is enforced here and only here for orders, so checkout
  // and the admin "make an order" path cannot disagree (spec-18 BR-DZ3).
  const address = await users.getAddressForOrder(customerUserId, addressId, trx);
  const zone = restaurants.checkDeliveryZone(restaurant, address.snapshot);
  if (!zone.deliversToAddress) {
    throw new ValidationError('OUTSIDE_DELIVERY_ZONE', {
      details: [{
        field: 'addressId',
        issue: `This restaurant delivers within ${zone.radiusKm} km and this address is ${zone.distanceKm} km away.`,
        distanceKm: zone.distanceKm,
        radiusKm: zone.radiusKm,
      }],
    });
  }

  // The minimum above is on the pre-discount subtotal; the code is validated
  // (and its row locked) here, then priced by the same computeTotals (BR-DC5).
  const discount = discountCode
    ? await discounts.validateForOrder(
      { code: discountCode, customerUserId, restaurantId: restaurant.id, subtotal: totals.subtotal }, trx,
    )
    : null;

  // The restaurant's best automatic promotion against the code: the customer
  // gets whichever takes more off, never both (spec-22 BR-PR4).
  const promotion = await bestPromotionFor(restaurant.id, totals.lines, totals.subtotal, trx);
  const applied = promotions.chooseDiscount(promotion?.amount, discount ? discountAmountFor(totals.subtotal, discount) : null);
  if (applied === 'PROMOTION') totals = computeTotals({ ...pricing, discount: { type: 'FIXED', value: promotion.amount } });
  else if (applied === 'CODE') totals = computeTotals({ ...pricing, discount });

  const eta = await etaPatch(
    { restaurant_id: restaurant.id, delivery_address_snapshot: address.snapshot }, 'PLACED', trx, { restaurant },
  );

  // Delivery later (spec-23): the slot is checked here, after the zone and the
  // prices, and the order waits as SCHEDULED until the release job.
  let scheduled = {};
  if (schedule) {
    const slot = new Date(schedule.scheduledFor);
    const problems = slotProblems(slot, {
      hoursRows: schedule.hours, preparationMinutes: restaurant.avg_preparation_minutes,
    });
    if (problems.length) {
      throw new ValidationError('SLOT_UNAVAILABLE', {
        details: [{ field: 'scheduledFor', issue: `This delivery time cannot be chosen (${problems.join(', ')}).`, codes: problems }],
      });
    }
    // The lead time is today's estimate from acceptance to the door.
    const lead = Math.round((eta.estimated_delivery_at.getTime() - Date.now()) / 60_000);
    scheduled = {
      status: 'SCHEDULED',
      scheduled_for: slot,
      release_at: releaseAt(slot, lead, schedule.hours),
      estimated_delivery_at: slot,
      eta_is_rough: false,
    };
  }

  // Part or all of the total from the wallet (spec-24): never more than the
  // total; the balance is checked when it is taken, below.
  const fromWallet = money.format(walletAmount ?? money.ZERO);
  if (money.compare(fromWallet, totals.totalAmount) > 0) {
    throw new ValidationError('WALLET_EXCEEDS_TOTAL', {
      details: [{ field: 'walletAmount', issue: `The order total is ${totals.totalAmount}.`, total: totals.totalAmount }],
    });
  }

  const created = await repo.insertOrderWithUniqueNumber(
    {
      ...eta,
      order_number: generateOrderNumber(),
      customer_user_id: customerUserId,
      restaurant_id: restaurant.id,
      delivery_address_id: address.id,
      // The snapshot is the truth; the FK above is a convenience that may go
      // null when the address is deleted (BR-O6).
      delivery_address_snapshot: JSON.stringify(address.snapshot),
      restaurant_name_snapshot: restaurant.name,
      status: 'PENDING',
      dispatch_state: 'NOT_REQUIRED',
      ...scheduled,
      subtotal: totals.subtotal,
      delivery_fee: totals.deliveryFee,
      discount_amount: totals.discountAmount,
      tax_amount: totals.taxAmount,
      total_amount: totals.totalAmount,
      payment_method: paymentMethod ?? 'CASH_ON_DELIVERY',
      wallet_amount: fromWallet,
      customer_note: customerNote ?? null,
    },
    generateOrderNumber,
    trx,
  );

  // Snapshot columns: nothing reads food_items for this order again (BR-O1).
  const insertedItems = await repo.insertItems(
    created.id,
    totals.lines.map((l) => ({
      food_item_id: l.foodItemId,
      item_name_snapshot: l.name,
      item_description_snapshot: l.description ?? null,
      unit_price: l.unitPrice,
      quantity: l.quantity,
      line_total: l.lineTotal,
      notes: l.notes ?? null,
    })),
    trx,
  );
  // Rows come back in insertion order, so line i's options belong to row i.
  await repo.insertItemOptions(
    totals.lines.flatMap((l, i) => l.options.map((o) => ({
      order_item_id: insertedItems[i].id,
      group_name_snapshot: o.groupName,
      option_name_snapshot: o.name,
      price_delta: o.priceDelta,
      // Which live option it was, so "order again" can find it (spec-21).
      option_id: o.optionId ?? null,
    }))),
    trx,
  );

  // A code worth nothing on this order (zero-value) leaves no redemption, and
  // a code beaten by a promotion is not used up (BR-PR4).
  if (applied === 'PROMOTION') {
    await promotions.recordOnOrder({ orderId: created.id, promotion: promotion.promotion, amount: totals.discountAmount }, trx);
  } else if (applied === 'CODE' && !money.isZero(totals.discountAmount)) {
    await discounts.recordRedemption(
      { orderId: created.id, discountCodeId: discount.id, code: discount.code, amount: totals.discountAmount },
      trx,
    );
  }

  await wallet.payForOrder(customerUserId, { orderId: created.id, amount: fromWallet, total: totals.totalAmount }, trx);

  await repo.appendEvent(
    { orderId: created.id, from: null, to: created.status, actorUserId: actor.id, actorRole: actor.role },
    trx,
  );

  // Checkout and admin placement both come through here, so one hook covers both.
  // A card order is hidden until paid; `payments.onPaid` announces it then.
  // A scheduled one waits for its release (spec-23).
  if (created.payment_method !== 'CARD' && created.status !== 'SCHEDULED') {
    publishOrderEvent(trx, created, EVENT_TYPES.ORDER_CREATED);
  }
  return created;
}

/* --------------------------------------------------------------- transition */

/**
 * The ONLY code path that changes an order's status.
 *
 * Every action endpoint is a thin wrapper over this function, which is what
 * makes goal G3 (every change legal, attributed and auditable) testable rather
 * than aspirational.
 */
export async function transition(orderId, toStatus, actor, opts = {}) {
  const updated = await withTransaction((trx) => transitionInTransaction(orderId, toStatus, actor, opts, trx));
  // After commit, outside any lock: refund a paid card order that was cancelled.
  if (toStatus === 'CANCELLED') await settleCancelled(updated);
  await notifyStatusChange(updated, toStatus);
  return updated;
}

/**
 * The body of `transition`, for a caller that owns the surrounding transaction
 * (the admin force-cancel commits its audit row with it). Such a caller must
 * call `settleCancelled` itself once its transaction has committed.
 */
async function transitionInTransaction(orderId, toStatus, actor, { reason, note, scope } = {}, trx) {
  const order = await repo.findByIdForUpdate(orderId, trx);
  if (!order) throw new NotFoundError('RESOURCE_NOT_FOUND');

  // Ownership is checked before legality, so a cross-tenant probe gets 404
  // rather than a 409 that would confirm the order exists (ADR-010).
  assertActorOwnsOrder(order, actor, scope);
  // Not yet released, so the restaurant does not know it exists (spec-23 BR-SO5).
  if (actor.role === 'RESTAURANT' && order.status === 'SCHEDULED') throw new NotFoundError('RESOURCE_NOT_FOUND');
  // An unpaid card order does not exist as far as the restaurant is concerned (BR-P4).
  if (
    actor.role === 'RESTAURANT' && order.payment_method === 'CARD'
    && !(await payments.isSettled(orderId, trx))
  ) {
    throw new NotFoundError('RESOURCE_NOT_FOUND');
  }
  assertTransition(order.status, toStatus, { actorRole: actor.role, reason });

  const patch = { status: toStatus };
  const stamp = STATUS_TIMESTAMP_COLUMN[toStatus];
  if (stamp) patch[stamp] = trx.fn.now();

  if (toStatus === 'CANCELLED') {
    patch.cancelled_by = actor.role;
    patch.cancellation_reason = reason ?? 'CUSTOMER_CHANGED_MIND';
    patch.cancellation_note = note ?? null;
  }
  if (toStatus === 'CONFIRMED') patch.dispatch_state = 'UNASSIGNED';
  if (toStatus === 'DELIVERED') patch.dispatch_state = 'COMPLETED';
  // Recomputed from now at each stage that changes what is left (spec-19).
  if (ETA_RECOMPUTE_STATUSES.includes(toStatus)) Object.assign(patch, await etaPatch(order, toStatus, trx));

  const updated = await repo.updateOrder(orderId, patch, trx);

  // Wallet and points move with the status, in the same transaction (spec-24):
  // a cancelled order gives its wallet part back, a delivered one earns points.
  if (toStatus === 'CANCELLED') {
    await wallet.returnForOrder(order.customer_user_id, { orderId, amount: order.wallet_amount }, trx);
  }
  if (toStatus === 'DELIVERED') await wallet.earnForOrder(updated, trx);

  await repo.appendEvent(
    {
      orderId,
      from: order.status,
      to: toStatus,
      actorUserId: actor.id ?? null,
      actorRole: actor.role,
      reason: reason ?? null,
      note: note ?? null,
    },
    trx,
  );

  await applySideEffects(order, updated, toStatus, trx);
  publishOrderEvent(trx, updated);
  return updated;
}

/** Side effects, all inside the same transaction as the status change. */
async function applySideEffects(previous, order, toStatus, trx) {
  if (toStatus === 'CONFIRMED') {
    await delivery.requestDispatch(order.id, trx);
  }
  if (toStatus === 'DELIVERED' || toStatus === 'CANCELLED') {
    await delivery.closeAssignmentsForOrder(order.id, { cancelled: toStatus === 'CANCELLED' }, trx);
    if (previous.driver_user_id) await delivery.releaseDriver(previous.driver_user_id, trx);
  }
}

function assertActorOwnsOrder(order, actor, scope) {
  if (actor.role === 'ADMIN' || actor.role === 'SYSTEM') return;
  if (actor.role === 'CUSTOMER' && order.customer_user_id === actor.id) return;
  if (actor.role === 'RESTAURANT' && scope?.restaurantId && order.restaurant_id === scope.restaurantId) return;
  if (actor.role === 'DRIVER' && order.driver_user_id === actor.id) return;
  throw new NotFoundError('RESOURCE_NOT_FOUND');
}

/* ------------------------------------------------------------ customer side */

export async function listForCustomer(customerUserId, query) {
  const { limit, offset, page } = toLimitOffset(query);
  const { rows, total } = await repo.listForCustomer(
    customerUserId, { scope: query.scope, limit, offset },
  );
  return { data: rows.map(toOrderSummaryDto), meta: paginationMeta({ page, limit, total }) };
}

export async function getCustomerOrder(customerUserId, orderId) {
  const order = await repo.findForCustomer(orderId, customerUserId);
  if (!order) throw new NotFoundError('RESOURCE_NOT_FOUND');
  const [items, events, driver, review, payment, discountCode, promotion, complaint] = await Promise.all([
    repo.listItems(orderId),
    repo.listEvents(orderId),
    repo.findDriverUser(order.driver_user_id),
    repo.hasReview(orderId),
    payments.getForOrder(orderId),
    discountCodeOf(orderId),
    promotionOf(orderId),
    repo.hasComplaint(orderId),
  ]);
  const restaurant = await restaurants.getRestaurantById(order.restaurant_id);
  return toCustomerOrderDto(
    { ...order, has_review: Boolean(review), has_complaint: Boolean(complaint), discount_code: discountCode, promotion, restaurant_phone: restaurant?.phone,
      restaurant_logo_url: restaurant?.logo_url },
    { items, events, driver, payment: payments.toCustomerDto(payment) },
  );
}

/** Deliberately small payload: this is the most-called endpoint in the system. */
export async function getCustomerOrderStatus(customerUserId, orderId) {
  const order = await repo.findForCustomer(orderId, customerUserId);
  if (!order) throw new NotFoundError('RESOURCE_NOT_FOUND');
  const [events, driver] = await Promise.all([
    repo.listEvents(orderId),
    repo.findDriverUser(order.driver_user_id),
  ]);
  return toOrderStatusDto(order, { events, driver });
}

export async function cancelByCustomer(customerUserId, orderId, { reason } = {}) {
  await transition(orderId, 'CANCELLED', { id: customerUserId, role: 'CUSTOMER' }, {
    reason: reason ?? 'CUSTOMER_CHANGED_MIND',
  });
  return getCustomerOrder(customerUserId, orderId);
}

/* ---------------------------------------------------------- restaurant side */

export async function listForRestaurant(restaurantId, query) {
  const { limit, offset, page } = toLimitOffset(query);
  const { rows, total } = await repo.listForRestaurant(
    restaurantId, { scope: query.scope, status: query.status, limit, offset },
  );
  return {
    data: rows.map((r) => ({
      ...toOrderSummaryDto(r),
      customerFirstName: String(r.customer_full_name ?? '').split(' ')[0],
      allowedActions: allowedTransitions(r.status, 'RESTAURANT'),
    })),
    meta: paginationMeta({ page, limit, total }),
  };
}

export async function getRestaurantOrder(restaurantId, orderId) {
  const order = await repo.findDetailForRestaurant(orderId, restaurantId);
  if (!order) throw new NotFoundError('RESOURCE_NOT_FOUND');
  const [items, events, discountCode, promotion] = await Promise.all([
    repo.listItems(orderId), repo.listEvents(orderId), discountCodeOf(orderId), promotionOf(orderId),
  ]);
  return {
    ...toRestaurantOrderDto({ ...order, discount_code: discountCode, promotion }, { items, events }),
    allowedActions: allowedTransitions(order.status, 'RESTAURANT'),
  };
}

export async function restaurantTransition(
  { restaurantId, ownerUserId, orderId, toStatus, reason, note },
) {
  await transition(orderId, toStatus, { id: ownerUserId, role: 'RESTAURANT' }, {
    reason, note, scope: { restaurantId },
  });
  return getRestaurantOrder(restaurantId, orderId);
}

/* -------------------------------------------------------------- driver side */

export async function driverTransition({ driverUserId, orderId, toStatus }) {
  const assignment = await delivery.getAcceptedAssignment(driverUserId, orderId);
  if (!assignment) throw new NotFoundError('RESOURCE_NOT_FOUND');
  return transition(orderId, toStatus, { id: driverUserId, role: 'DRIVER' });
}

/* --------------------------------------------------------------- admin side */

export async function adminList(query) {
  const { limit, offset, page } = toLimitOffset(query);
  const { rows, total } = await repo.adminList({ ...query, limit, offset });
  return {
    data: rows.map((r) => ({
      ...toOrderSummaryDto(r),
      customerName: r.customer_full_name,
      status: r.status,
      paymentMethod: r.payment_method,
      paymentStatus: r.payment_status ?? null,
    })),
    meta: paginationMeta({ page, limit, total }),
  };
}

export async function adminGetOrder(orderId) {
  const order = await repo.findDetailForAdmin(orderId);
  if (!order) throw new NotFoundError('RESOURCE_NOT_FOUND');
  const [items, events, payment, discountCode, promotion] = await Promise.all([
    repo.listItems(orderId), repo.listEvents(orderId), payments.getForOrder(orderId), discountCodeOf(orderId),
    promotionOf(orderId),
  ]);
  return toAdminOrderDto(
    { ...order, discount_code: discountCode, promotion },
    { items, events, payment: payments.toAdminPaymentDto(payment) },
  );
}

/**
 * Admin force-cancel: the same transition as every other cancellation, inside
 * the caller's transaction so the audit row commits with it. The caller then
 * calls `settleCancelled` (exported) once that transaction has committed.
 */
export async function adminForceCancel(adminUserId, orderId, { reason, note }, trx) {
  return withTransaction(
    (t) => transitionInTransaction(orderId, 'CANCELLED', { id: adminUserId, role: 'ADMIN' }, { reason, note }, t),
    trx,
  );
}

export async function listUnassigned() {
  const rows = await repo.listUnassigned({ minutes: config.unassignedEscalationMinutes });
  return rows.map((r) => ({
    ...toOrderSummaryDto(r),
    restaurantName: r.restaurant_name,
    confirmedAt: r.confirmed_at,
    dispatchState: r.dispatch_state,
  }));
}

export async function listStuck() {
  const rows = await repo.listStuck({
    unassignedMinutes: config.unassignedEscalationMinutes,
    pendingMinutes: config.orderAcceptTimeoutMinutes,
    deliveringMinutes: 90,
  });
  return rows.map((r) => ({ ...toOrderSummaryDto(r), stuckReason: r.stuck_reason }));
}

/* ------------------------------------------------------- jobs / interfaces */

/** SYSTEM cancellation of a PENDING order the restaurant never answered (T2). */
export async function systemCancelStale(orderId, {
  reason = 'ACCEPT_TIMEOUT',
  note = 'Automatically cancelled: the restaurant did not respond in time.',
} = {}) {
  try {
    await transition(orderId, 'CANCELLED', { id: null, role: 'SYSTEM' }, { reason, note });
    return true;
  } catch (err) {
    if (err instanceof ConflictError) return false; // Someone acted first.
    logger.error({ err, orderId }, 'system cancel failed');
    throw err;
  }
}

export const getOrderById = repo.findById;
export const countActiveOrdersForCustomer = repo.countActiveForCustomer;
export const countActiveOrdersForRestaurant = repo.countActiveForRestaurant;
export const listEvents = repo.listEvents;

export async function assignDriver(orderId, driverUserId, trx) {
  return repo.updateOrder(orderId, { driver_user_id: driverUserId, dispatch_state: 'ASSIGNED' }, trx);
}

export async function setDispatchState(orderId, dispatchState, trx) {
  return repo.updateOrder(orderId, { dispatch_state: dispatchState }, trx);
}

export async function getOrderForActor(orderId, actor) {
  const order = await repo.findById(orderId);
  if (!order) throw new NotFoundError('RESOURCE_NOT_FOUND');
  if (actor.role === 'CUSTOMER' && order.customer_user_id !== actor.id) {
    throw new NotFoundError('RESOURCE_NOT_FOUND');
  }
  return order;
}

/* ---------------------------------------------------------- live tracking */

/** Rewrites the stored estimate only when it moved this much (spec-20 BR-LT6). */
const ETA_REFRESH_MIN_CHANGE_MS = 60_000;

/**
 * Re-estimates an out-for-delivery order from its driver's latest position
 * (spec-20), inside the caller's transaction. Returns the order as stored.
 */
export async function refreshDeliveryEta(order, trx) {
  if (order.status !== 'OUT_FOR_DELIVERY') return order;
  const patch = await etaPatch(order, 'OUT_FOR_DELIVERY', trx);
  if (!patch.estimated_delivery_at) return order;
  const before = order.estimated_delivery_at ? new Date(order.estimated_delivery_at).getTime() : null;
  if (before !== null && Math.abs(patch.estimated_delivery_at.getTime() - before) < ETA_REFRESH_MIN_CHANGE_MS
    && patch.eta_is_rough === order.eta_is_rough) {
    return order;
  }
  return repo.updateOrder(order.id, patch, trx);
}

async function trackingFor(order, { driverVisible }) {
  const [restaurant, driver] = await Promise.all([
    restaurants.getRestaurantById(order.restaurant_id),
    driverVisible && order.driver_user_id ? delivery.findProfile(order.driver_user_id) : null,
  ]);
  return toTrackingDto(order, { restaurant, driver });
}

/**
 * The map data for the customer's own order (spec-20). The driver's position
 * is included only while the order is OUT_FOR_DELIVERY: before pickup there
 * is nothing to watch, and after delivery nobody sees it again (BR-LT2).
 */
export async function getCustomerTracking(customerUserId, orderId) {
  const order = await repo.findForCustomer(orderId, customerUserId);
  if (!order) throw new NotFoundError('RESOURCE_NOT_FOUND');
  return trackingFor(order, { driverVisible: order.status === 'OUT_FOR_DELIVERY' });
}

/** Admin view of the same map: the driver for any active order (BR-LT3). */
export async function adminGetTracking(orderId) {
  const order = await repo.findById(orderId);
  if (!order) throw new NotFoundError('RESOURCE_NOT_FOUND');
  return trackingFor(order, { driverVisible: !['DELIVERED', 'CANCELLED'].includes(order.status) });
}

/* ----------------------------------------------------------------- reorder */

/**
 * "Order again" on one of the customer's past orders (spec-21). The order's
 * own lines and snapshotted options go to the cart module, which rebuilds the
 * cart against the live menu in this one transaction (BR-RO1).
 */
export async function reorder(customerUserId, orderId, { replace = false } = {}) {
  return withTransaction(async (trx) => {
    const order = await repo.findForCustomer(orderId, customerUserId, trx);
    if (!order) throw new NotFoundError('RESOURCE_NOT_FOUND');
    if (!['DELIVERED', 'CANCELLED'].includes(order.status)) {
      throw new ConflictError('ORDER_NOT_REORDERABLE', {
        details: [{ field: 'orderId', issue: `This order is ${order.status}.`, status: order.status }],
      });
    }
    const items = await repo.listItems(orderId, trx);
    return cart.reorderInto(customerUserId, {
      restaurantId: order.restaurant_id,
      addressId: order.delivery_address_id,
      lines: items.map((i) => ({
        foodItemId: i.food_item_id,
        name: i.item_name_snapshot,
        quantity: i.quantity,
        unitPrice: i.unit_price,
        notes: i.notes,
        options: i.options,
      })),
    }, { replace }, trx);
  });
}

/* ------------------------------------------------------- scheduled orders */

/**
 * Hands a scheduled order to the restaurant (spec-23): SCHEDULED -> PENDING by
 * SYSTEM, then the same announcement a new order gets. A restaurant that can
 * no longer take it at that moment (suspended, not accepting, closed) means
 * the order is cancelled and a card payment refunded, rather than left to time
 * out unseen. Returns true when it was released.
 */
export async function releaseScheduled(orderId) {
  const order = await repo.findById(orderId);
  if (!order || order.status !== 'SCHEDULED') return false;
  const restaurant = await restaurants.getRestaurantById(order.restaurant_id);
  const orderability = await restaurants.orderabilityFor(restaurant);
  if (!orderability.isOrderable) {
    await systemCancelStale(orderId, {
      reason: 'RESTAURANT_CLOSED',
      note: 'Automatically cancelled: the restaurant could not take the order at its scheduled time.',
    });
    return false;
  }
  let released;
  try {
    released = await transition(orderId, 'PENDING', { id: null, role: 'SYSTEM' });
  } catch (err) {
    if (err instanceof ConflictError) return false; // Cancelled in the meantime.
    throw err;
  }
  // The restaurant could not see it until now: tell its screen and its owner.
  publishOrderEvent(null, released, EVENT_TYPES.ORDER_CREATED);
  await notify({
    template: 'NEW_ORDER',
    payload: { orderId: released.id, orderNumber: released.order_number, restaurantId: released.restaurant_id, total: released.total_amount },
  });
  return true;
}
