import { describe, it, expect, beforeEach, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { setActivePinia, createPinia } from 'pinia';
import { orderApi } from '@/services/api.js';
import { useCartStore } from '@/stores/cart.store.js';
import OrderAgainButton from '@/components/customer/OrderAgainButton.vue';
import ReorderReport from '@/components/customer/ReorderReport.vue';
import { setLocale } from '@/i18n/index.js';

const push = vi.fn();
vi.mock('vue-router', () => ({
  useRouter: () => ({ push }),
  RouterLink: { props: ['to'], template: '<a><slot /></a>' },
}));

beforeEach(() => {
  setActivePinia(createPinia());
  vi.restoreAllMocks();
  push.mockClear();
  setLocale('en');
});

const result = (overrides = {}) => ({
  data: {
    cart: { id: 'c1', items: [{ id: 'l1' }], itemCount: 1, issues: [], canCheckout: true },
    notAdded: [],
    priceChanges: [],
    restaurant: { id: 'r1', name: 'Olive Grill', isOrderable: true, unavailableReason: null, deliversToAddress: true },
    ...overrides,
  },
});

/** spec-21 FR-21.1, FR-21.5 */
describe('Order again', () => {
  it('rebuilds the cart and goes to it', async () => {
    vi.spyOn(orderApi, 'reorder').mockResolvedValue(result());
    const wrapper = mount(OrderAgainButton, { props: { orderId: 'o1' } });
    await wrapper.find('[data-testid="order-again"]').trigger('click');
    await flushPromises();
    expect(orderApi.reorder).toHaveBeenCalledWith('o1', undefined);
    expect(useCartStore().cart.id).toBe('c1');
    expect(push).toHaveBeenCalledWith({ name: 'cart' });
  });

  it('asks before replacing a cart from another restaurant, then replaces', async () => {
    const mismatch = Object.assign(new Error('mismatch'), {
      code: 'CART_RESTAURANT_MISMATCH',
      details: [{ currentRestaurant: { name: 'Koshary Corner', itemCount: 2 }, requestedRestaurant: { name: 'Olive Grill' } }],
    });
    const spy = vi.spyOn(orderApi, 'reorder').mockRejectedValueOnce(mismatch).mockResolvedValueOnce(result());
    const wrapper = mount(OrderAgainButton, { props: { orderId: 'o1' }, attachTo: document.body });
    await wrapper.find('[data-testid="order-again"]').trigger('click');
    await flushPromises();
    expect(document.body.textContent).toContain('Koshary Corner');
    expect(push).not.toHaveBeenCalled();

    const replace = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Start new cart'));
    replace.click();
    await flushPromises();
    expect(spy).toHaveBeenLastCalledWith('o1', { replace: true });
    expect(push).toHaveBeenCalledWith({ name: 'cart' });
    wrapper.unmount();
  });
});

/** spec-21 FR-21.4 */
describe('ReorderReport', () => {
  it('lists what was not added, changed prices, and a closed restaurant', () => {
    const cart = useCartStore();
    cart.reorderReport = {
      notAdded: [{ name: 'Mixed Grill', quantity: 2, reason: 'OPTION_UNAVAILABLE', detail: 'Extras: Cheese' }],
      priceChanges: [{ name: 'Lentil Soup', before: '18.00', now: '20.00' }],
      restaurant: { name: 'Olive Grill', isOrderable: false, unavailableReason: 'CLOSED_NOW', deliversToAddress: true },
    };
    const wrapper = mount(ReorderReport);
    const text = wrapper.text();
    expect(text).toContain('Mixed Grill');
    expect(text).toContain('An option you chose is unavailable');
    expect(text).toContain('Lentil Soup');
    expect(text).toContain('Closed right now');
  });

  it('says nothing when everything was re-added, and can be dismissed', async () => {
    const cart = useCartStore();
    cart.reorderReport = { notAdded: [], priceChanges: [], restaurant: { isOrderable: true, deliversToAddress: true } };
    expect(mount(ReorderReport).find('[data-testid="reorder-report"]').exists()).toBe(false);

    cart.reorderReport = { notAdded: [{ name: 'X', quantity: 1, reason: 'ITEM_REMOVED' }], priceChanges: [], restaurant: null };
    const wrapper = mount(ReorderReport);
    await wrapper.find('button').trigger('click');
    expect(cart.reorderReport).toBeNull();
  });

  it('is translated into Arabic', () => {
    setLocale('ar');
    const cart = useCartStore();
    cart.reorderReport = { notAdded: [{ name: 'X', quantity: 1, reason: 'ITEM_REMOVED' }], priceChanges: [], restaurant: null };
    expect(mount(ReorderReport).text()).toContain('لم يعد في القائمة');
  });

  it('keeps the server\'s English detail out of the Arabic report', () => {
    const cart = useCartStore();
    cart.reorderReport = {
      notAdded: [{ name: 'Mixed Grill', quantity: 1, reason: 'OPTION_UNAVAILABLE', detail: '"Cheese" (Extras) is currently unavailable.' }],
      priceChanges: [], restaurant: null,
    };
    expect(mount(ReorderReport).text()).toContain('Cheese');
    setLocale('ar');
    const text = mount(ReorderReport).text();
    expect(text).not.toContain('currently unavailable');
    expect(text).toContain('Mixed Grill');
  });
});
