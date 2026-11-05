/** Public interface of the wallet module (NFR-1). */
export {
  creditFromAdmin,
  creditComplaintRefund,
  payForOrder,
  returnForOrder,
  earnForOrder,
  getSummary as getWalletSummary,
  getBalance as getWalletBalance,
  adminView as adminWalletView,
  totalOutstanding as walletOutstanding,
} from './wallet.service.js';
export { adminCreditSchema } from './wallet.schemas.js';
export { walletRouter } from './wallet.routes.js';
