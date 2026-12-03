import { InlineKeyboard } from "grammy";
import type { TaskRow } from "./db";
import { dateLabel, addDays, todayIso, humanDate } from "./time";

export function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export const MAX_MESSAGE = 3900;

export function chunkText(text: string, limit = MAX_MESSAGE): string[] {
  if (text.length <= limit) return [text];
  const chunks: string[] = [];
  let rest = text;
  while (rest.length > limit) {
    let cut = rest.lastIndexOf("\n", limit);
    if (cut < limit * 0.5) cut = limit;
    chunks.push(rest.slice(0, cut));
    rest = rest.slice(cut).replace(/^\n+/, "");
  }
  if (rest.trim()) chunks.push(rest);
  return chunks;
}

export function taskLine(task: TaskRow, withId = true): string {
  const mark = task.done ? "✅" : "⬜";
  const id = withId ? `<code>${task.id}</code>. ` : "";
  return `${mark} ${id}<b>${esc(task.subject)}</b> — ${esc(task.text)}`;
}

/** Список ДЗ на конкретный день с кнопками. */
export function dayView(
  chatId: number,
  iso: string,
  tz: number,
  tasks: TaskRow[],
): { text: string; keyboard: InlineKeyboard } {
  const kb = new InlineKeyboard();

  if (tasks.length === 0) {
    kb.text("📅 Все ДЗ", "all").row();
    kb.text("⬅️ Сегодня", `r:${todayIso(tz)}`);
    return {
      text: `📭 На ${dateLabel(iso, tz)} записей нет.\n\nПришли текст или скриншот дневника — я разберу и сохраню.`,
      keyboard: kb,
    };
  }

  const doneCount = tasks.filter((t) => t.done).length;
  const header = `📚 <b>ДЗ на ${dateLabel(iso, tz)}</b>`;
  const progress =
    tasks.length > 0 ? `Выполнено: ${doneCount} из ${tasks.length}` : "Пусто";
  const body = tasks
    .map((t) => {
      const base = taskLine(t);
      return t.text.length > 300 ? `${base.slice(0, 320)}…` : base;
    })
    .join("\n\n");

  let text = `${header}\n<i>${progress}</i>\n\n${body}`;
  if (tasks.some((t) => !t.done)) {
    text += `\n\n<i>Нажми на задание, чтобы отметить выполнение.</i>`;
  } else {
    text += `\n\n🎉 Всё сделано, можно отдыхать!`;
  }

  const undone = tasks.filter((t) => !t.done).slice(0, 8);
  for (const t of undone) {
    kb.text(`✅ ${t.subject}`.slice(0, 60), `d:${t.id}:${iso}`).row();
  }
  if (undone.length > 0) {
    kb.text("🎯 Отметить всё", `a:${iso}`).row();
  }
  kb.text("🔄 Обновить", `r:${iso}`);
  if (iso !== todayIso(tz)) kb.text("📅 Сегодня", `r:${todayIso(tz)}`);
  kb.row().text("📋 Все ДЗ", "all");

  return { text, keyboard: kb };
}

/** Полный список невыполненных ДЗ, сгруппированный по дням. */
export function allView(
  tz: number,
  tasks: TaskRow[],
  today = todayIso(tz),
): { text: string; keyboard: InlineKeyboard } {
  const kb = new InlineKeyboard();
  if (tasks.length === 0) {
    kb.text("⬅️ Сегодня", `r:${today}`).row();
    kb.text("➕ Как добавить ДЗ", "how");
    return {
      text: "📭 Активных заданий нет.\n\nПришли текст или скриншот дневника — я разберу его и буду напоминать.",
      keyboard: kb,
    };
  }

  const byDate = new Map<string, TaskRow[]>();
  for (const t of tasks) {
    const list = byDate.get(t.due_date) ?? [];
    list.push(t);
    byDate.set(t.due_date, list);
  }

  const parts: string[] = ["📋 <b>Твои домашние задания</b>"];
  for (const [iso, list] of [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const isOverdue = iso < today;
    const title = isOverdue
      ? `⚠️ ${humanDate(iso)} — просрочено`
      : `${dateLabel(iso, tz)}`;
    parts.push(`\n<b>${title}</b>`);
    for (const t of list) parts.push(taskLine(t));
  }
  parts.push(`\n<i>Отметить: /done ID · удалить: /del ID · перенести: /move ID дата</i>`);

  kb.text("⬅️ Сегодня", `r:${today}`).row();
  kb.text("🔄 Обновить", "all");

  return { text: parts.join("\n"), keyboard: kb };
}

export function settingsView(u: {
  tz: number;
  remind_enabled: number;
  remind_time: string;
  morning_enabled: number;
  morning_time: string;
}): { text: string; keyboard: InlineKeyboard } {
  const tzLabel =
    u.tz === 180 ? "МСК (UTC+3)" : `UTC${u.tz >= 0 ? "+" : ""}${(u.tz / 60).toFixed(0)}`;

  const text = [
    "⚙️ <b>Настройки</b>",
    "",
    `🕘 Вечернее напоминание: ${u.remind_enabled ? `включено, в <b>${u.remind_time}</b>` : "выключено"}`,
    `☀️ Утренняя сводка: ${u.morning_enabled ? `включена, в <b>${u.morning_time}</b>` : "выключена"}`,
    `🌍 Часовой пояс: <b>${tzLabel}</b>`,
    "",
    "Команды:",
    "<code>/remind 19:00</code> — время вечернего напоминания",
    "<code>/remind off</code> — выключить",
    "<code>/morning 08:00</code> — утренняя сводка",
    "<code>/tz 3</code> — часовой пояс (сдвиг от UTC)",
  ].join("\n");

  const kb = new InlineKeyboard()
    .text(u.remind_enabled ? "🔕 Выключить вечер" : "🔔 Включить вечер", u.remind_enabled ? "rem:off" : "rem:on")
    .row()
    .text("17:00", "rt:17:00")
    .text("18:00", "rt:18:00")
    .text("19:00", "rt:19:00")
    .text("20:00", "rt:20:00")
    .row()
    .text(u.morning_enabled ? "🔕 Выключить утро" : "☀️ Включить утро", u.morning_enabled ? "mor:off" : "mor:on")
    .row()
    .text("07:00", "mt:07:00")
    .text("07:30", "mt:07:30")
    .text("08:00", "mt:08:00");

  return { text, keyboard: kb };
}

export function homeworkDigestText(
  title: string,
  tasks: TaskRow[],
  tz: number,
  iso: string,
): string {
  const lines = tasks.map((t) => `• <b>${esc(t.subject)}</b> — ${esc(t.text)}`);
  return `${title}\n\n${lines.join("\n")}\n\n<i>${dateLabel(iso, tz)} · отметить: /today</i>`;
}

export function tomorrowIso(tz: number): string {
  return addDays(todayIso(tz), 1);
}
