#!/usr/bin/env node
/**
 * Hadith narration via ElevenLabs (Sadman's cloned voices).
 *
 *   doppler run -p fulcrum -c prd -- node scripts/tts-generate.mjs pilot [count]
 *   node scripts/tts-generate.mjs check [dir]     loudness of every mp3 vs the target
 *   node scripts/tts-generate.mjs encode <src> <dest>   re-encode clips to the shipped 64k mono
 *
 * Sound is locked to the approved pilot (scripts/tts/out/pilot/good, 2026-10-19):
 * eleven_v4, the voice settings below, fixed seed, normalized to -20 LUFS.
 * Change any of these only after a new listening test.
 * Existing files are skipped, so re-runs only spend credits on what's missing.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir, readFile, writeFile, mkdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NAME_RE, prepareText } from "./tts-names.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const contentDir = path.join(repoRoot, "public/content");
const outDir = path.join(repoRoot, "scripts/tts/out");
const FFMPEG = process.env.FFMPEG || "ffmpeg";
const FFPROBE = process.env.FFPROBE || "ffprobe";

const VOICES = { en: "21oY27ltdzb8mKZxTB9D", bn: "wZrXcWQhocBRqau2DhIL" }; // Sadman English / Sadman Bangla
const MODEL = "eleven_v4";
// Pinned so account-default or voice-page changes can't drift the sound.
const VOICE_SETTINGS = { stability: 0.5, similarity_boost: 0.75, style: 0, use_speaker_boost: true, speed: 1.0 };
const SEED = 1;
const LOUDNESS = { I: -20, TP: -1.5, tolerance: 1 }; // keepers measured -19.4..-21.9 LUFS
const PILOT_MAX_CHARS = 700; // keeps the pilot inside a Starter-plan month

const readJson = async (f) => JSON.parse(await readFile(f, "utf8"));
const apiKey = process.env.ELEVENLABS_API_KEY;

async function api(pathname, init = {}) {
  const res = await fetch(`https://api.elevenlabs.io${pathname}`, { ...init, headers: { "xi-api-key": apiKey, ...init.headers } });
  if (!res.ok) throw new Error(`ElevenLabs ${res.status} on ${pathname}: ${await res.text()}`);
  return res;
}

const TARGET = `I=${LOUDNESS.I}:TP=${LOUDNESS.TP}:LRA=11`;

function measure(file, filter = "loudnorm=print_format=json") {
  const err = spawnSync(FFMPEG, ["-hide_banner", "-nostats", "-i", file, "-af", filter, "-f", "null", "-"], { encoding: "utf8" }).stderr;
  return JSON.parse(err.slice(err.lastIndexOf("{"), err.lastIndexOf("}") + 1));
}

// Shipped format: 64 kbps mono (the voice is mono anyway; half the size of 128k stereo).
// Downmix BEFORE loudnorm in both passes, or mono lands ~2 LU under target.
const MONO = "aformat=channel_layouts=mono";

// Two-pass loudnorm: single-pass undershot the target by ~1 LU on the pilot clips.
export function normalize(src, dest) {
  const m = measure(src, `${MONO},loudnorm=${TARGET}:print_format=json`);
  execFileSync(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", "-i", src, "-af",
    `${MONO},loudnorm=${TARGET}:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true`,
    "-ar", "44100", "-b:a", "64k", dest]);
}

// Re-encode existing clips to the shipped format, no API calls.
async function encode(src, dest) {
  await mkdir(dest, { recursive: true });
  for (const f of (await readdir(src)).filter((f) => f.endsWith(".mp3") && !f.endsWith(".raw.mp3"))) {
    normalize(path.join(src, f), path.join(dest, f));
    console.log(`  ${f}`);
  }
}

function loudness(file) {
  return Number(measure(file).input_i);
}

async function tts(text, lang, file) {
  if (existsSync(file)) return 0;
  const res = await api(`/v1/text-to-speech/${VOICES[lang]}?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text, model_id: MODEL, voice_settings: VOICE_SETTINGS, seed: SEED }),
  });
  const raw = `${file}.raw.mp3`;
  await writeFile(raw, Buffer.from(await res.arrayBuffer()));
  normalize(raw, file);
  await rm(raw);
  return text.length;
}

export async function loadBook(dir) {
  const en = await readJson(path.join(contentDir, dir, "hadiths.json"));
  const bnFile = path.join(contentDir, "bengali", dir, "hadiths.json");
  const bn = existsSync(bnFile) ? await readJson(bnFile) : {};
  return en.map((h) => ({ book: dir, n: h.hadith_number, en: h.english_display ?? "", bn: bn[h.hadith_number]?.text ?? "" }));
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function duration(file) {
  return Number(execFileSync(FFPROBE, ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", file], { encoding: "utf8" }).trim());
}

// ponytail: sentence-sized chunks are enough here; pathological long sentences fall back to words.
function splitText(text, max = 4500) {
  if (text.length <= max) return [text];
  const sentences = text.match(/.*?(?:[.!?।؟](?=\s|$)|$)/gs).map((s) => s.trim()).filter(Boolean);
  const chunks = [];
  for (const sentence of sentences) {
    const pieces = [];
    let rest = sentence;
    while (rest.length > max) {
      const space = rest.lastIndexOf(" ", max), cut = space > 0 ? space : max;
      pieces.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut).trim();
    }
    if (rest) pieces.push(rest);
    for (const piece of pieces) {
      const last = chunks.at(-1);
      if (last && last.length + piece.length + 1 <= max) chunks[chunks.length - 1] += ` ${piece}`;
      else chunks.push(piece);
    }
  }
  return chunks;
}

async function timestampedTts(text, lang) {
  const pathname = `/v1/text-to-speech/${VOICES[lang]}/with-timestamps?output_format=mp3_44100_128`;
  const body = JSON.stringify({ text, model_id: MODEL, voice_settings: VOICE_SETTINGS, seed: SEED });
  const tries = 6;
  for (let attempt = 1; attempt <= tries; attempt++) {
    let res;
    try {
      res = await fetch(`https://api.elevenlabs.io${pathname}`, { method: "POST", headers: { "xi-api-key": apiKey, "content-type": "application/json" }, body });
      // the body read sits inside the try too: a reset mid-download ("terminated") crashed a run on 2026-10-31
      if (res.ok) return await res.json();
    } catch (error) {
      // network drop (ECONNRESET, DNS, TLS): wait and retry instead of killing a long run
      if (attempt === tries) throw error;
      console.warn(`  retry ${attempt}/${tries} after network error: ${error.cause?.code ?? error.message}`);
      await sleep(2000 * 2 ** (attempt - 1));
      continue;
    }
    const detail = await res.text();
    if (res.status === 401 || res.status === 402 || /quota|credit|character.?limit/i.test(detail)) {
      throw new Error(`FATAL: ElevenLabs authorization/billing/quota error (${res.status}): ${detail}`);
    }
    if ((res.status === 429 || res.status >= 500) && attempt < tries) {
      console.warn(`  retry ${attempt}/${tries} after ElevenLabs ${res.status}`);
      await sleep(2000 * 2 ** (attempt - 1));
      continue;
    }
    throw new Error(`ElevenLabs ${res.status} after ${attempt} ${attempt === 1 ? "try" : "tries"}: ${detail}`);
  }
}

function appendAlignment(out, alignment, offset) {
  const keys = ["characters", "character_start_times_seconds", "character_end_times_seconds"];
  if (!keys.every((key) => Array.isArray(alignment?.[key])) || !keys.every((key) => alignment[key].length === alignment.characters.length)) {
    throw new Error("ElevenLabs returned malformed alignment data");
  }
  out.characters.push(...alignment.characters);
  out.character_start_times_seconds.push(...alignment.character_start_times_seconds.map((n) => n + offset));
  out.character_end_times_seconds.push(...alignment.character_end_times_seconds.map((n) => n + offset));
}

async function generateFull({ h, lang, text, baseDir }) {
  const dir = path.join(baseDir, lang), mp3 = path.join(dir, `${h.n}.mp3`), json = path.join(dir, `${h.n}.align.json`);
  if (existsSync(mp3) && existsSync(json)) return { skipped: true, chars: 0 };
  await mkdir(dir, { recursive: true });
  const stem = path.join(dir, `.${h.n}-${process.pid}-${Date.now()}`), chunks = splitText(text), raws = [];
  const combined = { characters: [], character_start_times_seconds: [], character_end_times_seconds: [] };
  let offset = 0;
  try {
    for (let i = 0; i < chunks.length; i++) {
      const data = await timestampedTts(chunks[i], lang), raw = `${stem}-${i}.raw.mp3`;
      if (!data.audio_base64 || data.alignment?.characters?.join("") !== chunks[i]) throw new Error(`alignment text mismatch for hadith ${h.n} ${lang} chunk ${i + 1}`);
      await writeFile(raw, Buffer.from(data.audio_base64, "base64"));
      if (i) {
        combined.characters.push(" ");
        combined.character_start_times_seconds.push(offset);
        combined.character_end_times_seconds.push(offset);
      }
      appendAlignment(combined, data.alignment, offset);
      offset += duration(raw);
      raws.push(raw);
    }
    const raw = `${stem}.raw.mp3`;
    if (raws.length === 1) await rename(raws[0], raw);
    else {
      const args = raws.flatMap((file) => ["-i", file]);
      const inputs = raws.map((_, i) => `[${i}:a]`).join("");
      execFileSync(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", ...args, "-filter_complex", `${inputs}concat=n=${raws.length}:v=0:a=1[a]`, "-map", "[a]", "-b:a", "128k", raw]);
    }
    const joined = chunks.join(" "), mp3Tmp = `${stem}.mp3`, jsonTmp = `${stem}.align.json`;
    if (combined.characters.join("") !== joined) throw new Error(`joined alignment text mismatch for hadith ${h.n} ${lang}`);
    normalize(raw, mp3Tmp);
    await writeFile(jsonTmp, JSON.stringify({ n: h.n, lang, text: joined, alignment: combined }) + "\n");
    await rename(mp3Tmp, mp3);
    await rename(jsonTmp, json); // alignment is published only after the MP3 succeeds
    return { skipped: false, chars: joined.length };
  } finally {
    for (const file of [...raws, `${stem}.raw.mp3`, `${stem}.mp3`, `${stem}.align.json`]) await rm(file, { force: true });
  }
}

function runOptions(args) {
  const out = { from: 1, stopAfter: Infinity, concurrency: 3, maxChars: Infinity };
  const names = { "--from": "from", "--stop-after": "stopAfter", "--concurrency": "concurrency", "--max-chars": "maxChars" };
  for (let i = 0; i < args.length; i += 2) {
    if (!names[args[i]] || args[i + 1] == null) throw new Error(`unknown or incomplete option: ${args[i]}`);
    out[names[args[i]]] = Number(args[i + 1]);
  }
  if (![out.from, out.stopAfter, out.concurrency, out.maxChars].every((n) => n > 0 && (!Number.isFinite(n) || Number.isInteger(n)))) throw new Error("run options must be positive integers");
  return out;
}

async function run(langArg, args) {
  if (!['en', 'bn', 'both'].includes(langArg)) throw new Error("run language must be en, bn, or both");
  const opts = runOptions(args), names = await readJson(path.join(repoRoot, "scripts/tts/names.json"));
  const dirs = (await readdir(contentDir)).filter((d) => /^book-\d+$/.test(d)).sort((a, b) => Number(a.slice(5)) - Number(b.slice(5)));
  const all = (await Promise.all(dirs.map(loadBook))).flat().sort((a, b) => a.n - b.n);
  const hadiths = all.filter((h) => h.n >= opts.from).slice(0, opts.stopAfter);
  const langs = langArg === "both" ? ["en", "bn"] : [langArg], baseDir = process.env.AUDIO_DIR || path.join(outDir, "full"), jobs = [];
  let reserved = 0, capped = false;
  outer: for (const h of hadiths) for (const lang of langs) {
    const text = prepareText(h[lang], lang, names);
    if (!text.trim()) { console.log(`skip empty ${lang} hadith ${h.n}`); continue; }
    const dir = path.join(baseDir, lang);
    if (existsSync(path.join(dir, `${h.n}.mp3`)) && existsSync(path.join(dir, `${h.n}.align.json`))) continue;
    if (reserved + text.length > opts.maxChars) { capped = true; break outer; }
    reserved += text.length;
    jobs.push({ h, lang, text, baseDir });
  }
  const { count, chars } = await pool(jobs, opts.concurrency);
  console.log(`done: ${count} generated, ${chars} chars${capped ? `; stopped before --max-chars ${opts.maxChars}` : ""}`);
}

async function pool(jobs, concurrency) {
  let cursor = 0, count = 0, chars = 0, failure;
  async function worker() {
    while (!failure) {
      const job = jobs[cursor++];
      if (!job) return;
      try {
        const result = await generateFull(job);
        if (!result.skipped) {
          count++; chars += result.chars;
          console.log(`  ${job.h.n} ${job.lang}`);
          if (count % 50 === 0) console.log(`progress: ${count} generated, ${chars} chars`);
        }
      } catch (error) { failure = error; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, worker));
  if (failure) throw failure;
  return { count, chars };
}

const bnDigits = (n) => String(n).replace(/\d/g, (d) => "০১২৩৪৫৬৭৮৯"[d]);
// "12 — Chapter: X" / "১২ — অধ্যায়: X" / "অধ্যায়" -> "X" (the number is spoken from chapter_number instead)
const bareTitle = (t = "") => t.replace(/^(?:\s*(?:[\d০-৯]+\s*[—–.:)-]|chapter|অধ্যায়)\s*:?)+/i, "").trim();

export function chapterText(c, lang, names) {
  const title = bareTitle(c[`title_${lang}`]), intro = c[`intro_${lang}_display`] ?? "";
  const head = lang === "bn"
    ? `অধ্যায়${c.chapter_number == null ? "" : ` ${bnDigits(c.chapter_number)}`}।${title ? ` ${title}।` : ""}`
    : `Chapter${c.chapter_number == null ? "" : ` ${c.chapter_number}`}.${title ? ` ${title.replace(/[.:;,]?$/, ".")}` : ""}`; // 39 chapters have no number
  return prepareText(intro ? `${head} ${intro}` : head, lang, names);
}

// One clip per chapter per language: spoken number + title + intro, saved as chapters/<lang>/<chapter id>.mp3
async function chapters(langArg, args) {
  if (!['en', 'bn', 'both'].includes(langArg)) throw new Error("chapters language must be en, bn, or both");
  const opts = runOptions(args.filter((a) => a !== "--dry")), names = await readJson(path.join(repoRoot, "scripts/tts/names.json"));
  const dirs = (await readdir(contentDir)).filter((d) => /^book-\d+$/.test(d)).sort((a, b) => Number(a.slice(5)) - Number(b.slice(5)));
  const langs = langArg === "both" ? ["en", "bn"] : [langArg];
  const baseDir = path.join(process.env.AUDIO_DIR || path.join(outDir, "full"), "chapters"), jobs = [];
  let reserved = 0, capped = false;
  outer: for (const dir of dirs) {
    const en = (await readJson(path.join(contentDir, dir, "chapters.json"))).chapters;
    const bnFile = path.join(contentDir, "bengali", dir, "chapters.json");
    const bn = new Map(existsSync(bnFile) ? (await readJson(bnFile)).chapters.map((c) => [c.id, c]) : []);
    for (const c of en.sort((a, b) => a.sort_order - b.sort_order)) for (const lang of langs) {
      const src = lang === "bn" ? bn.get(c.id) && { ...bn.get(c.id), chapter_number: c.chapter_number } : c;
      if (!src) continue; // ponytail: 206 chapters have no Bangla entry, they stay silent in bn
      const text = chapterText(src, lang, names), out = path.join(baseDir, lang);
      if (existsSync(path.join(out, `${c.id}.mp3`)) && existsSync(path.join(out, `${c.id}.align.json`))) continue;
      if (reserved + text.length > opts.maxChars) { capped = true; break outer; }
      reserved += text.length;
      jobs.push({ h: { n: c.id }, lang, text, baseDir });
    }
  }
  console.log(`chapters: ${jobs.length} clips, ${reserved} chars queued`);
  if (args.includes("--dry")) return jobs.slice(0, 4).forEach((j) => console.log(`${j.lang} ${j.h.n}: ${j.text.slice(0, 160)}`));
  const { count, chars } = await pool(jobs, opts.concurrency);
  console.log(`done: ${count} chapter clips, ${chars} chars${capped ? `; stopped before --max-chars ${opts.maxChars}` : ""}`);
}

// Most name mentions per character, one hadith per book, both languages present.
async function pickPilot(count, names) {
  const books = (await readdir(contentDir)).filter((d) => /^book-\d+$/.test(d));
  const best = [];
  for (const dir of books) {
    let top = null;
    for (const h of await loadBook(dir)) {
      if (!h.bn) continue;
      const en = prepareText(h.en, "en", names), bn = prepareText(h.bn, "bn");
      if (en.length < 250 || Math.max(en.length, bn.length) > PILOT_MAX_CHARS) continue;
      const score = (h.en.match(NAME_RE) ?? []).length / en.length;
      if (!top || score > top.score) top = { ...h, en, bn, score };
    }
    if (top) best.push(top);
  }
  return best.sort((a, b) => b.score - a.score).slice(0, count);
}

async function pilot(count) {
  const names = await readJson(path.join(repoRoot, "scripts/tts/names.json"));
  const picks = await pickPilot(count, names);
  const cost = picks.reduce((s, h) => s + h.en.length + h.bn.length, 0);
  const sub = await (await api("/v1/user/subscription")).json();
  const left = sub.character_limit - sub.character_count;
  console.log(`pilot: ${picks.length} hadith x 2 langs = ~${cost} chars; ${left} left on plan`);
  if (cost > left) throw new Error("not enough credits; lower count or upgrade the plan");

  const dir = path.join(outDir, "pilot");
  await mkdir(dir, { recursive: true });
  let spent = 0, script = "";
  for (const h of picks) {
    const tag = `${h.book}-h${h.n}`;
    script += `## ${tag}\n\nEN:\n${h.en}\n\nBN:\n${h.bn}\n\n`;
    for (const lang of ["en", "bn"]) {
      spent += await tts(h[lang], lang, path.join(dir, `${tag}-${lang}-${MODEL}.mp3`));
      console.log(`  ${tag} ${lang}`);
    }
  }
  await writeFile(path.join(dir, "script.md"), script);
  console.log(`done, ${spent} chars spent -> ${path.relative(repoRoot, dir)}`);
}

async function check(dir) {
  const files = (await readdir(dir, { recursive: true })).filter((f) => f.endsWith(".mp3") && !f.endsWith(".raw.mp3"));
  let bad = 0;
  for (const f of files) {
    const i = loudness(path.join(dir, f));
    const off = !(Math.abs(i - LOUDNESS.I) <= LOUDNESS.tolerance);
    if (off) bad++;
    console.log(`${off ? "OFF" : "ok "} ${i.toFixed(1)} LUFS  ${f}`);
  }
  console.log(`${files.length - bad}/${files.length} within ${LOUDNESS.I}±${LOUDNESS.tolerance} LUFS`);
  if (bad) process.exitCode = 1;
}

const [cmd, arg, ...args] = process.argv.slice(2);
// CLI only when run directly; tts-speechify.mjs imports normalize() from here.
if (process.argv[1] !== fileURLToPath(import.meta.url)) { /* imported */ }
else if (cmd === "check") await check(arg ?? outDir);
else if (cmd === "encode" && arg && process.argv[4]) await encode(arg, process.argv[4]);
else if (cmd === "chapters" && args.includes("--dry")) await chapters(arg, args);
else if ((cmd === "run" || cmd === "pilot" || cmd === "chapters") && !apiKey) throw new Error("ELEVENLABS_API_KEY missing; run through `doppler run -p fulcrum -c prd --`");
else if (cmd === "run") await run(arg, args);
else if (cmd === "chapters") await chapters(arg, args);
else if (cmd === "pilot") await pilot(Number(arg) || 5);
else console.log("usage: tts-generate.mjs run <en|bn|both> [--from N] [--stop-after K] [--concurrency C] [--max-chars X] | chapters <en|bn|both> [--concurrency C] [--max-chars X] [--dry] | pilot [count] | check [dir] | encode <srcdir> <destdir>");
