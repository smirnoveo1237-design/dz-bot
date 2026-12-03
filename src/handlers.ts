import { Bot, InlineKeyboard, type Context } from "grammy";
import {
  addTask,
  clearAll,
  clearDone,
  completeAll,
  deleteTask,
  getUser,
  moveTask,
  pendingAllTasks,
  pendingCount,
  setDone,
  stats,
  tasksForDate,
  updateUser,
} from "./db";
import { parseHomework, parseUserDate } from "./parse";
import { downloadTelegramFile, recognizeImage } from "./ocr";
import { allView, chunkText, dayView, esc, settingsView, tomorrowIso } from "./format";
import { dateLabel, isValidHM, todayIso } from "./time";

const HELP = [
  "<b>Что я умею</b>",
  "",
  "📸 Пришли <b>скриншот или фото</b> страницы электронного дневника с домашним заданием — я распознаю текст, разложу по предметам и пришлю списком.",
  "✍️ Или просто <b>напиши текстом</b> (можно скопировать из дневника) — разберу так же.",
  "",
  "<b>Команды</b>",
  "/today — ДЗ на сегодня (и отметки о выполнении)",
  "/tomorrow — ДЗ на завтра",
  "/all — все активные задания",
  "/done 12 — отметить выполненным",
  "/del 12 — удалить задание",
  "/move 12 05.12 — перенести на другую дату",
  "/settings — напоминания и часовой пояс",
  "/remind 19:00 — во сколько напоминать",
  "/remind off — выключить напоминания",
  "/morning 08:00 — утренняя сводка",
  "/clear — очистить выполненные",
  "",
  "<i>Совет: скриншот делай так, чтобы были видны названия предметов и строки «Домашнее задание».</i>",
].join("\n");

const PHOTO_HINT =
  "📷 Пришли скриншот дневника <b>как фото</b> или <b>файлом-картинкой</b> — распознаю и пришлю текстом.\n\n" +
  "Если на фото плохо видно, можно просто написать ДЗ текстом.";

async function safeEdit(ctx: Context, text: string, keyboard?: InlineKeyboard): Promise<void> {
  try {
    await ctx.editMessageText(text, {
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
      reply_markup: keyboard,
    });
  } catch (err) {
    const msg = String((err as Error)?.message ?? err);
    if (!msg.includes("message is not modified")) throw err;
  }
}

/** Сохраняет распознанные задания и отправляет пользователю список. */
async function ingest(
  ctx: Context,
  rawText: string,
  source: "text" | "photo",
  meta?: { confidence?: number },
): Promise<void> {
  const chatId = ctx.chat!.id;
  const user = getUser(chatId);
  const today = todayIso(user.tz);

  const parsed = parseHomework(rawText, today);
  if (parsed.tasks.length === 0 || rawText.trim().length < 3) {
    await ctx.reply(
      "🤔 Не разобрал домашнее задание.\n\nПришли текст понятнее или скриншот дневника, где видны предмет и задание.",
    );
    return;
  }

  const due = parsed.dateIso ?? today;
  let added = 0;
  let duplicates = 0;
  for (const task of parsed.tasks) {
    const res = addTask(chatId, task, due, source);
    if (res === "added") added += 1;
    else duplicates += 1;
  }

  const tasks = tasksForDate(chatId, due);
  const view = dayView(chatId, due, user.tz, tasks);

  const notes: string[] = [];
  if (added > 0) notes.push(`✅ Новых заданий: ${added}`);
  if (duplicates > 0) notes.push(`♻️ Уже было: ${duplicates}`);
  if (meta?.confidence !== undefined && meta.confidence < 55) {
    notes.push(`⚠️ Распознавание нечёткое (${meta.confidence}%) — проверь текст.`);
  }
  if (parsed.dateIso === null) {
    notes.push(`📅 Дата не найдена, поставил на сегодня (${dateLabel(due, user.tz)}).`);
  }
  if (user.remind_enabled) {
    notes.push(`🔔 Напомню в ${user.remind_time}.`);
  }

  const footer = notes.length > 0 ? `\n\n<i>${notes.join("\n")}</i>` : "";
  const chunks = chunkText(view.text + footer);
  await ctx.reply(chunks[0]!, {
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
    reply_markup: chunks.length === 1 ? view.keyboard : undefined,
  });
  for (const extra of chunks.slice(1)) {
    await ctx.reply(extra, { parse_mode: "HTML" });
  }
}

