#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadBook } from "./tts-generate.mjs";
import { prepareText } from "./tts-names.mjs";
import { manuscriptHtml } from "./shorts/manuscript.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const root = path.join(repo, "scripts/shorts"), assets = path.join(root, "assets"), fonts = path.join(root, "fonts");
const audioRoot = process.env.AUDIO_DIR || path.join(repo, "scripts/tts/out/full");
const outboxRoot = process.env.OUTBOX || path.join(root, "outbox"), stateFile = path.join(root, "state.json");
const FFMPEG = process.env.FFMPEG || "ffmpeg", FFPROBE = process.env.FFPROBE || "ffprobe";
const LEAD = 0.6, OUTRO = 2.8, MAX_PART = 170, FB_MAX = 90, FB_TARGET = 88, HYPERFRAMES = "hyperframes@0.8.204", ISLAM_TOPIC = 12;
const names = JSON.parse(await readFile(path.join(repo, "scripts/tts/names.json"), "utf8"));
const books = JSON.parse(await readFile(path.join(repo, "public/content/books.json"), "utf8"));
const bookRows = new Map();

const bnDigits = (value) => String(value).replace(/\d/g, (d) => "০১২৩৪৫৬৭৮৯"[d]);
const json = (file) => readFile(file, "utf8").then(JSON.parse);
const assert = (ok, message) => { if (!ok) throw new Error(`selftest: ${message}`); };

function captionText(text) {
  return text.replace(/^\s*[\d০-৯]+\s*—\s*/, "").replace(/\s*\([\d০-৯,،\s–-]+\)/g, "").replace(/\s+/g, " ").trim();
}

function key(text) {
  return [...text.normalize("NFD").toLocaleLowerCase()].filter((c) => /[\p{L}\p{N}]/u.test(c)).join("");
}

function captionTokens(text) {
  const tokens = [];
  for (const token of captionText(text).split(/\s+/).filter(Boolean)) {
    if (!key(token) && tokens.length) tokens[tokens.length - 1] += ` ${token}`;
    else tokens.push(token);
  }
  return tokens;
}

function proportional(tokens, alignment) {
  const end = Number(alignment.character_end_times_seconds.at(-1) || 0), total = tokens.reduce((n, t) => n + [...t].length, 0) || 1;
  let used = 0;
  return tokens.map((text) => {
    const start = end * used / total;
    used += [...text].length;
    return { text, start, end: end * used / total };
  });
}

function mapCaptions(raw, lang, n, alignment, quiet = false) {
  const tokens = captionTokens(raw), chars = alignment.characters || [];
  const normalized = [], indexes = [];
  chars.forEach((char, i) => {
    for (const letter of key(char)) { normalized.push(letter); indexes.push(i); }
  });
  const haystack = normalized.join(""), prefix = key(prepareText(`${lang === "bn" ? bnDigits(n) : n} —`, lang, names));
  let cursor = haystack.indexOf(prefix);
  cursor = cursor < 0 ? 0 : cursor + prefix.length;
  const mapped = [];
  for (const text of tokens) {
    const wanted = key(prepareText(text, lang, names)), found = wanted && haystack.indexOf(wanted, cursor);
    if (found === false || found < cursor) {
      if (!quiet) console.warn(`warning: caption mapping failed for ${lang} hadith ${n} at "${text}"; using proportional timing`);
      return proportional(tokens, alignment);
    }
    const first = indexes[found], last = indexes[found + wanted.length - 1];
    mapped.push({ text, start: Number(alignment.character_start_times_seconds[first]), end: Number(alignment.character_end_times_seconds[last]) });
    cursor = found + wanted.length;
  }
  return mapped;
}

// ponytail: character ceilings approximate 840 px at the locked font sizes; deterministic wrapping wins over font probing.
function paginate(tokens, lang) {
  const width = lang === "bn" ? 24 : 26, pages = [];
  let lines = [], line = [];
  const lineLength = (items) => items.reduce((n, t) => n + [...t.text].length, 0) + Math.max(0, items.length - 1);
  const emit = () => { if (line.length) lines.push(line); if (lines.length) pages.push({ lines, tokens: lines.flat() }); lines = []; line = []; };
  for (const token of tokens) {
    if (line.length && lineLength([...line, token]) > width) {
      lines.push(line); line = [];
      if (lines.length === 5) emit();
    }
    line.push(token);
    const fullness = lines.length + Math.min(1, lineLength(line) / width);
    if (/[.?!।””’:;,]$/u.test(token.text) && fullness >= 3) emit();
  }
  emit();
  return pages;
}

function splitParts(tokens, duration, maxPart = MAX_PART) {
  if (duration <= maxPart) return [{ start: 0, end: duration, tokens }];
  const cuts = [0];
  while (duration - cuts.at(-1) > maxPart) {
    const target = cuts.at(-1) + maxPart, choices = tokens.map((t, i) => ({ time: t.start, sentence: i > 0 && /[.?!।””]$/u.test(tokens[i - 1].text) }))
      .filter((c) => c.time > cuts.at(-1) && c.time <= target);
    const cut = choices.filter((c) => c.sentence).at(-1) || choices.at(-1);
    if (!cut) break;
    cuts.push(cut.time);
  }
  cuts.push(duration);
  return cuts.slice(0, -1).map((start, i) => ({ start, end: cuts[i + 1], tokens: tokens.filter((t) => t.start >= start && t.start < cuts[i + 1]) }));
}

