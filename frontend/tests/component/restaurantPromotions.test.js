import { describe, it, expect, beforeEach, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { setActivePinia, createPinia } from 'pinia';
import { discoveryApi } from '@/services/api.js';
import RestaurantDetailView from '@/views/customer/RestaurantDetailView.vue';
import { setLocale } from '@/i18n/index.js';

vi.mock('vue-router', () => ({
  useRoute: () => ({ params: { id: 'r1' }, query: {} }),
  useRouter: () => ({ push: vi.fn() }),
  RouterLink: { props: ['to'], template: '<a><slot /></a>' },
}));

beforeEach(() => {
  setActivePinia(createPinia());
  vi.restoreAllMocks();
  setLocale('en');
});

/** spec-22: the restaurant page says what each live promotion gives. */
describe('live promotions on the restaurant page', () => {
  it('shows the offer even when the promotion has no description', async () => {
    vi.spyOn(discoveryApi, 'getRestaurant').mockResolvedValue({
      data: {
        id: 'r1', name: 'Olive Grill', cuisineType: 'Egyptian', openingHours: [], isOpenNow: true,
        promotions: [
          { id: 'p1', name: 'Lunch deal', description: null, kind: 'PERCENT', value: '10.00' },
          { id: 'p2', name: 'Pizza party', description: 'All week', kind: 'BUY_X_GET_Y', buyQuantity: 2, freeQuantity: 1 },
        ],
      },
    });
    vi.spyOn(discoveryApi, 'getMenu').mockResolvedValue({ data: [] });
    vi.spyOn(discoveryApi, 'getReviews').mockResolvedValue({ data: [] });

    const wrapper = mount(RestaurantDetailView);
    await flushPromises();

    const list = wrapper.find('[data-testid="restaurant-promotions"]').text();
    expect(list).toContain('Lunch deal');
    expect(list).toContain('10% off');
    expect(list).toContain('Buy 2 get 1 free');
    expect(list).toContain('All week');
  });
});
