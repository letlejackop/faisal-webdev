/**
 * Static catalogue of the (fictional) clinic: settings, services and doctors.
 * Everything here is demo data — no real people, phone numbers or addresses.
 */

const at = (hours, minutes = 0) => hours * 60 + minutes;
const shift = (fromHour, toHour) => [at(fromHour), at(toHour)];

export const CLINIC = Object.freeze({
  name: 'عيادات نَقاء',
  shortName: 'نَقاء',
  tagline: 'طب الأسنان والجلدية',
  timezone: 'Asia/Riyadh',
  utcOffsetMinutes: 180,
  closedWeekdays: Object.freeze([5]), // Friday
  maxDaysAhead: 30,
  slotStep: 30,
  dayStart: at(9),
  dayEnd: at(21),
  // Obvious placeholders — the clinic does not exist.
  address: 'شارع النموذج، حي المثال — مدينة افتراضية',
  phone: '05XX XXX XXX',
  email: 'hello@naqaa.example',
});

export const SERVICE_CATEGORIES = Object.freeze([
  { id: 'dental', label: 'طب الأسنان' },
  { id: 'derma', label: 'الجلدية والعناية بالبشرة' },
]);

export const SERVICES = Object.freeze([
  {
    id: 'dental-checkup',
    name: 'فحص واستشارة الأسنان',
    category: 'dental',
    duration: 30,
    price: 150,
    description: 'فحص شامل للأسنان واللثة مع خطة علاج واضحة.',
    icon: 'tooth',
  },
  {
    id: 'dental-cleaning',
    name: 'تنظيف وتلميع الأسنان',
    category: 'dental',
    duration: 45,
    price: 250,
    description: 'إزالة الجير والتصبغات وتلميع الأسنان بلطف.',
    icon: 'toothSparkle',
  },
  {
    id: 'teeth-whitening',
    name: 'تبييض الأسنان',
    category: 'dental',
    duration: 60,
    price: 900,
    description: 'جلسة تبييض آمنة تظهر نتيجتها من الزيارة الأولى.',
    icon: 'smile',
  },
  {
    id: 'derma-consult',
    name: 'استشارة جلدية',
    category: 'derma',
    duration: 30,
    price: 200,
    description: 'تشخيص مشكلات البشرة والشعر ووصف العلاج المناسب.',
    icon: 'skin',
  },
  {
    id: 'deep-facial',
    name: 'تنظيف البشرة العميق',
    category: 'derma',
    duration: 60,
    price: 350,
    description: 'تنظيف وترطيب عميق يعيد للبشرة صفاءها وحيويتها.',
    icon: 'droplet',
  },
  {
    id: 'laser-session',
    name: 'جلسة ليزر لإزالة الشعر',
    category: 'derma',
    duration: 45,
    price: 400,
    description: 'جلسة بأجهزة حديثة وتحت إشراف طبي مباشر.',
    icon: 'laser',
  },
]);

/**
 * `hours` maps a weekday (0 = Sunday … 6 = Saturday) to the doctor's shifts,
 * each shift being [startMinutes, endMinutes]. A missing weekday is a day off.
 */
export const DOCTORS = Object.freeze([
  {
    id: 'dr-sara',
    name: 'د. سارة العتيبي',
    title: 'استشارية طب وتجميل الأسنان',
    category: 'dental',
    color: '#0B7A6C',
    serviceIds: ['dental-checkup', 'teeth-whitening'],
    daysLabel: 'الأحد – الخميس',
    hours: {
      0: [shift(9, 13), shift(16, 20)],
      1: [shift(9, 13), shift(16, 20)],
      2: [shift(9, 13), shift(16, 20)],
      3: [shift(9, 13), shift(16, 20)],
      4: [shift(9, 13), shift(16, 20)],
    },
  },
  {
    id: 'dr-khalid',
    name: 'د. خالد الحربي',
    title: 'أخصائي طب الأسنان العام',
    category: 'dental',
    color: '#2C6CB0',
    serviceIds: ['dental-checkup', 'dental-cleaning'],
    daysLabel: 'السبت – الأربعاء',
    hours: {
      6: [shift(13, 21)],
      0: [shift(13, 21)],
      1: [shift(13, 21)],
      2: [shift(13, 21)],
      3: [shift(13, 21)],
    },
  },
  {
    id: 'dr-noura',
    name: 'د. نورة الشهري',
    title: 'أخصائية صحة الفم وتجميل الأسنان',
    category: 'dental',
    color: '#7E57A8',
    serviceIds: ['dental-cleaning', 'teeth-whitening'],
    daysLabel: 'السبت، ومن الاثنين إلى الخميس',
    hours: {
      6: [shift(10, 14), shift(16, 19)],
      1: [shift(10, 14), shift(16, 19)],
      2: [shift(10, 14), shift(16, 19)],
      3: [shift(10, 14), shift(16, 19)],
      4: [shift(10, 14), shift(16, 19)],
    },
  },
  {
    id: 'dr-reem',
    name: 'د. ريم القحطاني',
    title: 'استشارية الأمراض الجلدية والتجميل',
    category: 'derma',
    color: '#B4536B',
    serviceIds: ['derma-consult', 'deep-facial', 'laser-session'],
    daysLabel: 'الأحد – الخميس',
    hours: {
      0: [shift(10, 14), shift(17, 21)],
      1: [shift(10, 14), shift(17, 21)],
      2: [shift(10, 14), shift(17, 21)],
      3: [shift(10, 14), shift(17, 21)],
      4: [shift(10, 14), shift(17, 21)],
    },
  },
  {
    id: 'dr-fahad',
    name: 'د. فهد الدوسري',
    title: 'أخصائي الجلدية والليزر',
    category: 'derma',
    color: '#A66A14',
    serviceIds: ['derma-consult', 'laser-session'],
    daysLabel: 'السبت والأحد، ومن الثلاثاء إلى الخميس',
    hours: {
      6: [shift(13, 17), shift(18, 21)],
      0: [shift(13, 17), shift(18, 21)],
      2: [shift(13, 17), shift(18, 21)],
      3: [shift(13, 17), shift(18, 21)],
      4: [shift(13, 17), shift(18, 21)],
    },
  },
]);

export const STATUS_LABELS = Object.freeze({
  confirmed: 'مؤكد',
  attended: 'حضر',
  no_show: 'لم يحضر',
  cancelled: 'ملغي',
});

export const REMINDERS = Object.freeze([
  { id: 'sms', label: 'رسالة نصية' },
  { id: 'whatsapp', label: 'واتساب' },
  { id: 'none', label: 'بدون تذكير' },
]);

export const SOURCE_LABELS = Object.freeze({
  online: 'حجز إلكتروني',
  walkin: 'حضوري',
});

export const getService = (id) => SERVICES.find((service) => service.id === id) ?? null;
export const getDoctor = (id) => DOCTORS.find((doctor) => doctor.id === id) ?? null;
export const doctorsForService = (serviceId) => DOCTORS.filter((doctor) => doctor.serviceIds.includes(serviceId));
export const reminderLabel = (id) => REMINDERS.find((reminder) => reminder.id === id)?.label ?? '';
