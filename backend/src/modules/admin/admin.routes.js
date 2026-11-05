import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { ok } from '../../shared/http/envelope.js';
import { idParam, paginationQuery, uuid, trimmedString, email, phone, moneyAmount } from '../../shared/validation/common.js';
import {
  USER_ROLES, USER_STATUSES, RESTAURANT_STATUSES, DRIVER_STATUSES,
  DRIVER_AVAILABILITY, VEHICLE_TYPES, ORDER_STATUSES, REVIEW_STATUSES,
  CANCELLATION_REASONS, DISCOUNT_TYPES,
} from '../../shared/constants.js';
import { asyncHandler, wrapAll } from '../../shared/http/asyncHandler.js';
import * as service from './admin.service.js';
import { createAddressSchema } from '../users/index.js';
import { platformStats } from './stats.service.js';
import { lineKeyOf } from '../menu/index.js';
import { adminPromotionsQuery } from '../promotions/index.js';
import { adminCreditSchema } from '../wallet/index.js';
import { adminComplaintsQuery, resolveComplaintSchema, rejectComplaintSchema } from '../complaints/index.js';
import { reportsController as rawReportsCtrl, financeQuery, financeExportQuery } from '../reports/index.js';
const reportsCtrl = wrapAll(rawReportsCtrl);

/** Reason is mandatory on every destructive action (BR-AD5, FR-9.4). */
const reasonSchema = z.object({
  reason: trimmedString(5, 300),
  note: z.string().trim().max(300).optional().nullable(),
});
/** Deleted rows are listed by default, so an admin can find and restore them. */
const deletedFilter = z.enum(['include', 'only']).default('include');

const optionalReasonSchema = z.object({
  reason: trimmedString(5, 300).optional(),
});

const cancelSchema = z.object({
  reason: z.enum(CANCELLATION_REASONS),
  note: z.string().trim().max(300).optional().nullable(),
});

export const adminRouter = Router();

adminRouter.use(authenticate, authorize('ADMIN'));

/* ------------------------------------------------------------ statistics */

adminRouter.get('/stats', asyncHandler(async (req, res) => {
  res.json(ok(await platformStats(), { requestId: req.id }));
}));

/* ----------------------------------------------------------------- users */

const usersQuery = paginationQuery.extend({
  role: z.enum(USER_ROLES).optional(),
  status: z.enum(USER_STATUSES).optional(),
  q: z.string().trim().min(1).max(60).optional(),
  deleted: deletedFilter,
});

adminRouter.get('/users', validate({ query: usersQuery }), asyncHandler(async (req, res) => {
  const { data, meta } = await service.listUsers(req.validated.query);
  res.json(ok(data, { requestId: req.id, ...meta }));
}));

/** Drivers have their own endpoint: they also need a vehicle. */
const createAccountSchema = z.object({
  role: z.enum(['CUSTOMER', 'ADMIN', 'RESTAURANT']),
  email,
  fullName: trimmedString(2, 100),
  phone,
  restaurantName: trimmedString(2, 100).optional(),
  // A customer may start with a delivery address, which becomes their default.
  address: createAddressSchema.optional(),
}).superRefine((v, ctx) => {
  if (v.role === 'RESTAURANT' && !v.restaurantName) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['restaurantName'], message: 'is required for a restaurant owner' });
  }
  if (v.address && v.role !== 'CUSTOMER') {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['address'], message: 'is only for a customer' });
  }
});

adminRouter.post('/users', validate({ body: createAccountSchema }), asyncHandler(async (req, res) => {
  const result = await service.createAccount(req.user.id, req.validated.body);
  res.status(201).json(ok(result, { requestId: req.id }));
}));

adminRouter.get('/users/:id', validate({ params: idParam }), asyncHandler(async (req, res) => {
  res.json(ok(await service.getUser(req.validated.params.id), { requestId: req.id }));
}));

adminRouter.get('/users/:id/addresses', validate({ params: idParam }), asyncHandler(async (req, res) => {
  res.json(ok(await service.listCustomerAddresses(req.validated.params.id), { requestId: req.id }));
}));

adminRouter.post(
  '/users/:id/suspend',
  validate({ params: idParam, body: reasonSchema }),
  asyncHandler(async (req, res) => {
    const result = await service.suspendUser(req.user.id, req.validated.params.id, req.validated.body);
    res.json(ok(result, { requestId: req.id }));
  }),
);

