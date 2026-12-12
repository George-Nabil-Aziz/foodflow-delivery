import { describe, it, expect, beforeEach } from 'vitest';
import { mount } from '@vue/test-utils';
import OrderTimeline from '@/components/customer/OrderTimeline.vue';
import { setLocale } from '@/i18n/index.js';

beforeEach(() => { setLocale('en'); });

const dots = (wrapper) => wrapper.findAll('li').map((li) => ({
  label: li.find('p').text().replace('(current step)', '').trim(),
  reached: li.find('span').classes().includes('bg-primary'),
}));

/** spec-23: a scheduled order shows where it stands before the restaurant sees it. */
describe('the timeline of a scheduled order', () => {
  it('starts at "Scheduled" and marks it as the current step', () => {
    const wrapper = mount(OrderTimeline, {
      props: { currentStatus: 'SCHEDULED', timeline: [{ status: 'SCHEDULED', at: '2026-12-11T09:00:00Z' }] },
    });
    const steps = dots(wrapper);
    expect(steps[0]).toEqual({ label: 'Scheduled', reached: true });
    expect(steps[1]).toEqual({ label: 'Waiting for the restaurant', reached: false });
    expect(wrapper.text()).toContain('(current step)');
  });

  it('keeps the step once released to the restaurant', () => {
    const wrapper = mount(OrderTimeline, {
      props: {
        currentStatus: 'PENDING',
        timeline: [{ status: 'SCHEDULED', at: '2026-12-11T09:00:00Z' }, { status: 'PENDING', at: '2026-12-12T11:15:00Z' }],
      },
    });
    expect(dots(wrapper).slice(0, 3).map((d) => d.reached)).toEqual([true, true, false]);
  });

  it('is not there for an order placed for now', () => {
    const wrapper = mount(OrderTimeline, { props: { currentStatus: 'PENDING', timeline: [] } });
    expect(dots(wrapper)[0].label).toBe('Waiting for the restaurant');
  });
});
