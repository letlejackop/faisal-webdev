/**
 * Static reference data shared by the generator, the queries and the views.
 * Everything here is fictional and exists only to drive the demo.
 */

/** Seed of the deterministic dataset. Change it to get a different "store". */
export const SEED = 20260412;

export const VAT_RATE = 0.15; // ضريبة القيمة المضافة في السعودية
export const SHIPPING_FEE = 25;
export const FREE_SHIPPING_FROM = 300;

export const DATASET_DAYS = 90;
export const ORDER_COUNT = 240;
export const CUSTOMER_COUNT = 120;
export const FIRST_ORDER_NUMBER = 10418;

/** Order lifecycle. `tone` maps to a badge colour, `event` is the timeline copy. */
export const STATUSES = [
  { id: 'new', label: 'جديد', tone: 'blue', event: 'تم استلام الطلب' },
  { id: 'processing', label: 'قيد التجهيز', tone: 'amber', event: 'بدأ تجهيز الطلب' },
  { id: 'shipped', label: 'تم الشحن', tone: 'violet', event: 'سُلّم الطلب لشركة الشحن' },
  { id: 'completed', label: 'مكتمل', tone: 'green', event: 'تم التسليم واكتمل الطلب' },
  { id: 'cancelled', label: 'ملغي', tone: 'gray', event: 'أُلغي الطلب' },
  { id: 'returned', label: 'مسترجع', tone: 'red', event: 'استُرجع الطلب وأُعيد المبلغ' },
];
export const STATUS_BY_ID = Object.fromEntries(STATUSES.map((s) => [s.id, s]));

/** Payment methods with the share of orders each one gets in the mock data. */
export const PAYMENTS = [
  { id: 'mada', label: 'مدى', weight: 38 },
  { id: 'visa', label: 'فيزا', weight: 22 },
  { id: 'applepay', label: 'Apple Pay', weight: 20 },
  { id: 'transfer', label: 'تحويل بنكي', weight: 6 },
  { id: 'cod', label: 'الدفع عند الاستلام', weight: 14 },
];
export const PAYMENT_BY_ID = Object.fromEntries(PAYMENTS.map((p) => [p.id, p]));

export const CATEGORIES = [
  { id: 'electronics', label: 'إلكترونيات', prefix: 'ELC', icon: 'headphones', tone: 'blue' },
  { id: 'fashion', label: 'أزياء', prefix: 'FSH', icon: 'shirt', tone: 'violet' },
  { id: 'home', label: 'المنزل والمطبخ', prefix: 'HOM', icon: 'coffee', tone: 'amber' },
  { id: 'beauty', label: 'العناية والجمال', prefix: 'BTY', icon: 'droplet', tone: 'red' },
  { id: 'sports', label: 'رياضة ولياقة', prefix: 'SPT', icon: 'dumbbell', tone: 'green' },
  { id: 'perfume', label: 'عطور وبخور', prefix: 'PRF', icon: 'bottle', tone: 'gray' },
];
export const CATEGORY_BY_ID = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));

