/**
 * Arabic catalogue: wallet and loyalty points (spec-24) - the Wallet page,
 * paying with the wallet at checkout, the admin's wallet dialog, plus the API
 * messages.
 */
export default {
  // Wallet page
  Wallet: 'المحفظة',
  'Loading your wallet': 'جارٍ تحميل محفظتك',
  Balance: 'الرصيد',
  'Use it at checkout for part or all of an order.': 'استخدمه عند الدفع لجزء من الطلب أو كله.',
  'Loyalty points': 'نقاط الولاء',
  'You earn 1 point for every {n} EGP of food on a delivered order. {points} points = {value}.':
    'تكسب نقطة واحدة لكل {n} ج.م من الطعام في كل طلب يتم توصيله. {points} نقطة = {value}.',
  'Redeem {points} points for {value}': 'استبدل {points} نقطة بـ {value}',
  '{points} points': '{points} نقطة',
  'Complaint about order {number}': 'شكوى بخصوص الطلب {number}',
  'Points redeemed': 'تم استبدال النقاط',
  'Wallet history': 'سجل المحفظة',
  'No wallet activity yet.': 'لا يوجد نشاط في المحفظة بعد.',
  'Points history': 'سجل النقاط',
  'No points yet.': 'لا توجد نقاط بعد.',

  // Entry kinds (shown through a variable, so listed by hand)
  'Credit from FoodFlow': 'رصيد من FoodFlow',
  'Complaint refund': 'استرداد بسبب شكوى',
  'Paid for an order': 'دفع لطلب',
  'Returned from a cancelled order': 'مرتجع من طلب ملغى',
  'Earned on an order': 'مكتسبة من طلب',
  'Redeemed for credit': 'مستبدلة برصيد',

  // Checkout and order page
  'Use my wallet ({amount} available)': 'استخدم محفظتي ({amount} متاح)',
  'Amount from the wallet': 'المبلغ من المحفظة',
  'Enter an amount up to {max}.': 'أدخل مبلغًا حتى {max}.',
  'Your wallet covers the whole order: there is nothing to pay or collect.':
    'محفظتك تغطي الطلب كله: لا يوجد مبلغ للدفع أو التحصيل.',
  'Left to pay: {amount}': 'المتبقي للدفع: {amount}',
  'Paid from your wallet': 'مدفوع من محفظتك',
  'Left to pay': 'المتبقي للدفع',

  // Driver
  'Nothing to collect: already paid': 'لا شيء للتحصيل: مدفوع بالفعل',

  // Admin wallet dialog
  'Wallet of {name}': 'محفظة {name}',
  'Add credit': 'إضافة رصيد',
  'Amount (EGP)': 'المبلغ (ج.م)',
  'Reason (recorded in the audit log)': 'السبب (يُسجَّل في سجل التدقيق)',
  'Credit added': 'تمت إضافة الرصيد',
  'Loading…': 'جارٍ التحميل…',

  // API: error.message (PUBLIC_MESSAGES)
  'Your wallet balance is not enough for this.': 'رصيد محفظتك لا يكفي لهذا.',
  'You cannot use more wallet credit than the order total.': 'لا يمكنك استخدام رصيد من المحفظة أكثر من إجمالي الطلب.',
};
