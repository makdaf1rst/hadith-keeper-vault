import assert from "node:assert/strict";

import {
  bookProgress,
  daysInMonth,
  emptyPractice,
  longestRun,
  mergePractice,
  parsePractice,
  pendingNote,
  portionMet,
  withHadith,
  withListening,
  withPortion,
  withTotals,
} from "../src/lib/practice";

const at = (day: string, hour = 9) => new Date(`${day}T${String(hour).padStart(2, "0")}:00:00`);

// Day counting: the default portion is 1 hadith; repeats of one hadith count once.
let p = emptyPractice(at("2026-12-01"));
assert.equal(p.portion, "1");
p = withHadith(p, 500, 2, at("2026-12-01"));
p = withHadith(p, 500, 2, at("2026-12-01", 20));
assert.deepEqual(p.days, ["2026-12-01"]);
assert.deepEqual(p.today.hadiths, [500]);

// A 3-hadith portion needs 3 distinct hadiths; a new day starts empty.
p = withPortion(p, "3", at("2026-12-02"));
p = withHadith(p, 501, 2, at("2026-12-02"));
p = withHadith(p, 501, 2, at("2026-12-02"));
p = withHadith(p, 502, 2, at("2026-12-02"));
assert.equal(portionMet(p), false);
assert.deepEqual(p.days, ["2026-12-01"]);
p = withHadith(p, 503, 2, at("2026-12-02"));
assert.deepEqual(p.days, ["2026-12-01", "2026-12-02"]);

// Raising the portion never takes back a day already counted.
p = withPortion(p, "5", at("2026-12-02", 21));
assert.deepEqual(p.days, ["2026-12-01", "2026-12-02"]);

// 10 minutes of listening, added up in pieces across the day.
p = withPortion(p, "10m", at("2026-12-03"));
p = withListening(p, 300, at("2026-12-03"));
assert.equal(p.days.includes("2026-12-03"), false);
p = withListening(p, 300, at("2026-12-03", 22));
assert.equal(p.days.includes("2026-12-03"), true);

// Longest run is history: a missed day starts a new run without erasing the old one.
p = withPortion(p, "1", at("2026-12-05"));
for (const day of ["2026-12-05", "2026-12-06"]) p = withHadith(p, 600, 2, at(day));
assert.equal(longestRun(p.days), 3); // 1, 2, 3 December; the 4th was missed
assert.equal(longestRun(["2026-11-30", "2026-12-01", "2026-12-02"]), 3); // across a month end
assert.equal(longestRun([]), 0);
assert.deepEqual(
  [...daysInMonth(p, 2026, 11)].sort((a, b) => a - b),
  [1, 2, 3, 5, 6],
);
assert.equal(daysInMonth(p, 2026, 10).size, 0);

// Off: nothing is recorded.
const off = { ...p, on: false };
assert.equal(withHadith(off, 999, 2, at("2026-12-07")), off);
assert.equal(withListening(off, 900, at("2026-12-07")), off);

// Per-book progress shows only where the total is known; a finished book gets one note.
assert.equal(bookProgress(p, 2), null);
p = withTotals(p, { 1: 2, 2: 1081 }, 1083);
assert.deepEqual(bookProgress(p, 2), { read: 5, total: 1081 });
assert.equal(bookProgress(p, 1), null);
assert.equal(pendingNote(p), null);
p = withHadith(p, 1, 1, at("2026-12-07"));
p = withHadith(p, 2, 1, at("2026-12-07"));
assert.equal(pendingNote(p), 1);
p = { ...p, noted: [1] };
assert.equal(pendingNote(p), null);

// Backup round-trip: the record survives JSON and restores into an empty device unchanged,
// and merging into a device with its own history keeps both.
const backup = JSON.parse(JSON.stringify({ app: "al-jami-al-kamil", version: 1, practice: p }));
const restored = mergePractice(emptyPractice(at("2026-12-07")), backup.practice, at("2026-12-07"));
assert.deepEqual(restored, p);
let other = emptyPractice(at("2026-11-20"));
other = withHadith(other, 42, 1, at("2026-11-20"));
const merged = mergePractice(other, backup.practice, at("2026-12-07"));
assert.deepEqual(merged.days, ["2026-11-20", ...p.days]);
assert.deepEqual(
  merged.read["1"]?.sort((a, b) => a - b),
  [1, 2, 42],
);
assert.equal(longestRun(merged.days), 3);

// A backup from a reader who never used practice carries no record: local on/portion stay as they are.
const mine = withPortion({ ...other, on: false }, "5", at("2026-12-07"));
assert.equal(mergePractice(mine, undefined, at("2026-12-07")), mine);

// Garbage in storage or a damaged backup never throws.
assert.deepEqual(parsePractice("nonsense", at("2026-12-07")), emptyPractice(at("2026-12-07")));
assert.equal(parsePractice({ days: ["x", "2026-12-01"], portion: "7" }).portion, "1");
assert.deepEqual(parsePractice({ days: ["x", "2026-12-01"] }).days, ["2026-12-01"]);

console.log("practice: day counting, longest run, progress and backup round-trip OK");
