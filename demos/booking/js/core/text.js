/**
 * Small Arabic text helpers — pure functions.
 */

/**
 * Arabic count agreement.
 *   arPlural(1,  f) → f.one           "وقت واحد"
 *   arPlural(2,  f) → f.two           "وقتان"
 *   arPlural(5,  f) → "5 " + f.few    "5 أوقات"
 *   arPlural(14, f) → "14 " + f.many  "14 وقتًا"
 */
export function arPlural(count, forms) {
  if (count === 1) return forms.one;
  if (count === 2) return forms.two;
  const mod = count % 100;
  if (mod >= 3 && mod <= 10) return `${count} ${forms.few}`;
  return `${count} ${forms.many}`;
}

export const SLOT_FORMS = Object.freeze({ one: 'وقت واحد', two: 'وقتان', few: 'أوقات', many: 'وقتًا' });
export const BOOKING_FORMS = Object.freeze({ one: 'حجز واحد', two: 'حجزان', few: 'حجوزات', many: 'حجزًا' });
export const APPOINTMENT_FORMS = Object.freeze({ one: 'موعد واحد', two: 'موعدان', few: 'مواعيد', many: 'موعدًا' });

export function formatPrice(amount) {
  return `${amount} ر.س`;
}

export function formatPercent(ratio) {
  return `${Math.round(ratio * 100)}%`;
}

/**
 * Folds the spelling variants people mix up when typing Arabic, so that a
 * search for "ساره" finds "سارة" and "احمد" finds "أحمد".
 */
export function normalizeArabic(input) {
  return String(input ?? '')
    .normalize('NFKC')
    .replace(/[ً-ٰٟـ]/g, '') // diacritics + tatweel
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}
