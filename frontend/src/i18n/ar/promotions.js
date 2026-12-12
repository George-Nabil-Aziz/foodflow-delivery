/**
 * Arabic catalogue: restaurant promotions (spec-22) - the owner's promotions
 * pages, the admin list, the cart and order lines and the restaurant page,
 * plus the API message.
 */
export default {
  // Owner: list
  Promotions: 'العروض',
  'New promotion': 'عرض جديد',
  'Edit promotion': 'تعديل العرض',
  'Promotions apply automatically. When a customer also has a discount code, they get whichever saves more, never both.':
    'تُطبَّق العروض تلقائيًا. إذا كان لدى العميل كود خصم أيضًا يحصل على الأوفر منهما، وليس الاثنين معًا.',
  'Loading promotions': 'جارٍ تحميل العروض',
  'No promotions yet': 'لا توجد عروض بعد',
  'Create one to offer a discount on your menu.': 'أنشئ عرضًا لتقديم خصم على قائمتك.',
  'Used on {count} order(s), {amount} given away': 'استُخدم في {count} طلب، بخصم إجمالي {amount}',
  'Switch off': 'إيقاف',
  'Switch on': 'تشغيل',
  'Promotion switched off': 'تم إيقاف العرض',
  'Promotion switched on': 'تم تشغيل العرض',
  'FoodFlow switched this promotion off.': 'أوقفت FoodFlow هذا العرض.',

  // Owner: form
  'Description (optional)': 'الوصف (اختياري)',
  'Percentage off': 'نسبة خصم',
  'Amount off': 'مبلغ خصم',
  'Buy X get Y free': 'اشترِ X واحصل على Y مجانًا',
  'Amount off (EGP)': 'مبلغ الخصم (ج.م)',
  'Maximum discount (EGP, optional)': 'أقصى خصم (ج.م، اختياري)',
  'Applies to (leave empty for the whole order)': 'يُطبَّق على (اتركه فارغًا ليشمل الطلب كله)',
  Item: 'الصنف',
  'Choose an item': 'اختر صنفًا',
  Buy: 'اشترِ',
  'Get free': 'واحصل مجانًا على',
  'Minimum order (EGP, optional)': 'الحد الأدنى للطلب (ج.م، اختياري)',
  'Starts (optional)': 'يبدأ (اختياري)',
  'Ends (optional)': 'ينتهي (اختياري)',
  'Create promotion': 'إنشاء العرض',
  'Promotion created': 'تم إنشاء العرض',
  'Promotion updated': 'تم تحديث العرض',
  'Promotion not found': 'العرض غير موجود',
  'It may belong to another restaurant.': 'قد يكون تابعًا لمطعم آخر.',
  'Name must be at least 3 characters': 'يجب ألا يقل الاسم عن 3 أحرف',

  // What a promotion gives
  'Buy {x} get {y} free': 'اشترِ {x} واحصل على {y} مجانًا',
  '{n}% off': 'خصم {n}%',
  '{amount} off': 'خصم {amount}',

  // States (shown through a variable, so listed by hand)
  'Disabled by FoodFlow': 'أوقفته FoodFlow',
  'status::Disabled by FoodFlow': 'أوقفته FoodFlow',

  // Admin
  'Switch off {name}?': 'إيقاف {name}؟',
  'Customers stop getting this promotion at once, and the restaurant cannot switch it back on. Orders already placed keep their discount.':
    'يتوقف العملاء عن الحصول على هذا العرض فورًا، ولا يستطيع المطعم إعادة تشغيله. تحتفظ الطلبات السابقة بخصمها.',
  'Switch off promotion': 'إيقاف العرض',
  '{name} switched off': 'تم إيقاف {name}',
  'No promotions': 'لا توجد عروض',
  'Restaurants have not created any.': 'لم تنشئ المطاعم أي عروض.',

  // Cart, checkout, orders and the restaurant page
  'Promotion: {name}': 'العرض: {name}',
  "Your code {code} is not used: the restaurant's promotion saves you more.":
    'لم يُستخدم كودك {code}: عرض المطعم يوفّر لك أكثر.',
  'Applied automatically in your cart': 'يُطبَّق تلقائيًا في سلتك',
  'not used': 'غير مستخدم',
  'Reason: {reason}': 'السبب: {reason}',

  // API: error.message (PUBLIC_MESSAGES)
  'This promotion was switched off by FoodFlow.': 'أوقفت FoodFlow هذا العرض.',
};
