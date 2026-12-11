import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import DeliveryEta from '@/components/shared/DeliveryEta.vue';
import { setLocale } from '@/i18n/index.js';

beforeEach(() => {
  setLocale('en');
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-05T19:00:00Z'));
});
afterEach(() => { vi.useRealTimers(); });

const eta = (overrides = {}) => ({
  estimatedAt: '2026-11-05T19:13:00.000Z',
  earliest: '2026-11-05T19:05:00.000Z',
  latest: '2026-11-05T19:20:00.000Z',
  rough: false,
  ...overrides,
});

/** spec-19 FR-19.6: a window, never a bare minute. */
describe('DeliveryEta', () => {
  it('shows the window', () => {
    const wrapper = mount(DeliveryEta, { props: { eta: eta() } });
    expect(wrapper.text()).toMatch(/^Arrives around .+–.+$/);
    expect(wrapper.text()).not.toContain('rough');
  });

  it('marks a rough estimate', () => {
    const wrapper = mount(DeliveryEta, { props: { eta: eta({ rough: true }) } });
    expect(wrapper.text()).toContain('(rough estimate)');
  });

  it('says it is running late once the window has passed', () => {
    vi.setSystemTime(new Date('2026-11-05T19:30:00Z'));
    const wrapper = mount(DeliveryEta, { props: { eta: eta() } });
    expect(wrapper.text()).toContain('Running late');
  });

  it('turns to running late on its own when the window passes on an open page', async () => {
    const wrapper = mount(DeliveryEta, { props: { eta: eta() } });
    expect(wrapper.text()).toContain('Arrives around');
    await vi.advanceTimersByTimeAsync(25 * 60_000);
    expect(wrapper.text()).toContain('Running late');
  });

  it('renders nothing without an estimate', () => {
    const wrapper = mount(DeliveryEta, { props: { eta: null } });
    expect(wrapper.find('[data-testid="delivery-eta"]').exists()).toBe(false);
  });

  it('is translated into Arabic', () => {
    setLocale('ar');
    const wrapper = mount(DeliveryEta, { props: { eta: eta({ rough: true }) } });
    expect(wrapper.text()).toContain('يصل حوالي');
    expect(wrapper.text()).toContain('تقدير تقريبي');
  });
});
