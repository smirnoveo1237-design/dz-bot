export const MONTHS_GEN = [
  "января",
  "февраля",
  "марта",
  "апреля",
  "мая",
  "июня",
  "июля",
  "августа",
  "сентября",
  "октября",
  "ноября",
  "декабря",
];

export const MONTHS_NOM = [
  "январь",
  "февраль",
  "март",
  "апрель",
  "май",
  "июнь",
  "июль",
  "август",
  "сентябрь",
  "октябрь",
  "ноябрь",
  "декабрь",
];

const WEEKDAYS_SHORT = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];

/** "Сейчас" в часовом поясе пользователя (сдвинутые UTC-компоненты). */
function shifted(tzMinutes: number): Date {
  return new Date(Date.now() + tzMinutes * 60_000);
}

export function todayIso(tzMinutes: number): string {
  return shifted(tzMinutes).toISOString().slice(0, 10);
}

export function nowHM(tzMinutes: number): string {
  return shifted(tzMinutes).toISOString().slice(11, 16);
}

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function isoFromParts(year: number, month1: number, day: number): string {
  const mm = String(month1).padStart(2, "0");
  const dd = String(day).padStart(2, "0");
  return `${year}-${mm}-${dd}`;
}

export function parseIso(iso: string): { y: number; m: number; d: number } {
  const [y, m, d] = iso.split("-").map(Number);
  return { y, m, d };
}

export function isSunday(iso: string): boolean {
  return new Date(`${iso}T00:00:00Z`).getUTCDay() === 0;
}

export function humanDate(iso: string): string {
  const { y, m, d } = parseIso(iso);
  return `${d} ${MONTHS_GEN[m - 1] ?? ""}${y !== new Date().getUTCFullYear() ? ` ${y}` : ""}`;
}

export function weekdayShort(iso: string): string {
  return WEEKDAYS_SHORT[new Date(`${iso}T00:00:00Z`).getUTCDay()] ?? "";
}

export function relativeLabel(iso: string, tzMinutes: number): string {
  const today = todayIso(tzMinutes);
  if (iso === today) return "сегодня";
  if (iso === addDays(today, 1)) return "завтра";
  if (iso === addDays(today, -1)) return "вчера";
  return "";
}

/** "2 декабря, вт · сегодня" */
export function dateLabel(iso: string, tzMinutes: number): string {
  const rel = relativeLabel(iso, tzMinutes);
  return `${humanDate(iso)}, ${weekdayShort(iso)}${rel ? ` · ${rel}` : ""}`;
}

/** Проверка формата ЧЧ:ММ */
export function isValidHM(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}