function titleFor(lang, n, text, part = 1, parts = 1) {
  const clean = captionText(text), quoted = clean.match(/“([^”]+)”/u)?.[1], source = quoted || clean;
  const excerpt = source.match(/^.*?[.!?।](?:\s|$)/u)?.[0]?.trim() || source;
  const prefix = lang === "bn" ? `হাদিস ${bnDigits(n)} · ` : `Hadith ${n} · `, suffix = parts > 1 ? ` (Part ${part}/${parts})` : "";
  const available = 90 - suffix.length;
  let base = prefix + excerpt;
  if ([...base].length > available) {
    const raw = [...base].slice(0, available - 1).join(""), boundary = raw.lastIndexOf(" ");
    base = `${raw.slice(0, boundary > prefix.length ? boundary : raw.length).trimEnd()}…`;
  }
  return base + suffix;
}

function descriptionFor(lang, n, text) {
  const clean = captionText(text), short = [...clean].length <= 300 ? clean : `${[...clean].slice(0, 299).join("").replace(/\s+\S*$/, "")}…`;
  const tags = lang === "bn" ? ["হাদিস", "ইসলাম", "সুন্নাহ", "hadith", "shorts"] : ["hadith", "islam", "sunnah", "prophetmuhammad", "shorts"];
  return { description: `${short}\n\nRead the full hadith: https://jami-al-kamil.com/hadith/${n}\n\n${tags.map((t) => `#${t}`).join(" ")}`, tags };
}

const assTime = (seconds) => {
  const cs = Math.max(0, Math.round(seconds * 100)), h = Math.floor(cs / 360000), m = Math.floor(cs / 6000) % 60, s = Math.floor(cs / 100) % 60;
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(cs % 100).padStart(2, "0")}`;
};
const assEscape = (text) => text.replace(/\\/g, "\\\\").replace(/{/g, "\\{").replace(/}/g, "\\}");
const filterPath = (value) => value.replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\\'").replace(/,/g, "\\,").replace(/\[/g, "\\[").replace(/\]/g, "\\]");

function assDocument({ lang, n, book, part, parts, pages, narration }) {
  const bodyFont = lang === "bn" ? "Noto Serif Bengali" : "Lora", bodySize = lang === "bn" ? 56 : 60;
  const bookNo = Number(book.book_number), bookTitle = book.title_en.replace(/^(?:Book\s+)?\d+\s*[—–-]\s*/i, "");
  let sub = lang === "bn" ? `হাদিস ${bnDigits(n)} · কিতাব ${bnDigits(bookNo)}` : `Hadith ${n} · Book ${bookNo} — ${bookTitle}`;
  if (parts > 1) sub += lang === "bn" ? ` · পর্ব ${bnDigits(part)}/${bnDigits(parts)}` : ` · Part ${part}/${parts}`;
  const end = LEAD + narration, total = end + OUTRO, footer = lang === "bn" ? "আবৃত্তি: সাদমান" : "Recited by Sadman";
  const styles = [
    "Style: Wordmark,Lora,34,&H004AA2C9,&H004AA2C9,&H60000000,&H00000000,0,0,0,0,100,100,8,0,1,0,1,8,90,150,0,1",
    `Style: Header,${bodyFont},36,&H4DD2E6EF,&H4DD2E6EF,&H60000000,&H00000000,0,0,0,0,100,100,0,0,1,0,1,8,90,150,0,1`,
    `Style: Body,${bodyFont},${bodySize},&H005AB6E2,&H73D2E6EF,&H70000000,&H00000000,0,0,0,0,100,100,0,0,1,1,2,4,90,150,0,1`,
    `Style: Footer,${bodyFont},30,&H80D2E6EF,&H80D2E6EF,&H70000000,&H00000000,0,0,0,0,100,100,0,0,1,0,1,8,90,150,0,1`,
    "Style: Site,Lora,32,&H005AB6E2,&H005AB6E2,&H70000000,&H00000000,0,0,0,0,100,100,0,0,1,0,1,8,90,150,0,1",
    `Style: Outro,${bodyFont},48,&H00D2E6EF,&H00D2E6EF,&H70000000,&H00000000,0,0,0,0,100,100,0,0,1,1,2,5,90,150,0,1`,
  ];
  const events = [
    `Dialogue: 0,0:00:00.00,${assTime(end)},Wordmark,,0,0,0,,{\\an8\\pos(540,250)\\fsp8}JAMI AL-KAMIL`,
    `Dialogue: 0,0:00:00.00,${assTime(end)},Header,,0,0,0,,{\\an8\\pos(540,305)}${assEscape(sub)}`,
    `Dialogue: 0,0:00:00.00,${assTime(end)},Footer,,0,0,0,,{\\an8\\pos(540,1500)}${footer}`,
    `Dialogue: 0,0:00:00.00,${assTime(end)},Site,,0,0,0,,{\\an8\\pos(540,1550)}jami-al-kamil.com`,
  ];
  for (let p = 0; p < pages.length; p++) {
    // First page is on screen from frame 0; the spoken "Hadith N." prefix becomes a silent leading \k.
    const page = pages[p], start = p === 0 ? 0 : LEAD + page.tokens[0].start, stop = p + 1 < pages.length ? LEAD + pages[p + 1].tokens[0].start : end;
    const lead = p === 0 ? `{\\k${Math.round((LEAD + page.tokens[0].start) * 100)}}` : "";
    const text = lead + page.lines.map((line) => line.map((token) => {
      const shown = assEscape(token.text).replace(/ﷺ/g, `{\\fnAmiri}ﷺ{\\fn${bodyFont}}`);
      return `{\\k${token.k}}${shown}`;
    }).join(" ")).join("\\N");
    events.push(`Dialogue: 1,${assTime(start)},${assTime(stop)},Body,,0,0,0,,{\\an4\\pos(90,880)}${text}`);
  }
  const outro = lang === "bn" ? ["সকল ১৬,৫৪৬ হাদিস বিনামূল্যে পড়ুন", "jami-al-kamil.com", "পরবর্তী হাদিসের জন্য ফলো করুন"] : ["Read all 16,546 hadith free", "jami-al-kamil.com", "Follow for the next hadith"];
  outro.forEach((line, i) => events.push(`Dialogue: 2,${assTime(end)},${assTime(total)},Outro,,0,0,0,,{\\an5\\pos(540,${820 + i * 100})\\fad(300,0)}${line}`));
  return `[Script Info]\nScriptType: v4.00+\nPlayResX: 1080\nPlayResY: 1920\nWrapStyle: 2\nScaledBorderAndShadow: yes\n\n[V4+ Styles]\nFormat: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding\n${styles.join("\n")}\n\n[Events]\nFormat: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text\n${events.join("\n")}\n`;
}

function probe(file) {
  return Number(execFileSync(FFPROBE, ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", file], { encoding: "utf8" }).trim());
}

async function ambience(n) {
  const dir = path.join(assets, "ambience");
  if (!existsSync(dir)) return null;
  const files = (await readdir(dir)).filter((f) => f.endsWith(".mp3")).sort();
  return files.length ? path.join(dir, files[n % files.length]) : null;
}

// HyperFrames draws the silent picture; the ffmpeg pass below adds narration, bed, page turns and loudnorm.
async function hyperframes(d, output) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "jami-hf-"));
  try {
    await mkdir(path.join(dir, "assets/fonts"), { recursive: true });
    for (const f of await readdir(fonts)) await copyFile(path.join(fonts, f), path.join(dir, "assets/fonts", f));
    await writeFile(path.join(dir, "hyperframes.json"), JSON.stringify({ paths: { assets: "assets" } }) + "\n");
    await writeFile(path.join(dir, "index.html"), manuscriptHtml(d));
    // HyperFrames shells out to whatever ffmpeg is first on PATH; point it at ours (Mac: ffmpeg-full).
    const env = FFMPEG.includes("/") ? { ...process.env, PATH: `${path.dirname(FFMPEG)}${path.delimiter}${process.env.PATH}` } : process.env;
    execFileSync("npx", ["--yes", HYPERFRAMES, "render", "-o", output, "--fps", "30", "-q", "delivery"], { cwd: dir, env, stdio: "pipe", maxBuffer: 50 * 1024 * 1024 });
  } finally { await rm(dir, { recursive: true, force: true }); }
}

async function renderPart(data, segment, index, count, output, options = {}, platforms = null) {
  const part = index + 1, suffix = platforms?.join() === "facebook" ? `-fb${part}` : count > 1 ? `-p${part}` : "", name = `${data.n}${suffix}`, final = path.join(output, `${name}.mp4`);
  const tmp = path.join(output, `.${name}-${process.pid}.mp4`), ass = path.join(output, `.${name}-${process.pid}.ass`), metaTmp = path.join(output, `.${name}-${process.pid}.json`);
  const narration = segment.end - segment.start;
  const tokens = segment.tokens.map((token, i, all) => ({ ...token, start: token.start - segment.start, end: token.end - segment.start,
    k: Math.max(1, Math.round((((all[i + 1]?.start ?? segment.end) - token.start) * 100))) }));
  if (tokens.length) tokens.at(-1).k = Math.max(1, Math.round((narration - tokens.at(-1).start) * 100));
  const pages = paginate(tokens, data.lang), total = LEAD + narration + OUTRO, engine = options.engine || process.env.SHORTS_ENGINE || "hyperframes";
  const picture = engine === "hyperframes" ? path.join(os.tmpdir(), `jami-${data.lang}-${name}-${process.pid}.hf.mp4`) : null;
  if (picture) await hyperframes({ ...data, part, parts: count, narration, lead: LEAD, outro: OUTRO, pages: pages.map((p) => p.lines) }, picture);
  else await writeFile(ass, assDocument({ ...data, part, parts: count, pages, narration }));
  const bg = options.fallback ? null : path.join(assets, "bg-loop.mp4"), bed = options.noBed ? null : await ambience(data.n);
  // ponytail: turns land in the breath before each page (on the first word, the voice masked them), never before the last word ends
  const TURN_EARLY = 0.35;
  const turn = path.join(assets, "page-turn.mp3"), turns = pages.slice(1).map((p, i) => LEAD + Math.max(pages[i].tokens.at(-1).end, p.tokens[0].start - TURN_EARLY));
  const args = ["-hide_banner", "-loglevel", "error", "-y"];
  if (picture) args.push("-i", picture);
  else if (bg && existsSync(bg)) args.push("-stream_loop", "-1", "-i", bg); else args.push("-f", "lavfi", "-i", `color=c=0x0E2A1F:s=1080x1920:r=30:d=${total}`); // ponytail: local/selftest fallback
  args.push("-i", data.audio);
  let nextInput = 2, bedInput = -1, turnInput = -1;
  if (bed) { bedInput = nextInput++; args.push("-stream_loop", "-1", "-i", bed); }
  if (turns.length && existsSync(turn)) { turnInput = nextInput++; args.push("-i", turn); }
  const filters = [`[1:a]atrim=start=${segment.start}:end=${segment.end},asetpts=PTS-STARTPTS,adelay=600:all=1,apad=pad_dur=${OUTRO}[voice]`], mix = ["[voice]"];
  if (bedInput >= 0) {
    filters.push(`[${bedInput}:a]atrim=duration=${total},asetpts=PTS-STARTPTS,volume=-22dB,afade=t=in:st=0:d=1,afade=t=out:st=${Math.max(0, total - 1.5)}:d=1.5[bed]`); mix.push("[bed]");
  }
  if (turnInput >= 0) {
    if (turns.length > 1) filters.push(`[${turnInput}:a]asplit=${turns.length}${turns.map((_, i) => `[pt${i}]`).join("")}`);
    turns.forEach((time, i) => { const src = turns.length > 1 ? `[pt${i}]` : `[${turnInput}:a]`; filters.push(`${src}adelay=${Math.round(time * 1000)}:all=1,volume=-3dB[p${i}]`); mix.push(`[p${i}]`); });
  }
  filters.push(`${mix.join("")}amix=inputs=${mix.length}:duration=longest:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=11[a]`);
  const vf = `scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,ass=filename='${filterPath(ass)}':fontsdir='${filterPath(fonts)}':shaping=complex`;
  const video = picture ? ["-c:v", "copy"] : ["-vf", vf, "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-r", "30"]; // HyperFrames output is already h264/yuv420p/30fps
  args.push("-filter_complex", filters.join(";"), "-map", "0:v:0", "-map", "[a]", ...video, "-t", String(total), "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-movflags", "+faststart", tmp);
  const { description, tags } = descriptionFor(data.lang, data.n, data.raw), title = titleFor(data.lang, data.n, data.raw, part, count);
  await writeFile(metaTmp, JSON.stringify({ lang: data.lang, n: data.n, part, parts: count, title, description, tags, file: path.basename(final), ...(platforms && { platforms }) }, null, 2) + "\n");
  try {
    execFileSync(FFMPEG, args, { stdio: "pipe", maxBuffer: 20 * 1024 * 1024 });
    await rename(tmp, final); await rename(metaTmp, path.join(output, `${name}.json`));
    return final;
  } finally { for (const f of [ass, tmp, metaTmp, picture]) if (f) await rm(f, { force: true }); }
}

async function findHadith(n) {
  for (const book of books.sort((a, b) => a.book_number - b.book_number)) {
    if (!bookRows.has(book.book_number)) bookRows.set(book.book_number, await loadBook(`book-${book.book_number}`));
    const hadith = bookRows.get(book.book_number).find((h) => h.n === n);
    if (hadith) return { hadith, book };
  }
  throw new Error(`hadith ${n} not found`);
}

// Facebook cuts reels at 90 s: when any video runs longer, the main parts skip Facebook and <=88 s parts go to Facebook alone.
async function renderData(data, output, options = {}) {
  await mkdir(output, { recursive: true });
  const duration = probe(data.audio), mapped = mapCaptions(data.raw, data.lang, data.n, data.align.alignment);
  const parts = splitParts(mapped, duration), long = parts.some((p) => LEAD + p.end - p.start + OUTRO > FB_MAX);
  // Rendered into a hidden stage so a failed Facebook check leaves nothing half-queued in the outbox.
  const stage = await mkdtemp(path.join(output, ".stage-")), staged = [];
  try {
    if (!options.facebookOnly) for (let i = 0; i < parts.length; i++) staged.push(await renderPart(data, parts[i], i, parts.length, stage, options, long ? NOT_FACEBOOK : null));
    if (long) {
      const fbParts = splitParts(mapped, duration, FB_TARGET - LEAD - OUTRO);
      for (let i = 0; i < fbParts.length; i++) {
        const file = await renderPart(data, fbParts[i], i, fbParts.length, stage, options, ["facebook"]), seconds = probe(file);
        console.log(`  facebook ${data.lang} ${data.n} part ${i + 1}/${fbParts.length}: ${seconds.toFixed(1)} s · ${(await json(file.replace(/\.mp4$/, ".json"))).title}`);
        if (seconds > FB_MAX) throw new Error(`facebook part ${i + 1}/${fbParts.length} of ${data.lang} hadith ${data.n} is ${seconds.toFixed(1)} s (max ${FB_MAX}); nothing queued`);
        staged.push(file);
      }
    } else if (options.facebookOnly) console.log(`  ${data.lang} ${data.n}: every video is ${FB_MAX} s or less, no Facebook parts`);
    const files = [];
    for (const file of staged) {
      const final = path.join(output, path.basename(file));
      await rename(file, final); await rename(file.replace(/\.mp4$/, ".json"), final.replace(/\.mp4$/, ".json"));
      console.log(`  wrote ${path.relative(repo, final)}`); files.push(final);
    }
    return files;
  } finally { await rm(stage, { recursive: true, force: true }); }
}

async function renderHadith(lang, n, output, options = {}) {
  const audio = path.join(audioRoot, lang, `${n}.mp3`), alignFile = path.join(audioRoot, lang, `${n}.align.json`);
  if (!existsSync(audio) || !existsSync(alignFile)) { const error = new Error(`missing audio/alignment for ${lang} hadith ${n}`); error.missingAudio = true; throw error; }
  const { hadith, book } = await findHadith(n), raw = hadith[lang];
  if (!raw) throw new Error(`missing ${lang} display text for hadith ${n}`);
  return renderData({ lang, n, raw, book, audio, align: await json(alignFile) }, output, options);
}

async function alertTelegram(message) {
  // Telegram is off since 2026-11-13: alerts go to the Duet Islam outbox.
  try {
    const { appendFileSync } = await import("node:fs");
    const line = { ts: new Date().toISOString().slice(0, 19) + "+00:00", source: "jami-shorts", text: message };
    appendFileSync(process.env.ISLAM_OUTBOX || "/docker/fulcrum-api/client-work-outbox/islam-outbox.jsonl", JSON.stringify(line) + "\n");
  } catch (error) { console.warn(`Client Work alert failed: ${error.message}`); }
}

async function saveState(state) {
  await mkdir(path.dirname(stateFile), { recursive: true });
  const tmp = `${stateFile}.${process.pid}.tmp`; await writeFile(tmp, JSON.stringify(state, null, 2) + "\n"); await rename(tmp, stateFile);
}

async function daily(perLang, buffer) {
  const state = existsSync(stateFile) ? await json(stateFile) : { en: 1, bn: 1 };
  for (const lang of ["en", "bn"]) {
    const dir = path.join(outboxRoot, lang); await mkdir(dir, { recursive: true });
    let queued = (await readdir(dir)).filter((f) => f.endsWith(".mp4") && !f.startsWith(".") && !FB_FILE.test(f)).length, made = 0;
    while (queued < buffer && made < perLang) {
      const n = state[lang];
      try {
        const files = await renderHadith(lang, n, dir); queued += files.filter((f) => !FB_FILE.test(f)).length; made++; state[lang] = n + 1; await saveState(state);
      } catch (error) {
        console.error(error.message); await alertTelegram(`Jami Shorts ${lang} hadith ${n}: ${error.message}`);
        if (error.missingAudio) break;
        throw error;
      }
    }
    console.log(`${lang}: ${queued}/${buffer} videos queued; ${made} new hadith(s)`);
  }
}

const UPLOAD_API = "https://api.upload-post.com/api", PLATFORMS = ["tiktok", "instagram", "youtube", "facebook"];
// ponytail: one "Al Jami al Kamil" page takes both languages; it is connected in both Upload-Post profiles.
const FACEBOOK_PAGE_ID = "1485529651303728";
const NOT_FACEBOOK = PLATFORMS.filter((p) => p !== "facebook"), FB_FILE = /-fb\d+\.mp4$/;
const isFacebookOnly = (meta) => meta.platforms?.join() === "facebook";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const timestamp = () => new Date().toISOString();

function errorDetail(error) {
  const cause = error?.cause;
  const extra = [cause?.code, cause?.message].filter(Boolean).join(": ");
  return extra && !String(error.message).includes(extra) ? `${error.message} (${extra})` : error.message;
}

function retryableStatus(status) {
  return status === 408 || status === 429 || status >= 500;
}

async function requestWithRetry(makeRequest, { attempts = 5, delayMs = 5_000, operation = "request" } = {}) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const response = await makeRequest();
      if (!retryableStatus(response.status) || attempt === attempts) return response;
      lastError = new Error(`HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
      if (attempt === attempts) break;
    }
    const wait = delayMs * 2 ** (attempt - 1);
    console.warn(`${timestamp()} ${operation} attempt ${attempt}/${attempts} failed: ${errorDetail(lastError)}; retrying in ${wait}ms`);
    await sleep(wait);
  }
  throw new Error(`${operation} failed after ${attempts} attempts: ${errorDetail(lastError)}`, { cause: lastError });
}

