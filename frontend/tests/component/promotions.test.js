import { describe, it, expect, beforeEach, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { setActivePinia, createPinia } from 'pinia';
import { adminApi, restaurantApi } from '@/services/api.js';
import { promotionText } from '@/utils/promotions.js';
import { discountLineLabel } from '@/utils/discount.js';
import PromotionsView from '@/views/restaurant/PromotionsView.vue';
import AdminPromotionsView from '@/views/admin/PromotionsView.vue';
import { setLocale } from '@/i18n/index.js';
import { useCartStore } from '@/stores/cart.store.js';

vi.mock('vue-router', () => ({
  useRouter: () => ({ push: vi.fn() }),
  useRoute: () => ({ params: {}, query: {} }),
  RouterLink: { props: ['to'], template: '<a><slot /></a>' },
}));

beforeEach(() => {
  setActivePinia(createPinia());
  vi.restoreAllMocks();
  setLocale('en');
});

const promo = (overrides = {}) => ({
  id: 'p1', name: 'Weekend 10%', kind: 'PERCENT', value: '10.00', buyQuantity: null, freeQuantity: null,
  startsAt: null, endsAt: null, isActive: true, disabledByAdmin: false, state: 'ACTIVE',
  restaurant: { id: 'r1', name: 'Olive Grill' },
  stats: { usageCount: 3, totalDiscount: '40.20' }, ...overrides,
});
const page = (data) => ({ data, meta: { pagination: { page: 1, totalPages: 1, total: data.length } } });

describe('promotion wording (spec-22)', () => {
  it('says what each kind gives', () => {
    expect(promotionText(promo())).toBe('10% off');
    expect(promotionText(promo({ kind: 'FIXED', value: '25.00' }))).toContain('25.00');
    expect(promotionText(promo({ kind: 'BUY_X_GET_Y', buyQuantity: 2, freeQuantity: 1 }))).toBe('Buy 2 get 1 free');
  });

  it('labels the discount line by promotion, code or neither', () => {
    expect(discountLineLabel({ promotion: { name: 'Weekend 10%' } })).toBe('Promotion: Weekend 10%');
    expect(discountLineLabel({ discountCode: 'SAVE10' })).toBe('Discount (SAVE10)');
    expect(discountLineLabel({ discount: { code: 'SAVE10', outranked: false } })).toBe('Discount (SAVE10)');
    // A code the promotion beats is not what the line is for.
    expect(discountLineLabel({ discount: { code: 'SAVE10', outranked: true } })).toBe('Discount');
  });

  it('is translated into Arabic', () => {
    setLocale('ar');
    expect(discountLineLabel({ promotion: { name: 'X' } })).toBe('العرض: X');
    expect(promotionText(promo())).toBe('خصم 10%');
  });
});

describe('the owner\'s promotions page', () => {
  it('lists promotions with their use, and switches one off', async () => {
    vi.spyOn(restaurantApi, 'promotions').mockResolvedValue(page([promo()]));
    const toggle = vi.spyOn(restaurantApi, 'setPromotionActive').mockResolvedValue({ data: {} });
    const wrapper = mount(PromotionsView);
    await flushPromises();
    expect(wrapper.text()).toContain('Weekend 10%');
    expect(wrapper.text()).toContain('Used on 3 order(s)');
    const button = wrapper.findAll('button').find((b) => b.text() === 'Switch off');
    await button.trigger('click');
    await flushPromises();
    expect(toggle).toHaveBeenCalledWith('p1', false);
  });

  it('offers no switch for a promotion FoodFlow turned off', async () => {
    vi.spyOn(restaurantApi, 'promotions').mockResolvedValue(page([promo({ disabledByAdmin: true, isActive: false, state: 'DISABLED', disabledReason: 'Below cost' })]));
    const wrapper = mount(PromotionsView);
    await flushPromises();
    expect(wrapper.text()).toContain('FoodFlow switched this promotion off.');
    expect(wrapper.text()).toContain('Reason: Below cost');
    expect(wrapper.findAll('button').some((b) => b.text() === 'Switch on')).toBe(false);
  });
});

describe('the admin promotions page', () => {
  it('switches a promotion off with a reason', async () => {
    vi.spyOn(adminApi, 'promotions').mockResolvedValue(page([promo()]));
    const off = vi.spyOn(adminApi, 'deactivatePromotion').mockResolvedValue({ data: {} });
    const wrapper = mount(AdminPromotionsView, { attachTo: document.body });
    await flushPromises();
    expect(wrapper.text()).toContain('Olive Grill');

    await wrapper.findAll('button').find((b) => b.text() === 'Switch off').trigger('click');
    await flushPromises();
    const reason = document.querySelector('textarea');
    reason.value = 'Below cost price';
    reason.dispatchEvent(new Event('input'));
    await flushPromises();
    const confirm = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Switch off promotion'));
    confirm.click();
    await flushPromises();
    expect(off).toHaveBeenCalledWith('p1', 'Below cost price');
    wrapper.unmount();
  });
});

/** The cart and checkout label the line from the cart store, not the raw payload. */
describe('the cart store and the discount line', () => {
  it('carries the promotion so the line reads "Promotion: name"', () => {
    const cart = useCartStore();
    cart.cart = { promotion: { name: 'Lunch deal', amount: '10.00' }, discount: null, items: [] };
    expect(cart.promotion).toEqual({ name: 'Lunch deal', amount: '10.00' });
    expect(discountLineLabel(cart)).toBe('Promotion: Lunch deal');
  });
});
