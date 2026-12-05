#!/usr/bin/env node
/**
 * Pronunciation prep for hadith audio (English + Bangla).
 *
 *   node scripts/tts-names.mjs extract        public/content -> scripts/tts/names.json
 *   node scripts/tts-names.mjs merge <dir>    fold reviewed db docs (Artifact read_db out_dir) into names.json
 *   node scripts/tts-names.mjs test           self-check
 *
 * names.json: [{ id, name, count, say, example, status }] sorted by count.
 * status: "auto" (rule respelling, unreviewed) | "ok" | "edited" | "flag".
 * prepareText(text, lang, names) turns display text into TTS-ready text.
 */
import { existsSync } from "node:fs";
import { readdir, readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const contentDir = path.join(repoRoot, "public/content");
const namesFile = path.join(repoRoot, "scripts/tts/names.json");

const MARKS = "ʿʾĀāĪīŪūḤḥṢṣḌḍṬṭẒẓĠġ";
// A word containing at least one transliteration mark.
export const NAME_RE = new RegExp(`[A-Za-z${MARKS}’'-]*[${MARKS}][A-Za-z${MARKS}’'-]*`, "g");
const LETTERS = { ā: "aa", Ā: "Aa", ī: "ee", Ī: "Ee", ū: "oo", Ū: "Oo", ḥ: "h", Ḥ: "H", ṣ: "s", Ṣ: "S", ḍ: "d", Ḍ: "D", ṭ: "t", Ṭ: "T", ẓ: "z", Ẓ: "Z", ġ: "gh", Ġ: "Gh" };
// Words whose everyday English spelling reads better than the rule output.
const OVERRIDES = { Allāh: "Allah", "Allāh’s": "Allah’s" };
// Sun letters assimilate the article: al-Raḥmān -> ar-Rahmaan.
const SUN = /(^|-)([Aa])l-(Th|Dh|Sh|T|D|R|Z|S|Ṣ|Ḍ|Ṭ|Ẓ|L|N)/g;

const HONORIFIC = { en: "sallallahu alayhi wa sallam", bn: "সাল্লাল্লাহু আলাইহি ওয়া সাল্লাম" };

export function respell(word) {
  if (OVERRIDES[word]) return OVERRIDES[word];
  return word
    .replace(SUN, (_, pre, a, sun) => `${pre}${a}${(LETTERS[sun] ?? sun).toLowerCase()}-${sun}`)
    .replace(/(^|-)[ʿʾ]/g, "$1") // leading ayn/hamza: silent
    .replace(/[ʿʾ]$/, "")
    .replace(/a[ʿʾ](?![aiuāīūAIU])/g, "aa") // before a consonant: long vowel (Saʿd -> Saad)
    .replace(/[ʿʾ](?![aiuāīūAIU])/g, "")
    .replace(/[ʿʾ]/g, "-") // before a vowel: short break (Saʿīd -> Sa-eed)
    .replace(new RegExp(`[${Object.keys(LETTERS).join("")}]`, "g"), (c) => LETTERS[c]);
}

export function prepareText(text, lang, names = []) {
  let s = text
    .replace(/ﷺ/g, HONORIFIC[lang])
    .replace(/^\s*([\d০-৯]+)\s*—\s*/, lang === "bn" ? "হাদিস $1। " : "Hadith $1. ")
    .replace(/\s*\([\d০-৯,،\s–-]+\)/g, ""); // citation numbers: (1, 5070)
  if (lang !== "en") return s;
  const say = new Map(names.filter((n) => n.status !== "flag").map((n) => [n.name, n.say]));
  return s.replace(NAME_RE, (w) => say.get(w) ?? respell(w));
}

async function readJson(file) {
  return JSON.parse(await readFile(file, "utf8"));
}

async function extract() {
  const prev = existsSync(namesFile) ? new Map((await readJson(namesFile)).map((n) => [n.name, n])) : new Map();
  const found = new Map();
  for (const dir of (await readdir(contentDir)).filter((d) => /^book-\d+$/.test(d))) {
    for (const h of await readJson(path.join(contentDir, dir, "hadiths.json"))) {
      const text = h.english_display ?? "";
      for (const m of text.matchAll(NAME_RE)) {
        const e = found.get(m[0]) ?? { count: 0, example: "" };
        e.count++;
        if (!e.example) e.example = text.slice(Math.max(0, m.index - 40), m.index + m[0].length + 40).replace(/\s+/g, " ").trim();
        found.set(m[0], e);
      }
    }
  }
  const names = [...found].sort((a, b) => b[1].count - a[1].count).map(([name, e], i) => {
    const old = prev.get(name); // keep reviewed spellings across re-extracts
    const reviewed = old && old.status !== "auto";
    return { id: `n${String(i + 1).padStart(4, "0")}`, name, count: e.count, say: reviewed ? old.say : respell(name), example: e.example, status: reviewed ? old.status : "auto" };
  });
  await mkdir(path.dirname(namesFile), { recursive: true });
  await writeFile(namesFile, JSON.stringify(names, null, 1) + "\n");
  const total = names.reduce((s, n) => s + n.count, 0);
  let cum = 0;
  const top = names.findIndex((n) => (cum += n.count) / total >= 0.9) + 1;
  console.log(`${names.length} names, ${total} mentions; top ${top} cover 90% -> ${path.relative(repoRoot, namesFile)}`);
}

// Review docs come back keyed by name (stable across re-extracts), not by id.
async function merge(dir) {
  const names = await readJson(namesFile);
  const byName = new Map(names.map((n) => [n.name, n]));
  let applied = 0;
  for (const file of (await readdir(dir, { recursive: true })).filter((f) => f.endsWith(".json"))) {
    const doc = await readJson(path.join(dir, file));
    const n = byName.get(doc.name);
    if (!n || !["ok", "edited", "flag"].includes(doc.status) || typeof doc.say !== "string") continue;
    Object.assign(n, { say: doc.say.trim() || n.say, status: doc.status });
    applied++;
  }
  await writeFile(namesFile, JSON.stringify(names, null, 1) + "\n");
  console.log(`merged ${applied} reviews; ${names.filter((n) => n.status === "flag").length} flagged`);
}

function test() {
  const eq = (a, b) => { if (a !== b) throw new Error(`expected "${b}", got "${a}"`); };
  eq(respell("ʿUmar"), "Umar");
  eq(respell("ʿĀʾishah"), "Aa-ishah");
  eq(respell("al-Bukhārī"), "al-Bukhaaree");
  eq(respell("al-Raḥmān"), "ar-Rahmaan");
  eq(respell("al-Ṭabarānī"), "at-Tabaraanee");
  eq(respell("al-Nasāʾī"), "an-Nasaa-ee");
  eq(respell("al-Shāfiʿī"), "ash-Shaafi-ee");
  eq(respell("Saʿīd"), "Sa-eed");
  eq(respell("Saʿd"), "Saad");
  eq(respell("Masʿūd"), "Mas-ood");
  eq(respell("wuḍūʾ"), "wudoo");
  eq(respell("al-Khaṭṭāb"), "al-Khattaab");
  eq(respell("Allāh"), "Allah");
  eq(prepareText("1 — the Messenger ﷺ said (Bukhārī (1, 5070))", "en"), "Hadith 1. the Messenger sallallahu alayhi wa sallam said (Bukhaaree)");
  eq(prepareText("১ — রাসূলুল্লাহ ﷺ বলেছেন (১৯০৭)", "bn"), "হাদিস ১। রাসূলুল্লাহ সাল্লাল্লাহু আলাইহি ওয়া সাল্লাম বলেছেন");
  console.log("ok");
}

const [cmd, arg] = process.argv.slice(2);
if (cmd === "extract") await extract();
else if (cmd === "merge" && arg) await merge(arg);
else if (cmd === "test") test();
else if (import.meta.url === `file://${process.argv[1]}`) console.log("usage: tts-names.mjs extract | merge <dir> | test");
