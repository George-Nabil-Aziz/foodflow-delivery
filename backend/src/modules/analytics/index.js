/** Public interface of the analytics module (NFR-1). Mounted by the restaurant router. */
export { restaurantAnalytics, measuredPreparation } from './analytics.service.js';
export { analyticsQuery } from './analytics.schemas.js';
export * as analyticsController from './analytics.controller.js';
