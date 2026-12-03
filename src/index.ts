import { Bot } from "grammy";
import { config } from "./config";
import { registerHandlers } from "./handlers";
import { startReminders } from "./reminders";
import { shutdownOcr } from "./ocr";

const bot = new Bot(config.token);

registerHandlers(bot);

bot.catch((err) => {
  console.error("Ошибка обработки апдейта:", err.error);
});

const COMMANDS = [
  { command: "start", description: "Как пользоваться" },
  { command: "today", description: "ДЗ на сегодня" },
  { command: "tomorrow", description: "ДЗ на завтра" },
  { command: "all", description: "Все активные задания" },
  { command: "settings", description: "Напоминания и часовой пояс" },
  { command: "help", description: "Помощь" },
];

let stopping = false;

async function shutdown(signal: string): Promise<void> {
  if (stopping) return;
  stopping = true;
  console.log(`\n${signal}: останавливаюсь…`);
  try {
    await bot.stop();
  } catch {
    /* ignore */
  }
  await shutdownOcr();
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

/** Render (web service) требует открытый порт: отдаём /health для проверки живости. */
function startHealthServer(): void {
  const port = Number(process.env.PORT ?? 0);
  if (!port) return;
  Bun.serve({
    port,
    hostname: "0.0.0.0",
    fetch(req) {
      const { pathname } = new URL(req.url);
      if (pathname === "/" || pathname === "/health") {
        return new Response("ok", { headers: { "content-type": "text/plain" } });
      }
      return new Response("not found", { status: 404 });
    },
  });
  console.log(`🩺 Health-сервер слушает порт ${port}`);
}

/**
 * Free-план Render усыпляет инстанс после 15 минут без входящих запросов.
 * Render сам сообщает публичный адрес в RENDER_EXTERNAL_URL — пингуем свой /health,
 * чтобы трафик считался входящим и бот не засыпал.
 */
function startSelfPing(): void {
  const base = (process.env.RENDER_EXTERNAL_URL ?? "").trim();
  if (!base) return;
  const url = `${base.replace(/\/+$/, "")}/health`;
  const everyMs = 10 * 60 * 1000;
  let firstPingLogged = false;
  setInterval(() => {
    fetch(url, { signal: AbortSignal.timeout(20_000) })
      .then((res) => {
        if (!res.ok) console.warn(`self-ping: HTTP ${res.status}`);
        else if (!firstPingLogged) {
          firstPingLogged = true;
          console.log(`🩺 Self-ping сработал: HTTP ${res.status}`);
        }
      })
      .catch((err) => console.warn("self-ping:", err?.message ?? err));
  }, everyMs);
  console.log(`🔁 Self-ping каждые 10 минут: ${url}`);
}

console.log("🚀 Запускаю бота…");

startHealthServer();
startSelfPing();

await bot.api.setMyCommands(COMMANDS).catch((err) => {
  console.warn("Не удалось обновить список команд:", err?.message ?? err);
});

startReminders(bot);

/**
 * Поллинг с перезапуском: при деплое Render на несколько секунд
 * держит старый и новый инстанс одновременно, и Telegram отвечает 409
 * на getUpdates. Раньше это убивало процесс и деплой откатывался.
 */
async function startPolling(): Promise<void> {
  for (let attempt = 1; !stopping; attempt++) {
    try {
      await bot.start({
        allowed_updates: ["message", "callback_query"],
        drop_pending_updates: false,
        onStart: (me) => {
          console.log(`✅ Бот @${me.username} на связи. Пиши ему в Telegram.`);
        },
      });
      if (stopping) return;
      console.warn("Поллинг завершился сам — перезапускаю.");
    } catch (err) {
      if (stopping) return;
      const msg = err instanceof Error ? err.message : String(err);
      console.error("⛔ Поллинг прерван:", msg);
    }
    const waitMs = Math.min(30_000, 3_000 * attempt);
    console.log(`↻ Повтор через ${Math.round(waitMs / 1000)} с…`);
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
}

await startPolling();