adminRouter.post(
  '/users/:id/reactivate',
  validate({ params: idParam, body: optionalReasonSchema }),
  asyncHandler(async (req, res) => {
    const result = await service.reactivateUser(req.user.id, req.validated.params.id, req.validated.body);
    res.json(ok(result, { requestId: req.id }));
  }),
);

adminRouter.delete(
  '/users/:id',
  validate({ params: idParam, body: reasonSchema }),
  asyncHandler(async (req, res) => {
    res.json(ok(await service.deleteUser(req.user.id, req.validated.params.id, req.validated.body), { requestId: req.id }));
  }),
);

adminRouter.post(
  '/users/:id/restore',
  validate({ params: idParam, body: optionalReasonSchema }),
  asyncHandler(async (req, res) => {
    res.json(ok(await service.restoreUser(req.user.id, req.validated.params.id, req.validated.body), { requestId: req.id }));
  }),
);

/* --------------------------------------------------------------- drivers */

const driversQuery = paginationQuery.extend({
  status: z.enum(DRIVER_STATUSES).optional(),
  availability: z.enum(DRIVER_AVAILABILITY).optional(),
  q: z.string().trim().min(1).max(60).optional(),
  deleted: deletedFilter,
});

const createDriverSchema = z.object({
  email,
  fullName: trimmedString(2, 100),
  phone,
  vehicleType: z.enum(VEHICLE_TYPES).default('MOTORCYCLE'),
  vehiclePlate: trimmedString(2, 20).optional(),
})
  // A bicycle has no plate, so none is stored for one; every motor vehicle needs one.
  .superRefine((v, ctx) => {
    if (v.vehicleType !== 'BICYCLE' && !v.vehiclePlate) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['vehiclePlate'], message: 'is required for this vehicle' });
    }
  })
  .transform((v) => (v.vehicleType === 'BICYCLE' ? { ...v, vehiclePlate: null } : v));

adminRouter.get('/drivers', validate({ query: driversQuery }), asyncHandler(async (req, res) => {
  const { data, meta } = await service.listDrivers(req.validated.query);
  res.json(ok(data, { requestId: req.id, ...meta }));
}));

adminRouter.post('/drivers', validate({ body: createDriverSchema }), asyncHandler(async (req, res) => {
  const result = await service.createDriver(req.user.id, req.validated.body);
  res.status(201).json(ok(result, { requestId: req.id }));
}));

adminRouter.post(
  '/drivers/:id/approve',
  validate({ params: idParam, body: optionalReasonSchema }),
  asyncHandler(async (req, res) => {
    res.json(ok(await service.approveDriver(req.user.id, req.validated.params.id, req.validated.body), { requestId: req.id }));
  }),
);

adminRouter.post(
  '/drivers/:id/suspend',
  validate({ params: idParam, body: reasonSchema }),
  asyncHandler(async (req, res) => {
    res.json(ok(await service.suspendDriver(req.user.id, req.validated.params.id, req.validated.body), { requestId: req.id }));
  }),
);

adminRouter.delete(
  '/drivers/:id',
  validate({ params: idParam, body: reasonSchema }),
  asyncHandler(async (req, res) => {
    res.json(ok(await service.deleteDriver(req.user.id, req.validated.params.id, req.validated.body), { requestId: req.id }));
  }),
);

adminRouter.post(
  '/drivers/:id/restore',
  validate({ params: idParam, body: optionalReasonSchema }),
  asyncHandler(async (req, res) => {
    res.json(ok(await service.restoreDriver(req.user.id, req.validated.params.id, req.validated.body), { requestId: req.id }));
  }),
);

/* ----------------------------------------------------------- restaurants */

const restaurantsQuery = paginationQuery.extend({
  status: z.enum(RESTAURANT_STATUSES).optional(),
  q: z.string().trim().min(1).max(60).optional(),
  deleted: deletedFilter,
});

adminRouter.get('/restaurants', validate({ query: restaurantsQuery }), asyncHandler(async (req, res) => {
  const { data, meta } = await service.listRestaurants(req.validated.query);
  res.json(ok(data, { requestId: req.id, ...meta }));
}));

adminRouter.post(
  '/restaurants/:id/approve',
  validate({ params: idParam, body: optionalReasonSchema }),
  asyncHandler(async (req, res) => {
    res.json(ok(await service.approveRestaurant(req.user.id, req.validated.params.id, req.validated.body), { requestId: req.id }));
  }),
);