/** Catalogue: [name, price (SAR, before VAT), popularity weight]. */
export const CATALOG = {
  electronics: [
    ['سماعة لاسلكية عازلة للضوضاء', 349, 9],
    ['ساعة ذكية رياضية', 599, 7],
    ['شاحن سريع 65 واط', 129, 10],
    ['بطارية متنقلة 20000 مللي أمبير', 159, 8],
    ['مكبر صوت بلوتوث محمول', 229, 5],
    ['كيبل USB-C مضفّر 2 م', 39, 9],
    ['حامل جوال مغناطيسي للسيارة', 69, 6],
  ],
  fashion: [
    ['ثوب رجالي قطن فاخر', 289, 7],
    ['شماغ أحمر كلاسيكي', 149, 8],
    ['عباءة سوداء بتطريز ناعم', 420, 6],
    ['حقيبة يد جلدية', 375, 4],
    ['حذاء رياضي خفيف', 259, 6],
    ['نظارة شمسية بإطار معدني', 199, 4],
    ['محفظة جلد طبيعي', 119, 5],
  ],
  home: [
    ['دلة قهوة عربية ستانلس', 135, 8],
    ['طقم فناجين قهوة 12 قطعة', 89, 9],
    ['مبخرة كهربائية ذكية', 179, 7],
    ['قلاية هوائية 5.5 لتر', 449, 5],
    ['طقم مفارش سرير قطني', 329, 3],
    ['مصباح مكتبي LED', 99, 4],
    ['حافظة شاي وقهوة 1.5 لتر', 145, 6],
  ],
  beauty: [
    ['سيروم فيتامين سي', 119, 7],
    ['كريم مرطب للبشرة', 85, 8],
    ['مجفف شعر احترافي', 299, 4],
    ['ماكينة حلاقة كهربائية', 249, 5],
    ['زيت أرغان للشعر', 75, 6],
    ['واقي شمس SPF 50', 95, 7],
  ],
  sports: [
    ['سجادة يوغا مانعة للانزلاق', 110, 5],
    ['دمبل قابل للتعديل 10 كجم', 265, 3],
    ['قارورة ماء حافظة للحرارة', 79, 8],
    ['حبل قفز احترافي', 45, 4],
    ['حقيبة رياضية متعددة الجيوب', 139, 4],
    ['أحزمة مقاومة — طقم 5 قطع', 65, 5],
  ],
  perfume: [
    ['عطر عود ملكي 100 مل', 520, 6],
    ['دهن عود كمبودي 3 مل', 380, 4],
    ['بخور معطّر فاخر 50 جم', 95, 10],
    ['عطر مسك أبيض 50 مل', 210, 7],
    ['معطّر مفارش 250 مل', 55, 8],
    ['طقم هدايا عطور مصغّرة', 275, 5],
    ['مسك الطهارة 6 مل', 35, 9],
  ],
};

/** Saudi cities: [name, weight]. */
export const CITIES = [
  ['الرياض', 30],
  ['جدة', 20],
  ['الدمام', 9],
  ['مكة المكرمة', 9],
  ['المدينة المنورة', 7],
  ['الخبر', 6],
  ['الطائف', 4],
  ['تبوك', 3],
  ['أبها', 3],
  ['بريدة', 3],
  ['حائل', 2],
  ['الجبيل', 2],
  ['جازان', 2],
  ['ينبع', 1],
  ['نجران', 1],
];

export const DISTRICTS = [
  'حي الياسمين', 'حي النرجس', 'حي الروضة', 'حي السلامة', 'حي الشاطئ', 'حي العزيزية',
  'حي الملقا', 'حي الصفا', 'حي الفيصلية', 'حي النهضة', 'حي الواحة', 'حي الريان',
];

/** First names only — customers are shown as "first name + initial". */
export const MALE_NAMES = [
  'محمد', 'عبدالله', 'أحمد', 'خالد', 'فهد', 'سعود', 'سلطان', 'فيصل', 'عبدالرحمن', 'تركي',
  'ناصر', 'بندر', 'ماجد', 'سلمان', 'يوسف', 'إبراهيم', 'عمر', 'علي', 'حسن', 'مشعل',
  'نواف', 'راشد', 'زياد', 'طلال', 'هاني', 'وليد', 'ياسر', 'مازن', 'سامي', 'عادل',
];
export const FEMALE_NAMES = [
  'نورة', 'سارة', 'ريم', 'هند', 'لمى', 'دانة', 'أمل', 'منى', 'مها', 'جواهر',
  'لطيفة', 'العنود', 'شهد', 'رغد', 'غادة', 'هيفاء', 'أسماء', 'فاطمة', 'مريم', 'عائشة',
  'ليان', 'جود', 'لينا', 'رنا', 'بشاير', 'وعد', 'أروى', 'سلمى', 'هيا', 'نوف',
];
export const INITIALS = ['ع', 'م', 'س', 'ف', 'ح', 'ن', 'ب', 'ر', 'خ', 'ش', 'ق', 'ز', 'ط', 'د', 'ج', 'ص', 'غ', 'ك'];

/** Currency display options offered in Settings. */
export const CURRENCIES = {
  sar_ar: { symbol: 'ر.س', label: 'ر.س — الرمز العربي' },
  sar_code: { symbol: 'SAR', label: 'SAR — الرمز الدولي' },
  riyal: { symbol: 'ريال', label: 'ريال — الاسم كاملًا' },
};

export const DEFAULT_SETTINGS = {
  storeName: 'متجر سَنا',
  currency: 'sar_ar',
  decimals: true,
  theme: 'system', // light | dark | system
  sidebarCollapsed: false,
  lowStock: 10, // تنبيه المخزون المنخفض عند هذا الحد أو أقل
  productsView: 'grid', // grid | table
};
