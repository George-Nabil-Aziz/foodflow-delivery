import { describe, it, expect, beforeEach, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { setActivePinia, createPinia } from 'pinia';
import { adminApi } from '@/services/api.js';
import DriversView from '@/views/admin/DriversView.vue';
import { setLocale } from '@/i18n/index.js';

vi.mock('vue-router', () => ({
  useRoute: () => ({ params: {}, query: {} }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  RouterLink: { props: ['to'], template: '<a><slot /></a>' },
}));

beforeEach(() => {
  setActivePinia(createPinia());
  vi.restoreAllMocks();
  setLocale('en');
});

const driver = (overrides) => ({
  userId: 'd1', fullName: 'Waleed Stop', email: 'waleed.stop@foodflow.com', status: 'SUSPENDED',
  availability: 'OFFLINE', ratingAverage: '3.40', ratingCount: 5, createdAt: '2026-04-22T01:21:00Z', deletedAt: null, ...overrides,
});

/** spec-10 FR-9.2: every live driver row has a first action, so Delete keeps its place. */
describe('the admin drivers table', () => {
  it('offers Reactivate for a suspended driver, next to Delete', async () => {
    vi.spyOn(adminApi, 'drivers').mockResolvedValue({
      data: [driver(), driver({ userId: 'd2', fullName: 'Mina Pedal', status: 'ACTIVE' })], meta: {},
    });
    const approve = vi.spyOn(adminApi, 'approveDriver').mockResolvedValue({ data: { status: 'ACTIVE' } });
    const wrapper = mount(DriversView);
    await flushPromises();

    const rows = wrapper.findAll('tbody tr');
    const actions = (row) => row.findAll('td:last-child button').map((b) => b.text());
    expect(actions(rows[0])).toEqual(['Reactivate', 'Delete']);
    expect(actions(rows[1])).toEqual(['Suspend', 'Delete']);

    await rows[0].findAll('td:last-child button')[0].trigger('click');
    await flushPromises();
    expect(approve).toHaveBeenCalledWith('d1');
  });
});