adminRouter.post(
  '/restaurants/:id/reject',
  validate({ params: idParam, body: reasonSchema }),
  asyncHandler(async (req, res) => {
    res.json(ok(await service.rejectRestaurant(req.user.id, req.validated.params.id, req.validated.body), { requestId: req.id }));
  }),
);

adminRouter.post(
  '/restaurants/:id/suspend',
  validate({ params: idParam, body: reasonSchema }),
  asyncHandler(async (req, res) => {
    res.json(ok(await service.suspendRestaurant(req.user.id, req.validated.params.id, req.validated.body), { requestId: req.id }));
  }),
);

adminRouter.post(
  '/restaurants/:id/reactivate',
  validate({ params: idParam, body: optionalReasonSchema }),
  asyncHandler(async (req, res) => {
    res.json(ok(await service.reactivateRestaurant(req.user.id, req.validated.params.id, req.validated.body), { requestId: req.id }));
  }),
);

adminRouter.delete(
  '/restaurants/:id',
  validate({ params: idParam, body: reasonSchema }),
  asyncHandler(async (req, res) => {
    res.json(ok(await service.deleteRestaurant(req.user.id, req.validated.params.id, req.validated.body), { requestId: req.id }));
  }),
);

adminRouter.post(
  '/restaurants/:id/restore',
  validate({ params: idParam, body: optionalReasonSchema }),
  asyncHandler(async (req, res) => {
    res.json(ok(await service.restoreRestaurant(req.user.id, req.validated.params.id, req.validated.body), { requestId: req.id }));
  }),
);

/* ---------------------------------------------------------------- orders */

const ordersQuery = paginationQuery.extend({
  status: z.enum(ORDER_STATUSES).optional(),
  restaurantId: uuid.optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  q: z.string().trim().min(1).max(60).optional(),
}).refine((v) => !v.from || !v.to || v.from <= v.to, {
  message: 'from must be before or equal to to',
  path: ['from'],
});

// Declared before /orders/:id so "unassigned" is never read as an id.
adminRouter.get('/orders/unassigned', asyncHandler(async (req, res) => {
  res.json(ok(await service.listUnassigned(), { requestId: req.id }));
}));

adminRouter.get('/orders/stuck', asyncHandler(async (req, res) => {
  res.json(ok(await service.listStuck(), { requestId: req.id }));
}));

const placeOrderSchema = z.object({
  customerUserId: uuid,
  restaurantId: uuid,
  addressId: uuid,
  items: z.array(z.object({
    foodItemId: uuid,
    quantity: z.number().int().min(1).max(20),
    notes: z.string().trim().max(200).optional().nullable(),
    // The options chosen for this line; an item with a required group must have them (BR-IO9).
    optionIds: z.array(uuid).max(30).default([]),
  })).min(1).max(50)
    // The same item may appear again with other options or another note.
    .refine((items) => new Set(items.map((i) => lineKeyOf(i.optionIds, i.notes?.trim() || null) + i.foodItemId)).size === items.length,
      'lists an item twice'),
  customerNote: z.string().trim().max(500).optional().nullable(),
  // Judged by the same rules as a customer's code (BR-DC8).
  discountCode: z.string().trim().min(1).max(40).optional().nullable(),
});

adminRouter.post('/orders', validate({ body: placeOrderSchema }), asyncHandler(async (req, res) => {
  res.status(201).json(ok(await service.placeOrder(req.user.id, req.validated.body), { requestId: req.id }));
}));

adminRouter.get('/orders', validate({ query: ordersQuery }), asyncHandler(async (req, res) => {
  const { data, meta } = await service.listOrders(req.validated.query);
  res.json(ok(data, { requestId: req.id, ...meta }));
}));

adminRouter.get('/orders/:id', validate({ params: idParam }), asyncHandler(async (req, res) => {
  res.json(ok(await service.getOrder(req.validated.params.id), { requestId: req.id }));
}));

// The driver's position for an active order (spec-20 BR-LT3).
adminRouter.get('/orders/:id/tracking', validate({ params: idParam }), asyncHandler(async (req, res) => {
  res.json(ok(await service.getOrderTracking(req.validated.params.id), { requestId: req.id }));
}));

adminRouter.post(
  '/orders/:id/force-cancel',
  validate({ params: idParam, body: cancelSchema }),
  asyncHandler(async (req, res) => {
    res.json(ok(await service.forceCancelOrder(req.user.id, req.validated.params.id, req.validated.body), { requestId: req.id }));
  }),
);

/* -------------------------------------------------------------- payments */

