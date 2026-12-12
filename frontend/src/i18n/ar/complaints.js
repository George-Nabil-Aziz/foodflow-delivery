/**
 * Arabic catalogue: complaints (spec-25) - reporting a problem, the
 * customer's and the restaurant's complaint lists, the admin queue, plus the
 * API messages.
 */
export default {
  Complaints: 'الشكاوى',
  'Report a problem': 'الإبلاغ عن مشكلة',
  'What went wrong?': 'ما المشكلة؟',
  'Which items? (optional)': 'أي الأصناف؟ (اختياري)',
  'Tell us what happened': 'أخبرنا بما حدث',
  'At least 10 characters.': '10 أحرف على الأقل.',
  Send: 'إرسال',
  'Thank you. We will look into it and reply here.': 'شكرًا لك. سنراجع الأمر ونرد هنا.',
  'You have already reported a problem with this order.': 'لقد أبلغت بالفعل عن مشكلة في هذا الطلب.',
  'Loading complaints': 'جارٍ تحميل الشكاوى',
  'No complaints': 'لا توجد شكاوى',
  "If something goes wrong with an order, report it from the order's page.":
    'إذا حدثت مشكلة في طلب، أبلغ عنها من صفحة الطلب.',
  'Customers have not complained about any of your orders.': 'لم يشتكِ العملاء من أي من طلباتك.',
  'Nothing matches these filters.': 'لا شيء يطابق هذه الفلاتر.',
  'Items:': 'الأصناف:',
  'Reply from FoodFlow': 'رد FoodFlow',
  '{amount} was added to the wallet.': 'تمت إضافة {amount} إلى المحفظة.',

  // Categories and statuses (shown through a variable, so listed by hand)
  'Something was missing': 'شيء ناقص',
  'Wrong item': 'صنف خاطئ',
  'Food quality': 'جودة الطعام',
  'Late delivery': 'تأخر التوصيل',
  'Something else': 'شيء آخر',
  Received: 'تم الاستلام',
  'Being reviewed': 'قيد المراجعة',
  Resolved: 'تمت التسوية',
  'Not upheld': 'لم يتم قبولها',

  // Admin queue
  'Start review': 'بدء المراجعة',
  Resolve: 'تسوية',
  'Reply to the customer': 'الرد على العميل',
  'Refund to the wallet (optional, up to {max})': 'استرداد إلى المحفظة (اختياري، حتى {max})',
  "Nothing left to refund: this order's money was already returned.": 'لا يوجد مبلغ للاسترداد: أموال هذا الطلب أُعيدت بالفعل.',
  'You can refund at most {max}.': 'يمكنك استرداد {max} كحد أقصى.',
  'Problem reported': 'تم الإبلاغ عن المشكلة',
  'Answer sent to the customer': 'تم إرسال الرد إلى العميل',

  // API: error.message (PUBLIC_MESSAGES)
  'You can complain about an order once it is delivered or cancelled.': 'يمكنك تقديم شكوى بعد توصيل الطلب أو إلغائه.',
  'Complaints can be made up to 72 hours after delivery or cancellation.': 'يمكن تقديم الشكاوى خلال 72 ساعة من التوصيل أو الإلغاء.',
  'There is already a complaint about this order.': 'توجد شكوى بالفعل بخصوص هذا الطلب.',
  'This complaint cannot be changed in that way.': 'لا يمكن تغيير هذه الشكوى بهذه الطريقة.',
};
