/**
 * Arabic catalogue: reorder (spec-21) - the "Order again" button and the
 * report of what could not be re-added, plus the API messages.
 */
export default {
  'Order again': 'اطلب مرة أخرى',
  'About your repeated order': 'بخصوص طلبك المكرر',
  '{name} is not taking orders right now:': '{name} لا يستقبل طلبات الآن:',
  'Not added to your cart:': 'لم تتم إضافته إلى سلتك:',
  'Prices have changed since your order:': 'تغيّرت الأسعار منذ طلبك:',
  '{name}: {before} → {now}': '{name}: {before} ← {now}',

  // Reasons (passed through a variable, so listed by hand)
  'No longer on the menu': 'لم يعد في القائمة',
  'Currently unavailable': 'غير متوفر حاليًا',
  'An option you chose is no longer offered': 'خيار اخترته لم يعد متاحًا',
  'An option you chose is unavailable': 'خيار اخترته غير متوفر',
  'Its choices have changed; add it again from the menu': 'تغيّرت خياراته؛ أضفه من القائمة مرة أخرى',

  // API: error.message (PUBLIC_MESSAGES)
  'None of the items in this order can be ordered again.': 'لا يمكن طلب أي من أصناف هذا الطلب مرة أخرى.',
  'Only a delivered or cancelled order can be ordered again.': 'يمكن إعادة طلب الطلبات المسلّمة أو الملغاة فقط.',
};
