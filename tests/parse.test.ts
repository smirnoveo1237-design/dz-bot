import { describe, expect, test } from "bun:test";
import { findDate, parseHomework, parseUserDate } from "../src/parse";

const TODAY = "2026-12-02";

const OCR_TEXT = `Дневник.ру Понедельник, 2 декабря

Математика

Домашнее задание: № 245, 246 стр. 78

Русский язык

Домашнее задание: упр. 156, выучить правило
Литература

Домашнее задание: читать главу 3, ответить на вопросы
История

Домашнее задание: параграф 12, вопросы 1-3 письменно
`;

describe("parseHomework — скриншот дневника", () => {
  const res = parseHomework(OCR_TEXT, TODAY);

  test("находит дату из заголовка", () => {
    expect(res.dateIso).toBe("2026-12-02");
  });

  test("раскладывает по предметам", () => {
    expect(res.tasks.map((t) => t.subject)).toEqual([
      "Математика",
      "Русский язык",
      "Литература",
      "История",
    ]);
  });

  test("текст задания без префикса «Домашнее задание»", () => {
    expect(res.tasks[0]!.text).toBe("№ 245, 246 стр. 78");
    expect(res.tasks[1]!.text).toBe("упр. 156, выучить правило");
    expect(res.tasks[3]!.text).toBe("параграф 12, вопросы 1-3 письменно");
  });
});

describe("parseHomework — другие форматы", () => {
  test("заголовок «Домашние задания на 5 декабря» и предметы без префикса", () => {
    const text = [
      "Домашние задания на 5 декабря",
      "Алгебра",
      "Учебник стр. 45 № 6, 7",
      "Геометрия",
      "Построить треугольник, задача 12",
      "Выучить правило про углы",
    ].join("\n");
    const res = parseHomework(text, TODAY);
    expect(res.dateIso).toBe("2026-12-05");
    expect(res.tasks.length).toBe(2);
    expect(res.tasks[0]!.subject).toBe("Алгебра");
    expect(res.tasks[1]!.subject).toBe("Геометрия");
    expect(res.tasks[1]!.text).toContain("Выучить правило про углы");
  });

  test("пользователь пишет текстом с «ДЗ:»", () => {
    const text = "Математика ДЗ: № 12 стр 5\nАнглийский язык ДЗ: стр 44 упр 2";
    const res = parseHomework(text, TODAY);
    expect(res.tasks.map((t) => t.subject)).toEqual(["Математика", "Английский язык"]);
    expect(res.tasks[0]!.text).toBe("№ 12 стр 5");
  });

  test("числовая дата", () => {
    const text = "Физика на 12.12: параграф 5\nХимия: упр 3";
    const res = parseHomework(text, TODAY);
    expect(res.dateIso).toBe("2026-12-12");
    expect(res.tasks.map((t) => t.subject)).toEqual(["Физика", "Химия"]);
  });

  test("без структуры — одна заметка со всем текстом", () => {
    const res = parseHomework("сделать проект по окружающему миру", TODAY);
    expect(res.tasks.length).toBe(1);
    expect(res.tasks[0]!.subject).toBe("Заметка");
    expect(res.tasks[0]!.text).toContain("проект");
  });

  test("пустой текст — ничего не выдумываем", () => {
    expect(parseHomework("   ", TODAY).tasks.length).toBe(0);
  });
});

describe("даты", () => {
  test("findDate понимает «на 9 декабря»", () => {
    expect(findDate("на 9 декабря контрольная", TODAY)).toBe("2026-12-09");
  });

  test("parseUserDate понимает завтра и 05.12", () => {
    expect(parseUserDate("завтра", TODAY)).toBe("2026-12-03");
    expect(parseUserDate("05.12", TODAY)).toBe("2026-12-05");
    expect(parseUserDate("10 января", TODAY)).toBe("2027-01-10");
  });
});
