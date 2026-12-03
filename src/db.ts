import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { config } from "./config";

mkdirSync(dirname(config.dbPath), { recursive: true });
mkdirSync(config.tmpDir, { recursive: true });

export const db = new Database(config.dbPath, { create: true });
db.exec("PRAGMA journal_mode = WAL;");
db.exec("PRAGMA foreign_keys = ON;");
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  chat_id INTEGER PRIMARY KEY,
  tz INTEGER NOT NULL DEFAULT 180,
  remind_enabled INTEGER NOT NULL DEFAULT 1,
  remind_time TEXT NOT NULL DEFAULT '18:00',
  morning_enabled INTEGER NOT NULL DEFAULT 1,
  morning_time TEXT NOT NULL DEFAULT '07:30',
  last_remind_date TEXT,
  last_morning_date TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id INTEGER NOT NULL,
  subject TEXT NOT NULL,
  text TEXT NOT NULL,
  due_date TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'text',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tasks_chat_due ON tasks(chat_id, due_date);
CREATE INDEX IF NOT EXISTS idx_tasks_chat_done ON tasks(chat_id, done);
`);

export type UserRow = {
  chat_id: number;
  tz: number;
  remind_enabled: number;
  remind_time: string;
  morning_enabled: number;
  morning_time: string;
  last_remind_date: string | null;
  last_morning_date: string | null;
  created_at: string;
};

export type TaskRow = {
  id: number;
  chat_id: number;
  subject: string;
  text: string;
  due_date: string;
  done: number;
  source: string;
  created_at: string;
};

export function getUser(chatId: number): UserRow {
  const existing = db
    .query<UserRow, [number]>("SELECT * FROM users WHERE chat_id = ?")
    .get(chatId);
  if (existing) return existing;

  db.query("INSERT INTO users (chat_id, tz, created_at) VALUES (?, ?, ?)").run(
    chatId,
    config.defaultTz,
    new Date().toISOString(),
  );
  return db.query<UserRow, [number]>("SELECT * FROM users WHERE chat_id = ?").get(chatId)!;
}

export function updateUser(chatId: number, patch: Partial<Omit<UserRow, "chat_id" | "created_at">>): UserRow {
  getUser(chatId);
  const keys = Object.keys(patch) as (keyof typeof patch)[];
  if (keys.length > 0) {
    const sets = keys.map((k) => `${k} = ?`).join(", ");
    db.query(`UPDATE users SET ${sets} WHERE chat_id = ?`).run(
      ...keys.map((k) => patch[k] as string | number | null),
      chatId,
    );
  }
  return getUser(chatId);
}

export function allUsers(): UserRow[] {
  return db.query<UserRow, []>("SELECT * FROM users").all();
}

export function addTask(
  chatId: number,
  task: { subject: string; text: string },
  dueDate: string,
  source: string,
): "added" | "duplicate" {
  const dup = db
    .query<{ id: number }, [number, string, string, string]>(
      "SELECT id FROM tasks WHERE chat_id = ? AND due_date = ? AND lower(subject) = lower(?) AND lower(text) = lower(?)",
    )
    .get(chatId, dueDate, task.subject, task.text);

  if (dup) {
    if (dup.id) {
      db.query("UPDATE tasks SET done = 0 WHERE id = ?").run(dup.id);
    }
    return "duplicate";
  }

  db.query(
    "INSERT INTO tasks (chat_id, subject, text, due_date, source, created_at) VALUES (?, ?, ?, ?, ?, ?)",
  ).run(chatId, task.subject, task.text, dueDate, source, new Date().toISOString());
  return "added";
}

export function tasksForDate(chatId: number, iso: string): TaskRow[] {
  return db
    .query<TaskRow, [number, string]>(
      "SELECT * FROM tasks WHERE chat_id = ? AND due_date = ? ORDER BY id",
    )
    .all(chatId, iso);
}

export function pendingFrom(chatId: number, iso: string): TaskRow[] {
  return db
    .query<TaskRow, [number, string]>(
      "SELECT * FROM tasks WHERE chat_id = ? AND done = 0 AND due_date >= ? ORDER BY due_date, id",
    )
    .all(chatId, iso);
}

export function pendingAllTasks(chatId: number): TaskRow[] {
  return db
    .query<TaskRow, [number]>(
      "SELECT * FROM tasks WHERE chat_id = ? AND done = 0 ORDER BY due_date, id",
    )
    .all(chatId);
}

export function dueUpTo(chatId: number, iso: string): TaskRow[] {
  return db
    .query<TaskRow, [number, string]>(
      "SELECT * FROM tasks WHERE chat_id = ? AND done = 0 AND due_date <= ? ORDER BY due_date, id",
    )
    .all(chatId, iso);
}

export function pendingCount(chatId: number): number {
  return (
    db
      .query<{ c: number }, [number]>("SELECT COUNT(*) AS c FROM tasks WHERE chat_id = ? AND done = 0")
      .get(chatId)?.c ?? 0
  );
}

export function getTask(chatId: number, id: number): TaskRow | null {
  return (
    db
      .query<TaskRow, [number, number]>("SELECT * FROM tasks WHERE chat_id = ? AND id = ?")
      .get(chatId, id) ?? null
  );
}

export function setDone(chatId: number, id: number, done: boolean): TaskRow | null {
  db.query("UPDATE tasks SET done = ? WHERE chat_id = ? AND id = ?").run(done ? 1 : 0, chatId, id);
  return getTask(chatId, id);
}

export function completeAll(chatId: number, iso: string): number {
  const res = db
    .query("UPDATE tasks SET done = 1 WHERE chat_id = ? AND due_date = ? AND done = 0")
    .run(chatId, iso);
  return res.changes;
}

export function deleteTask(chatId: number, id: number): boolean {
  const res = db.query("DELETE FROM tasks WHERE chat_id = ? AND id = ?").run(chatId, id);
  return res.changes > 0;
}

export function moveTask(chatId: number, id: number, iso: string): TaskRow | null {
  db.query("UPDATE tasks SET due_date = ? WHERE chat_id = ? AND id = ?").run(iso, chatId, id);
  return getTask(chatId, id);
}

export function stats(chatId: number): { total: number; done: number; pending: number } {
  const row = db
    .query<{ total: number; done: number }, [number]>(
      "SELECT COUNT(*) AS total, SUM(done) AS done FROM tasks WHERE chat_id = ?",
    )
    .get(chatId);
  const total = row?.total ?? 0;
  const done = row?.done ?? 0;
  return { total, done, pending: total - done };
}

export function clearDone(chatId: number): number {
  const res = db.query("DELETE FROM tasks WHERE chat_id = ? AND done = 1").run(chatId);
  return res.changes;
}

export function clearAll(chatId: number): number {
  const res = db.query("DELETE FROM tasks WHERE chat_id = ?").run(chatId);
  return res.changes;
}
