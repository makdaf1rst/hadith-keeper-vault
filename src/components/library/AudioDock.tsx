import { useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate } from "@tanstack/react-router";
import * as Dialog from "@radix-ui/react-dialog";
import {
  BookOpen,
  ChevronDown,
  Gauge,
  Headphones,
  Pause,
  Play,
  Repeat2,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  adjacentTrack,
  audioUrl,
  chapterAudioUrl,
  nextTrack,
  playableSrc,
  type AudioTrack,
} from "@/lib/audio";
import { getBengaliBookTitle } from "@/lib/bengali-book-titles";
import type { BengaliStructureFile } from "@/lib/bengali-translations";
import { cleanNumberedTitle } from "@/lib/display-titles";
import { useLanguage, type ContentLanguage } from "@/lib/language";
import { toArabicIndicDigits, toBengaliDigits } from "@/lib/normalize";
import { recordPracticeListening } from "@/lib/practice";
import { recordHadithHistory } from "@/lib/record-hadith";
import { labelNumber, useReadingHistory } from "@/lib/reading-history";

/**
 * One <audio> element for the whole app, docked as a mini player above the tab bar; tapping it
 * opens the full player sheet.
 * Playback survives navigation, and because it's the same element the browser keeps
 * allowing auto-advance after the first tap.
 */
type Track = AudioTrack;
type State = { track: Track | null; paused: boolean };

const GAP_MS = 1000; // silence between one hadith and the next
const SEEK_S = 10;
const MAX_SKIPS = 3; // hadiths in a row with no narration before giving up
const SPEEDS = [0.75, 1, 1.25, 1.5, 2];
const SPEED_KEY = "jk-audio-speed";

let state: State = { track: null, paused: true };
let el: HTMLAudioElement | null = null;
const listeners = new Set<() => void>();

function set(next: Partial<State>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => void listeners.delete(l);
}

export const usePlayer = () =>
  useSyncExternalStore(
    subscribe,
    () => state,
    () => state,
  );

function toggle() {
  if (!el) return;
  if (el.paused) el.play().catch(() => {});
  else el.pause();
}

/** Starts this hadith in the dock, or pauses/resumes it if it's already the one loaded. */
export function playHadith(n: number, lang: ContentLanguage) {
  if (state.track?.n === n && state.track.lang === lang && !state.track.chapter) toggle();
  else set({ track: { n, lang, dir: 1 } });
}

/** Starts this chapter clip, or pauses/resumes it if it's already loaded. */
export function playChapter(id: string, firstHadith: number, lang: ContentLanguage) {
  if (state.track?.chapter === id && state.track.lang === lang) toggle();
  else set({ track: { n: firstHadith, lang, dir: 1, chapter: id } });
}

// Looked up as a clip starts: a locked phone can suspend the page, so nothing may need fetching once it ends.
let ahead: { from: Track; next: Promise<Track | null> } | null = null;

function lookAhead(from: Track) {
  if (ahead?.from !== from) ahead = { from, next: adjacentTrack(from, 1) };
  return ahead.next;
}

async function step(dir: 1 | -1) {
  const t = state.track;
  if (!t) return;
  const track = await (dir === 1 ? lookAhead(t) : adjacentTrack(t, dir));
  if (track && state.track === t) set({ track }); // the reader may have moved on meanwhile
}

function seek(by: number) {
  if (el) el.currentTime = Math.max(0, el.currentTime + by); // the browser clamps the end
}

function readSpeed() {
  try {
    const v = Number(localStorage.getItem(SPEED_KEY));
    return SPEEDS.includes(v) ? v : 1;
  } catch {
    return 1;
  }
}

const pagePath = (t: Track) =>
  t.book ? `/book/${t.book}` : t.chapter ? `/chapter/${t.chapter}` : `/hadith/${t.n}`;

