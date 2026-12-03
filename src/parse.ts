import { isoFromParts, parseIso, addDays } from "./time";

export type ParsedTask = { subject: string; text: string };

export type ParseResult = {
  dateIso: string | null;
  tasks: ParsedTask[];
  /** Текст после нормализации — его показываем, если ничего не распознали. */
  cleaned: string;
};

/** Названия предметов, которые встречаются в электронных дневниках. */
const KNOWN_SUBJECTS = [
  "математика",
  "алгебра",
  "геометрия",
  "вероятность и статистика",
  "русский язык",
  "русский родной язык",
  "родной язык",
  "родная литература",
  "литература",
  "литературное чтение",
  "чтение",
  "окружающий мир",
  "история",
  "всеобщая история",
  "история россии",
  "обществознание",
  "география",
  "биология",
  "физика",
  "химия",
  "информатика",
  "информатика и икт",
  "английский язык",
  "английский",
  "немецкий язык",
  "немецкий",
  "французский язык",
  "французский",
  "испанский язык",
  "китайский язык",
  "второй иностранный язык",
  "иностранный язык",
  "технология",
  "труд",
  "музыка",
  "изо",
  "изобразительное искусство",
  "рисование",
  "искусство",
  "мхк",
  "физкультура",
  "физическая культура",
  "обж",
  "основы безопасности жизнедеятельности",
  "астрономия",
  "экономика",
  "право",
  "экология",
  "естествознание",
  "черчение",
  "риторика",
  "финансовая грамотность",
  "проект",
  "индивидуальный проект",
  "классный час",
  "разговоры о важном",
  "родной язык и литература",
];

const STOP_LINES = new Set([
  "домашнее задание",
  "домашние задания",
  "домашняя работа",
  "задание",
  "задания",
  "дз",
  "д/з",
  "домашка",
  "дневник",
  "дневник.ру",
  "дневник ру",
  "мэш",
  "элжур",
  "сетевой город",
  "расписание",
  "расписание уроков",
  "нет",
  "нет задания",
  "нет домашнего задания",
  "нет дз",
  "-",
  "—",
]);

const HEADER_RE =
  /^(дневник(\.?ру)?|мэш|московская электронная школа|сетевой город|элжур|домашние задания|домашнее задание|расписание|класс|ученик|ученица|фгос|гимназия|школа|лицей)(?=\s|$|[:.,;!?])/i;

/** В строке есть упоминание ДЗ (без учёта регистра) */
const HW_WORD_RE = /домашн[а-яё]*\s+задани[а-яё]*/i;

const HW_PREFIX_RE =
  /^(?:домашнее\s+задание|домашние\s+задания|домашняя\s+работа|д\/?з|дз|домашка|задание|homework)\s*[:\-–—]?\s*/i;

function normalizeText(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(/\u00a0/g, " ")
    .replace(/[\u00ad\u200b-\u200d\ufeff]/g, "")
    .replace(/[«»„“”]/g, '"')
    .replace(/\t/g, " ")
    .replace(/[ ]{2,}/g, " ");
}

