import { describe, it, expect, beforeEach, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { setActivePinia, createPinia } from 'pinia';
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

async function mountPage(order) {
  vi.spyOn(orderApi, 'get').mockResolvedValue({ data: order });
  const wrapper = mount(OrderDetailView, {
    global: { stubs: { PaymentForm: { template: '<div data-testid="payment-form" />' } } },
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
