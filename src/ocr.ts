import { unlinkSync } from "node:fs";
import { join } from "node:path";
import { createWorker, type Worker } from "tesseract.js";
import { config } from "./config";

let workerPromise: Promise<Worker> | null = null;

async function getWorker(): Promise<Worker> {
  if (!workerPromise) {
    workerPromise = createWorker("rus+eng", 1, {
      langPath: config.tessdataDir,
      gzip: false,
      cachePath: join(config.tmpDir, "tess-cache"),
      logger: () => {},
    }).catch((err) => {
      workerPromise = null;
      throw err;
    });
  }
  return workerPromise;
}

export type OcrResult = { text: string; confidence: number };

/** Распознаёт текст с картинки (скриншот дневника). */
export async function recognizeImage(path: string): Promise<OcrResult> {
  const worker = await getWorker();
  try {
    const { data } = await worker.recognize(path);
    return { text: data.text ?? "", confidence: Math.round(data.confidence ?? 0) };
  } finally {
    try {
      unlinkSync(path);
    } catch {
      /* файл мог быть уже удалён */
    }
  }
}

export async function shutdownOcr(): Promise<void> {
  if (!workerPromise) return;
  try {
    const w = await workerPromise;
    await w.terminate();
  } catch {
    /* ignore */
  }
  workerPromise = null;
}

/** Скачивает файл из Telegram во временную папку. */
export async function downloadTelegramFile(filePath: string | undefined, fileId: string): Promise<string> {
  if (!filePath) throw new Error("Telegram не вернул путь к файлу");
  const url = `https://api.telegram.org/file/bot${config.token}/${filePath}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Не удалось скачать фото: HTTP ${res.status}`);
  const buf = await res.arrayBuffer();
  const ext = (filePath.split(".").pop() ?? "jpg").toLowerCase();
  const target = join(config.tmpDir, `ocr-${Date.now()}-${fileId}.${ext}`);
  await Bun.write(target, buf);
  return target;
}
