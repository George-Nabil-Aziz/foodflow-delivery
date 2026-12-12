import { maskPhone, firstName } from '../../shared/mask.js';
import { etaWindow } from './deliveryEta.js';
import { money } from '../../shared/money.js';

/**
 * Response mappers are allow-lists: they name the fields to include, never
 * delete the ones to exclude. A column added to the table tomorrow cannot leak.
 */
const toItemDto = (row) => ({
  id: row.id,
  foodItemId: row.food_item_id,
  name: row.item_name_snapshot,
  description: row.item_description_snapshot,
  unitPrice: row.unit_price,
  quantity: row.quantity,
  lineTotal: row.line_total,
  notes: row.notes,
  // Snapshotted at checkout, so later menu edits never change it (BR-O1).
  options: (row.options ?? []).map((o) => ({
    groupName: o.group_name_snapshot,
    name: o.option_name_snapshot,
    priceDelta: o.price_delta,
  })),
});

const toEventDto = (row) => ({
  status: row.to_status,
  fromStatus: row.from_status,
  at: row.created_at,
  actor: row.actor_role,
  reason: row.reason,
  note: row.note,
});

/**
 * The delivery estimate as people see it (spec-19): a window, never a bare
 * minute, and only while the order is on its way to being delivered. A
 * delivered or cancelled order has no estimate to show.
 */
export function toEtaDto(row) {
  if (!row.estimated_delivery_at || ['DELIVERED', 'CANCELLED'].includes(row.status)) return null;
  return {
    estimatedAt: new Date(row.estimated_delivery_at).toISOString(),
    ...etaWindow(row.estimated_delivery_at, row.eta_is_rough),
    rough: Boolean(row.eta_is_rough),
  };
}

const baseOrder = (row) => ({
  id: row.id,
  orderNumber: row.order_number,
  status: row.status,
  dispatchState: row.dispatch_state,
  subtotal: row.subtotal,
  deliveryFee: row.delivery_fee,
  discountAmount: row.discount_amount,
  discountCode: row.discount_code ?? null,
  // The restaurant promotion it was priced with instead of a code (spec-22).
  promotion: row.promotion ? { name: row.promotion.name, amount: row.promotion.amount } : null,
  taxAmount: row.tax_amount,
  totalAmount: row.total_amount,
  // Paid from the wallet (spec-24), and what is left for the card or the driver.
  walletAmount: row.wallet_amount ?? '0.00',
  amountDue: money.subtract(row.total_amount, row.wallet_amount ?? '0.00'),
  paymentMethod: row.payment_method,
  customerNote: row.customer_note,
  cancelledBy: row.cancelled_by,
  cancellationReason: row.cancellation_reason,
  cancellationNote: row.cancellation_note,
  placedAt: row.placed_at,
  scheduledFor: row.scheduled_for ?? null,
  releasedAt: row.released_at ?? null,
  confirmedAt: row.confirmed_at,
  preparingAt: row.preparing_at,
  readyAt: row.ready_at,
  pickedUpAt: row.picked_up_at,
  deliveredAt: row.delivered_at,
  cancelledAt: row.cancelled_at,
  createdAt: row.created_at,
  eta: toEtaDto(row),
});

/** Customer view: their own order, plus the driver's name once en route. */
export function toCustomerOrderDto(row, { items = [], events = [], driver = null, payment = null } = {}) {
  return {
    ...baseOrder(row),
    payment,
    restaurant: {
      id: row.restaurant_id,
      name: row.restaurant_name_snapshot,
      phone: row.restaurant_phone ?? null,
      logoUrl: row.restaurant_logo_url ?? null,
    },
    deliveryAddress: row.delivery_address_snapshot,
    items: items.map(toItemDto),
    timeline: events.map(toEventDto),
    // Driver contact appears only once the order is actually out for delivery.
    driver:
      driver && row.status === 'OUT_FOR_DELIVERY'
        ? { firstName: firstName(driver.full_name), phone: maskPhone(driver.phone) }
        : null,
    canReview: row.status === 'DELIVERED' && !row.has_review,
    // One complaint per order (spec-25): once sent, the page says so instead of offering another.
    hasComplaint: Boolean(row.has_complaint),
  };
}

