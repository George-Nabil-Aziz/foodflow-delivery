import { describe, it, expect, beforeEach, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { setActivePinia, createPinia } from 'pinia';
import { adminApi, complaintApi, restaurantApi } from '@/services/api.js';
import ComplaintDialog from '@/components/customer/ComplaintDialog.vue';
import ComplaintCard from '@/components/shared/ComplaintCard.vue';
import AdminComplaintsView from '@/views/admin/ComplaintsView.vue';
import RestaurantComplaintsView from '@/views/restaurant/ComplaintsView.vue';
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

const order = { id: 'o1', items: [{ id: 'l1', name: 'Lentil Soup', quantity: 1 }, { id: 'l2', name: 'Mixed Grill', quantity: 2 }] };
const complaint = (overrides = {}) => ({
  id: 'c1', order: { id: 'o1', orderNumber: 'FF-1', totalAmount: '164.76' }, restaurant: { id: 'r1', name: 'Olive Grill' },
  category: 'MISSING_ITEM', description: 'The soup was not in the bag.', items: [{ id: 'l1', name: 'Lentil Soup', quantity: 1 }],
  status: 'OPEN', reply: null, refundAmount: '0.00', createdAt: '2026-11-05T10:00:00Z',
  customer: { id: 'u1', fullName: 'Mona Adel' }, ...overrides,
});

/** spec-25 FR-25.1 */
describe('reporting a problem', () => {
  it('sends the category, the description and the chosen lines', async () => {
    const send = vi.spyOn(complaintApi, 'open').mockResolvedValue({ data: complaint() });
    const wrapper = mount(ComplaintDialog, { props: { open: false, order } });
    await wrapper.setProps({ open: true });
    await wrapper.find('input[value="l1"]').setValue(true);
    await wrapper.find('#complaint-description').setValue('The soup was not in the bag.');
    await wrapper.find('form').trigger('submit');
    await flushPromises();
    expect(send).toHaveBeenCalledWith({
      orderId: 'o1', category: 'MISSING_ITEM', description: 'The soup was not in the bag.', orderItemIds: ['l1'],
    });
    expect(push).toHaveBeenCalledWith({ name: 'complaints' });
  });

  it('explains a second complaint about the same order', async () => {
    vi.spyOn(complaintApi, 'open').mockRejectedValue({ code: 'COMPLAINT_ALREADY_EXISTS' });
    const wrapper = mount(ComplaintDialog, { props: { open: false, order } });
    await wrapper.setProps({ open: true });
    await wrapper.find('#complaint-description').setValue('Still missing the soup.');
    await wrapper.find('form').trigger('submit');
    await flushPromises();
    expect(wrapper.text()).toContain('already reported a problem');
  });
});

describe('ComplaintCard', () => {
  it('shows the reply and the wallet refund, in Arabic too', () => {
    setLocale('ar');
    const wrapper = mount(ComplaintCard, {
      props: { complaint: complaint({ status: 'RESOLVED', reply: 'Sorry - refunded.', refundAmount: '18.00' }) },
    });
    expect(wrapper.text()).toContain('تمت التسوية');
    expect(wrapper.text()).toContain('Sorry - refunded.');
    expect(wrapper.text()).toContain('المحفظة');
  });
});

/** spec-25 FR-25.5 */
describe('the admin queue', () => {
  it('resolves an in-review complaint with a reply and a refund', async () => {
    vi.spyOn(adminApi, 'complaints').mockResolvedValue({ data: [complaint({ status: 'IN_REVIEW' })], meta: {} });
    const resolve = vi.spyOn(adminApi, 'resolveComplaint').mockResolvedValue({ data: {} });
    const wrapper = mount(AdminComplaintsView);
    await flushPromises();
    await wrapper.findAll('button').find((b) => b.text() === 'Resolve').trigger('click');
    await wrapper.find('#reply-c1').setValue('Sorry - refunded.');
    await wrapper.find('#refund-c1').setValue('18');
    await wrapper.find('[data-testid="complaint-answer"]').trigger('submit');
    await flushPromises();
    expect(resolve).toHaveBeenCalledWith('c1', { reply: 'Sorry - refunded.', refundAmount: '18' });
  });

  it('starts the review of an open complaint', async () => {
    vi.spyOn(adminApi, 'complaints').mockResolvedValue({ data: [complaint()], meta: {} });
    const review = vi.spyOn(adminApi, 'reviewComplaint').mockResolvedValue({ data: {} });
    const wrapper = mount(AdminComplaintsView);
    await flushPromises();
    await wrapper.findAll('button').find((b) => b.text() === 'Start review').trigger('click');
    expect(review).toHaveBeenCalledWith('c1');
  });
});

describe('answering the last complaint on the last page', () => {
  it('moves back a page instead of showing an empty list', async () => {
    const pageOne = Array.from({ length: 20 }, (_, i) => complaint({ id: `c${i}` }));
    let open = [...pageOne, complaint({ id: 'c20', status: 'OPEN' })];
    vi.spyOn(adminApi, 'complaints').mockImplementation(async ({ page }) => {
      const data = open.slice((page - 1) * 20, page * 20);
      return { data, meta: { pagination: { page, totalPages: Math.max(1, Math.ceil(open.length / 20)), total: open.length } } };
    });
    vi.spyOn(adminApi, 'reviewComplaint').mockImplementation(async (id) => {
      open = open.filter((c) => c.id !== id); // it leaves the OPEN filter
      return { data: {} };
    });
    const wrapper = mount(AdminComplaintsView);
    await flushPromises();
    wrapper.findComponent({ name: 'AppPagination' }).vm.$emit('change', 2);
    await flushPromises();
    expect(wrapper.findAll('button').filter((b) => b.text() === 'Start review')).toHaveLength(1);

    await wrapper.findAll('button').find((b) => b.text() === 'Start review').trigger('click');
    await flushPromises();

    expect(adminApi.complaints).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1 }));
    expect(wrapper.findAll('button').filter((b) => b.text() === 'Start review')).toHaveLength(20);
  });
});

