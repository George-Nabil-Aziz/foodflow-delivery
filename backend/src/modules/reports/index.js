/** Public interface of the reports module (NFR-1). Mounted by the admin and restaurant routers. */
export { platformReport, restaurantStatement } from './reports.service.js';
export { financeQuery, financeExportQuery, statementExportQuery } from './reports.schemas.js';
export * as reportsController from './reports.controller.js';