const clock = (s: number, bn: boolean) => {
  const v = `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  return bn ? toBengaliDigits(v) : v;
};

const focusRing = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";
const iconButton = `inline-flex size-11 shrink-0 items-center justify-center rounded-full text-foreground transition-colors hover:bg-accent-wash disabled:opacity-35 [&_svg]:size-6 ${focusRing}`;
const textButton = `inline-flex min-h-11 items-center gap-2 rounded-md px-2 text-[14px] font-medium text-ink-2 transition-colors hover:bg-accent-wash hover:text-foreground [&_svg]:size-[18px] ${focusRing}`;

export function AudioDock() {
  const { track, paused } = usePlayer();
  const queryClient = useQueryClient();
  const ref = useRef<HTMLAudioElement>(null);
  const gap = useRef<number | undefined>(undefined);
  const skips = useRef(0);
  const followed = useRef<string | null>(null);
  const heard = useRef({ at: 0, pending: 0 });
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [open, setOpen] = useState(false);
  const [repeat, setRepeat] = useState(false);
  const [upNext, setUpNext] = useState<Track[]>([]);
  const history = useReadingHistory();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { setContentLanguage } = useLanguage();

  function goToPage(t: Track) {
    if (t.book) void navigate({ to: "/book/$number", params: { number: String(t.book) } });
    else if (t.chapter) void navigate({ to: "/chapter/$id", params: { id: t.chapter } });
    else void navigate({ to: "/hadith/$number", params: { number: String(t.n) } });
  }

  useEffect(() => {
    el = ref.current;
    setSpeed(readSpeed());
    // lock screen / headphone controls; browsers without an action throw, so each is guarded
    const actions: [MediaSessionAction, () => void][] = [
      ["play", toggle],
      ["pause", toggle],
      ["seekbackward", () => seek(-SEEK_S)],
      ["seekforward", () => seek(SEEK_S)],
      ["previoustrack", () => void step(-1)],
      ["nexttrack", () => void step(1)],
    ];
    for (const [action, handler] of actions) {
      try {
        navigator.mediaSession?.setActionHandler(action, handler);
      } catch {
        // unsupported action
      }
    }
    return () => {
      el = null;
    };
  }, []);

  useEffect(() => {
    if (ref.current) ref.current.playbackRate = speed;
  }, [speed]);

  // Load and play whenever the track changes.
  useEffect(() => {
    window.clearTimeout(gap.current);
    const audio = ref.current;
    if (!audio || !track) return;
    let live = true;
    let blob = "";
    setTime(0);
    setDuration(0);
    void lookAhead(track);
    const url = track.chapter
      ? chapterAudioUrl(track.chapter, track.lang)
      : audioUrl(track.n, track.lang);
    void playableSrc(url).then((src) => {
      if (src.startsWith("blob:")) blob = src;
      if (!live) return void (blob && URL.revokeObjectURL(blob));
      audio.src = src;
      audio.playbackRate = speed;
      audio.play().catch(() => {}); // autoplay blocked: stays paused, the play button resumes
    });
    if ("mediaSession" in navigator && typeof MediaMetadata !== "undefined") {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.book
          ? track.lang === "bn"
            ? "ভূমিকা"
            : "Introduction"
          : track.chapter
            ? track.lang === "bn"
              ? "অধ্যায়ের ভূমিকা"
              : "Chapter introduction"
            : track.lang === "bn"
              ? `হাদিস ${toBengaliDigits(track.n)}`
              : `Hadith ${track.n}`,
        artist: "Al-Jāmiʿ al-Kāmil",
      });
    }
    return () => {
      live = false;
      if (blob) URL.revokeObjectURL(blob);
    };
    // speed is applied separately; reloading the track on a speed change would restart it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track]);

  // If the reader is on the page of the clip that just finished, the page follows along.
  useEffect(() => {
    const prev = followed.current;
    const path = track ? pagePath(track) : null;
    followed.current = path;
    if (!track || prev === null || prev === path || pathname !== prev) return;
    goToPage(track);
    // pathname is read, not watched: moving to another page must not trigger a jump
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track]);

  function flushHeard() {
    const whole = Math.floor(heard.current.pending);
    if (whole < 1) return;
    heard.current.pending -= whole;
    recordPracticeListening(whole);
  }

  function onEnded() {
    flushHeard();
    if (repeat && !state.track?.chapter && !state.track?.book && el) {
      el.currentTime = 0;
      void el.play().catch(() => {});
      return;
    }
    // A locked phone can suspend the page once audio stops, and the timer would never fire.
    if (document.hidden) void step(1);
    else gap.current = window.setTimeout(() => void step(1), GAP_MS);
  }

  function onError() {
    const t = state.track;
    if (!t) return;
    // ponytail: a media error can't tell "no narration" (404) from offline; both skip, then stop.
    // Chapters don't count: up to 8 run together and 206 have no BN clip.
    if (!t.chapter && ++skips.current > MAX_SKIPS) {
      skips.current = 0;
      el?.pause();
      toast.error(t.lang === "bn" ? "অডিও চালানো যাচ্ছে না।" : "Couldn't load the audio.");
      return;
    }
    void step(t.dir);
  }

  function close() {
    window.clearTimeout(gap.current);
    el?.pause();
    el?.removeAttribute("src");
    el?.load();
    setOpen(false);
    set({ track: null, paused: true });
  }

  function chooseSpeed(value: string) {
    const v = Number(value);
    setSpeed(v);
    try {
      localStorage.setItem(SPEED_KEY, String(v));
    } catch {
      // storage blocked: speed still applies for this session
    }
  }

  function chooseVoice(lang: ContentLanguage) {
    if (!track || track.lang === lang) return;
    setContentLanguage(lang);
    set({ track: { ...track, lang } });
  }

  useEffect(() => {
    if (!open || !track) return;
    let active = true;
    setUpNext([]);
    void (async () => {
      const tracks: Track[] = [];
      let cursor = track;
      for (let index = 0; index < 3; index += 1) {
        const next = await adjacentTrack(cursor, 1);
        if (!next) break;
        tracks.push(next);
        cursor = next;
      }
      if (active) setUpNext(tracks);
    })();
    return () => {
      active = false;
    };
  }, [open, track]);

  const bn = track?.lang === "bn";
  const say = (en: string, b: string) => (bn ? b : en);
  const digits = (n: number) => (bn ? toBengaliDigits(n) : String(n));
  const entry = track && !track.chapter ? history.find((h) => h.number === track.n) : undefined;
  const bookNumber = labelNumber(entry?.bookTitle);
  const chapterNumber = labelNumber(entry?.chapterTitle);
  // The hadith page already cached this book's Bengali chapter titles; read them, never fetch here.
  const bnChapters =
    bn && bookNumber != null
      ? queryClient
          .getQueryData<BengaliStructureFile>(["bengali-structure", bookNumber])
          ?.chapters.filter((c) => c.chapter_number === chapterNumber && c.title_bn)
      : undefined;
  const bnChapterTitle = bnChapters?.length === 1 ? (bnChapters[0]?.title_bn ?? null) : null;
  const label = {
    number: track && !track.chapter ? digits(track.n) : null,
    title: !track
      ? ""
      : track.book
        ? say("Introduction", "ভূমিকা")
        : track.chapter
          ? say("Chapter introduction", "অধ্যায়ের ভূমিকা")
          : bn
            ? (bnChapterTitle ?? `হাদিস ${digits(track.n)}`)
            : entry?.chapterTitle
              ? cleanNumberedTitle(entry.chapterTitle, "chapter")
              : `Hadith ${track.n}`,
    where: [
      bookNumber == null
        ? null
        : cleanNumberedTitle(
            (bn ? getBengaliBookTitle(bookNumber) : null) ?? entry?.bookTitle,
            "book",
          ),
      chapterNumber == null ? null : `${say("Chapter", "অধ্যায়")} ${digits(chapterNumber)}`,
    ]
      .filter(Boolean)
      .join(" · "),
    voice: say("English voice", "বাংলা কণ্ঠ"),
  };
  const trackTitle = (item: Track) => {
    if (item.book) return say("Book introduction", "কিতাবের ভূমিকা");
    if (item.chapter) return say("Chapter introduction", "অধ্যায়ের ভূমিকা");
    return `${say("Hadith", "হাদিস")} ${digits(item.n)}`;
  };
  const progress = duration ? Math.min(100, (time / duration) * 100) : 0;
  const playIcon = (size: string) =>
    paused ? (
      <Play className={`${size} translate-x-px`} fill="currentColor" strokeWidth={0} aria-hidden />
    ) : (
      <Pause className={size} fill="currentColor" strokeWidth={0} aria-hidden />
    );

  return (
    <>
      <audio
        ref={ref}
        preload="auto"
        onPlay={() => {
          window.clearTimeout(gap.current);
          set({ paused: false });
        }}
        onPause={() => {
          set({ paused: true });
          flushHeard();
        }}
        onPlaying={() => {
          skips.current = 0;
          // chapter and book intro clips carry the first hadith's number but are not that hadith
          const t = state.track;
          if (t && !t.chapter && !t.book) void recordHadithHistory(t.n).catch(() => {});
        }}
        onTimeUpdate={(e) => {
          const now = e.currentTarget.currentTime;
          const step = now - heard.current.at;
          heard.current.at = now;
          // a seek or a new clip jumps the clock; only steady playback counts as listening
          if (step > 0 && step < 2) heard.current.pending += step;
          if (heard.current.pending >= 15) flushHeard();
          setTime(now);
        }}
        onDurationChange={(e) => {
          const d = e.currentTarget.duration;
          setDuration(Number.isFinite(d) ? d : 0);
        }}
        onEnded={onEnded}
        onError={onError}
      />
      {track ? (
        <>
          {/* keeps the end of the page clear of the docked player */}
          <div aria-hidden className="h-16" />
          <section
            aria-label={say("Audio player", "অডিও প্লেয়ার")}
            className="fixed inset-x-0 bottom-0 z-40 border-t border-rule bg-paper-2 pb-[env(safe-area-inset-bottom)] font-sans [.app_&]:bottom-[calc(3.5rem+env(safe-area-inset-bottom))] [.app_&]:pb-0"
          >
            <div aria-hidden className="absolute inset-x-0 -top-px h-0.5">
              <div className="h-full bg-primary" style={{ width: `${progress}%` }} />
            </div>
            <div className="mx-auto flex h-[62px] max-w-2xl items-center gap-1 pr-1.5 pl-4">
              <button
                type="button"
                aria-haspopup="dialog"
                aria-label={`${say("Open player", "প্লেয়ার খুলুন")}: ${label.title}`}
                onClick={() => setOpen(true)}
                className={`flex h-full min-w-0 flex-1 items-center gap-3 rounded-md text-left ${focusRing}`}
              >
                {label.number ? (
                  <span className="min-w-7 text-center font-serif text-[26px] leading-none font-light text-primary tabular-nums">
                    {label.number}
                  </span>
                ) : null}
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-serif text-[15px] leading-tight font-medium text-foreground">
                    {label.title}
                  </span>
                  <span className="mt-[3px] block truncate text-[12.5px] leading-tight text-muted-foreground tabular-nums">
                    {label.voice} · {clock(time, bn)} / {clock(duration, bn)}
                  </span>
                </span>
              </button>
              <button
                type="button"
                className={iconButton}
                aria-label={paused ? say("Play", "চালান") : say("Pause", "থামান")}
                onClick={toggle}
              >
                {playIcon("size-[26px]")}
              </button>
              <button
                type="button"
                className={iconButton}
                aria-label={say("Next hadith", "পরের হাদিস")}
                disabled={!nextTrack(track, 1)}
                onClick={() => void step(1)}
              >
                <SkipForward fill="currentColor" strokeWidth={1.6} aria-hidden />
              </button>
            </div>
          </section>

          <Dialog.Root open={open && !!track} onOpenChange={setOpen}>
            <Dialog.Portal>
              <Dialog.Overlay className="fixed inset-0 z-50 bg-black/55 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
              <Dialog.Content
                aria-describedby={undefined}
                className="fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[calc(100dvh-2.5rem)] max-w-lg overflow-y-auto rounded-t-[22px] bg-background pb-[calc(1.25rem+env(safe-area-inset-bottom))] font-sans text-foreground shadow-2xl duration-300 data-[state=closed]:animate-out data-[state=closed]:slide-out-to-bottom data-[state=open]:animate-in data-[state=open]:slide-in-from-bottom"
              >
                <div
                  aria-hidden
                  className="mx-auto mt-2 h-[5px] w-[38px] rounded-full bg-rule-strong"
                />
                <div className="grid h-12 grid-cols-[52px_1fr_52px] items-center px-1">
                  <Dialog.Close
                    className={`${iconButton} justify-self-center`}
                    aria-label={say("Collapse player", "প্লেয়ার ছোট করুন")}
                  >
                    <ChevronDown aria-hidden />
                  </Dialog.Close>
                  <Dialog.Title className="text-center font-sans text-[13.5px] font-medium text-ink-2">
                    {label.voice}
                  </Dialog.Title>
                  <button
                    type="button"
                    className={`${iconButton} justify-self-center`}
                    aria-label={say("Show the text", "লেখা দেখুন")}
                    onClick={() => {
                      setOpen(false);
                      goToPage(track);
                    }}
                  >
                    <BookOpen aria-hidden />
                  </button>
                </div>

                <div className="px-[26px] pt-4">
                  {label.number ? (
                    <Folio n={track.n} label={label.number} />
                  ) : (
                    <Headphones className="size-12 text-primary" strokeWidth={1.4} aria-hidden />
                  )}
                  {label.where ? (
                    <p className="mt-4 text-[13.5px] leading-snug text-muted-foreground">
                      {label.where}
                    </p>
                  ) : null}
                  <h2 className="mt-1 font-serif text-[26px] leading-[1.14] font-medium tracking-[-0.014em]">
                    {label.title}
                  </h2>
                  <div className="mt-5 flex min-h-11 items-center justify-between gap-3 border-y border-rule py-1.5">
                    <span className="text-[13px] font-medium text-ink-2">
                      {say("Narration", "বর্ণনা")}
                    </span>
                    <div
                      role="group"
                      aria-label={say("Narration language", "বর্ণনার ভাষা")}
                      className="flex rounded-lg bg-accent-wash p-0.5"
                    >
                      {(["en", "bn"] as const).map((lang) => {
                        const selected = track.lang === lang;
                        return (
                          <button
                            key={lang}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => chooseVoice(lang)}
                            className={`min-h-10 rounded-md px-3 text-[13px] font-medium transition-colors ${selected ? "bg-background text-foreground shadow-sm" : "text-ink-2 hover:text-foreground"} ${focusRing}`}
                          >
                            {lang === "en" ? say("English", "ইংরেজি") : say("Bengali", "বাংলা")}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="px-[26px] pt-5">
                  <input
                    type="range"
                    aria-label={say("Position", "অবস্থান")}
                    min={0}
                    max={duration || 0}
                    step={0.1}
                    value={Math.min(time, duration || 0)}
                    onChange={(e) => {
                      if (el) el.currentTime = Number(e.target.value);
                    }}
                    className="h-1.5 w-full cursor-pointer accent-primary"
                  />
                  <div className="mt-2 flex justify-between text-[12.5px] font-medium text-muted-foreground tabular-nums">
                    <span>{clock(time, bn)}</span>
                    <span>−{clock(Math.max(0, duration - time), bn)}</span>
                  </div>
                </div>

                <div className="grid grid-cols-[1fr_1fr_72px_1fr_1fr] items-center justify-items-center px-[18px] pt-2">
                  <button
                    type="button"
                    className={iconButton}
                    aria-label={say("Back 10 seconds", "১০ সেকেন্ড পিছনে")}
                    onClick={() => seek(-SEEK_S)}
                  >
                    <RotateCcw aria-hidden />
                  </button>
                  <button
                    type="button"
                    className={`${iconButton} size-[52px] [&_svg]:size-7`}
                    aria-label={say("Previous hadith", "আগের হাদিস")}
                    disabled={!nextTrack(track, -1)}
                    onClick={() => void step(-1)}
                  >
                    <SkipBack strokeWidth={1.6} aria-hidden />
                  </button>
                  <button
                    type="button"
                    className={`grid size-[70px] place-items-center rounded-full bg-primary text-primary-foreground transition-opacity hover:opacity-90 ${focusRing} focus-visible:ring-offset-2 focus-visible:ring-offset-background`}
                    aria-label={paused ? say("Play", "চালান") : say("Pause", "থামান")}
                    onClick={toggle}
                  >
                    {playIcon("size-7")}
                  </button>
                  <button
                    type="button"
                    className={`${iconButton} size-[52px] [&_svg]:size-7`}
                    aria-label={say("Next hadith", "পরের হাদিস")}
                    disabled={!nextTrack(track, 1)}
                    onClick={() => void step(1)}
                  >
                    <SkipForward strokeWidth={1.6} aria-hidden />
                  </button>
                  <button
                    type="button"
                    className={iconButton}
                    aria-label={say("Forward 10 seconds", "১০ সেকেন্ড সামনে")}
                    onClick={() => seek(SEEK_S)}
                  >
                    <RotateCw aria-hidden />
                  </button>
                </div>

                {upNext.length ? (
                  <section
                    className="mx-[26px] mt-5 border-t border-rule pt-3"
                    aria-labelledby="up-next-heading"
                  >
                    <h3 id="up-next-heading" className="text-[13px] font-medium text-ink-2">
                      {say("Up next", "এর পরে")}
                    </h3>
                    <ol className="mt-1.5 divide-y divide-rule">
                      {upNext.map((item, index) => (
                        <li key={`${item.n}-${item.chapter ?? "hadith"}-${index}`}>
                          <button
                            type="button"
                            onClick={() => set({ track: { ...item, dir: 1 } })}
                            className={`flex min-h-11 w-full items-center gap-3 py-1 text-left transition-colors hover:text-primary ${focusRing}`}
                            aria-label={`${say("Play", "চালান")} ${trackTitle(item)}`}
                          >
                            <span className="w-5 text-center text-[12.5px] tabular-nums text-muted-foreground">
                              {digits(index + 1)}
                            </span>
                            <span className="min-w-0 flex-1 truncate font-serif text-[15px]">
                              {trackTitle(item)}
                            </span>
                            <Play
                              className="size-4 shrink-0 text-primary"
                              fill="currentColor"
                              strokeWidth={0}
                              aria-hidden
                            />
                          </button>
                        </li>
                      ))}
                    </ol>
                  </section>
                ) : null}

                <div className="mx-[26px] mt-5 flex flex-wrap items-center justify-between gap-x-2 border-t border-rule pt-2">
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      className={`${textButton} tabular-nums`}
                      aria-label={`${say("Playback speed", "গতি")}: ${digits(speed)}×`}
                    >
                      <Gauge aria-hidden />
                      {digits(speed)}×
                    </DropdownMenuTrigger>
                    <DropdownMenuContent side="top" align="start" className="font-sans">
                      <DropdownMenuLabel>{say("Playback speed", "গতি")}</DropdownMenuLabel>
                      <DropdownMenuRadioGroup value={String(speed)} onValueChange={chooseSpeed}>
                        {SPEEDS.map((s) => (
                          <DropdownMenuRadioItem key={s} value={String(s)}>
                            {digits(s)}×
                          </DropdownMenuRadioItem>
                        ))}
                      </DropdownMenuRadioGroup>
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <button
                    type="button"
                    aria-pressed={repeat}
                    disabled={!!(track.chapter || track.book)}
                    aria-label={`${say("Repeat", "পুনরাবৃত্তি")}: ${repeat ? say("This hadith", "এই হাদিস") : say("Off", "বন্ধ")}`}
                    onClick={() => setRepeat((value) => !value)}
                    className={`${textButton} disabled:opacity-35 ${repeat ? "text-primary" : ""}`}
                  >
                    <Repeat2 aria-hidden />
                    {repeat
                      ? say("Repeat · this hadith", "পুনরাবৃত্তি · এই হাদিস")
                      : say("Repeat · off", "পুনরাবৃত্তি · বন্ধ")}
                  </button>
                  <button type="button" className={textButton} onClick={close}>
                    <X aria-hidden />
                    {say("Close player", "প্লেয়ার বন্ধ করুন")}
                  </button>
                </div>
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
        </>
      ) : null}
    </>
  );
}

/** The bilingual hadith number: Latin (or Bangla) left, Arabic-Indic right, joined by a hairline. */
function Folio({ n, label }: { n: number; label: string }) {
  // the big numeral shrinks with its digit count so five digits still fit a phone
  const size = [104, 104, 84, 68, 56][String(n).length - 1] ?? 56;
  return (
    <div className="flex items-center gap-3">
      <span
        className="font-serif leading-none font-light tracking-[-0.02em] text-primary tabular-nums"
        style={{ fontSize: size }}
      >
        {label}
      </span>
      <span aria-hidden className="h-px flex-1 translate-y-1 bg-rule-strong" />
      <span
        lang="ar"
        aria-hidden
        className="translate-y-1 font-arabic leading-none text-ink-3"
        style={{ fontSize: Math.round(size * 0.56) }}
      >
        {toArabicIndicDigits(n)}
      </span>
    </div>
  );
}
