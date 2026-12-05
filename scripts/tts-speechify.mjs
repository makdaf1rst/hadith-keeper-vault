#!/usr/bin/env node
/**
 * Speechify comparison run for the English pilot (vs the approved ElevenLabs clips).
 *
 *   doppler run -p fulcrum -c prd -- node scripts/tts-speechify.mjs voices
 *   ... tts-speechify.mjs challenge "Sadman Full Name"       prints the consent phrase Sadman reads aloud
 *   ... tts-speechify.mjs clone <challenge_id> <consent-recording> <sample.mp3>
 *   ... tts-speechify.mjs pilot [voice_id]                     default: the clone saved by `clone`
 *
 * Reads the EN texts from scripts/tts/out/pilot/script.md so both vendors narrate identical input.
 * Output: scripts/tts/out/pilot/speechify/<voice>/, normalized with the same 64k mono -20 LUFS chain.
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { normalize } from "./tts-generate.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pilotDir = path.join(repoRoot, "scripts/tts/out/pilot");
const voiceFile = path.join(pilotDir, "speechify/voice.json");
const MODEL = "simba-3.5";
const key = process.env.SPEECHIFY_API_KEY;
if (!key) throw new Error("SPEECHIFY_API_KEY missing; run through `doppler run -p fulcrum -c prd --`");

async function api(pathname, init = {}) {
  const res = await fetch(`https://api.speechify.ai${pathname}`, {
    ...init,
    headers: { authorization: `Bearer ${key}`, ...init.headers },
  });
  if (!res.ok) throw new Error(`Speechify ${res.status} on ${pathname}: ${await res.text()}`);
  return res.json();
}

async function pilotTexts() {
  const md = await readFile(path.join(pilotDir, "script.md"), "utf8");
  return [...md.matchAll(/^## (\S+)\n\nEN:\n([\s\S]*?)\n\nBN:/gm)].map(([, tag, en]) => ({ tag, en: en.trim() }));
}

async function pilot(voiceId) {
  const out = path.join(pilotDir, "speechify", voiceId);
  await mkdir(out, { recursive: true });
  let spent = 0;
  for (const { tag, en } of await pilotTexts()) {
    const file = path.join(out, `${tag}-en-speechify.mp3`);
    if (existsSync(file)) continue;
    const { audio_data } = await api("/v1/audio/speech", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ input: en, voice_id: voiceId, model: MODEL, language: "en-US", audio_format: "mp3" }),
    });
    const raw = `${file}.raw.mp3`;
    await writeFile(raw, Buffer.from(audio_data, "base64"));
    normalize(raw, file);
    await rm(raw);
    spent += en.length;
    console.log(`  ${tag}`);
  }
  console.log(`done, ${spent} chars -> ${path.relative(repoRoot, out)}`);
}

async function clone(challengeId, consent, sample) {
  // Speechify wants a 10-30s sample under 5MB; take 30s past the opening.
  const trimmed = path.join(pilotDir, "speechify/sample-30s.mp3");
  await mkdir(path.dirname(trimmed), { recursive: true });
  execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-ss", "5", "-t", "30", "-i", sample, "-ac", "1", "-b:a", "128k", trimmed]);
  const form = new FormData();
  form.set("name", "Sadman English");
  form.set("gender", "male");
  form.set("consent_challenge_id", challengeId);
  form.set("sample", new Blob([await readFile(trimmed)], { type: "audio/mpeg" }), "sample.mp3");
  form.set("consent_recording", new Blob([await readFile(consent)]), path.basename(consent));
  const voice = await api("/v1/voices", { method: "POST", headers: { "idempotency-key": crypto.randomUUID() }, body: form });
  await writeFile(voiceFile, JSON.stringify(voice, null, 2));
  console.log(`cloned: ${voice.id}`);
}

const [cmd, ...args] = process.argv.slice(2);
if (cmd === "voices") {
  const voices = await api("/v1/voices");
  for (const v of voices) console.log(`${v.id}\t${v.type ?? ""}\t${v.gender ?? ""}\t${v.locale ?? v.models?.[0]?.languages?.[0]?.locale ?? ""}\t${v.display_name}`);
} else if (cmd === "challenge") {
  const c = await api("/v1/voices/consent-challenges", {
    method: "POST",
    headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
    body: JSON.stringify({ full_name: args[0] }),
  });
  console.log(JSON.stringify(c, null, 2));
} else if (cmd === "clone" && args.length === 3) await clone(...args);
else if (cmd === "pilot") await pilot(args[0] ?? JSON.parse(await readFile(voiceFile, "utf8")).id);
else console.log("usage: tts-speechify.mjs voices | challenge <full name> | clone <challenge_id> <consent> <sample> | pilot [voice_id]");