// One upload to every platform in PLATFORMS. Returns per-platform rows; throws on HTTP errors or a poll timeout.
async function uploadPost(meta, file, user, apiKey, http, pollMs, retryDelayMs) {
  // attempt bumps only after a job definitively failed; a retry with the same key returns the existing job, never a duplicate.
  const id = `jami-${meta.lang}-${meta.n}-${isFacebookOnly(meta) ? "fb" : "p"}${meta.part}${meta.attempt ? `-a${meta.attempt}` : ""}`, auth = { Authorization: `Apikey ${apiKey}` };
  // TikTok and Instagram ignore description, so their caption carries the link and hashtags.
  const caption = [meta.title, ...meta.description.split("\n\n").slice(1)].join("\n\n"), video = await readFile(file);
  const fields = { user, title: meta.title, description: meta.description, tiktok_title: caption, instagram_title: caption, facebook_page_id: FACEBOOK_PAGE_ID, facebook_media_type: "REELS", facebook_title: meta.title, facebook_description: caption, facebook_is_ai_generated: "true", media_type: "REELS", defaultLanguage: meta.lang, is_ai_generated: "true", async_upload: "true", request_id: id, external_id: id };
  const makeForm = () => {
    const form = new FormData();
    for (const [name, value] of Object.entries(fields)) form.append(name, value);
    for (const platform of meta.platforms || PLATFORMS) form.append("platform[]", platform);
    for (const tag of meta.tags) form.append("tags[]", tag);
    form.append("video", new Blob([video], { type: "video/mp4" }), path.basename(file));
    return form;
  };
  const res = await requestWithRetry(
    () => http(`${UPLOAD_API}/upload`, { method: "POST", headers: { ...auth, "Idempotency-Key": id }, body: makeForm() }),
    { delayMs: retryDelayMs, operation: `upload-post ${id}` },
  );
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`upload-post ${res.status}: ${body.message || body.error || "no body"}`);
  let results = body.results;
  for (let i = 0; !results; i++) {
    if (i >= 180) {
      const error = new Error(`upload-post ${id} still processing after ${(180 * pollMs) / 60000} min; next run re-polls via the same key`);
      error.pending = true;
      throw error;
    }
    await sleep(pollMs);
    const statusResponse = await requestWithRetry(
      () => http(`${UPLOAD_API}/uploadposts/status?request_id=${encodeURIComponent(body.request_id || id)}`, { headers: auth }),
      { delayMs: retryDelayMs, operation: `upload-post status ${id}` },
    );
    const status = await statusResponse.json().catch(() => ({}));
    if (["completed", "failed"].includes(status.status)) results = status.results || [];
  }
  // Sync responses key results by platform; status polls return an array.
  return Array.isArray(results) ? results : Object.entries(results).map(([platform, row]) => ({ platform, ...row }));
}