function cleanLine(line: string): string {
  return line
    .replace(/^[\s•·▪◦|>*\-–—]+/, "")
    .replace(/[\s|]+$/, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

const INLINE_HW_RE =
  /^(.{2,50}?)\s*[:\-–—]?\s*(?:домашнее\s+задание|домашние\s+задания|домашняя\s+работа|д\/?з|дз|домашка|задание)\s*[:\-–—]\s*(.+)$/i;

/** Убираем класс из названия предмета: "Математика 5А" → "Математика". */
function stripClass(subject: string): string {
  return subject.replace(/\s+\d{1,2}\s*[-–]?\s*[А-ЯЁA-Z]?\s*$/u, "").trim();
}

function normalizeSubjectName(name: string): string {
  const clean = name.replace(/[:;.,]+$/, "").trim();
  const lower = clean.toLowerCase();
  const known = KNOWN_SUBJECTS.find(
    (s) => lower === s || lower.startsWith(`${s} `) || lower.startsWith(`${s}(`),
  );
  if (known) {
    // Сохраняем уточнение из скобок: "Математика (алгебра)"
    const rest = clean.slice(known.length).trim();
    if (rest.startsWith("(") && rest.endsWith(")")) return clean;
    return clean;
  }
  return clean;
}

function isKnownSubject(line: string): boolean {
  const withoutClass = stripClass(line).replace(/[:;.,]+$/, "").trim();
  if (!withoutClass || withoutClass.length > 60) return false;
  const lower = withoutClass.toLowerCase();
  if (STOP_LINES.has(lower)) return false;
  if (/\d/.test(withoutClass)) return false;
  return KNOWN_SUBJECTS.some(
    (s) => lower === s || lower.startsWith(`${s} `) || lower.startsWith(`${s}(`),
  );
}

function isHeaderLine(line: string): boolean {
  const lower = line.toLowerCase();
  if (HEADER_RE.test(line)) return true;
  if (STOP_LINES.has(lower)) return true;
  // строки-даты и дни недели
  if (
    /^(понедельник|вторник|среда|четверг|пятница|суббота|воскресенье)[,.\s]/i.test(line)
  ) {
    return true;
  }
  if (/^\d{1,2}\s+(января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)/i.test(line)) {
    return true;
  }
  if (/^(января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)\s+\d{1,2}/i.test(line)) {
    return true;
  }
  // "Домашние задания на 2 декабря"
  if (HW_WORD_RE.test(line) && line.length < 80) return true;
  if (/^\d{1,2}[./]\d{1,2}([./]\d{2,4})?$/.test(line)) return true;
  return false;
}

const MONTH_BY_NAME: Record<string, number> = {
  январ: 1,
  феврал: 2,
  март: 3,
  апрел: 4,
  ма: 5,
  июн: 6,
  июл: 7,
  август: 8,
  сентябр: 9,
  октябр: 10,
  ноябр: 11,
  декабр: 12,
};

function monthFromWord(word: string): number | null {
  const w = word.toLowerCase().replace(/[.,]/g, "");
  if (w === "мая" || w === "май") return 5;
  const key = Object.keys(MONTH_BY_NAME)
    .sort((a, b) => b.length - a.length)
    .find((k) => w.startsWith(k));
  return key ? MONTH_BY_NAME[key] : null;
}

/** Ищем дату, на которую задано ДЗ. */
export function findDate(text: string, todayIso: string): string | null {
  const currentYear = Number(todayIso.slice(0, 4));

  const makeIso = (day: number, month: number, year?: number): string | null => {
    if (!day || !month || day < 1 || day > 31 || month < 1 || month > 12) return null;
    let y = year ?? currentYear;
    if (y < 100) y += 2000;
    let iso = isoFromParts(y, month, day);
    // Дата без года: если она сильно в прошлом — значит, это следующий год
    if (!year) {
      const diff = (Date.parse(`${todayIso}T00:00:00Z`) - Date.parse(`${iso}T00:00:00Z`)) / 86_400_000;
      if (diff > 60) iso = isoFromParts(y + 1, month, day);
      if (diff < -300) iso = isoFromParts(y - 1, month, day);
    }
    return iso;
  };

  // 1) "на 2 декабря", "на 2 декабря 2026"
  const ruDate = /(\d{1,2})\s+([а-яё]+)(?:\s+(\d{4}))?/gi;
  let best: { iso: string; score: number } | null = null;

  for (const m of text.matchAll(ruDate)) {
    const day = Number(m[1]);
    const month = monthFromWord(m[2] ?? "");
    if (!month) continue;
    const iso = makeIso(day, month, m[3] ? Number(m[3]) : undefined);
    if (!iso) continue;
    const before = text.slice(Math.max(0, (m.index ?? 0) - 6), m.index ?? 0).toLowerCase();
    const score = /на\s*$/.test(before) || /к\s*$/.test(before) ? 2 : 1;
    if (!best || score > best.score) best = { iso, score };
  }

  // 2) "02.12" / "02.12.2026"
  const numDate = /(\d{1,2})[.\/](\d{1,2})(?:[.\/](\d{2,4}))?/g;
  for (const m of text.matchAll(numDate)) {
    const day = Number(m[1]);
    const month = Number(m[2]);
    if (day < 1 || day > 31 || month < 1 || month > 12) continue;
    const iso = makeIso(day, month, m[3] ? Number(m[3]) : undefined);
    if (!iso) continue;
    // Числа с годом вперёд считаем более вероятной датой
    const score = m[3] ? 2 : 1;
    if (!best || score > best.score) best = { iso, score };
  }

  return best?.iso ?? null;
}

function joinText(lines: string[]): string {
  const seen = new Set<string>();
  const parts: string[] = [];
  for (const line of lines) {
    const t = cleanLine(line).replace(/^[:\-–—]\s*/, "");
    if (!t || t.length < 2) continue;
    const key = t.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    parts.push(t);
  }
  return parts.join(" ").replace(/\s{2,}/g, " ").trim();
}

export function parseHomework(raw: string, todayIso: string): ParseResult {
  const normalized = normalizeText(raw);
  const lines = normalized.split("\n").map(cleanLine).filter((l) => l.length > 0);

  const dateIso = findDate(normalized, todayIso);

  type Group = { subject: string | null; lines: string[] };
  const groups: Group[] = [];
  let current: Group = { subject: null, lines: [] };

  const flush = () => {
    if (current.lines.length > 0 || current.subject) groups.push(current);
  };

  for (const line of lines) {
    // "Математика ДЗ: № 12" / "Алгебра — домашнее задание: ..."
    const inline = line.match(INLINE_HW_RE);
    if (inline) {
      const subject = cleanSubjectHead(inline[1]!);
      if (isKnownSubject(subject)) {
        flush();
        current = { subject: normalizeSubjectName(subject), lines: [inline[2]!.trim()] };
        continue;
      }
    }

    // "Физика на 12.12: параграф 5"
    const colon = line.match(/^([^:]{2,50}):\s*(.+)$/);
    if (colon) {
      const subject = cleanSubjectHead(colon[1]!);
      if (isKnownSubject(subject)) {
        flush();
        current = { subject: normalizeSubjectName(subject), lines: [colon[2]!.trim()] };
        continue;
      }
    }

    if (isHeaderLine(line)) {
      // Заголовок может содержать само задание: "Домашнее задание: № 5"
      const rest = line.replace(/^.*?домашн[а-яё]*\s+задани[а-яё]*\s*[:\-–—]?\s*/i, "").trim();
      if (rest && rest.toLowerCase() !== line.toLowerCase() && !/^на\s/i.test(rest)) {
        current.lines.push(rest);
      }
      continue;
    }

    const withoutPrefix = line.replace(HW_PREFIX_RE, "").trim();
    const hadPrefix = withoutPrefix !== line;
    const subjectCandidate = stripClass(hadPrefix ? withoutPrefix : line);

    if (!hadPrefix && isKnownSubject(subjectCandidate)) {
      flush();
      current = { subject: normalizeSubjectName(subjectCandidate), lines: [] };
      continue;
    }

    if (hadPrefix) {
      // "Домашнее задание: ..." — текст того же предмета
      if (withoutPrefix) current.lines.push(withoutPrefix);
      continue;
    }

    current.lines.push(line);
  }
  flush();

  const tasks: ParsedTask[] = [];
  const orphans: string[] = [];

  for (const group of groups) {
    const text = joinText(group.lines);
    if (group.subject && text) {
      tasks.push({ subject: truncate(group.subject, 60), text: truncate(text, 900) });
    } else if (text) {
      orphans.push(text);
    }
  }

  if (tasks.length === 0) {
    // Ничего структурированного не нашли — отдаём весь текст одной заметкой
    const whole = joinText(lines);
    const fallback = whole.length > 0 ? whole : normalized.trim();
    if (fallback) {
      tasks.push({ subject: "Заметка", text: truncate(fallback, 1200) });
    }
  } else if (orphans.length > 0) {
    const extra = orphans.join(" ").trim();
    if (extra && extra.length > 3) {
      tasks.push({ subject: "Заметка", text: truncate(extra, 600) });
    }
  }

  return { dateIso, tasks, cleaned: normalized.trim() };
}

/** "Физика на 12.12" → "Физика" */
function cleanSubjectHead(head: string): string {
  return stripClass(head)
    .replace(/\s+на\s+\d.*$/i, "")
    .replace(/[:;.,]+$/, "")
    .trim();
}

function truncate(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`;
}

/** Человеческая дата из ISO-строки, заданной пользователем: 05.12 / 5 декабря */
export function parseUserDate(input: string, todayIso: string): string | null {
  const t = input.trim().toLowerCase();
  if (!t) return null;
  if (t === "сегодня") return todayIso;
  if (t === "завтра") return addDays(todayIso, 1);
  if (t === "послезавтра") return addDays(todayIso, 2);

  const num = t.match(/^(\d{1,2})[.\/](\d{1,2})(?:[.\/](\d{2,4}))?$/);
  if (num) {
    let year = num[3] ? Number(num[3]) : Number(todayIso.slice(0, 4));
    if (year < 100) year += 2000;
    const iso = isoFromParts(year, Number(num[2]), Number(num[1]));
    return Number.isNaN(Date.parse(`${iso}T00:00:00Z`)) ? null : iso;
  }

  const ru = t.match(/^(\d{1,2})\s+([а-яё]+)$/);
  if (ru) {
    const month = monthFromWord(ru[2] ?? "");
    if (!month) return null;
    const year = Number(todayIso.slice(0, 4));
    let iso = isoFromParts(year, month, Number(ru[1]));
    const diff = (Date.parse(`${todayIso}T00:00:00Z`) - Date.parse(`${iso}T00:00:00Z`)) / 86_400_000;
    if (diff > 60) iso = isoFromParts(year + 1, month, Number(ru[1]));
    return iso;
  }

  return null;
}

export function shiftTaskDate(iso: string, days: number): string {
  const { y, m, d } = parseIso(iso);
  const base = new Date(Date.UTC(y, m - 1, d));
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}
