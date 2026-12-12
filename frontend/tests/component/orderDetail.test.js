import { describe, it, expect, beforeEach, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { setActivePinia, createPinia } from 'pinia';
import StatusBadge from '@/components/shared/StatusBadge.vue';
import { orderApi } from '@/services/api.js';
import OrderDetailView from '@/views/customer/OrderDetailView.vue';
import { setLocale } from '@/i18n/index.js';

// The live-update composable is replaced by a bare stand-in whose `data` the
// tests write to, as a poll tick or a pushed event would.
const live = vi.hoisted(() => ({ current: null }));
vi.mock('@/composables/useLiveUpdates.js', async () => {
  const { ref } = await import('vue');
  return {
    useLiveUpdates: () => {
      live.current = { data: ref(null), start: vi.fn(), stop: vi.fn() };
      return live.current;
    },
  };
});
vi.mock('vue-router', () => ({
  useRoute: () => ({ params: { id: 'o1' }, query: {} }),
  useRouter: () => ({ push: vi.fn() }),
  RouterLink: { props: ['to'], template: '<a><slot /></a>' },
}));

beforeEach(() => {
  setActivePinia(createPinia());
  vi.restoreAllMocks();
  setLocale('en');
});

const baseOrder = (overrides = {}) => ({
  id: 'o1', orderNumber: 'FF-1', status: 'PENDING', placedAt: '2026-11-10T10:00:00Z',
  restaurant: { name: 'Olive Grill' }, items: [], timeline: [], eta: null,
  subtotal: '100.00', discountAmount: '0.00', deliveryFee: '10.00', taxAmount: '5.00',
  totalAmount: '115.00', walletAmount: '0.00', amountDue: '115.00',
  deliveryAddress: { line1: '1 Nile St', city: 'Cairo' },
  payment: null, ...overrides,
});

const eta = { earliest: '2026-11-10T11:00:00Z', latest: '2099-11-10T11:30:00Z', rough: false };

async function mountPage(order) {
  vi.spyOn(orderApi, 'get').mockResolvedValue({ data: order });
  const wrapper = mount(OrderDetailView, {
    global: {
      stubs: { PaymentForm: { template: '<div data-testid="payment-form" />' }, DriverTrackingCard: true },
    },
  });
  await flushPromises();
  return wrapper;
}

/** spec-23, spec-11 */
describe('paying for a scheduled card order', () => {
  it('shows the payment form while the order is SCHEDULED and the payment is INITIATED', async () => {
    const wrapper = await mountPage(baseOrder({
      status: 'SCHEDULED', scheduledFor: '2026-11-11T09:00:00Z',
      payment: { status: 'INITIATED', amount: '115.00', currency: 'EGP' },
    }));
    expect(wrapper.find('[data-testid="payment-form"]').exists()).toBe(true);
  });
});

/** spec-19 FR-19.6 */
describe('cancelling from the order page', () => {
  it('shows Cancelled at once, even after a poll tick delivered a PENDING payload', async () => {
    const wrapper = await mountPage(baseOrder({ eta }));
    live.current.data.value = { status: 'PENDING', timeline: [], eta };
    await flushPromises();
    expect(wrapper.find('[data-testid="delivery-eta"]').exists()).toBe(true);

    vi.spyOn(orderApi, 'cancel').mockResolvedValue({ data: baseOrder({ status: 'CANCELLED', eta: null }) });
    await wrapper.findAll('button').find((b) => b.text() === 'Cancel order').trigger('click');
    await flushPromises();

    expect(live.current.stop).toHaveBeenCalled();
    expect(wrapper.findComponent(StatusBadge).text()).toBe('Cancelled');
    expect(wrapper.find('[data-testid="delivery-eta"]').exists()).toBe(false);
    expect(wrapper.text()).not.toContain('Cancel order');
  });
});

/** spec-25 FR-25.1 */
describe('an order that finishes while the page is open', () => {
  it('reloads quietly so the review form and "Report a problem" appear', async () => {
    const wrapper = await mountPage(baseOrder({ status: 'OUT_FOR_DELIVERY' }));
    expect(wrapper.find('[data-testid="report-problem"]').exists()).toBe(false);

    orderApi.get.mockResolvedValue({
      data: baseOrder({ status: 'DELIVERED', deliveredAt: new Date().toISOString(), canReview: true }),
    });
    live.current.data.value = { status: 'DELIVERED', timeline: [] };
    await wrapper.vm.$nextTick();
    // The page stays up while it refetches.
    expect(wrapper.text()).toContain('Order FF-1');
    await flushPromises();

    expect(orderApi.get).toHaveBeenCalledTimes(2);
    expect(wrapper.find('[data-testid="report-problem"]').exists()).toBe(true);
    expect(wrapper.text()).toContain('Rate your order');
  });

  it('does not reload when the loaded order is already terminal', async () => {
    const wrapper = await mountPage(baseOrder({ status: 'DELIVERED', deliveredAt: new Date().toISOString() }));
    live.current.data.value = { status: 'DELIVERED', timeline: [] };
    await flushPromises();
    expect(orderApi.get).toHaveBeenCalledTimes(1);
    expect(wrapper.exists()).toBe(true);
  });
});

/** spec-23: the slot may be tomorrow, so no time-only window while SCHEDULED. */
describe('a scheduled order', () => {
  it('shows the scheduled banner and no arrival window', async () => {
    const wrapper = await mountPage(baseOrder({
      status: 'SCHEDULED', scheduledFor: '2099-11-11T12:00:00Z', eta,
    }));
    expect(wrapper.find('[data-testid="scheduled-banner"]').exists()).toBe(true);
    expect(wrapper.text()).not.toContain('Arrives around');
  });
});

/** spec-24: "Left to pay" is what is still owed, not what the card already paid. */
describe('an order paid partly from the wallet', () => {
  const walletOrder = (overrides) => baseOrder({ walletAmount: '40.00', amountDue: '75.00', ...overrides });

  it('shows what is left to pay on a cash order', async () => {
    const wrapper = await mountPage(walletOrder({ paymentMethod: 'CASH_ON_DELIVERY' }));
    expect(wrapper.text()).toContain('Left to pay');
  });

  it('hides it once the card has paid the rest', async () => {
    const wrapper = await mountPage(walletOrder({ paymentMethod: 'CARD', payment: { status: 'PAID', amount: '75.00' } }));
    expect(wrapper.text()).toContain('Paid from your wallet');
    expect(wrapper.text()).not.toContain('Left to pay');
  });
});

/** spec-25: one complaint per order. */
describe('an order with a complaint already sent', () => {
  it('links to it instead of offering another', async () => {
    const wrapper = await mountPage(baseOrder({
      status: 'DELIVERED', deliveredAt: new Date().toISOString(), hasComplaint: true,
    }));
    expect(wrapper.find('[data-testid="report-problem"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="problem-reported"]').text()).toBe('Problem reported');
  });
});
