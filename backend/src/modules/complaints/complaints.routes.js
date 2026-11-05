import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { wrapAll } from '../../shared/http/asyncHandler.js';
import { idParam } from '../../shared/validation/common.js';
import * as rawCtrl from './complaints.controller.js';
const ctrl = wrapAll(rawCtrl);
import { complaintsQuery, openComplaintSchema } from './complaints.schemas.js';

/** A customer's complaints about their own orders (spec-25). */
export const complaintsRouter = Router();

complaintsRouter.use(authenticate, authorize('CUSTOMER'));

complaintsRouter.post('/', validate({ body: openComplaintSchema }), ctrl.open);
complaintsRouter.get('/', validate({ query: complaintsQuery }), ctrl.listMine);
complaintsRouter.get('/:id', validate({ params: idParam }), ctrl.getMine);
