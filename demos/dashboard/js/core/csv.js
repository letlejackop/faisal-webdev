/**
 * CSV export.
 *
 * `toCsv` is pure and unit-tested; `downloadTextFile` is the only DOM part.
 * The file starts with a UTF-8 BOM so Excel detects the encoding and shows
 * Arabic text correctly instead of mojibake.
 */

import { PAYMENT_BY_ID, STATUS_BY_ID } from './constants.js';
import { toInputDate } from './format.js';

const BOM = '﻿';

function escapeCell(value) {
  if (value == null) return '';
  let text = String(value);
  // Neutralise spreadsheet formulas in free text (CSV injection). Real numbers
  // are passed as numbers and are left alone, so "-25" stays a number.
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * @param {{header: string, value: (row: any) => string|number|null}[]} columns
 * @param {any[]} rows
 * @returns {string} CSV text (BOM + CRLF line endings, as Excel expects)
 */
export function toCsv(columns, rows) {
  const lines = [columns.map((column) => escapeCell(column.header)).join(',')];
  for (const row of rows) {
    lines.push(columns.map((column) => escapeCell(column.value(row))).join(','));
  }
  return BOM + lines.join('\r\n') + '\r\n';
}

/** Column set of the orders export. */
export function ordersCsv(orders, customersById) {
  const time = (iso) => {
    const d = new Date(iso);
    return `${toInputDate(d)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };
  return toCsv(
    [
      { header: 'رقم الطلب', value: (o) => o.number },
      { header: 'تاريخ الطلب', value: (o) => time(o.createdAt) },
      { header: 'العميل', value: (o) => customersById.get(o.customerId)?.name ?? '' },
      { header: 'المدينة', value: (o) => o.city },
      { header: 'الحالة', value: (o) => STATUS_BY_ID[o.status]?.label ?? o.status },
      { header: 'طريقة الدفع', value: (o) => PAYMENT_BY_ID[o.payment]?.label ?? o.payment },
      { header: 'عدد القطع', value: (o) => o.items.reduce((sum, item) => sum + item.qty, 0) },
      { header: 'المجموع الفرعي', value: (o) => o.subtotal },
      { header: 'الخصم', value: (o) => o.discount },
      { header: 'الشحن', value: (o) => o.shipping },
      { header: 'ضريبة القيمة المضافة 15%', value: (o) => o.vat },
      { header: 'الإجمالي (ر.س)', value: (o) => o.total },
    ],
    orders,
  );
}

/** Trigger a client-side download of a text file. */
export function downloadTextFile(filename, text, mime = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  // Give the browser a moment to start the download before freeing the blob.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