async function saveJson(file, data) {
  const tmp = `${file}.${process.pid}.tmp`; await writeFile(tmp, JSON.stringify(data, null, 2) + "\n"); await rename(tmp, file);
}

// ponytail: posts the oldest perLang videos per run; schedule 3 runs a day for 3/day. Stops a lang on any failure so order holds.
async function post(perLang, { root = outboxRoot, env = process.env, http = fetch, pollMs = 10_000, retryDelayMs = 5_000, alert = alertTelegram } = {}) {
  if (!env.UPLOADPOST_API_KEY) { await alert("Jami Shorts: UPLOADPOST_API_KEY is not set, nothing posted"); throw new Error("UPLOADPOST_API_KEY is not set"); }
  for (const lang of ["en", "bn"]) {
    const user = env[`UPLOADPOST_USER_${lang.toUpperCase()}`], dir = path.join(root, lang);
    if (!user) { console.warn(`${lang}: UPLOADPOST_USER_${lang.toUpperCase()} not set, skipping`); continue; }
    await mkdir(path.join(dir, "posted"), { recursive: true });
    const queue = await Promise.all((await readdir(dir)).filter((f) => f.endsWith(".json") && !f.startsWith(".")).map(async (f) => ({ jsonFile: path.join(dir, f), meta: await json(path.join(dir, f)) })));
    queue.sort((a, b) => a.meta.n - b.meta.n || isFacebookOnly(a.meta) - isFacebookOnly(b.meta) || a.meta.part - b.meta.part);
    let mains = 0;
    for (const { jsonFile, meta } of queue) {
      // Facebook parts post right after their hadith's last main video and don't use a slot.
      if (!isFacebookOnly(meta) && mains++ === perLang) break;
      const mp4 = jsonFile.replace(/\.json$/, ".mp4"), label = `Jami Shorts ${lang} hadith ${meta.n} ${isFacebookOnly(meta) ? "facebook " : ""}part ${meta.part}/${meta.parts}`;
      let rows;
      try { rows = await uploadPost(meta, mp4, user, env.UPLOADPOST_API_KEY, http, pollMs, retryDelayMs); }
      catch (error) {
        const detail = errorDetail(error), state = error.pending ? "still processing" : "upload not confirmed after automatic retries";
        console.error(`${timestamp()} ${label}: ${detail}`);
        await alert(`${label} ${state}; remains queued safely: ${detail}`);
        break;
      }
      const live = rows.filter((r) => r.success && !r.skipped), failed = rows.filter((r) => !r.success && !r.skipped), inbox = rows.filter((r) => r.fallback_to_inbox);
      if (!live.length) {
        await saveJson(jsonFile, { ...meta, attempt: (meta.attempt || 0) + 1 });
        await alert(`${label} failed on every platform: ${failed.map((r) => `${r.platform}: ${r.error || r.message}`).join("; ") || "no platform connected"}`); break;
      }
      // ponytail: a partial failure is not retried (it would duplicate on the platforms that worked); it is alerted for a manual post.
      if (failed.length || inbox.length) await alert(`${label} posted to ${live.map((r) => r.platform).join(", ")}; failed: ${failed.map((r) => `${r.platform} (${r.error || r.message})`).join(", ") || "none"}${inbox.length ? "; TikTok sent it to drafts, publish it in the app" : ""}`);
      await saveJson(jsonFile, { ...meta, posted: { at: new Date().toISOString(), results: rows } });
      await rename(jsonFile, path.join(dir, "posted", path.basename(jsonFile))); await rm(mp4); // re-renderable; 31 MB each would fill the disk in months
      console.log(`${label}: posted to ${live.map((r) => r.platform).join(", ")}`);
    }
  }
}

