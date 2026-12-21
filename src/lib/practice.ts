import { useEffect, useState } from "react";

import { fetchHadithCounts } from "@/lib/library-api";
import { toBengaliDigits } from "@/lib/normalize";
import { syncNativeWidgets } from "@/lib/native-bridge";

/**
 * Gentle daily reading (owner decision 4 in handoffs/jami-ui-refresh.md): a small daily portion,
 * a quiet calendar of the days it was met and per-book progress. On-device only, one
 * localStorage key, carried in the bookmark backup. There is deliberately no current-streak
 * counter: a missed day changes nothing that was already counted.
 */
export type Portion = "1" | "3" | "5" | "10m";
export const PORTIONS: Portion[] = ["1", "3", "5", "10m"];

export type Practice = {
  v: 1;
  on: boolean;
  portion: Portion;
  /** the hadiths and listening seconds of the current local day only */
  today: { day: string; hadiths: number[]; seconds: number };
  /** local days (YYYY-MM-DD, sorted) on which the portion was met */
  days: string[];
  /** book number -> distinct hadith numbers opened or heard */
  read: Record<string, number[]>;
  /** book number -> hadiths in that book, learned from the index the reader already loaded */
  totals: Record<string, number>;
  /** hadiths in the whole collection; 0 until known */
  all: number;
  /** book numbers whose completion note was closed; 0 is the whole collection */
  noted: number[];
};

const KEY = "jami-practice";
const EVENT = "jami-practice-change";
const LISTEN_GOAL_S = 600;

