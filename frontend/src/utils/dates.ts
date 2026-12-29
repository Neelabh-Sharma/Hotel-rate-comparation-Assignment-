const DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

export interface ParsedDate {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
}

export interface MonthRef {
  year: number;
  monthIndex: number; // 0-11
}

export function toDateString(year: number, monthIndex: number, day: number): string {
  const yyyy = String(year).padStart(4, '0');
  const mm = String(monthIndex + 1).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function parseDateString(value: string): ParsedDate | null {
  const match = DATE_REGEX.exec(value);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

export function getTodayLocal(): string {
  const now = new Date();
  return toDateString(now.getFullYear(), now.getMonth(), now.getDate());
}

export function addDays(dateStr: string, days: number): string {
  const parsed = parseDateString(dateStr);
  if (!parsed) {
    return dateStr;
  }
  const date = new Date(parsed.year, parsed.month - 1, parsed.day + days);
  return toDateString(date.getFullYear(), date.getMonth(), date.getDate());
}

export function getMonthRefFromDate(dateStr: string): MonthRef {
  const parsed = parseDateString(dateStr);
  if (!parsed) {
    const now = new Date();
    return { year: now.getFullYear(), monthIndex: now.getMonth() };
  }
  return { year: parsed.year, monthIndex: parsed.month - 1 };
}

export function addMonths(ref: MonthRef, delta: number): MonthRef {
  const date = new Date(ref.year, ref.monthIndex + delta, 1);
  return { year: date.getFullYear(), monthIndex: date.getMonth() };
}

export function compareMonth(a: MonthRef, b: MonthRef): number {
  if (a.year !== b.year) {
    return a.year - b.year;
  }
  return a.monthIndex - b.monthIndex;
}

export function calculateNights(checkIn: string, checkOut: string): number {
  const start = parseDateString(checkIn);
  const end = parseDateString(checkOut);
  if (!start || !end) {
    return 0;
  }
  const startUtc = Date.UTC(start.year, start.month - 1, start.day);
  const endUtc = Date.UTC(end.year, end.month - 1, end.day);
  const diff = Math.round((endUtc - startUtc) / 86_400_000);
  return diff > 0 ? diff : 0;
}

export function formatShortDate(dateStr: string): string {
  const parsed = parseDateString(dateStr);
  if (!parsed) {
    return '';
  }
  const utcDate = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day));
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(utcDate);
}

export function formatAccessibleDate(dateStr: string): string {
  const parsed = parseDateString(dateStr);
  if (!parsed) {
    return dateStr;
  }
  const utcDate = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day));
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(utcDate);
}

export function formatMonthYear(ref: MonthRef): string {
  const utcDate = new Date(Date.UTC(ref.year, ref.monthIndex, 1));
  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(utcDate);
}

export function buildMonthCells(ref: MonthRef): Array<string | null> {
  const firstDayOfWeek = new Date(Date.UTC(ref.year, ref.monthIndex, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(ref.year, ref.monthIndex + 1, 0)).getUTCDate();
  const cells: Array<string | null> = [];

  for (let i = 0; i < firstDayOfWeek; i += 1) {
    cells.push(null);
  }
  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push(toDateString(ref.year, ref.monthIndex, day));
  }
  return cells;
}

export function getThisWeekendRange(todayStr: string = getTodayLocal()): {
  checkIn: string;
  checkOut: string;
} {
  const parsed = parseDateString(todayStr);
  if (!parsed) {
    const fallback = getTodayLocal();
    return { checkIn: addDays(fallback, 1), checkOut: addDays(fallback, 3) };
  }
  const dayOfWeek = new Date(parsed.year, parsed.month - 1, parsed.day).getDay(); // 0=Sun..6=Sat
  if (dayOfWeek === 5) {
    return { checkIn: todayStr, checkOut: addDays(todayStr, 2) };
  }
  if (dayOfWeek === 6) {
    return { checkIn: todayStr, checkOut: addDays(todayStr, 1) };
  }
  const daysUntilFriday = dayOfWeek === 0 ? 5 : 5 - dayOfWeek;
  const checkIn = addDays(todayStr, daysUntilFriday);
  return { checkIn, checkOut: addDays(checkIn, 2) };
}
