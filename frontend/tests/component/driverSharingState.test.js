import { describe, it, expect, beforeEach, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { setActivePinia, createPinia } from 'pinia';
import { driverApi } from '@/services/api.js';
import ActiveDeliveryView from '@/views/driver/ActiveDeliveryView.vue';
import { setLocale } from '@/i18n/index.js';

vi.mock('vue-router', () => ({
  useRoute: () => ({ params: { orderId: 'o1' }, query: {} }),
  useRouter: () => ({ push: vi.fn() }),
  RouterLink: { props: ['to'], template: '<a><slot /></a>' },
}));

beforeEach(() => {
  setActivePinia(createPinia());
  vi.restoreAllMocks();
  setLocale('en');
  // The browser is still asking: no fix, no error yet.
  Object.defineProperty(globalThis.navigator, 'geolocation', {
    configurable: true,
    value: { watchPosition: () => 1, clearWatch: () => {} },
  });
});

/** spec-20 FR-20.10: the driver always sees where sharing stands. */
describe('the driver page before the first location fix', () => {
  it('says it is waiting for the location', async () => {
    vi.spyOn(driverApi, 'delivery').mockResolvedValue({
      data: {
        id: 'o1', orderNumber: 'FF-1', status: 'OUT_FOR_DELIVERY', totalAmount: '115.00', amountDue: '115.00',
        paymentMethod: 'CASH_ON_DELIVERY', items: [],
        pickup: { restaurantName: 'Olive Grill', addressLine1: '1 Nile St' },
        dropoff: { customerName: 'Sara', addressLine1: '2 Nile St', city: 'Cairo' },
      },
    });
    const wrapper = mount(ActiveDeliveryView);
    await flushPromises();
    expect(wrapper.text()).toContain('Waiting for your location');

    setLocale('ar');
    await flushPromises();
    expect(wrapper.text()).toContain('في انتظار موقعك');
    wrapper.unmount();
  });
});
