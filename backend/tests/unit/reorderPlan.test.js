import { describe, it, expect } from 'vitest';
import { matchOptions, planLine } from '../../src/modules/cart/reorderPlan.js';

const option = (id, name, extra = {}) => ({ id, name, price_delta: '0.00', is_available: true, display_order: 0, ...extra });
const groups = () => [
  { id: 'g1', name: 'Size', min_select: 1, max_select: 1, display_order: 0,
    options: [option('o1', 'Regular'), option('o2', 'Large', { price_delta: '12.50' })] },
  { id: 'g2', name: 'Extras', min_select: 0, max_select: 2, display_order: 1,
    options: [option('o3', 'Cheese', { price_delta: '5.00' }), option('o4', 'Bacon')] },
];
const snap = (group, name, id = null) => ({ group_name_snapshot: group, option_name_snapshot: name, option_id: id });

describe('matchOptions', () => {
  it('prefers the stored id, so a renamed option is still found', () => {
    expect(matchOptions([snap('Size', 'Huge', 'o2')], groups())).toEqual({ optionIds: ['o2'], unmatched: [] });
  });

  it('falls back to group and option name without an id', () => {
    expect(matchOptions([snap('Size', 'Large'), snap('Extras', 'Cheese')], groups()))
      .toEqual({ optionIds: ['o2', 'o3'], unmatched: [] });
  });

  it('falls back to the name when the stored id is no longer live', () => {
    expect(matchOptions([snap('Size', 'Large', 'gone')], groups()).optionIds).toEqual(['o2']);
  });

  it('needs both names to match', () => {
    expect(matchOptions([snap('Extras', 'Large')], groups())).toEqual({ optionIds: [], unmatched: ['Extras: Large'] });
  });
});

describe('planLine', () => {
  it('returns the ids and chosen options for a line that still fits', () => {
    const plan = planLine({ options: [snap('Size', 'Large', 'o2'), snap('Extras', 'Cheese', 'o3')] }, groups());
    expect(plan.ok).toBe(true);
    expect(plan.optionIds).toEqual(['o2', 'o3']);
    expect(plan.chosen.map((c) => c.name)).toEqual(['Large', 'Cheese']);
  });

  it('accepts a plain item without groups', () => {
    expect(planLine({ options: [] }, [])).toMatchObject({ ok: true, optionIds: [] });
  });

  it('reports an option that no longer exists', () => {
    expect(planLine({ options: [snap('Size', 'Family')] }, groups()))
      .toEqual({ ok: false, reason: 'OPTION_REMOVED', detail: 'Size: Family' });
  });

  it('reports an option that is switched off', () => {
    const g = groups();
    g[1].options[0].is_available = false;
    expect(planLine({ options: [snap('Size', 'Large', 'o2'), snap('Extras', 'Cheese', 'o3')] }, g))
      .toMatchObject({ ok: false, reason: 'OPTION_UNAVAILABLE' });
  });

  it('reports a line whose groups changed', () => {
    // An order from before Size was required.
    expect(planLine({ options: [snap('Extras', 'Cheese', 'o3')] }, groups()))
      .toMatchObject({ ok: false, reason: 'OPTIONS_CHANGED' });
    const g = groups();
    g[1].max_select = 1;
    expect(planLine({ options: [snap('Size', 'Large', 'o2'), snap('Extras', 'Cheese', 'o3'), snap('Extras', 'Bacon', 'o4')] }, g))
      .toMatchObject({ ok: false, reason: 'OPTIONS_CHANGED' });
  });
});
