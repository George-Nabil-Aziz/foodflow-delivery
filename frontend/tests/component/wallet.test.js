import { describe, it, expect, beforeEach, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { setActivePinia, createPinia } from 'pinia';
import { adminApi, walletApi } from '@/services/api.js';
import WalletView from '@/views/customer/WalletView.vue';
import CustomerWalletDialog from '@/components/admin/CustomerWalletDialog.vue';
import { setLocale } from '@/i18n/index.js';

beforeEach(() => {
  setActivePinia(createPinia());
  vi.restoreAllMocks();
  setLocale('en');
});

const summary = (overrides = {}) => ({
  balance: '25.00', points: 230, redeemablePoints: 200,
  rates: { egpPerPoint: 10, redeemPoints: 100, redeemValue: '10.00' }, ...overrides,
});
const list = (data) => ({ data, meta: {} });

function mockWallet(s = summary()) {
  vi.spyOn(walletApi, 'summary').mockResolvedValue({ data: s });
  vi.spyOn(walletApi, 'entries').mockResolvedValue(list([
    { id: 'e1', kind: 'ADMIN_CREDIT', amount: '25.00', reason: 'Late delivery', createdAt: '2026-11-05T10:00:00Z' },
  ]));
  vi.spyOn(walletApi, 'points').mockResolvedValue(list([
    { id: 'p1', kind: 'EARNED', points: 230, createdAt: '2026-11-04T10:00:00Z' },
  ]));
}

/** spec-24 FR-24.7 */
describe('the Wallet page', () => {
  it('shows the balance, points, rates and both histories', async () => {
    mockWallet();
    const wrapper = mount(WalletView);
    await flushPromises();
    expect(wrapper.find('[data-testid="wallet-balance"]').text()).toContain('25.00');
    expect(wrapper.find('[data-testid="wallet-points"]').text()).toBe('230');
    expect(wrapper.text()).toContain('Credit from FoodFlow');
    expect(wrapper.text()).toContain('Late delivery');
    expect(wrapper.text()).toContain('Earned on an order');
  });

  it('redeems the whole steps of points', async () => {
    mockWallet();
    const redeem = vi.spyOn(walletApi, 'redeem').mockResolvedValue({ data: summary({ points: 30, redeemablePoints: 0 }) });
    const wrapper = mount(WalletView);
    await flushPromises();
    const button = wrapper.findAll('button').find((b) => b.text().startsWith('Redeem 200 points'));
    await button.trigger('click');
    await flushPromises();
    expect(redeem).toHaveBeenCalledWith(200);
  });

  it('offers no redemption below one step, and is in Arabic', async () => {
    setLocale('ar');
    mockWallet(summary({ points: 40, redeemablePoints: 0 }));
    const wrapper = mount(WalletView);
    await flushPromises();
    expect(wrapper.text()).toContain('نقاط الولاء');
    expect(wrapper.findAll('button').some((b) => b.text().includes('استبدل'))).toBe(false);
  });
});

/** spec-24 FR-24.8 */
describe('the admin wallet dialog', () => {
  it('adds a credit only with an amount and a reason', async () => {
    vi.spyOn(adminApi, 'customerWallet').mockResolvedValue({ data: { ...summary(), entries: [], pointsEntries: [] } });
    const credit = vi.spyOn(adminApi, 'creditWallet').mockResolvedValue({ data: { ...summary({ balance: '75.00' }), entries: [], pointsEntries: [] } });
    const wrapper = mount(CustomerWalletDialog, { props: { open: false, user: { id: 'u1', fullName: 'Mona' } } });
    await wrapper.setProps({ open: true });
    await flushPromises();
    expect(wrapper.find('[data-testid="admin-wallet-balance"]').text()).toContain('25.00');

    const submit = wrapper.find('form button[type="submit"]');
    expect(submit.attributes('disabled')).toBeDefined();
    await wrapper.find('#credit-amount').setValue('50');
    await wrapper.find('#credit-reason').setValue('Cold food goodwill');
    await wrapper.find('form').trigger('submit');
    await flushPromises();
    expect(credit).toHaveBeenCalledWith('u1', { amount: '50', reason: 'Cold food goodwill' });
    expect(wrapper.find('[data-testid="admin-wallet-balance"]').text()).toContain('75.00');
  });
});

/** The admin reads the same history as the customer: labels, money, Arabic. */
describe('the admin wallet history', () => {
  it('names each entry and formats its amount instead of printing the raw values', async () => {
    setLocale('ar');
    vi.spyOn(adminApi, 'customerWallet').mockResolvedValue({
      data: {
        ...summary(), pointsEntries: [],
        entries: [
          { id: 'e1', kind: 'POINTS_REDEMPTION', amount: '10.00', reason: '100 points', createdAt: '2026-11-05T10:00:00Z' },
          { id: 'e2', kind: 'ORDER_PAYMENT', amount: '-20.00', reason: null, createdAt: '2026-11-04T10:00:00Z' },
        ],
      },
    });
    const wrapper = mount(CustomerWalletDialog, { props: { open: false, user: { id: 'u1', fullName: 'Mona' } } });
    await wrapper.setProps({ open: true });
    await flushPromises();

    const text = wrapper.text();
    expect(text).not.toContain('POINTS_REDEMPTION');
    expect(text).not.toContain('ORDER_PAYMENT');
    expect(text).not.toContain('100 points');
    expect(text).toContain('100 نقطة');
    expect(text).toContain('ج.م');
  });
});

describe('the customer wallet history in Arabic', () => {
  it('translates a points redemption\'s reason', async () => {
    setLocale('ar');
    mockWallet();
    walletApi.entries.mockResolvedValue(list([
      { id: 'e9', kind: 'POINTS_REDEMPTION', amount: '20.00', reason: '200 points', createdAt: '2026-11-05T10:00:00Z' },
      { id: 'e8', kind: 'COMPLAINT_REFUND', amount: '75.00', reason: 'Complaint about order FF-1', createdAt: '2026-11-05T09:00:00Z' },
    ]));
    const wrapper = mount(WalletView);
    await flushPromises();
    expect(wrapper.text()).toContain('200 نقطة');
    expect(wrapper.text()).not.toContain('200 points');
    expect(wrapper.text()).toContain('شكوى بخصوص الطلب \u2066FF-1\u2069');
    // The sign and the figure are one left-to-right run, so the sign stays in front in Arabic.
    expect(wrapper.text()).toContain('\u2066+20.00\u2069 ج.م');
  });
});