async function selftestPost() {
  const temp = await mkdtemp(path.join(os.tmpdir(), "jami-post-")), dir = path.join(temp, "en"), calls = [], alerts = [];
  try {
    await mkdir(dir, { recursive: true });
    for (const [n, part] of [[5, 2], [4, 1], [5, 1]]) {
      const name = `${n}-p${part}`;
      await writeFile(path.join(dir, `${name}.mp4`), "video");
      await saveJson(path.join(dir, `${name}.json`), { lang: "en", n, part, parts: n === 5 ? 2 : 1, title: `Hadith ${n}`, description: "Excerpt.\n\nRead the full hadith: https://jami-al-kamil.com/hadith/5\n\n#hadith", tags: ["hadith", "islam"], file: `${name}.mp4` });
    }
    // 4: sync success. 5-p1: async, then the status poll completes. 5-p2: async, every platform fails.
    const replies = [
      { results: { tiktok: { success: true }, instagram: { success: true }, youtube: { success: true } } },
      { request_id: "r2" }, { status: "processing" }, { status: "completed", results: [{ platform: "tiktok", success: true, fallback_to_inbox: true }, { platform: "youtube", success: true }, { platform: "instagram", success: false, error: "token expired" }] },
      { request_id: "r3" }, { status: "failed", results: [{ platform: "youtube", success: false, error: "quota" }] },
    ];
    let transientUpload = true, transientStatus = true;
    const http = async (url, init = {}) => {
      calls.push({ url, init });
      if (init.method === "POST" && transientUpload) {
        transientUpload = false;
        throw new TypeError("fetch failed", { cause: Object.assign(new Error("socket reset"), { code: "ECONNRESET" }) });
      }
      if (url.includes("/status?") && transientStatus) {
        transientStatus = false;
        throw new TypeError("fetch failed", { cause: Object.assign(new Error("temporary DNS failure"), { code: "EAI_AGAIN" }) });
      }
      return { ok: true, status: 200, json: async () => replies.shift() };
    };
    const env = { UPLOADPOST_API_KEY: "k", UPLOADPOST_USER_EN: "jami-en" }, alert = async (m) => alerts.push(m);
    await post(3, { root: temp, env, http, pollMs: 0, retryDelayMs: 0, alert });
    const uploads = calls.filter((c) => c.init.method === "POST"), first = uploads[0].init;
    assert(uploads.map((c) => c.init.headers["Idempotency-Key"]).join() === "jami-en-4-p1,jami-en-4-p1,jami-en-5-p1,jami-en-5-p2", "network retry reuses the same key, then preserves oldest-first order");
    assert(first.headers.Authorization === "Apikey k" && first.body.getAll("platform[]").join() === "tiktok,instagram,youtube,facebook" && first.body.get("user") === "jami-en", "auth, user, platforms");
    assert(first.body.get("facebook_page_id") === FACEBOOK_PAGE_ID && first.body.get("facebook_description") === first.body.get("tiktok_title"), "facebook page + caption");
    assert(first.body.get("tiktok_title").includes("jami-al-kamil.com/hadith/5") && first.body.getAll("tags[]").length === 2 && first.body.get("video") instanceof Blob, "caption, tags, video");
    assert(calls.filter((c) => c.url.endsWith("status?request_id=r2")).length >= 2, "async status polling retries a temporary network failure");
    const posted = (await readdir(path.join(dir, "posted"))).sort().join(), left = await json(path.join(dir, "5-p2.json"));
    assert(posted === "4-p1.json,5-p1.json" && !existsSync(path.join(dir, "4-p1.mp4")) && left.attempt === 1 && existsSync(path.join(dir, "5-p2.mp4")), "posted mp4 deleted and json moved, failed one kept with attempt bumped");
    assert(alerts.length === 2 && alerts[0].includes("instagram (token expired)") && alerts[0].includes("drafts") && alerts[1].includes("every platform"), "partial and full failure alerts");
    replies.push({ results: { youtube: { success: true } } }); calls.length = 0;
    await post(1, { root: temp, env, http, pollMs: 0, alert });
    assert(calls[0].init.headers["Idempotency-Key"] === "jami-en-5-p2-a1", "retry after a failed job uses a fresh key");
    for (const [name, part, platforms] of [["7", 1, NOT_FACEBOOK], ["7-fb2", 2, ["facebook"]], ["7-fb1", 1, ["facebook"]], ["8", 1, undefined]]) {
      await writeFile(path.join(dir, `${name}.mp4`), "video");
      await saveJson(path.join(dir, `${name}.json`), { lang: "en", n: Number(name.split("-")[0]), part, parts: platforms?.join() === "facebook" ? 2 : 1, title: `Hadith ${name}`, description: "Excerpt.\n\nRead the full hadith: https://jami-al-kamil.com/hadith/7\n\n#hadith", tags: ["hadith"], file: `${name}.mp4`, platforms });
    }
    replies.push(...Array.from({ length: 3 }, () => ({ results: { facebook: { success: true } } }))); calls.length = 0;
    await post(1, { root: temp, env, http, pollMs: 0, alert });
    const fbUploads = calls.filter((c) => c.init.method === "POST").map((c) => c.init);
    assert(fbUploads.map((c) => c.headers["Idempotency-Key"]).join() === "jami-en-7-p1,jami-en-7-fb1,jami-en-7-fb2", "facebook parts follow their main video in order, without using a post slot");
    assert(fbUploads[0].body.getAll("platform[]").join() === "tiktok,instagram,youtube" && fbUploads.slice(1).every((c) => c.body.getAll("platform[]").join() === "facebook"), "long video skips facebook; parts go to facebook only");
    assert(fbUploads[1].body.get("facebook_description").includes("jami-al-kamil.com/hadith/7") && existsSync(path.join(dir, "8.json")), "facebook caption kept, next hadith left queued");
  } finally { await rm(temp, { recursive: true, force: true }); }
}

