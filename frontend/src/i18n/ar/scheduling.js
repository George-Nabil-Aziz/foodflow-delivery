/**
 * Arabic catalogue: scheduled orders (spec-23) - the delivery-time choice at
 * checkout, the scheduled status and banner, plus the API message.
 */
export default {
  // Checkout
  'Delivery time': 'وقت التوصيل',
  'As soon as possible': 'في أقرب وقت',
  'The restaurant is closed now. You can still order for later.': 'المطعم مغلق الآن. يمكنك الطلب لوقت لاحق.',
  'Deliver later': 'التوصيل لاحقًا',
  'Choose a time up to 7 days ahead. You can cancel until the restaurant starts on it.':
    'اختر وقتًا خلال 7 أيام. يمكنك الإلغاء حتى يبدأ المطعم في تحضيره.',
  'Loading times…': 'جارٍ تحميل الأوقات…',
  'The delivery times could not be loaded.': 'تعذّر تحميل أوقات التوصيل.',
  'This restaurant has no delivery times in the next 7 days.': 'لا توجد أوقات توصيل لهذا المطعم خلال الأيام السبعة القادمة.',
  Day: 'اليوم',
  Time: 'الوقت',
  'That delivery time is no longer available. Choose another time.': 'وقت التوصيل هذا لم يعد متاحًا. اختر وقتًا آخر.',
  'Order {number} scheduled for {time}': 'تمت جدولة الطلب {number} لـ {time}',

  // Status and order pages
  'Scheduled for {time}. The restaurant receives it shortly before, and you can cancel until then.':
    'مجدول لـ {time}. يصل الطلب إلى المطعم قبله بقليل، ويمكنك الإلغاء حتى ذلك الحين.',
  'for {time}': 'لـ {time}',
  'Scheduled for': 'مجدول لـ',

  // API: error.message (PUBLIC_MESSAGES)
  'This delivery time cannot be chosen.': 'لا يمكن اختيار وقت التوصيل هذا.',
};
