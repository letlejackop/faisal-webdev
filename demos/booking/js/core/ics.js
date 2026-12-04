/**
 * iCalendar (RFC 5545) export for a single booking — pure string building.
 *
 * The event is written in clinic local time with an explicit VTIMEZONE
 * (Asia/Riyadh has a fixed +03:00 offset), so it lands at the right hour in
 * any calendar app regardless of the visitor's own time zone.
 */

import { pad2, parseDateStr } from './time.js';

const CRLF = '\r\n';

/** Escapes a TEXT value: backslash, semicolon, comma and line breaks. */
export function escapeICSText(value) {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

function utf8Length(codePoint) {
  if (codePoint < 0x80) return 1;
  if (codePoint < 0x800) return 2;
  if (codePoint < 0x10000) return 3;
  return 4;
}

/**
 * Folds a content line so that no physical line exceeds 75 octets, never
 * splitting a multi-byte character (Arabic letters take 2 bytes in UTF-8).
 */
export function foldICSLine(line) {
  const parts = [];
  let current = '';
  let size = 0;
  let limit = 75;
  for (const char of line) {
    const bytes = utf8Length(char.codePointAt(0));
    if (size + bytes > limit) {
      parts.push(current);
      current = '';
      size = 0;
      limit = 74; // continuation lines start with one space
    }
    current += char;
    size += bytes;
  }
  parts.push(current);
  return parts.join(`${CRLF} `);
}

/** "2026-12-06", 630 → "20261206T103000" */
export function formatICSLocal(dateStr, minutes) {
  const { y, m, d } = parseDateStr(dateStr);
  return `${y}${pad2(m)}${pad2(d)}T${pad2(Math.floor(minutes / 60))}${pad2(minutes % 60)}00`;
}

/** Absolute instant → "20261204T101500Z" */
export function formatICSUTC(instant) {
  return `${instant.getUTCFullYear()}${pad2(instant.getUTCMonth() + 1)}${pad2(instant.getUTCDate())}`
    + `T${pad2(instant.getUTCHours())}${pad2(instant.getUTCMinutes())}${pad2(instant.getUTCSeconds())}Z`;
}

function offsetToICS(minutes) {
  const sign = minutes < 0 ? '-' : '+';
  const abs = Math.abs(minutes);
  return `${sign}${pad2(Math.floor(abs / 60))}${pad2(abs % 60)}`;
}

/**
 * @param {object} args
 * @param {object} args.booking  { ref, date, start, duration, reminder, revision }
 * @param {object} args.service  { name }
 * @param {object} args.doctor   { name }
 * @param {object} args.clinic   { name, address, timezone, utcOffsetMinutes }
 * @param {Date}   [args.now]    stamp for DTSTAMP
 * @returns {string} a complete VCALENDAR document with CRLF line endings
 */
export function buildICS({ booking, service, doctor, clinic, now = new Date() }) {
  const offset = offsetToICS(clinic.utcOffsetMinutes);
  const end = booking.start + booking.duration;
  const description = [
    `الخدمة: ${service.name}`,
    `الطبيب: ${doctor.name}`,
    `رقم المرجع: ${booking.ref}`,
    'عرض تجريبي — هذا الموعد غير حقيقي.',
  ].join('\n');

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Naqaa Clinics Demo//Booking//AR',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VTIMEZONE',
    `TZID:${clinic.timezone}`,
    'BEGIN:STANDARD',
    'DTSTART:19700101T000000',
    `TZOFFSETFROM:${offset}`,
    `TZOFFSETTO:${offset}`,
    'TZNAME:AST',
    'END:STANDARD',
    'END:VTIMEZONE',
    'BEGIN:VEVENT',
    `UID:${booking.ref}@naqaa-demo.example`,
    `DTSTAMP:${formatICSUTC(now)}`,
    `SEQUENCE:${booking.revision ?? 0}`,
    `DTSTART;TZID=${clinic.timezone}:${formatICSLocal(booking.date, booking.start)}`,
    `DTEND;TZID=${clinic.timezone}:${formatICSLocal(booking.date, end)}`,
    `SUMMARY:${escapeICSText(`${service.name} — ${clinic.name}`)}`,
    `DESCRIPTION:${escapeICSText(description)}`,
    `LOCATION:${escapeICSText(`${clinic.name}، ${clinic.address}`)}`,
    'STATUS:CONFIRMED',
    'TRANSP:OPAQUE',
  ];

  if (booking.reminder !== 'none') {
    lines.push(
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${escapeICSText(`تذكير: موعدك في ${clinic.name}`)}`,
      'TRIGGER:-PT2H',
      'END:VALARM',
    );
  }

  lines.push('END:VEVENT', 'END:VCALENDAR');
  return lines.map(foldICSLine).join(CRLF) + CRLF;
}

export function icsFileName(booking) {
  return `naqaa-${booking.ref}.ics`;
}
