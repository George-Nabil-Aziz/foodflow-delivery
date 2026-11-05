import { selectOptions } from '../menu/index.js';

/**
 * Reorder (spec-21), the pure part: turning a past order line into a cart line
 * against the LIVE menu, or saying why it cannot be.
 *
 * Options are matched to live options by the id stored with the order
 * (migration 018) and, for an order placed before that, by group and option
 * name. An option that matches nothing is not dropped quietly: the line is
 * reported instead (BR-RO3), because ordering "the pizza without the size you
 * picked" is not ordering again.
 */
export const REORDER_REASONS = Object.freeze({
  ITEM_REMOVED: 'ITEM_REMOVED',
  ITEM_UNAVAILABLE: 'ITEM_UNAVAILABLE',
  OPTION_REMOVED: 'OPTION_REMOVED',
  OPTION_UNAVAILABLE: 'OPTION_UNAVAILABLE',
  OPTIONS_CHANGED: 'OPTIONS_CHANGED',
});

const key = (groupName, optionName) => `${groupName}\u0000${optionName}`;

/**
 * Live option ids for an order line's snapshotted options.
 * @returns {{ optionIds: string[], unmatched: string[] }} unmatched are "Group: Option" labels
 */
export function matchOptions(snapshotOptions, groups) {
  const byId = new Map();
  const byName = new Map();
  for (const g of groups) {
    for (const o of g.options) {
      byId.set(o.id, o);
      byName.set(key(g.name, o.name), o);
    }
  }
  const optionIds = [];
  const unmatched = [];
  for (const s of snapshotOptions) {
    const hit = (s.option_id && byId.get(s.option_id)) || byName.get(key(s.group_name_snapshot, s.option_name_snapshot));
    if (hit) optionIds.push(hit.id);
    else unmatched.push(`${s.group_name_snapshot}: ${s.option_name_snapshot}`);
  }
  return { optionIds: [...new Set(optionIds)], unmatched };
}

/**
 * The verdict for one order line whose item is still orderable: the option
 * ids to add it with, or the reason it cannot be added as it was.
 */
export function planLine(orderLine, groups) {
  const { optionIds, unmatched } = matchOptions(orderLine.options ?? [], groups);
  if (unmatched.length) {
    return { ok: false, reason: REORDER_REASONS.OPTION_REMOVED, detail: unmatched.join(', ') };
  }
  const { chosen, problems } = selectOptions(groups, optionIds);
  const unavailable = problems.find((p) => p.code === 'OPTION_UNAVAILABLE');
  if (unavailable) return { ok: false, reason: REORDER_REASONS.OPTION_UNAVAILABLE, detail: unavailable.message };
  // The item's groups changed since (a new required choice, a lower maximum).
  if (problems.length) return { ok: false, reason: REORDER_REASONS.OPTIONS_CHANGED, detail: problems[0].message };
  return { ok: true, optionIds, chosen };
}
