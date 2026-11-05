/** Labels for complaints (spec-25). Translated where shown. */
export const COMPLAINT_CATEGORY_LABEL = {
  MISSING_ITEM: 'Something was missing',
  WRONG_ITEM: 'Wrong item',
  QUALITY: 'Food quality',
  LATE: 'Late delivery',
  OTHER: 'Something else',
};

export const COMPLAINT_STATUS_LABEL = {
  OPEN: 'Received',
  IN_REVIEW: 'Being reviewed',
  RESOLVED: 'Resolved',
  REJECTED: 'Not upheld',
};

export const COMPLAINT_STATUS_CLASS = {
  OPEN: 'border-amber-300 bg-amber-50 text-amber-900',
  IN_REVIEW: 'border-sky-300 bg-sky-50 text-sky-900',
  RESOLVED: 'border-emerald-300 bg-emerald-50 text-emerald-900',
  REJECTED: 'border-slate-400 bg-slate-100 text-slate-800',
};
