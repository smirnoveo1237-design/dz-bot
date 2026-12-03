import type { Bot } from "grammy";
import { allUsers, dueUpTo, tasksForDate as tasksOn, updateUser } from "./db";
import { nowHM, todayIso, addDays, humanDate } from "./time";
import { homeworkDigestText, esc } from "./format";

const TICK_MS = 30_000;

/**
 * Раз в 30 секунд смотрит, у кого наступило время вечернего напоминания
 * или утренней сводки, и отправляет её ровно один раз в сутки.
 */
export function startReminders(bot: Bot): void {
  const tick = async () => {
    for (const user of allUsers()) {
      const chatId = user.chat_id;
      const hm = nowHM(user.tz);
      const today = todayIso(user.tz);

      try {
        if (
          user.remind_enabled &&
          user.remind_time === hm &&
          user.last_remind_date !== today
        ) {
          updateUser(chatId, { last_remind_date: today });
          const tomorrow = addDays(today, 1);
          const due = [
            ...dueUpTo(chatId, today),
            ...tasksOn(chatId, tomorrow).filter((t) => !t.done),
          ];
          const unique = [...new Map(due.map((t) => [t.id, t])).values()];
          if (unique.length > 0) {
            const overdue = unique.filter((t) => t.due_date < today);
            const forTomorrow = unique.filter((t) => t.due_date >= today);
            const parts: string[] = [];
            if (overdue.length > 0) {
              parts.push(
                `⚠️ <b>Просрочено</b>\n` +
                  overdue
                    .map((t) => `• <b>${esc(t.subject)}</b> — ${esc(t.text)} <i>(${humanDate(t.due_date)})</i>`)
                    .join("\n"),
              );
            }
            if (forTomorrow.length > 0) {
              parts.push(
                homeworkDigestText(
                  `🔔 <b>Пора делать домашку</b>\nНа ${humanDate(tomorrow)} и ближайшие дни:`,
                  forTomorrow.slice(0, 12),
                  user.tz,
                  tomorrow,
                ),
              );
            }
            await bot.api.sendMessage(chatId, parts.join("\n\n"), {
              parse_mode: "HTML",
              link_preview_options: { is_disabled: true },
            });
          }
        }

        if (
          user.morning_enabled &&
          user.morning_time === hm &&
          user.last_morning_date !== today
        ) {
          updateUser(chatId, { last_morning_date: today });
          const todayTasks = tasksOn(chatId, today).filter((t) => !t.done);
          const overdue = dueUpTo(chatId, addDays(today, -1));
          if (todayTasks.length > 0 || overdue.length > 0) {
            const parts: string[] = [];
            if (todayTasks.length > 0) {
              parts.push(
                `<b>☀️ Доброе утро!</b> На сегодня, ${humanDate(today)}:\n\n` +
                  todayTasks
                    .map((t) => `• <b>${esc(t.subject)}</b> — ${esc(t.text)}`)
                    .join("\n"),
              );
            }
            if (overdue.length > 0) {
              parts.push(
                `⚠️ Не сделано раньше:\n` +
                  overdue
                    .map((t) => `• <b>${esc(t.subject)}</b> — ${esc(t.text)} <i>(${humanDate(t.due_date)})</i>`)
                    .join("\n"),
              );
            }
            parts.push(`<i>Открыть список: /today</i>`);
            await bot.api.sendMessage(chatId, parts.join("\n\n"), {
              parse_mode: "HTML",
              link_preview_options: { is_disabled: true },
            });
          }
        }
      } catch (err) {
        console.error(`Напоминание для ${chatId} не отправлено:`, err);
      }
    }
  };

  tick().catch((err) => console.error("Планировщик напоминаний:", err));
  const timer = setInterval(() => {
    tick().catch((err) => console.error("Планировщик напоминаний:", err));
  }, TICK_MS);
  timer.unref?.();
}