export function dayKey(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function emptyPractice(now = new Date()): Practice {
  return {
    v: 1,
    on: true,
    portion: "1",
    today: { day: dayKey(now), hadiths: [], seconds: 0 },
    days: [],
    read: {},
    totals: {},
    all: 0,
    noted: [],
  };
}

const isDay = (value: unknown): value is string =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
const numbers = (value: unknown): number[] =>
  Array.isArray(value)
    ? [...new Set(value.filter((n): n is number => Number.isInteger(n) && n > 0))]
    : [];
const counts = (value: unknown): Record<string, number> => {
  const out: Record<string, number> = {};
  if (value && typeof value === "object") {
    for (const [key, n] of Object.entries(value)) {
      if (/^\d+$/.test(key) && Number.isInteger(n) && (n as number) > 0) out[key] = n as number;
    }
  }
  return out;
};

/** Accepts anything (storage, a backup file) and returns a valid Practice. */
export function parsePractice(raw: unknown, now = new Date()): Practice {
  const base = emptyPractice(now);
  if (!raw || typeof raw !== "object") return base;
  const value = raw as Partial<Record<keyof Practice, unknown>>;
  const today = (value.today ?? {}) as Partial<Record<keyof Practice["today"], unknown>>;
  const read: Record<string, number[]> = {};
  if (value.read && typeof value.read === "object") {
    for (const [book, list] of Object.entries(value.read)) {
      if (/^\d+$/.test(book)) read[book] = numbers(list);
    }
  }
  return {
    v: 1,
    on: typeof value.on === "boolean" ? value.on : base.on,
    portion: PORTIONS.includes(value.portion as Portion)
      ? (value.portion as Portion)
      : base.portion,
    today: isDay(today.day)
      ? {
          day: today.day,
          hadiths: numbers(today.hadiths),
          seconds: Number.isFinite(today.seconds) ? Math.max(0, today.seconds as number) : 0,
        }
      : base.today,
    days: Array.isArray(value.days) ? [...new Set(value.days.filter(isDay))].sort() : [],
    read,
    totals: counts(value.totals),
    all: Number.isInteger(value.all) && (value.all as number) > 0 ? (value.all as number) : 0,
    noted: Array.isArray(value.noted)
      ? [...new Set(value.noted.filter((n): n is number => Number.isInteger(n) && n >= 0))]
      : [],
  };
}

export function portionLabel(portion: Portion, bn: boolean): string {
  if (portion === "10m") return bn ? "দিনে ১০ মিনিট শোনা" : "10 minutes of listening a day";
  const n = Number(portion);
  return bn ? `দিনে ${toBengaliDigits(n)}টি হাদীস` : `${n} ${n === 1 ? "hadith" : "hadiths"} a day`;
}

export function portionMet(p: Practice): boolean {
  return p.portion === "10m"
    ? p.today.seconds >= LISTEN_GOAL_S
    : p.today.hadiths.length >= Number(p.portion);
}

/** Starts a fresh "today" when the date has moved on, then marks the day once its portion is met. */
function settle(p: Practice, now: Date): Practice {
  const day = dayKey(now);
  const rolled = p.today.day === day ? p : { ...p, today: { day, hadiths: [], seconds: 0 } };
  return portionMet(rolled) && !rolled.days.includes(day)
    ? { ...rolled, days: [...rolled.days, day].sort() }
    : rolled;
}

export function withHadith(
  p: Practice,
  number: number,
  book: number | null,
  now = new Date(),
): Practice {
  if (!p.on) return p;
  const current = settle(p, now);
  const today = current.today.hadiths.includes(number)
    ? current.today
    : { ...current.today, hadiths: [...current.today.hadiths, number] };
  const key = book == null ? null : String(book);
  const list = key == null ? [] : (current.read[key] ?? []);
  const read =
    key == null || list.includes(number)
      ? current.read
      : { ...current.read, [key]: [...list, number] };
  return settle({ ...current, today, read }, now);
}

export function withListening(p: Practice, seconds: number, now = new Date()): Practice {
  if (!p.on || !(seconds > 0)) return p;
  const current = settle(p, now);
  return settle(
    { ...current, today: { ...current.today, seconds: current.today.seconds + seconds } },
    now,
  );
}

/** A smaller portion can complete today; a larger one never takes back a day already counted. */
export function withPortion(p: Practice, portion: Portion, now = new Date()): Practice {
  return settle({ ...p, portion }, now);
}

export function withTotals(p: Practice, perBook: Record<number, number>, all: number): Practice {
  const totals = counts(perBook);
  const same =
    p.all === all &&
    Object.keys(totals).length === Object.keys(p.totals).length &&
    Object.entries(totals).every(([book, n]) => p.totals[book] === n);
  return same ? p : { ...p, totals, all };
}

/** Length of the longest run of consecutive days ever met. History only; nothing resets it. */
export function longestRun(days: string[]): number {
  let best = 0;
  let run = 0;
  let previous: number | null = null;
  for (const day of [...new Set(days)].sort()) {
    const [y, m, d] = day.split("-").map(Number);
    const serial = Date.UTC(y!, m! - 1, d!) / 86_400_000;
    run = previous != null && serial - previous === 1 ? run + 1 : 1;
    best = Math.max(best, run);
    previous = serial;
  }
  return best;
}

export function daysInMonth(p: Practice, year: number, month: number): Set<number> {
  const prefix = `${year}-${String(month + 1).padStart(2, "0")}-`;
  return new Set(p.days.filter((day) => day.startsWith(prefix)).map((day) => Number(day.slice(8))));
}

export function bookProgress(p: Practice, book: number): { read: number; total: number } | null {
  const total = p.totals[String(book)];
  const read = p.read[String(book)]?.length ?? 0;
  return total && read ? { read: Math.min(read, total), total } : null;
}

/** The completion note still to show (one at a time): a finished book, then the whole collection. */
export function pendingNote(p: Practice): number | null {
  for (const [book, total] of Object.entries(p.totals)) {
    const n = Number(book);
    if (!p.noted.includes(n) && (p.read[book]?.length ?? 0) >= total) return n;
  }
  const readAll = Object.values(p.read).reduce((sum, list) => sum + list.length, 0);
  return p.all && readAll >= p.all && !p.noted.includes(0) ? 0 : null;
}

/** Restoring a backup: history is united (never lost), settings come from the backup. */
export function mergePractice(local: Practice, incomingRaw: unknown, now = new Date()): Practice {
  if (incomingRaw == null) return local;
  const incoming = parsePractice(incomingRaw, now);
  const read: Record<string, number[]> = { ...local.read };
  for (const [book, list] of Object.entries(incoming.read)) {
    read[book] = [...new Set([...(read[book] ?? []), ...list])];
  }
  const today =
    local.today.day === incoming.today.day
      ? {
          day: local.today.day,
          hadiths: [...new Set([...local.today.hadiths, ...incoming.today.hadiths])],
          seconds: Math.max(local.today.seconds, incoming.today.seconds),
        }
      : local.today.day > incoming.today.day
        ? local.today
        : incoming.today;
  return settle(
    {
      v: 1,
      on: incoming.on,
      portion: incoming.portion,
      today,
      days: [...new Set([...local.days, ...incoming.days])].sort(),
      read,
      totals: { ...local.totals, ...incoming.totals },
      all: Math.max(local.all, incoming.all),
      noted: [...new Set([...local.noted, ...incoming.noted])],
    },
    now,
  );
}

export function hasPractice(): boolean {
  try {
    return typeof window !== "undefined" && window.localStorage.getItem(KEY) !== null;
  } catch {
    return false;
  }
}

export function readPractice(): Practice {
  if (typeof window === "undefined") return emptyPractice();
  try {
    return parsePractice(JSON.parse(window.localStorage.getItem(KEY) ?? "null"));
  } catch {
    return emptyPractice();
  }
}

export function updatePractice(change: (p: Practice) => Practice) {
  if (typeof window === "undefined") return;
  const before = readPractice();
  const after = change(before);
  if (after === before) return;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(after));
    window.dispatchEvent(new Event(EVENT));
    void syncNativeWidgets();
  } catch {
    // storage unavailable (private mode / quota): the practice record is optional
  }
}

export function recordPracticeHadith(number: number, book: number | null) {
  const p = readPractice();
  if (!p.on) return;
  updatePractice((current) => withHadith(current, number, book));
  if (book == null || (p.all && p.totals[String(book)])) return;
  // the hadith page has just loaded hadith-index.json, so this reads memory, not the network
  void fetchHadithCounts()
    .then(({ perBook, all }) => updatePractice((current) => withTotals(current, perBook, all)))
    .catch(() => {});
}

export function recordPracticeListening(seconds: number) {
  updatePractice((current) => withListening(current, seconds));
}

export function usePractice(): Practice | null {
  const [practice, setPractice] = useState<Practice | null>(null);
  useEffect(() => {
    const load = () => setPractice(readPractice());
    load();
    window.addEventListener(EVENT, load);
    window.addEventListener("storage", load);
    return () => {
      window.removeEventListener(EVENT, load);
      window.removeEventListener("storage", load);
    };
  }, []);
  return practice;
}
