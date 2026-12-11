import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { setActivePinia, createPinia } from 'pinia';
import { adminApi } from '@/services/api.js';
import OrderDetailsDialog from '@/components/admin/OrderDetailsDialog.vue';
import { setLocale } from '@/i18n/index.js';

beforeEach(() => {
  setActivePinia(createPinia());
  vi.restoreAllMocks();
  setLocale('en');
});
afterEach(() => { vi.useRealTimers(); });

const order = (eta) => ({
  id: 'o1', orderNumber: 'FF-1', status: 'PREPARING', items: [], timeline: [],
  customer: { firstName: 'Sara', lastName: 'Idris' }, restaurant: { name: 'Olive Grill' },
  subtotal: '100.00', discountAmount: '0.00', deliveryFee: '10.00', taxAmount: '5.00', totalAmount: '115.00',
  placedAt: '2026-11-05T18:40:00Z', payment: null, eta,
});

async function open(eta) {
  vi.spyOn(adminApi, 'order').mockResolvedValue({ data: order(eta) });
  vi.spyOn(adminApi, 'orderTracking').mockResolvedValue({ data: { driver: null } });
  const wrapper = mount(OrderDetailsDialog, { props: { open: false, orderId: 'o1' } });
  await wrapper.setProps({ open: true });
  await flushPromises();
  return wrapper;
}

/** spec-19 FR-19.9: "Running late" on the admin view too. */
describe('the admin order dialog estimate', () => {
  const eta = { earliest: '2026-11-05T19:05:00.000Z', latest: '2026-11-05T19:20:00.000Z', rough: false };

  it('shows the window while it is ahead', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-05T19:00:00Z'));
    const wrapper = await open(eta);
    expect(wrapper.text()).toContain('Estimated delivery');
    expect(wrapper.text()).not.toContain('Running late');
  });

  it('says it is running late once the window has passed', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-05T19:30:00Z'));
    const wrapper = await open(eta);
    expect(wrapper.text()).toContain('Running late, expected soon');
  });
});