async function showDay(ctx: Context, iso: string): Promise<void> {
  const chatId = ctx.chat!.id;
  const user = getUser(chatId);
  const view = dayView(chatId, iso, user.tz, tasksForDate(chatId, iso));
  await ctx.reply(view.text, {
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
    reply_markup: view.keyboard,
  });
}

export function registerHandlers(bot: Bot): void {
  bot.command(["start", "help", "помощь"], async (ctx) => {
    const chatId = ctx.chat!.id;
    const user = getUser(chatId);
    const pending = pendingCount(chatId);
    const hello =
      `👋 Привет, ${esc(ctx.from?.first_name ?? "друг")}!\n\n` +
      `Я бот-дневник: пришли текст или фото с домашним заданием — ` +
      `верну его аккуратным списком и буду напоминать, что пора делать.\n\n` +
      (pending > 0
        ? `📌 Активных заданий сейчас: <b>${pending}</b>.\n\n`
        : `📌 Активных заданий пока нет — пришли первый скриншот.\n\n`) +
      HELP;

    const kb = new InlineKeyboard()
      .text("📅 ДЗ на сегодня", `r:${todayIso(user.tz)}`)
      .text("📋 Все ДЗ", "all")
      .row()
      .text("⚙️ Напоминания", "settings");

    await ctx.reply(hello, {
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
      reply_markup: kb,
    });
  });

  bot.command(["today", "сегодня"], async (ctx) => {
    const user = getUser(ctx.chat!.id);
    await showDay(ctx, todayIso(user.tz));
  });

  bot.command(["tomorrow", "завтра"], async (ctx) => {
    const user = getUser(ctx.chat!.id);
    await showDay(ctx, tomorrowIso(user.tz));
  });

  bot.command(["all", "все", "list"], async (ctx) => {
    const chatId = ctx.chat!.id;
    const user = getUser(chatId);
    const view = allView(user.tz, pendingAllTasks(chatId));
    await ctx.reply(view.text, {
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
      reply_markup: view.keyboard,
    });
  });

  bot.command("done", async (ctx) => {
    const chatId = ctx.chat!.id;
    const id = Number(ctx.match?.trim());
    if (!id) return ctx.reply("Напиши так: <code>/done 12</code>", { parse_mode: "HTML" });
    const task = setDone(chatId, id, true);
    if (!task) return ctx.reply("Не нашёл задание с таким номером.");
    const user = getUser(chatId);
    const view = dayView(chatId, task.due_date, user.tz, tasksForDate(chatId, task.due_date));
    await ctx.reply(`✅ <b>${esc(task.subject)}</b> — выполнено!\n\n${view.text}`, {
      parse_mode: "HTML",
      reply_markup: view.keyboard,
    });
  });

  bot.command("undo", async (ctx) => {
    const chatId = ctx.chat!.id;
    const id = Number(ctx.match?.trim());
    if (!id) return ctx.reply("Напиши так: <code>/undo 12</code>", { parse_mode: "HTML" });
    const task = setDone(chatId, id, false);
    if (!task) return ctx.reply("Не нашёл задание с таким номером.");
    await ctx.reply(`↩️ <b>${esc(task.subject)}</b> снова в списке дел.`, { parse_mode: "HTML" });
  });

  bot.command("del", async (ctx) => {
    const chatId = ctx.chat!.id;
    const id = Number(ctx.match?.trim());
    if (!id) return ctx.reply("Напиши так: <code>/del 12</code>", { parse_mode: "HTML" });
    const ok = deleteTask(chatId, id);
    await ctx.reply(ok ? "🗑 Удалил задание." : "Не нашёл задание с таким номером.");
  });

  bot.command("move", async (ctx) => {
    const chatId = ctx.chat!.id;
    const user = getUser(chatId);
    const m = (ctx.match ?? "").trim().split(/\s+/);
    const id = Number(m[0]);
    if (!id || !m[1]) {
      return ctx.reply("Напиши так: <code>/move 12 05.12</code> или <code>/move 12 завтра</code>", {
        parse_mode: "HTML",
      });
    }
    const iso = parseUserDate(m.slice(1).join(" "), todayIso(user.tz));
    if (!iso) return ctx.reply("Не понял дату. Пример: <code>/move 12 05.12</code>", { parse_mode: "HTML" });
    const task = moveTask(chatId, id, iso);
    if (!task) return ctx.reply("Не нашёл задание с таким номером.");
    await ctx.reply(`📅 Перенёс на ${dateLabel(iso, user.tz)}.`, { parse_mode: "HTML" });
  });

  bot.command(["settings", "настройки"], async (ctx) => {
    const user = getUser(ctx.chat!.id);
    const view = settingsView(user);
    await ctx.reply(view.text, {
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
      reply_markup: view.keyboard,
    });
  });

  bot.command("remind", async (ctx) => {
    const chatId = ctx.chat!.id;
    const user = getUser(chatId);
    const arg = (ctx.match ?? "").trim().toLowerCase();
    if (!arg) {
      return ctx.reply(
        `Сейчас напоминание ${user.remind_enabled ? `в <b>${user.remind_time}</b>` : "выключено"}.\n` +
          `Поставь так: <code>/remind 19:00</code> или выключи: <code>/remind off</code>`,
        { parse_mode: "HTML" },
      );
    }
    if (["off", "выкл", "0", "нет", "-"].includes(arg)) {
      updateUser(chatId, { remind_enabled: 0 });
      return ctx.reply("🔕 Вечернее напоминание выключено.");
    }
    if (!isValidHM(arg)) {
      return ctx.reply("Формат времени: <code>/remind 19:00</code>", { parse_mode: "HTML" });
    }
    updateUser(chatId, { remind_enabled: 1, remind_time: arg });
    await ctx.reply(`🔔 Готово! Буду напоминать в <b>${arg}</b>.`, { parse_mode: "HTML" });
  });

  bot.command("morning", async (ctx) => {
    const chatId = ctx.chat!.id;
    const user = getUser(chatId);
    const arg = (ctx.match ?? "").trim().toLowerCase();
    if (!arg) {
      return ctx.reply(
        `Утренняя сводка ${user.morning_enabled ? `в <b>${user.morning_time}</b>` : "выключена"}.\n` +
          `Поставь: <code>/morning 08:00</code> или <code>/morning off</code>`,
        { parse_mode: "HTML" },
      );
    }
    if (["off", "выкл", "0", "нет", "-"].includes(arg)) {
      updateUser(chatId, { morning_enabled: 0 });
      return ctx.reply("🔕 Утренняя сводка выключена.");
    }
    if (!isValidHM(arg)) return ctx.reply("Формат времени: <code>/morning 08:00</code>", { parse_mode: "HTML" });
    updateUser(chatId, { morning_enabled: 1, morning_time: arg });
    await ctx.reply(`☀️ Утренняя сводка будет приходить в <b>${arg}</b>.`, { parse_mode: "HTML" });
  });

  bot.command("tz", async (ctx) => {
    const chatId = ctx.chat!.id;
    const arg = Number((ctx.match ?? "").trim().replace(",", "."));
    if (!Number.isFinite(arg) || Math.abs(arg) > 14) {
      return ctx.reply(
        "Укажи сдвиг от UTC в часах, например для Москвы: <code>/tz 3</code>",
        { parse_mode: "HTML" },
      );
    }
    updateUser(chatId, { tz: Math.round(arg * 60) });
    await ctx.reply(`🌍 Часовой пояс: UTC${arg >= 0 ? "+" : ""}${arg}. Напоминания будут по нему.`);
  });

  bot.command("stats", async (ctx) => {
    const s = stats(ctx.chat!.id);
    await ctx.reply(
      `📊 <b>Статистика</b>\nВсего записано: ${s.total}\nВыполнено: ${s.done}\nВ работе: ${s.pending}`,
      { parse_mode: "HTML" },
    );
  });

  bot.command("clear", async (ctx) => {
    const kb = new InlineKeyboard()
      .text("🧹 Удалить выполненные", "cl:done")
      .row()
      .text("🗑 Удалить всё", "cl:all")
      .row()
      .text("Отмена", "cl:no");
    await ctx.reply("Что очистить?", { reply_markup: kb });
  });

  // ---------- Фото и документы ----------
  bot.on("message:photo", async (ctx) => {
    const photos = ctx.message.photo;
    const fileId = photos[photos.length - 1]!.file_id;
    const chatId = ctx.chat.id;
    const status = await ctx.reply("🔍 Распознаю фото, подожди пару секунд…");
    try {
      const file = await ctx.api.getFile(fileId);
      const path = await downloadTelegramFile(file.file_path, fileId);
      const { text, confidence } = await recognizeImage(path);
      await ctx.api.deleteMessage(chatId, status.message_id).catch(() => {});
      if (!text.trim()) {
        await ctx.reply(
          "😕 На фото не удалось прочитать текст. Попробуй скриншот покрупнее или пришли текст сообщением.",
        );
        return;
      }
      await ingest(ctx, text, "photo", { confidence });
    } catch (err) {
      console.error("OCR error:", err);
      await ctx.api.deleteMessage(chatId, status.message_id).catch(() => {});
      await ctx.reply("⚠️ Не смог обработать фото. Попробуй ещё раз или пришли текст сообщением.");
    }
  });

  bot.on("message:document", async (ctx) => {
    const doc = ctx.message.document;
    const mime = doc.mime_type ?? "";
    if (!mime.startsWith("image/")) {
      return ctx.reply(PHOTO_HINT, { parse_mode: "HTML" });
    }
    const chatId = ctx.chat.id;
    const status = await ctx.reply("🔍 Распознаю картинку…");
    try {
      const file = await ctx.api.getFile(doc.file_id);
      const path = await downloadTelegramFile(file.file_path, doc.file_id);
      const { text, confidence } = await recognizeImage(path);
      await ctx.api.deleteMessage(chatId, status.message_id).catch(() => {});
      await ingest(ctx, text, "photo", { confidence });
    } catch (err) {
      console.error("OCR error:", err);
      await ctx.api.deleteMessage(chatId, status.message_id).catch(() => {});
      await ctx.reply("⚠️ Не смог обработать файл.");
    }
  });

  // ---------- Текст ----------
  bot.on("message:text", async (ctx) => {
    const text = ctx.message.text.trim();
    if (text.startsWith("/")) {
      await ctx.reply("Не знаю такую команду. Список команд: /help");
      return;
    }
    if (text.length < 3) return;
    await ingest(ctx, text, "text");
  });

  // ---------- Кнопки ----------
  bot.on("callback_query:data", async (ctx) => {
    const data = ctx.callbackQuery.data;
    const chatId = ctx.chat?.id ?? ctx.callbackQuery.message?.chat.id;
    if (!chatId) return ctx.answerCallbackQuery();
    const user = getUser(chatId);

    try {
      if (data === "all") {
        await ctx.answerCallbackQuery();
        const view = allView(user.tz, pendingAllTasks(chatId));
        await safeEdit(ctx, view.text, view.keyboard);
        return;
      }

      if (data === "how") {
        await ctx.answerCallbackQuery();
        await ctx.reply(HELP, { parse_mode: "HTML" });
        return;
      }

      if (data === "settings") {
        await ctx.answerCallbackQuery();
        const view = settingsView(getUser(chatId));
        await ctx.reply(view.text, { parse_mode: "HTML", reply_markup: view.keyboard });
        return;
      }

      const doneMatch = data.match(/^d:(\d+):(\d{4}-\d{2}-\d{2})$/);
      if (doneMatch) {
        const id = Number(doneMatch[1]);
        const iso = doneMatch[2]!;
        setDone(chatId, id, true);
        await ctx.answerCallbackQuery("Выполнено ✅");
        const view = dayView(chatId, iso, user.tz, tasksForDate(chatId, iso));
        await safeEdit(ctx, view.text, view.keyboard);
        return;
      }

      const undoMatch = data.match(/^u:(\d+):(\d{4}-\d{2}-\d{2})$/);
      if (undoMatch) {
        const id = Number(undoMatch[1]);
        const iso = undoMatch[2]!;
        setDone(chatId, id, false);
        await ctx.answerCallbackQuery("Вернул в дела");
        const view = dayView(chatId, iso, user.tz, tasksForDate(chatId, iso));
        await safeEdit(ctx, view.text, view.keyboard);
        return;
      }

      const allDone = data.match(/^a:(\d{4}-\d{2}-\d{2})$/);
      if (allDone) {
        const iso = allDone[1]!;
        const n = completeAll(chatId, iso);
        await ctx.answerCallbackQuery(n > 0 ? `Отмечено: ${n} 🎉` : "Уже всё отмечено");
        const view = dayView(chatId, iso, user.tz, tasksForDate(chatId, iso));
        await safeEdit(ctx, view.text, view.keyboard);
        return;
      }

      const refresh = data.match(/^r:(\d{4}-\d{2}-\d{2})$/);
      if (refresh) {
        const iso = refresh[1]!;
        await ctx.answerCallbackQuery();
        const view = dayView(chatId, iso, user.tz, tasksForDate(chatId, iso));
        await safeEdit(ctx, view.text, view.keyboard);
        return;
      }

      if (data === "rem:on" || data === "rem:off") {
        updateUser(chatId, { remind_enabled: data === "rem:on" ? 1 : 0 });
        await ctx.answerCallbackQuery("Сохранено");
        const view = settingsView(getUser(chatId));
        await safeEdit(ctx, view.text, view.keyboard);
        return;
      }

      if (data === "mor:on" || data === "mor:off") {
        updateUser(chatId, { morning_enabled: data === "mor:on" ? 1 : 0 });
        await ctx.answerCallbackQuery("Сохранено");
        const view = settingsView(getUser(chatId));
        await safeEdit(ctx, view.text, view.keyboard);
        return;
      }

      const rt = data.match(/^rt:(\d{2}:\d{2})$/);
      if (rt) {
        updateUser(chatId, { remind_enabled: 1, remind_time: rt[1]! });
        await ctx.answerCallbackQuery(`Напоминание в ${rt[1]}`);
        const view = settingsView(getUser(chatId));
        await safeEdit(ctx, view.text, view.keyboard);
        return;
      }

      const mt = data.match(/^mt:(\d{2}:\d{2})$/);
      if (mt) {
        updateUser(chatId, { morning_enabled: 1, morning_time: mt[1]! });
        await ctx.answerCallbackQuery(`Сводка в ${mt[1]}`);
        const view = settingsView(getUser(chatId));
        await safeEdit(ctx, view.text, view.keyboard);
        return;
      }

      if (data === "cl:done") {
        const n = clearDone(chatId);
        await ctx.answerCallbackQuery(`Удалено: ${n}`);
        await ctx.editMessageText(`🧹 Удалил выполненные задания: ${n}.`);
        return;
      }

      if (data === "cl:all") {
        const n = clearAll(chatId);
        await ctx.answerCallbackQuery(`Удалено: ${n}`);
        await ctx.editMessageText(`🗑 Удалил все задания: ${n}.`);
        return;
      }

      if (data === "cl:no") {
        await ctx.answerCallbackQuery("Отмена");
        await ctx.editMessageText("Ок, ничего не трогаю.");
        return;
      }

      await ctx.answerCallbackQuery();
    } catch (err) {
      console.error("callback error:", err);
      await ctx.answerCallbackQuery().catch(() => {});
    }
  });

  bot.on("message", async (ctx) => {
    if (ctx.message.sticker || ctx.message.voice || ctx.message.video_note) {
      await ctx.reply("Лучше текстом или скриншотом дневника 🙂");
    }
  });
}
