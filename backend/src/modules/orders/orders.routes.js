import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { wrapAll } from '../../shared/http/asyncHandler.js';
import { checkoutLimiter } from '../../middleware/rateLimiters.js';
import { idParam } from '../../shared/validation/common.js';
import * as rawCtrl from './orders.controller.js';
const ctrl = wrapAll(rawCtrl);
import { checkoutSchema, confirmPaymentSchema, customerCancelSchema, ordersQuery, reorderQuery } from './orders.schemas.js';

export const ordersRouter = Router();

ordersRouter.use(authenticate, authorize('CUSTOMER'));

ordersRouter.post('/', checkoutLimiter, validate({ body: checkoutSchema }), ctrl.checkout);
ordersRouter.get('/', validate({ query: ordersQuery }), ctrl.listMine);
ordersRouter.get('/:id', validate({ params: idParam }), ctrl.getMine);
ordersRouter.get('/:id/status', validate({ params: idParam }), ctrl.getStatus);
// Map data; the driver's position only while out for delivery (spec-20).
ordersRouter.get('/:id/tracking', validate({ params: idParam }), ctrl.getTracking);
ordersRouter.post('/:id/payment/confirm', validate({ params: idParam, body: confirmPaymentSchema }), ctrl.confirmPayment);
// Development only (fake provider); the service answers 404 for a real gateway.
ordersRouter.post('/:id/payment/simulate', validate({ params: idParam }), ctrl.simulatePayment);
// Order again (spec-21): rebuilds the cart from a past order at live prices.
ordersRouter.post('/:id/reorder', validate({ params: idParam, query: reorderQuery }), ctrl.reorder);
ordersRouter.post('/:id/cancel', validate({ params: idParam, body: customerCancelSchema }), ctrl.cancelMine);