adminRouter.post('/payments/:id/refund', validate({ params: idParam }), asyncHandler(async (req, res) => {
  res.json(ok(await service.retryRefund(req.user.id, req.validated.params.id), { requestId: req.id }));
}));

/* ---------------------------------------------------------------- reports */

// Financial reports (spec-26): read-only sums over order snapshots, and CSV.
adminRouter.get('/reports/finance', validate({ query: financeQuery }), reportsCtrl.platform);
adminRouter.get('/reports/finance/export', validate({ query: financeExportQuery }), reportsCtrl.platformExport);

/* ------------------------------------------------------------- complaints */

// The complaints queue (spec-25): OPEN -> IN_REVIEW -> RESOLVED | REJECTED, audited.
adminRouter.get('/complaints', validate({ query: adminComplaintsQuery }), asyncHandler(async (req, res) => {
  const { data, meta } = await service.listComplaints(req.validated.query);
  res.json(ok(data, { requestId: req.id, ...meta }));
}));

adminRouter.get('/complaints/:id', validate({ params: idParam }), asyncHandler(async (req, res) => {
  res.json(ok(await service.getComplaint(req.validated.params.id), { requestId: req.id }));
}));

adminRouter.post('/complaints/:id/review', validate({ params: idParam }), asyncHandler(async (req, res) => {
  res.json(ok(await service.reviewComplaint(req.user.id, req.validated.params.id), { requestId: req.id }));
}));

adminRouter.post(
  '/complaints/:id/resolve',
  validate({ params: idParam, body: resolveComplaintSchema }),
  asyncHandler(async (req, res) => {
    res.json(ok(await service.resolveComplaint(req.user.id, req.validated.params.id, req.validated.body), { requestId: req.id }));
  }),
);

adminRouter.post(
  '/complaints/:id/reject',
  validate({ params: idParam, body: rejectComplaintSchema }),
  asyncHandler(async (req, res) => {
    res.json(ok(await service.rejectComplaint(req.user.id, req.validated.params.id, req.validated.body), { requestId: req.id }));
  }),
);

/* ---------------------------------------------------------------- wallets */

// A customer's wallet and points, and a goodwill credit with an audited reason (spec-24).
adminRouter.get('/users/:id/wallet', validate({ params: idParam }), asyncHandler(async (req, res) => {
  res.json(ok(await service.getCustomerWallet(req.validated.params.id), { requestId: req.id }));
}));

adminRouter.post(
  '/users/:id/wallet/credits',
  validate({ params: idParam, body: adminCreditSchema }),
  asyncHandler(async (req, res) => {
    res.status(201).json(ok(await service.creditCustomerWallet(req.user.id, req.validated.params.id, req.validated.body), { requestId: req.id }));
  }),
);

/* ------------------------------------------------------------ promotions */

// Restaurants' own promotions (spec-22): admins list them and switch any off.
adminRouter.get('/promotions', validate({ query: adminPromotionsQuery }), asyncHandler(async (req, res) => {
  const { data, meta } = await service.listPromotions(req.validated.query);
  res.json(ok(data, { requestId: req.id, ...meta }));
}));

adminRouter.post(
  '/promotions/:id/deactivate',
  validate({ params: idParam, body: reasonSchema }),
  asyncHandler(async (req, res) => {
    res.json(ok(await service.deactivatePromotion(req.user.id, req.validated.params.id, req.validated.body), { requestId: req.id }));
  }),
);

/* -------------------------------------------------------- discount codes */

const discountBody = z.object({
  description: z.string().trim().max(200).optional().nullable(),
  type: z.enum(DISCOUNT_TYPES),
  // A percentage is at most 100; a fixed amount is money.
  value: moneyAmount({ min: 0, exclusiveMin: true, max: 99999.99 }),
  maxDiscountAmount: moneyAmount({ min: 0, exclusiveMin: true, max: 99999.99 }).optional().nullable(),
  minSubtotal: moneyAmount({ min: 0, max: 99999.99 }).default('0.00'),
  restaurantId: uuid.optional().nullable(),
  startsAt: z.coerce.date().optional().nullable(),
  endsAt: z.coerce.date().optional().nullable(),
  usageLimit: z.number().int().min(1).max(1000000).optional().nullable(),
  perCustomerLimit: z.number().int().min(1).max(1000).optional().nullable(),
}).superRefine((v, ctx) => {
  const bad = (path, message) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
  if (v.type === 'PERCENT' && Number(v.value) > 100) bad('value', 'must be at most 100 for a percentage');
  if (v.type === 'FIXED' && v.maxDiscountAmount != null) bad('maxDiscountAmount', 'is only for a percentage discount');
  if (v.startsAt && v.endsAt && v.startsAt >= v.endsAt) bad('endsAt', 'must be after the start');
});

