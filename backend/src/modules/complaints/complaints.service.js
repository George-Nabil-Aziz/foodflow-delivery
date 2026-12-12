import { withTransaction } from '../../shared/db/transaction.js';
import { ConflictError, NotFoundError, ValidationError } from '../../shared/errors/AppError.js';
import { toLimitOffset, paginationMeta } from '../../shared/http/pagination.js';
import { money } from '../../shared/money.js';
import { firstName } from '../../shared/mask.js';
import * as repo from './complaints.repository.js';
import * as orders from '../orders/index.js';
import * as wallet from '../wallet/index.js';
import * as payments from '../payments/index.js';
import { canMoveComplaint, complaintProblem } from './complaintRules.js';

/* -------------------------------------------------------------------- dto */

const baseDto = (row, items) => ({
  id: row.id,
  order: { id: row.order_id, orderNumber: row.order_number, totalAmount: row.order_total, status: row.order_status },
  restaurant: { id: row.restaurant_id, name: row.restaurant_name },
  category: row.category,
  description: row.description,
  items: items.filter((i) => i.complaint_id === row.id).map((i) => ({ id: i.id, name: i.name, quantity: i.quantity })),
  status: row.status,
  reply: row.admin_reply,
  refundAmount: row.refund_amount,
  createdAt: row.created_at,
  reviewedAt: row.reviewed_at,
  answeredAt: row.answered_at,
});

const toCustomerDto = baseDto;

/** The restaurant reads, it does not act: and it sees the customer's first name only. */
const toRestaurantDto = (row, items) => ({ ...baseDto(row, items), customer: { firstName: firstName(row.customer_full_name) } });

const toAdminDto = (row, items) => ({
  ...baseDto(row, items),
  customer: { id: row.customer_user_id, fullName: row.customer_full_name, email: row.customer_email },
});

async function page(filters, query, toDto) {
  const { limit, offset, page: n } = toLimitOffset(query);
  const rows = await repo.list({ ...filters, limit, offset });
  const items = await repo.listItems(rows.map((r) => r.id));
  return { data: rows.map((r) => toDto(r, items)), meta: paginationMeta({ page: n, limit, total: rows[0]?.total_count ?? 0 }) };
}

async function one(id, predicate, toDto, trx) {
  const row = await repo.findById(id, trx);
  if (!row || !predicate(row)) throw new NotFoundError('RESOURCE_NOT_FOUND');
  return toDto(row, await repo.listItems([row.id], trx));
}

/* --------------------------------------------------------------- customer */

/**
 * Opens a complaint on one of the customer's own finished orders (spec-25),
 * within 72 hours of delivery or cancellation, once per order. The lines it
 * names must be lines of that order.
 */
export async function open(customerUserId, { orderId, category, description, orderItemIds = [] }) {
  return withTransaction(async (trx) => {
    const order = await orders.getOrderById(orderId, trx);
    // Someone else's order is as unknown as a missing one (ADR-010).
    if (!order || order.customer_user_id !== customerUserId) throw new NotFoundError('RESOURCE_NOT_FOUND');

    const problem = complaintProblem(order);
    if (problem === 'NOT_FINISHED') {
      throw new ConflictError('COMPLAINT_NOT_ALLOWED', {
        details: [{ field: 'orderId', issue: `This order is ${order.status}; complain once it is delivered or cancelled.`, status: order.status }],
      });
    }
    if (problem === 'WINDOW_CLOSED') {
      throw new ConflictError('COMPLAINT_WINDOW_CLOSED', {
        details: [{ field: 'orderId', issue: 'Complaints can be made up to 72 hours after delivery or cancellation.' }],
      });
    }
    if (await repo.findByOrder(orderId, trx)) {
      throw new ConflictError('COMPLAINT_ALREADY_EXISTS', {
        details: [{ field: 'orderId', issue: 'There is already a complaint about this order.' }],
      });
    }

    const ids = [...new Set(orderItemIds)];
    const lineIds = new Set((await orders.listOrderItems(orderId, trx)).map((i) => i.id));
    if (ids.some((id) => !lineIds.has(id))) {
      throw new ValidationError('VALIDATION_ERROR', {
        details: [{ field: 'orderItemIds', issue: 'contains a line that is not part of this order' }],
      });
    }

    const row = await repo.insert({
      order_id: orderId, customer_user_id: customerUserId, restaurant_id: order.restaurant_id, category, description,
    }, ids, trx);
    return one(row.id, () => true, toCustomerDto, trx);
  });
}

export const listMine = (customerUserId, query) =>
  page({ customerUserId, status: query.status }, query, toCustomerDto);

export const getMine = (customerUserId, id) =>
  one(id, (row) => row.customer_user_id === customerUserId, toCustomerDto);

/* ------------------------------------------------------------- restaurant */

export const listForRestaurant = (restaurantId, query) =>
  page({ restaurantId, status: query.status }, query, toRestaurantDto);