/** Restaurant view: customer first name and masked phone, never their email. */
export function toRestaurantOrderDto(row, { items = [], events = [] } = {}) {
  return {
    ...baseOrder(row),
    customer: {
      firstName: firstName(row.customer_full_name),
      phone: maskPhone(row.customer_phone),
    },
    deliveryAddress: row.delivery_address_snapshot,
    items: items.map(toItemDto),
    timeline: events.map(toEventDto),
  };
}

/** Admin view: everything, including both parties and the full event log. */
export function toAdminOrderDto(row, { items = [], events = [], payment = null } = {}) {
  return {
    ...baseOrder(row),
    payment,
    customer: {
      id: row.customer_user_id,
      fullName: row.customer_full_name,
      email: row.customer_email,
      phone: row.customer_phone,
    },
    restaurant: { id: row.restaurant_id, name: row.restaurant_name_snapshot },
    driver: row.driver_user_id
      ? { id: row.driver_user_id, fullName: row.driver_full_name, phone: row.driver_phone }
      : null,
    deliveryAddress: row.delivery_address_snapshot,
    items: items.map(toItemDto),
    timeline: events.map(toEventDto),
  };
}

/** Compact polling payload: the most-called endpoint in the system. */
export function toOrderStatusDto(row, { events = [], driver = null } = {}) {
  return {
    id: row.id,
    orderNumber: row.order_number,
    status: row.status,
    dispatchState: row.dispatch_state,
    updatedAt: row.updated_at,
    eta: toEtaDto(row),
    driver:
      driver && row.status === 'OUT_FOR_DELIVERY'
        ? { firstName: firstName(driver.full_name), phone: maskPhone(driver.phone) }
        : null,
    timeline: events.map(toEventDto),
  };
}

export function toOrderSummaryDto(row) {
  return {
    id: row.id,
    orderNumber: row.order_number,
    status: row.status,
    dispatchState: row.dispatch_state,
    totalAmount: row.total_amount,
    paymentMethod: row.payment_method,
    paymentStatus: row.payment_status ?? null,
    itemCount: Number(row.item_count ?? 0),
    placedAt: row.placed_at,
    scheduledFor: row.scheduled_for ?? null,
    eta: toEtaDto(row),
    restaurant: { id: row.restaurant_id, name: row.restaurant_name_snapshot },
    canReview: row.status === 'DELIVERED' && !row.has_review,
  };
}

const point = (lat, lon) => (lat == null || lon == null ? null : { latitude: Number(lat), longitude: Number(lon) });

/**
 * Map data for an order (spec-20): the restaurant, the destination and, when
 * the caller may see it, the driver's last reported position. Coordinates
 * only - no names, phones or street lines beyond what the order view shows.
 */
export function toTrackingDto(row, { restaurant = null, driver = null } = {}) {
  const address = typeof row.delivery_address_snapshot === 'string'
    ? JSON.parse(row.delivery_address_snapshot)
    : row.delivery_address_snapshot;
  // A position from before this order's pickup is where the driver left the
  // previous delivery, not where this one is (BR-LT8).
  const stale = driver && row.picked_up_at && (!driver.location_updated_at
    || new Date(driver.location_updated_at) < new Date(row.picked_up_at));
  const driverPoint = driver && !stale ? point(driver.current_latitude, driver.current_longitude) : null;
  return {
    orderId: row.id,
    status: row.status,
    eta: toEtaDto(row),
    restaurant: { name: row.restaurant_name_snapshot, position: point(restaurant?.latitude, restaurant?.longitude) },
    destination: point(address?.latitude, address?.longitude),
    driver: driverPoint ? { ...driverPoint, updatedAt: driver.location_updated_at } : null,
  };
}
