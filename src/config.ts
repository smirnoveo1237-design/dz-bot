import { join } from "node:path";

const token = (process.env.BOT_TOKEN ?? "").trim();

if (!token) {
  console.error(
    "❌ Не задан BOT_TOKEN.\n" +
      "Открой файл .env рядом с package.json и вставь токен из @BotFather:\n" +
      "BOT_TOKEN=123456:AA...\n",
  );
  process.exit(1);
}

export const ROOT = join(import.meta.dir, "..");

export const config = {
  token,
  /** Смещение часового пояса по умолчанию (минуты от UTC). 180 = Москва. */
  defaultTz: Number(process.env.DEFAULT_TZ ?? 180),
  tmpDir: join(ROOT, "data", "tmp"),
  tessdataDir: join(ROOT, "tessdata"),
  dbPath: join(ROOT, "data", "dz.sqlite"),
};
