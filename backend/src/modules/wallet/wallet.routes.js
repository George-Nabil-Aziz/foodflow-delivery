import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { wrapAll } from '../../shared/http/asyncHandler.js';
import * as rawCtrl from './wallet.controller.js';
const ctrl = wrapAll(rawCtrl);
import { redeemSchema, walletEntriesQuery } from './wallet.schemas.js';

/** The customer's own wallet and points (spec-24). */
export const walletRouter = Router();

walletRouter.use(authenticate, authorize('CUSTOMER'));

walletRouter.get('/', ctrl.getSummary);
walletRouter.get('/entries', validate({ query: walletEntriesQuery }), ctrl.listEntries);
walletRouter.get('/points', validate({ query: walletEntriesQuery }), ctrl.listPointsEntries);
walletRouter.post('/redeem', validate({ body: redeemSchema }), ctrl.redeem);