const createDiscountSchema = discountBody.and(z.object({
  // Stored upper-case; the database compares case-insensitively regardless.
  code: z.string().trim().regex(/^[A-Za-z0-9_-]{3,30}$/, 'must be 3-30 letters, digits, dashes or underscores')
    .transform((v) => v.toUpperCase()),
}));

const discountsQuery = paginationQuery.extend({
  status: z.enum(['ACTIVE', 'INACTIVE', 'EXPIRED', 'SCHEDULED']).optional(),
  q: z.string().trim().min(1).max(60).optional(),
});

adminRouter.get('/discount-codes', validate({ query: discountsQuery }), asyncHandler(async (req, res) => {
  const { data, meta } = await service.listDiscountCodes(req.validated.query);
  res.json(ok(data, { requestId: req.id, ...meta }));
}));

adminRouter.post('/discount-codes', validate({ body: createDiscountSchema }), asyncHandler(async (req, res) => {
  res.status(201).json(ok(await service.createDiscountCode(req.user.id, req.validated.body), { requestId: req.id }));
}));

adminRouter.get('/discount-codes/:id', validate({ params: idParam }), asyncHandler(async (req, res) => {
  res.json(ok(await service.getDiscountCode(req.validated.params.id), { requestId: req.id }));
}));

adminRouter.put(
  '/discount-codes/:id',
  validate({ params: idParam, body: discountBody }),
  asyncHandler(async (req, res) => {
    res.json(ok(await service.updateDiscountCode(req.user.id, req.validated.params.id, req.validated.body), { requestId: req.id }));
  }),
);

adminRouter.post(
  '/discount-codes/:id/deactivate',
  validate({ params: idParam, body: reasonSchema }),
  asyncHandler(async (req, res) => {
    res.json(ok(await service.deactivateDiscountCode(req.user.id, req.validated.params.id, req.validated.body), { requestId: req.id }));
  }),
);

adminRouter.post(
  '/discount-codes/:id/reactivate',
  validate({ params: idParam, body: optionalReasonSchema }),
  asyncHandler(async (req, res) => {
    res.json(ok(await service.reactivateDiscountCode(req.user.id, req.validated.params.id, req.validated.body), { requestId: req.id }));
  }),
);

adminRouter.delete(
  '/discount-codes/:id',
  validate({ params: idParam, body: reasonSchema }),
  asyncHandler(async (req, res) => {
    res.json(ok(await service.deleteDiscountCode(req.user.id, req.validated.params.id, req.validated.body), { requestId: req.id }));
  }),
);

/* --------------------------------------------------------------- reviews */

const reviewsQuery = paginationQuery.extend({
  status: z.enum(REVIEW_STATUSES).optional(),
  restaurantId: uuid.optional(),
  q: z.string().trim().min(1).max(60).optional(),
});

adminRouter.get('/reviews', validate({ query: reviewsQuery }), asyncHandler(async (req, res) => {
  const { data, meta } = await service.listReviews(req.validated.query);
  res.json(ok(data, { requestId: req.id, ...meta }));
}));

adminRouter.post(
  '/reviews/:id/hide',
  validate({ params: idParam, body: reasonSchema }),
  asyncHandler(async (req, res) => {
    res.json(ok(await service.hideReview(req.user.id, req.validated.params.id, req.validated.body), { requestId: req.id }));
  }),
);

adminRouter.post(
  '/reviews/:id/restore',
  validate({ params: idParam, body: optionalReasonSchema }),
  asyncHandler(async (req, res) => {
    res.json(ok(await service.restoreReview(req.user.id, req.validated.params.id, req.validated.body), { requestId: req.id }));
  }),
);

/* ------------------------------------------------------------ audit logs */

const auditQuery = paginationQuery.extend({
  entityType: z.string().trim().max(40).optional(),
  entityId: uuid.optional(),
  adminId: uuid.optional(),
});

adminRouter.get('/audit-logs', validate({ query: auditQuery }), asyncHandler(async (req, res) => {
  const { data, meta } = await service.listAuditLogs(req.validated.query);
  res.json(ok(data, { requestId: req.id, ...meta }));
}));
