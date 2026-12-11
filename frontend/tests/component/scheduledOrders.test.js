import { describe, it, expect, beforeEach, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { cartApi } from '@/services/api.js';
import DeliveryTimePicker from '@/components/customer/DeliveryTimePicker.vue';
import StatusBadge from '@/components/shared/StatusBadge.vue';
import { canCustomerCancel } from '@/utils/orderStatus.js';
import { setLocale } from '@/i18n/index.js';
import { enumText } from '@/utils/labels.js';

beforeEach(() => {
  vi.restoreAllMocks();
  setLocale('en');
});

const SLOTS = [
  '2026-11-10T11:00:00.000Z', '2026-11-10T11:15:00.000Z',
  '2026-11-11T09:00:00.000Z',
];

/** spec-23 FR-23.1, FR-23.9 */
describe('DeliveryTimePicker', () => {
  it('is "as soon as possible" until the customer chooses later', async () => {
    const wrapper = mount(DeliveryTimePicker, { props: { modelValue: null } });
    expect(wrapper.text()).toContain('As soon as possible');
    expect(wrapper.find('#slot-day').exists()).toBe(false);
  });

  it('loads the server\'s slots and picks the first one', async () => {
    vi.spyOn(cartApi, 'slots').mockResolvedValue({ data: { slots: SLOTS } });
    const wrapper = mount(DeliveryTimePicker, { props: { modelValue: null } });
    await wrapper.find('[data-testid="deliver-later"]').setValue(true);
    await flushPromises();
    expect(cartApi.slots).toHaveBeenCalled();
    expect(wrapper.emitted('update:modelValue').at(-1)).toEqual([SLOTS[0]]);
    expect(wrapper.findAll('#slot-day option').length).toBeGreaterThanOrEqual(1);
  });

  it('says so when there are no slots', async () => {
    vi.spyOn(cartApi, 'slots').mockResolvedValue({ data: { slots: [] } });
    const wrapper = mount(DeliveryTimePicker, { props: { modelValue: null } });
    await wrapper.find('[data-testid="deliver-later"]').setValue(true);
    await flushPromises();
    expect(wrapper.text()).toContain('no delivery times in the next 7 days');
  });

  it('explains a closed restaurant, in Arabic too', () => {
    setLocale('ar');
    const wrapper = mount(DeliveryTimePicker, { props: { modelValue: null, canNow: false } });
    expect(wrapper.text()).toContain('المطعم مغلق الآن');
  });
});

describe('the SCHEDULED status', () => {
  it('has a label and can be cancelled by the customer', () => {
    expect(mount(StatusBadge, { props: { status: 'SCHEDULED' } }).text()).toBe('Scheduled');
    expect(canCustomerCancel('SCHEDULED')).toBe(true);
    expect(canCustomerCancel('PREPARING')).toBe(false);
  });
});

/** The admin orders filter and the timeline name the status through enumText. */
describe('the SCHEDULED status as a filter label', () => {
  it('is translated into Arabic', () => {
    setLocale('ar');
    expect(enumText('SCHEDULED')).toBe('مجدول');
    setLocale('en');
    expect(enumText('SCHEDULED')).toBe('Scheduled');
  });
});