export const getForRestaurant = (restaurantId, id) =>
  one(id, (row) => row.restaurant_id === restaurantId, toRestaurantDto);

/* ------------------------------------------------------------------ admin */

/** The admin also sees how much can still go back to the customer (BR-CP5). */
async function withRefundable(dto, trx) {
  const order = await orders.getOrderById(dto.order.id, trx);
  return { ...dto, order: { ...dto.order, refundable: await refundable(order, trx) } };
}

export async function adminList(query) {
  const res = await page(
    { status: query.status, category: query.category, restaurantId: query.restaurantId, q: query.q }, query, toAdminDto,
  );
  return { ...res, data: await Promise.all(res.data.map((dto) => withRefundable(dto))) };
}

export const adminGet = async (id, trx) => withRefundable(await one(id, () => true, toAdminDto, trx), trx);

/** Moves a complaint along OPEN -> IN_REVIEW -> RESOLVED | REJECTED, or refuses (BR-CP4). */
async function move(id, to, trx) {
  const row = await repo.findForUpdate(id, trx);
  if (!row) throw new NotFoundError('RESOURCE_NOT_FOUND');
  if (!canMoveComplaint(row.status, to)) {
    throw new ConflictError('INVALID_COMPLAINT_TRANSITION', {
      details: [{ field: 'status', issue: `A complaint that is ${row.status} cannot become ${to}.`, currentStatus: row.status }],
    });
  }
  return row;
}

/** Runs in the caller's transaction, so the admin's audit row commits with it. */
export async function startReview(adminUserId, id, trx) {
  await move(id, 'IN_REVIEW', trx);
  await repo.update(id, { status: 'IN_REVIEW', handled_by: adminUserId, reviewed_at: trx.fn.now() }, trx);
  return adminGet(id, trx);
}

// A card payment that was taken; and of those, the ones refunded or being refunded.
const CARD_TAKEN = ['PAID', 'REFUNDING', 'REFUNDED', 'REFUND_FAILED'];
const CARD_RETURNED = ['REFUNDING', 'REFUNDED', 'REFUND_FAILED'];

/**
 * What the customer paid for the order and has not had back (BR-CP5): the
 * wallet part, the card payment, or the cash collected at the door, minus
 * what a cancellation already returned to the card or the wallet. A card
 * refund that failed is retried by support, so it counts as returned too.
 */
async function refundable(order, trx) {
  const payment = order.payment_method === 'CARD' ? await payments.getForOrder(order.id, trx) : null;
  const cash = order.payment_method === 'CASH_ON_DELIVERY' && order.status === 'DELIVERED'
    ? money.subtract(order.total_amount, order.wallet_amount ?? money.ZERO)
    : money.ZERO;
  const paid = money.sum([
    order.wallet_amount ?? money.ZERO, cash, payment && CARD_TAKEN.includes(payment.status) ? payment.amount : money.ZERO,
  ]);
  const returned = money.sum([
    await wallet.returnedForOrder(order.id, trx),
    // A refund in flight or failed has not filled refunded_amount yet: count all of it.
    !payment || !CARD_RETURNED.includes(payment.status) ? money.ZERO
      : payment.status === 'REFUNDED' ? payment.refunded_amount : payment.amount,
  ]);
  const left = money.subtract(paid, returned);
  return money.compare(left, money.ZERO) > 0 ? left : money.ZERO;
}

/**
 * Resolves with a reply and, optionally, a refund to the customer's wallet,
 * never more than what they paid and have not had back (BR-CP5). The wallet
 * entry is written in the same transaction as the resolution.
 */
export async function resolve(adminUserId, id, { reply, refundAmount }, trx) {
  const row = await move(id, 'RESOLVED', trx);
  const order = await orders.getOrderById(row.order_id, trx);
  const refund = money.format(refundAmount ?? money.ZERO);
  const max = await refundable(order, trx);
  if (money.compare(refund, max) > 0) {
    throw new ValidationError('VALIDATION_ERROR', {
      details: [{
        field: 'refundAmount',
        issue: money.isZero(max)
          ? 'nothing left to refund: this order\'s money was already returned'
          : `must be at most ${max}, what the customer paid and has not had back`,
        max,
      }],
    });
  }
  if (!money.isZero(refund)) {
    await wallet.creditComplaintRefund(row.customer_user_id, {
      amount: refund, orderId: row.order_id, reason: `Complaint about order ${order.order_number}`, createdBy: adminUserId,
    }, trx);
  }
  await repo.update(id, {
    status: 'RESOLVED', admin_reply: reply, refund_amount: refund, handled_by: adminUserId, answered_at: trx.fn.now(),
  }, trx);
  return adminGet(id, trx);
}

export async function reject(adminUserId, id, { reply }, trx) {
  await move(id, 'REJECTED', trx);
  await repo.update(id, { status: 'REJECTED', admin_reply: reply, handled_by: adminUserId, answered_at: trx.fn.now() }, trx);
  return adminGet(id, trx);
}
