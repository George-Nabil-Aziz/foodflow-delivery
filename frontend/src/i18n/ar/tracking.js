/**
 * Arabic catalogue: live driver tracking (spec-20) - the customer's map, the
 * driver's location-sharing notice and the admin's map, plus the API message.
 */
export default {
  // Customer map
  'Track your driver': 'تتبّع السائق',
  'Location updated {time}': 'آخر تحديث للموقع {time}',
  'The map could not be loaded.': 'تعذّر تحميل الخريطة.',
  'Map showing the driver, the restaurant and the delivery address': 'خريطة تُظهر السائق والمطعم وعنوان التوصيل',
  'Your address': 'عنوانك',
  "Waiting for the driver's location.": 'في انتظار موقع السائق.',

  // Driver: location sharing (passed through a variable, so listed by hand)
  'Waiting for your location. Allow location access if your browser asks.':
    'في انتظار موقعك. اسمح بالوصول إلى الموقع إذا طلب المتصفح ذلك.',
  'Sharing your location with the customer.': 'تتم مشاركة موقعك مع العميل.',
  'Location access is blocked. Allow it in your browser so the customer can follow the delivery.':
    'الوصول إلى الموقع محظور. اسمح به في المتصفح ليتمكن العميل من متابعة التوصيل.',
  'This device cannot share its location.': 'هذا الجهاز لا يستطيع مشاركة موقعه.',
  'Your location could not be sent. Retrying.': 'تعذّر إرسال موقعك. جارٍ إعادة المحاولة.',

  // Admin order details
  'Driver location': 'موقع السائق',

  // API: error.message (PUBLIC_MESSAGES)
  'Location is shared only while the order is out for delivery.': 'تتم مشاركة الموقع فقط أثناء خروج الطلب للتوصيل.',
};
