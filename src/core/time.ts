/** Minute-resolution calendar. Tick 0 is 08:00 on 1 January of the start year. */

export const TICKS_PER_HOUR = 60;
export const TICKS_PER_DAY = 1440;
export const DAYS_PER_YEAR = 365;
export const TICKS_PER_YEAR = TICKS_PER_DAY * DAYS_PER_YEAR;
export const START_OFFSET = 8 * TICKS_PER_HOUR;

const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export interface GameDate {
  year: number;
  dayOfYear: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

export function dateAt(startYear: number, tick: number): GameDate {
  const total = tick + START_OFFSET;
  const year = startYear + Math.floor(total / TICKS_PER_YEAR);
  const inYear = total % TICKS_PER_YEAR;
  const dayOfYear = Math.floor(inYear / TICKS_PER_DAY);
  const minuteOfDay = inYear % TICKS_PER_DAY;
  let m = 0;
  let d = dayOfYear;
  while (m < 11 && d >= MONTH_DAYS[m]) { d -= MONTH_DAYS[m]; m++; }
  return { year, dayOfYear: dayOfYear + 1, month: m + 1, day: d + 1, hour: Math.floor(minuteOfDay / 60), minute: minuteOfDay % 60 };
}

export function formatYear(year: number): string {
  return year <= 0 ? `${1 - year} BCE` : year < 1000 ? `${year} CE` : String(year);
}

export function formatDate(startYear: number, tick: number): string {
  const d = dateAt(startYear, tick);
  const hh = String(d.hour).padStart(2, '0');
  const mm = String(d.minute).padStart(2, '0');
  return `${d.day} ${MONTHS[d.month - 1]} ${formatYear(d.year)}, ${hh}:${mm}`;
}

export function hourOf(tick: number): number {
  return Math.floor(((tick + START_OFFSET) % TICKS_PER_DAY) / 60);
}

export function timeOfDay(tick: number): 'day' | 'night' {
  const h = hourOf(tick);
  return h >= 6 && h < 20 ? 'day' : 'night';
}

export function absoluteDay(tick: number): number {
  return Math.floor((tick + START_OFFSET) / TICKS_PER_DAY);
}

export function formatDuration(ticks: number): string {
  if (ticks < 60) return `${ticks} min`;
  if (ticks < TICKS_PER_DAY) return `${(ticks / 60).toFixed(ticks % 60 ? 1 : 0)} h`;
  return `${(ticks / TICKS_PER_DAY).toFixed(1)} days`;
}