async function selftest() {
  await selftestPost();
  const fake = (text, seconds = 3) => ({ characters: [...text], character_start_times_seconds: [...text].map((_, i) => seconds * i / text.length), character_end_times_seconds: [...text].map((_, i) => seconds * (i + 1) / text.length) });
  const enRaw = "1 — ʿUmar said ﷺ (1, 5070).", enSpoken = prepareText(enRaw, "en", names), enMap = mapCaptions(enRaw, "en", 1, fake(enSpoken), true);
  assert(enMap.length === 3 && enMap[0].text === "ʿUmar" && enMap[2].text === "ﷺ.", "English name, honorific, and citation mapping");
  const bnRaw = "১ — উমর ﷺ বলেছেন (১৯০৭)।", bnMap = mapCaptions(bnRaw, "bn", 1, fake(prepareText(bnRaw, "bn", names)), true);
  assert(bnMap.length === 3 && bnMap[0].text === "উমর", "Bangla caption mapping");
  const pageTokens = Array.from({ length: 45 }, (_, i) => ({ text: i === 20 ? "boundary." : `word${i}`, start: i, end: i + 0.8 })), pages = paginate(pageTokens, "en");
  assert(pages.length > 1 && pages.every((p) => p.lines.length <= 5) && pages.every((p) => p.lines.every((l) => l.reduce((n, t) => n + t.text.length, 0) + l.length - 1 <= 26 || l.length === 1)), "pagination");
  const splitTokens = Array.from({ length: 40 }, (_, i) => ({ text: i === 16 ? "end." : `w${i}`, start: i * 10, end: i * 10 + 8 })), split = splitParts(splitTokens, 340);
  assert(split.length === 2 && split[0].end === 170 && split[1].start === 170, "part splitting at preferred sentence boundary");
  const fbSplit = splitParts(splitTokens.slice(0, 12), 117, FB_TARGET - LEAD - OUTRO);
  assert(fbSplit.length === 2 && fbSplit.every((p) => LEAD + p.end - p.start + OUTRO <= FB_TARGET), "facebook parts fit 88 s");
  assert(titleFor("en", 1, "1 — He said: “A concise first sentence. Another.”").startsWith("Hadith 1 · A concise first sentence."), "quoted title");
  assert([...titleFor("bn", 12, `১২ — ${"অনেক কথা ".repeat(30)}`)].length <= 90, "title length");
  const temp = await mkdtemp(path.join(os.tmpdir(), "jami-shorts-")), audio = path.join(temp, "tone.wav"), raw = "9 — A short synthetic render.";
  try {
    execFileSync(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=3", "-ar", "44100", audio]);
    const spoken = prepareText(raw, "en", names), align = { n: 9, lang: "en", text: spoken, alignment: fake(spoken) };
    for (const engine of ["ffmpeg", "hyperframes"]) {
      const files = await renderData({ lang: "en", n: 9, raw, book: books[0], audio, align }, path.join(temp, engine), { engine, fallback: true, noBed: true });
      assert(files.length === 1 && existsSync(files[0]) && probe(files[0]) >= 6.3, `three-second ${engine} render`);
    }
  } finally { await rm(temp, { recursive: true, force: true }); }
  console.log("selftest ok: caption mapping, pagination, part splitting, title building, upload-post poster, ffmpeg + hyperframes render");
}

// Same timings and page breaks as the ffmpeg render, as JSON for other renderers (HyperFrames A/B).
async function pagesJson(lang, n) {
  const audio = path.join(audioRoot, lang, `${n}.mp3`), align = await json(path.join(audioRoot, lang, `${n}.align.json`));
  const { hadith, book } = await findHadith(n), tokens = mapCaptions(hadith[lang], lang, n, align.alignment);
  return { lang, n, book, audio, narration: probe(audio), lead: LEAD, outro: OUTRO, pages: paginate(tokens, lang).map((p) => p.lines) };
}

function options(args, defaults) {
  const out = { ...defaults };
  for (let i = 0; i < args.length; i += 2) { if (!(args[i] in defaults) || args[i + 1] == null) throw new Error(`unknown or incomplete option: ${args[i]}`); out[args[i]] = args[i + 1]; }
  return out;
}

const [command, ...args] = process.argv.slice(2);
try {
  if (command === "render" && ["en", "bn"].includes(args[0]) && Number.isInteger(Number(args[1]))) {
    const dry = args.includes("--facebook-dry-run"), opts = options(args.slice(2).filter((a) => a !== "--facebook-dry-run"), { "--out": path.join(root, "out/test") });
    await renderHadith(args[0], Number(args[1]), opts["--out"], { facebookOnly: dry });
  } else if (command === "daily") {
    const opts = options(args, { "--per-lang": 3, "--buffer": 6 }), perLang = Number(opts["--per-lang"]), buffer = Number(opts["--buffer"]);
    if (![perLang, buffer].every((n) => Number.isInteger(n) && n > 0)) throw new Error("daily values must be positive integers");
    await daily(perLang, buffer);
  } else if (command === "post") {
    const perLang = Number(options(args, { "--per-lang": 1 })["--per-lang"]);
    if (!Number.isInteger(perLang) || perLang < 1) throw new Error("--per-lang must be a positive integer");
    await post(perLang);
  } else if (command === "pages" && ["en", "bn"].includes(args[0])) console.log(JSON.stringify(await pagesJson(args[0], Number(args[1]))));
  else if (command === "selftest") await selftest();
  else console.log("usage: shorts.mjs render <en|bn> <n> [--out dir] [--facebook-dry-run] | daily [--per-lang 3] [--buffer 6] | post [--per-lang 1] | selftest");
} catch (error) { console.error(error.stack || error.message); process.exitCode = 1; }
