import { z } from 'zod';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'must be a date as YYYY-MM-DD')
  .refine((v) => !Number.isNaN(new Date(`${v}T00:00:00Z`).getTime()), 'must be a real date');

/** A report period (spec-26): calendar days, at most a year, grouped by day, week or month. */
export const financeQuery = z.object({
  from: day,
  to: day,
  groupBy: z.enum(['day', 'week', 'month']).default('day'),
}).superRefine((v, ctx) => {
  const days = (new Date(`${v.to}T00:00:00Z`) - new Date(`${v.from}T00:00:00Z`)) / 86_400_000;
  if (days < 0) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['to'], message: 'must not be before from' });
  if (days > 366) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['to'], message: 'the period can be at most a year' });
});

// The language of the CSV's column names: the reader's (owner's decision, December 2026).
const lang = z.enum(['en', 'ar']).default('en');

export const financeExportQuery = financeQuery.and(z.object({
  section: z.enum(['restaurants', 'drivers', 'series', 'orders']).default('restaurants'),
  lang,
}));

export const statementExportQuery = financeQuery.and(z.object({ lang }));
