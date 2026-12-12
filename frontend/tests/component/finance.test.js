import { describe, it, expect, beforeEach, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { setActivePinia, createPinia } from 'pinia';
import { adminApi, restaurantApi } from '@/services/api.js';
import FinanceReportView from '@/views/admin/FinanceReportView.vue';
import StatementView from '@/views/restaurant/StatementView.vue';
import { monthToDate } from '@/utils/download.js';
import { setLocale } from '@/i18n/index.js';

beforeEach(() => {
  setActivePinia(createPinia());
  vi.restoreAllMocks();
  setLocale('en');
});

const totals = {
  orders: 3, gmv: '398.67', grossFood: '308.00', restaurantPromotions: '7.60', platformDiscounts: '11.60',
  commissionBase: '300.40', commission: '45.06', netPayable: '255.34', deliveryFee: '36.00', tax: '42.27',
  walletUsed: '0.00', driverEarning: '36.00', cancelledOrders: 1, cardRefunds: '0.00', walletRefunds: '0.00',
  walletGoodwill: '0.00', walletOutstanding: '30.00', walletUsed: '42.50',
};
const report = {
  period: { from: '2026-11-01', to: '2026-11-05', groupBy: 'day' },
  settings: { commissionRate: 0.15, driverPayMode: 'DELIVERY_FEE', driverPerDeliveryRate: '15.00', currency: 'EGP' },
  totals,
  series: [{ period: '2026-11-05', orders: 3, gmv: '398.67', commission: '45.06' }],
  restaurants: [{ restaurantId: 'r1', name: 'Olive Grill', orders: 2, grossFood: '192.00', restaurantPromotions: '7.60', commission: '27.66', netPayable: '156.74' }],
  drivers: [{ driverUserId: 'd1', name: 'Hassan', deliveries: 3, earnings: '36.00' }],
};

describe('monthToDate', () => {
  it('runs from the first of the month to today', () => {
    expect(monthToDate(new Date(2026, 10, 5, 15))).toEqual({ from: '2026-11-01', to: '2026-11-05' });
  });
});

/** spec-26 FR-26.1 - FR-26.7 */
describe('the admin finance report', () => {
  it('shows the server\'s totals, restaurants and drivers', async () => {
    vi.spyOn(adminApi, 'financeReport').mockResolvedValue({ data: report });
    const wrapper = mount(FinanceReportView);
    await flushPromises();
    expect(adminApi.financeReport).toHaveBeenCalledWith(expect.objectContaining({ groupBy: 'day' }));
    expect(wrapper.find('[data-testid="finance-totals"]').text()).toContain('255.34');
    expect(wrapper.text()).toContain('Commission 15% of food sales');
    expect(wrapper.findAll('[data-testid="finance-restaurant"]')).toHaveLength(1);
    expect(wrapper.text()).toContain('Hassan');
    // Owner's decision (December 2026): what customers paid from their wallets.
    expect(wrapper.find('[data-testid="finance-totals"]').text()).toContain('Paid from wallets');
    expect(wrapper.find('[data-testid="finance-totals"]').text()).toContain('42.50');
  });

  it('asks for Arabic column names when the admin reads Arabic', async () => {
    setLocale('ar');
    vi.spyOn(adminApi, 'financeReport').mockResolvedValue({ data: report });
    const exportSpy = vi.spyOn(adminApi, 'financeExport').mockResolvedValue(new Blob(['a,b\r\n']));
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const wrapper = mount(FinanceReportView);
    await flushPromises();
    await wrapper.findAll('button').find((b) => b.text() === 'تصدير CSV').trigger('click');
    await flushPromises();
    expect(exportSpy).toHaveBeenCalledWith(expect.objectContaining({ lang: 'ar' }));
  });

  it('downloads a CSV for a section', async () => {
    vi.spyOn(adminApi, 'financeReport').mockResolvedValue({ data: report });
    const exportSpy = vi.spyOn(adminApi, 'financeExport').mockResolvedValue(new Blob(['a,b\r\n']));
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    // jsdom cannot follow a download link; the click itself is all that matters here.
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const wrapper = mount(FinanceReportView);
    await flushPromises();
    await wrapper.findAll('button').find((b) => b.text() === 'Export CSV').trigger('click');
    await flushPromises();
    expect(exportSpy).toHaveBeenCalledWith(expect.objectContaining({ section: 'restaurants', lang: 'en' }));
    expect(URL.createObjectURL).toHaveBeenCalled();
  });
});

describe('the restaurant statement', () => {
  it('lists its orders with what it is owed, in Arabic too', async () => {
    setLocale('ar');
    vi.spyOn(restaurantApi, 'statement').mockResolvedValue({
      data: {
        settings: { commissionRate: 0.15 },
        totals: { orders: 1, grossFood: '116.00', restaurantPromotions: '0.00', commission: '17.40', netPayable: '98.60' },
        series: [],
        orders: [{ orderId: 'o1', orderNumber: 'FF-1', deliveredAt: '2026-11-05T10:00:00Z', grossFood: '116.00', restaurantPromotions: '0.00', commission: '17.40', netPayable: '98.60' }],
      },
    });
    const wrapper = mount(StatementView);
    await flushPromises();
    expect(wrapper.text()).toContain('كشف الحساب');
    expect(wrapper.findAll('[data-testid="statement-order"]')).toHaveLength(1);
    expect(wrapper.find('[data-testid="statement-totals"]').text()).toContain('98.60');
  });
});
