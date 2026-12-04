/**
 * Input validation — pure functions returning { ok, value, error }.
 * Error messages are user-facing Arabic copy.
 */

export const NOTES_MAX = 300;
export const NAME_MAX = 60;
export const REMINDER_IDS = Object.freeze(['sms', 'whatsapp', 'none']);

const ARABIC_INDIC_ZERO = 0x0660;
const PERSIAN_ZERO = 0x06f0;

/** Converts Arabic-Indic (٠-٩) and Persian (۰-۹) digits to Western digits. */
export function normalizeDigits(input) {
  return String(input ?? '').replace(/[٠-٩۰-۹]/g, (ch) => {
    const code = ch.charCodeAt(0);
    return String(code - (code >= PERSIAN_ZERO ? PERSIAN_ZERO : ARABIC_INDIC_ZERO));
  });
}

/**
 * Brings the common ways of typing a Saudi mobile to the canonical 05XXXXXXXX:
 * spaces / dashes are dropped and the +966, 00966 or 966 prefix becomes a leading 0.
 */
export function normalizeMobile(input) {
  let digits = normalizeDigits(input).replace(/[\s\-().‎‏]/g, '');
  if (digits.startsWith('+')) digits = digits.slice(1);
  if (digits.startsWith('00966')) digits = digits.slice(5);
  else if (digits.startsWith('966')) digits = digits.slice(3);
  if (/^5\d{8}$/.test(digits)) digits = `0${digits}`;
  return digits;
}

export function validateMobile(input, { required = true } = {}) {
  const value = normalizeMobile(input);
  if (value === '') {
    return required
      ? { ok: false, value, error: 'أدخل رقم الجوال لنتمكن من تأكيد موعدك.' }
      : { ok: true, value };
  }
  if (!/^05\d{8}$/.test(value)) {
    return { ok: false, value, error: 'رقم الجوال يتكوّن من 10 أرقام ويبدأ بـ 05، مثل 05XXXXXXXX.' };
  }
  return { ok: true, value };
}

export function validateName(input) {
  const value = String(input ?? '').replace(/\s+/g, ' ').trim();
  if (value === '') return { ok: false, value, error: 'اكتب الاسم الكامل لنسجّل الموعد باسمك.' };
  if (/\d/.test(normalizeDigits(value)) || !/^[\p{L}\p{M}\s.'’-]+$/u.test(value)) {
    return { ok: false, value, error: 'يُكتب الاسم بالحروف فقط، بدون أرقام أو رموز.' };
  }
  const letters = value.replace(/[^\p{L}]/gu, '');
  if (letters.length < 3) return { ok: false, value, error: 'الاسم قصير جدًا — اكتب الاسم الأول واسم العائلة.' };
  if (value.length > NAME_MAX) return { ok: false, value, error: `الاسم طويل جدًا — الحد الأقصى ${NAME_MAX} حرفًا.` };
  return { ok: true, value };
}

export function validateNotes(input) {
  const value = String(input ?? '').trim();
  if (value.length > NOTES_MAX) {
    return { ok: false, value, error: `الملاحظات طويلة — الحد الأقصى ${NOTES_MAX} حرف.` };
  }
  return { ok: true, value };
}

export function validateReminder(input) {
  return REMINDER_IDS.includes(input)
    ? { ok: true, value: input }
    : { ok: false, value: 'sms', error: 'اختر طريقة التذكير.' };
}

/** Accepts "nq-ab123", "NQAB123" or "ab123" and returns "NQ-AB123". */
export function normalizeReference(input) {
  const compact = normalizeDigits(input).toUpperCase().replace(/[^A-Z0-9]/g, '');
  const code = compact.startsWith('NQ') && compact.length > 5 ? compact.slice(2) : compact;
  return code ? `NQ-${code}` : '';
}

export function validateReference(input) {
  const value = normalizeReference(input);
  if (value === '') return { ok: false, value, error: 'أدخل رقم المرجع الذي ظهر لك بعد تأكيد الحجز.' };
  if (!/^NQ-[A-Z0-9]{5}$/.test(value)) {
    return { ok: false, value, error: 'رقم المرجع يبدأ بـ NQ ويليه 5 أحرف أو أرقام، مثل NQ-AB123.' };
  }
  return { ok: true, value };
}

/**
 * Validates the whole patient form at once.
 * @returns {{ok: boolean, values: {name, mobile, notes, reminder}, errors: Record<string,string>}}
 */
export function validatePatientForm(form, { mobileRequired = true } = {}) {
  const checks = {
    name: validateName(form?.name),
    mobile: validateMobile(form?.mobile, { required: mobileRequired }),
    notes: validateNotes(form?.notes),
    reminder: validateReminder(form?.reminder ?? 'sms'),
  };
  const errors = {};
  const values = {};
  for (const [field, result] of Object.entries(checks)) {
    values[field] = result.value;
    if (!result.ok) errors[field] = result.error;
  }
  return { ok: Object.keys(errors).length === 0, values, errors };
}
