/** Public interface of the promotions module (NFR-1). Mounted by the restaurant and admin routers. */
export {
  bestForLines,
  recordOnOrder,
  getOrderPromotion,
  listLive,
  adminList,
  adminDeactivate,
} from './promotions.service.js';
export { chooseDiscount, promotionAmount, bestPromotion, isLive } from './promotionPricing.js';
export {
  promotionSchema, promotionActiveSchema, ownerPromotionsQuery, adminPromotionsQuery,
} from './promotions.schemas.js';
export * as promotionsController from './promotions.controller.js';