/** Owner's decision (December 2026): no second refund of money already returned. */
describe('refunding what was already returned', () => {
  it('offers no refund when the order\'s money already went back', async () => {
    vi.spyOn(adminApi, 'complaints').mockResolvedValue({
      data: [complaint({ status: 'IN_REVIEW', order: { id: 'o1', orderNumber: 'FF-1', totalAmount: '164.76', refundable: '0.00' } })],
      meta: {},
    });
    const wrapper = mount(AdminComplaintsView);
    await flushPromises();
    await wrapper.findAll('button').find((b) => b.text() === 'Resolve').trigger('click');
    expect(wrapper.text()).toContain('Nothing left to refund');
    expect(wrapper.find('#refund-c1').exists()).toBe(false);
  });

  it('says the server\'s limit in the admin\'s language', async () => {
    setLocale('ar');
    const { useUiStore } = await import('@/stores/ui.store.js');
    const toast = vi.spyOn(useUiStore(), 'toastError');
    vi.spyOn(adminApi, 'complaints').mockResolvedValue({ data: [complaint({ status: 'IN_REVIEW' })], meta: {} });
    vi.spyOn(adminApi, 'resolveComplaint').mockRejectedValue(Object.assign(new Error('Validation failed'), {
      status: 422, details: [{ field: 'refundAmount', issue: 'must be at most 50.00, ...', max: '50.00' }],
    }));
    const wrapper = mount(AdminComplaintsView);
    await flushPromises();
    await wrapper.findAll('button').find((b) => b.text() === 'تسوية').trigger('click');
    await wrapper.find('#reply-c1').setValue('Sorry - refunded.');
    await wrapper.find('#refund-c1').setValue('80');
    await wrapper.find('[data-testid="complaint-answer"]').trigger('submit');
    await flushPromises();
    expect(toast.mock.calls[0][0]).toContain('كحد أقصى');
  });
});

/** spec-25 FR-25.5: the queue finds an order, a restaurant or a customer. */
describe('searching the admin queue', () => {
  it('sends what the admin types as q', async () => {
    const list = vi.spyOn(adminApi, 'complaints').mockResolvedValue({ data: [], meta: {} });
    const wrapper = mount(AdminComplaintsView);
    await flushPromises();
    await wrapper.find('#complaint-search').setValue('Olive');
    await flushPromises();
    expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'Olive', status: 'OPEN', page: 1 }));
  });
});

describe('the restaurant\'s complaints', () => {
  it('filters by status', async () => {
    const list = vi.spyOn(restaurantApi, 'complaints').mockResolvedValue({ data: [], meta: {} });
    const wrapper = mount(RestaurantComplaintsView);
    await flushPromises();
    expect(list).toHaveBeenLastCalledWith({ page: 1, limit: 20 });
    await wrapper.find('#restaurant-complaint-status').setValue('RESOLVED');
    await flushPromises();
    expect(list).toHaveBeenLastCalledWith({ page: 1, limit: 20, status: 'RESOLVED' });
  });
});
