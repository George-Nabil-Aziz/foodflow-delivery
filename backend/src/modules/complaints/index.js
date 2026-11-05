/** Public interface of the complaints module (NFR-1). */
export {
  adminList,
  adminGet,
  startReview,
  resolve,
  reject,
} from './complaints.service.js';
export {
  complaintsQuery, adminComplaintsQuery, resolveComplaintSchema, rejectComplaintSchema,
} from './complaints.schemas.js';
export { complaintsRouter } from './complaints.routes.js';
export * as complaintsController from './complaints.controller.js';
