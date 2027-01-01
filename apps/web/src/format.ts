/**
 * The one place for formatting dates and times. The UI is English only (ADR 0101), so the locale
 * is fixed: British English gives day-month order and a 24-hour clock.
 */
export const LOCALE = "en-GB";

const dateTimeFormat = new Intl.DateTimeFormat(LOCALE, { dateStyle: "medium", timeStyle: "short" });
const dateFormat = new Intl.DateTimeFormat(LOCALE, { dateStyle: "medium" });
// Calendar dates ("2026-03-01") have no time zone: format them as UTC so they never shift.
const calendarDateFormat = new Intl.DateTimeFormat(LOCALE, {
  dateStyle: "medium",
  timeZone: "UTC",
});
const relativeFormat = new Intl.RelativeTimeFormat(LOCALE, { numeric: "auto" });

/** A calendar date such as `"2026-03-01"`. */
export const formatCalendarDate = (value: string) =>
  calendarDateFormat.format(new Date(`${value}T00:00:00Z`));
export const formatDate = (value: Date | string) => dateFormat.format(new Date(value));
export const formatDateTime = (value: Date | string) => dateTimeFormat.format(new Date(value));

/** "5 minutes ago", "in 2 hours": distance to now in the largest fitting unit. */
export function formatRelative(value: Date | string, now = Date.now()): string {
  const seconds = (new Date(value).getTime() - now) / 1000;
  const abs = Math.abs(seconds);
  if (abs < 45) return relativeFormat.format(0, "second");
  if (abs < 45 * 60) return relativeFormat.format(Math.round(seconds / 60), "minute");
  if (abs < 22 * 3600) return relativeFormat.format(Math.round(seconds / 3600), "hour");
  return relativeFormat.format(Math.round(seconds / 86400), "day");
}

/** An amount stored in minor units: `formatMoney(129990, "EUR")` → "€1,299.90". */
export function formatMoney(minor: number, currency: string): string {
  const format = new Intl.NumberFormat(LOCALE, { style: "currency", currency });
  return format.format(minor / 10 ** (format.resolvedOptions().maximumFractionDigits ?? 2));
}

const curveTimeFormats = {
  day: new Intl.DateTimeFormat(LOCALE, { hour: "2-digit", minute: "2-digit" }),
  week: new Intl.DateTimeFormat(LOCALE, { weekday: "short", day: "numeric" }),
  year: new Intl.DateTimeFormat(LOCALE, { month: "short" }),
};
/** A point in time on the axis of a curve over a day, a week or a year. */
export const formatCurveTime = (value: number, range: keyof typeof curveTimeFormats) =>
  curveTimeFormats[range].format(value);

const lengthFormat = new Intl.NumberFormat(LOCALE, {
  style: "unit",
  unit: "meter",
  maximumFractionDigits: 2,
});
/** A length stored in centimetres: `formatLength(250)` → "2.5 m". */
export const formatLength = (centimetres: number) => lengthFormat.format(centimetres / 100);

const numberFormat = new Intl.NumberFormat(LOCALE);
/** A count: `formatNumber(65536)` → "65,536". */
export const formatNumber = (value: number | bigint) => numberFormat.format(value);

export const formatPercent = (value: number) => `${Math.round(value)} %`;

const byteFormat = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 1 });
/** An amount of data in steps of 1024: `formatBytes(1536)` → "1.5 KB". */
export function formatBytes(bytes: number): string {
  const units = ["B", "KB", "MB", "GB", "TB", "PB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${byteFormat.format(value)} ${units[unit]}`;
}

export const formatRate = (bytesPerSecond: number) => `${formatBytes(bytesPerSecond)}/s`;
