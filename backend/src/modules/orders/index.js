/** Public interface of the orders module (NFR-1). */
export {
  transition,
  driverTransition,
  assignDriver,
  setDispatchState,
  getOrderById,
  countActiveOrdersForCustomer,
  countActiveOrdersForRestaurant,
  getOrderForActor,
  listEvents,
  adminList,
  adminGetOrder,
  adminForceCancel,
  adminPlaceOrder,
  notifyNewOrder,
  notifyStatusChange,
  settleCancelled,
  listUnassigned,
  listStuck,
  systemCancelStale,
  publishOrderEvent,
  refreshDeliveryEta,
  getCustomerTracking,
  adminGetTracking,
  bestPromotionFor,
  releaseScheduled,
} from './orders.service.js';

export { listItems as listOrderItems } from './orders.repository.js';
export { computeTotals, meetsMinimum, shortfall } from './orderPricing.js';
export { availableSlots, SLOT_STEP_MINUTES, MIN_LEAD_MINUTES, MAX_DAYS_AHEAD } from './scheduling.js';
export { ordersRouter } from './orders.routes.js';
export * as ordersController from './orders.controller.js';
export { restaurantReasonSchema, restaurantOrdersQuery } from './orders.schemas.js';
