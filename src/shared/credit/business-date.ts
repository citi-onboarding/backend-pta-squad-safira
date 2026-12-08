// DistriLux works on Recife time: "today" for due dates is the calendar date
// there, whatever the server's time zone.
const BUSINESS_TIME_ZONE = "America/Recife";
const MILLISECONDS_PER_DAY = 86_400_000;

// The en-CA locale formats dates as YYYY-MM-DD.
const dateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: BUSINESS_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Calendar date (YYYY-MM-DD) of `now` in America/Recife. */
export function businessDate(now: Date): string {
  return dateFormatter.format(now);
}

export function toDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function toUtcDate(date: string): Date {
  return new Date(`${date}T00:00:00Z`);
}

/** Whole days from one calendar date (YYYY-MM-DD) to another. */
export function daysBetween(from: string, to: string): number {
  return Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
      MILLISECONDS_PER_DAY,
  );
}

/**
 * Adds business days (Monday to Friday, holidays not counted) to a calendar
 * date (YYYY-MM-DD). Counting starts on the next business day, so from a
 * Saturday the first business day is Monday.
 */
export function addBusinessDays(date: string, days: number): string {
  const result = toUtcDate(date);
  let remaining = days;
  while (remaining > 0) {
    result.setUTCDate(result.getUTCDate() + 1);
    const weekday = result.getUTCDay();
    if (weekday !== 0 && weekday !== 6) {
      remaining -= 1;
    }
  }
  return toDateOnly(result);
}

/** Adds calendar days (negative to go back) to a calendar date (YYYY-MM-DD). */
export function addDays(date: string, days: number): string {
  const result = toUtcDate(date);
  result.setUTCDate(result.getUTCDate() + days);
  return toDateOnly(result);
}
