import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { setActivePinia, createPinia } from 'pinia';
import { restaurantApi } from '@/services/api.js';
import { useUiStore } from '@/stores/ui.store.js';
import PromotionFormView from '@/views/restaurant/PromotionFormView.vue';
import { setLocale } from '@/i18n/index.js';

vi.mock('vue-router', () => ({
  useRouter: () => ({ push: vi.fn() }),
  useRoute: () => ({ params: {}, query: {} }),
  RouterLink: { props: ['to'], template: '<a><slot /></a>' },
}));

// The bug only shows away from UTC, so run in the platform's zone.
const originalTz = process.env.TZ;
process.env.TZ = 'Africa/Cairo';
afterAll(() => { process.env.TZ = originalTz; });

beforeEach(() => {
  setActivePinia(createPinia());
  vi.restoreAllMocks();
  setLocale('en');
});

const stored = (overrides = {}) => ({
  id: 'p1', name: 'Lunch deal', description: null, kind: 'PERCENT', value: '10.00',
  maxDiscountAmount: null, minSubtotal: null, foodItemIds: [], categoryIds: [], buyItemId: null,
  buyQuantity: null, freeQuantity: null, startsAt: '2026-12-20T08:00:00.000Z', endsAt: '2026-12-21T20:30:00.000Z',
  isActive: true, disabledByAdmin: false, ...overrides,
});

async function mountEdit(promotion) {
  vi.spyOn(restaurantApi, 'items').mockResolvedValue({ data: [] });
  vi.spyOn(restaurantApi, 'categories').mockResolvedValue({ data: [] });
  vi.spyOn(restaurantApi, 'promotion').mockResolvedValue({ data: promotion });
  const wrapper = mount(PromotionFormView, { props: { id: promotion.id } });
  await flushPromises();
  return wrapper;
}

describe('editing a promotion (spec-22)', () => {
  it('shows the stored window in local time and saves it back unchanged', async () => {
    const wrapper = await mountEdit(stored());
    expect(wrapper.find('#promo-start').element.value).toBe('2026-12-20T10:00');
    const update = vi.spyOn(restaurantApi, 'updatePromotion').mockResolvedValue({ data: stored() });

    await wrapper.find('form').trigger('submit');
    await flushPromises();

    expect(update.mock.calls[0][1]).toMatchObject({
      startsAt: '2026-12-20T08:00:00.000Z', endsAt: '2026-12-21T20:30:00.000Z',
    });
  });
});

describe('switching a promotion off from the edit form', () => {
  it('uses the switch endpoint when "Active" changes', async () => {
    const wrapper = await mountEdit(stored());
    vi.spyOn(restaurantApi, 'updatePromotion').mockResolvedValue({ data: stored() });
    const setActive = vi.spyOn(restaurantApi, 'setPromotionActive').mockResolvedValue({ data: stored({ isActive: false }) });

    await wrapper.find('input[type="checkbox"]').setValue(false);
    await wrapper.find('form').trigger('submit');
    await flushPromises();

    expect(setActive).toHaveBeenCalledWith('p1', false);
  });

  it('leaves it alone when "Active" did not change', async () => {
    const wrapper = await mountEdit(stored());
    vi.spyOn(restaurantApi, 'updatePromotion').mockResolvedValue({ data: stored() });
    const setActive = vi.spyOn(restaurantApi, 'setPromotionActive');
    await wrapper.find('form').trigger('submit');
    await flushPromises();
    expect(setActive).not.toHaveBeenCalled();
  });

  it('offers no switch on a promotion FoodFlow turned off', async () => {
    const wrapper = await mountEdit(stored({ isActive: false, disabledByAdmin: true, disabledReason: 'Below cost' }));
    expect(wrapper.text()).toContain('FoodFlow switched this promotion off.');
    expect(wrapper.text()).toContain('Reason: Below cost');
    expect(wrapper.find('input[type="checkbox"]').exists()).toBe(false);
  });
});

describe('the server refusing a field (422)', () => {
  it('shows the reason under that field', async () => {
    const wrapper = await mountEdit(stored());
    vi.spyOn(restaurantApi, 'updatePromotion').mockRejectedValue(
      Object.assign(new Error('Validation failed'), {
        status: 422, details: [{ field: 'minSubtotal', issue: 'must be an amount with at most 2 decimals' }],
      }),
    );
    await wrapper.find('form').trigger('submit');
    await flushPromises();
    expect(wrapper.text()).toContain('must be an amount with at most 2 decimals');
  });

  it('toasts a reason the form has no place for', async () => {
    const wrapper = await mountEdit(stored());
    const toast = vi.spyOn(useUiStore(), 'toastError');
    vi.spyOn(restaurantApi, 'updatePromotion').mockRejectedValue(
      Object.assign(new Error('Validation failed'), { status: 422, details: [{ field: 'kind', issue: 'is not allowed' }] }),
    );
    await wrapper.find('form').trigger('submit');
    await flushPromises();
    expect(toast).toHaveBeenCalledWith('is not allowed');
  });
});
