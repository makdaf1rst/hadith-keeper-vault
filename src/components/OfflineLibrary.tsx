import { Check, Download, Loader2, Pause, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { WELCOME_CLOSED_EVENT } from "@/components/WelcomeTour";
import { Button } from "@/components/ui/button";
import { AUDIO_BASE } from "@/lib/audio";
import { useLanguage, type ContentLanguage } from "@/lib/language";
import { isNative } from "@/lib/native";
import { toBengaliDigits } from "@/lib/normalize";
import {
  estimateSizes,
  getPlan,
  markPrompted,
  pauseOfflineDownload,
  removeOfflineText,
  resumeOfflineDownload,
  scheduleOfflineResume,
  startOfflineDownload,
  supportsOffline,
  useOfflineLibrary,
  wasPrompted,
  type OfflinePlan,
} from "@/lib/offline-library";

const focusRing = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

type Sizes = { textMb: number; bnSearchMb: number; audioMb: number };

function formatSize(mb: number, bn: boolean) {
  const text = mb >= 1000 ? `${(mb / 1000).toFixed(1)} GB` : `${mb} MB`;
  return bn ? toBengaliDigits(text) : text;
}

const audioName = (lang: ContentLanguage, bn: boolean) =>
  lang === "bn" ? (bn ? "বাংলা অডিও" : "Bengali audio") : bn ? "ইংরেজি অডিও" : "English audio";

const textName = (lang: ContentLanguage | undefined, bn: boolean) =>
  lang === "bn" ? (bn ? "বাংলা লেখা" : "Bengali text") : bn ? "লেখা" : "Text";

/** The four save options, the reader's own language first. None is emphasised over another. */
function offlineChoices(first: ContentLanguage, bn: boolean, sizes: Sizes | null, native = false) {
  const langs: ContentLanguage[] = first === "bn" ? ["bn", "en"] : ["en", "bn"];
  if (native) {
    // iOS bundles the text, so the app offers the narration only
    if (!AUDIO_BASE) return [];
    return langs.map((lang) => ({
      plan: { audio: lang } as OfflinePlan,
      key: `${lang}-audio`,
      label: audioName(lang, bn),
      size: sizes ? `${bn ? "প্রায় " : "about "}${formatSize(sizes.audioMb, bn)}` : "",
    }));
  }
  return langs.flatMap((lang) => {
    const textMb = (sizes?.textMb ?? 0) + (lang === "bn" ? (sizes?.bnSearchMb ?? 0) : 0);
    const textOnly = lang === "bn" ? textName("bn", bn) : bn ? "শুধু লেখা" : "Text only";
    const withAudio =
      lang === "bn"
        ? bn
          ? "বাংলা লেখা ও অডিও"
          : "Bengali text and audio"
        : bn
          ? "লেখা ও ইংরেজি অডিও"
          : "Text and English audio";
    const choices: { plan: OfflinePlan; label: string; mb: number }[] = [
      { plan: { text: lang, audio: null }, label: textOnly, mb: textMb },
    ];
    if (AUDIO_BASE) {
      choices.push({
        plan: { text: lang, audio: lang },
        label: withAudio,
        mb: textMb + (sizes?.audioMb ?? 0),
      });
    }
    return choices.map((c) => ({
      ...c,
      key: `${lang}-${c.plan.audio ?? "text"}`,
      size: sizes ? `${bn ? "প্রায় " : "about "}${formatSize(c.mb, bn)}` : "",
    }));
  });
}

function useSizes(enabled: boolean) {
  const [sizes, setSizes] = useState<Sizes | null>(null);
  useEffect(() => {
    if (!enabled) return;
    estimateSizes()
      .then(setSizes)
      .catch(() => setSizes(null));
  }, [enabled]);
  return sizes;
}

/**
 * Mounted once in the root layout. Picks up an unfinished download once the first screen has
 * loaded, shows the first-launch choice in the app (after the welcome tour) as a small card that
 * leaves the page readable, and toasts when a download ends. Nothing is chosen for the reader:
 * text and audio in either language are equal choices, and audio (gigabytes) is only ever a tap.
 */
export function OfflinePrompt() {
  const { interfaceLanguage, contentLanguage } = useLanguage();
  const bn = interfaceLanguage === "bn";
  const [open, setOpen] = useState(false);
  const sizes = useSizes(open);
  const state = useOfflineLibrary();
  const previous = useRef(state.kind);
  const native = isNative();

  useEffect(() => {
    if (!supportsOffline()) return;
    const cancelResume = scheduleOfflineResume();
    const onOnline = () => resumeOfflineDownload();
    window.addEventListener("online", onOnline);

    const maybeShow = () => {
      if (
        document.documentElement.classList.contains("app") &&
        !wasPrompted() &&
        !getPlan()?.audio &&
        (AUDIO_BASE || !isNative())
      ) {
        setOpen(true);
      }
    };
    let tourSeen = false;
    try {
      tourSeen = localStorage.getItem("jami-welcome-seen") === "1";
    } catch {
      // storage blocked: the prompt can still be opened from Settings
    }
    if (tourSeen) maybeShow();
    window.addEventListener(WELCOME_CLOSED_EVENT, maybeShow);
    return () => {
      cancelResume();
      window.removeEventListener("online", onOnline);
      window.removeEventListener(WELCOME_CLOSED_EVENT, maybeShow);
    };
  }, []);

  useEffect(() => {
    const was = previous.current;
    previous.current = state.kind;
    if (was !== "running") return;
    if (state.kind === "done") {
      toast.success(
        bn
          ? "লাইব্রেরি সংরক্ষিত হয়েছে। ইন্টারনেট ছাড়াও ব্যবহার করা যাবে।"
          : "Library saved. It now works without internet.",
      );
    } else if (state.kind === "error") {
      toast.error(
        bn
          ? "ডাউনলোড থেমে গেছে। সংযোগ ফিরলে আবার শুরু হবে।"
          : `${state.message} It will continue when you're back online.`,
      );
    }
  }, [state, bn]);

  const choose = (plan: OfflinePlan | null) => {
    markPrompted();
    setOpen(false);
    if (!plan) return;
    void startOfflineDownload(plan);
    toast(
      bn
        ? "ডাউনলোড শুরু হয়েছে। অগ্রগতি সেটিংসে দেখুন।"
        : "Download started. You can follow it in Settings.",
    );
  };

  if (!open) return null;

  // Not a dialog: the card sits above the tab bar and the page behind it stays readable and usable.
  return (
    <section
      aria-labelledby="offline-prompt-title"
      className="fixed inset-x-3 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-40 mx-auto max-w-md rounded-2xl border bg-background p-4 font-sans shadow-lg"
    >
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent text-primary">
          <Download className="size-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="offline-prompt-title" className="text-base font-semibold">
            {native
              ? bn
                ? "অফলাইনে শুনুন"
                : "Listen offline"
              : bn
                ? "অফলাইনে পড়ুন"
                : "Read offline"}
          </h2>
          <p className="mt-0.5 text-sm leading-snug text-muted-foreground">
            {native
              ? bn
                ? "লেখা ও খোঁজা আগে থেকেই অ্যাপে আছে। অডিও সংরক্ষণ করুন, যাতে দুর্বল নেটওয়ার্কেও শোনা যায়। অ্যাপ খোলা রাখুন; থেমে গেলে পরের বার যেখানে থেমেছিল সেখান থেকে চলবে।"
                : "Reading and search already work offline in this app. Save the narration to listen with a weak signal. Keep the app open; if it stops, it picks up where it left off."
              : bn
                ? "লাইব্রেরি এই ডিভাইসে রাখুন, যাতে দুর্বল নেটওয়ার্কেও পড়া ও খোঁজা যায়। অডিও পরে সেটিংস থেকেও যোগ করা যায়।"
                : "Keep the library on this device to read and search with a weak signal. You can add audio later in Settings."}
          </p>
        </div>
        <button
          type="button"
          onClick={() => choose(null)}
          aria-label={bn ? "বন্ধ করুন" : "Dismiss"}
          className="-mr-1 -mt-1 rounded-full p-1.5 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>
      <div className="mt-3 flex flex-col gap-2">
        {offlineChoices(contentLanguage, bn, sizes, native).map((c) => (
          <Button
            key={c.key}
            size="sm"
            variant="outline"
            className="justify-between"
            onClick={() => choose(c.plan)}
          >
            <span>{c.label}</span>
            <span className="font-normal text-muted-foreground">{c.size}</span>
          </Button>
        ))}
        <Button size="sm" variant="ghost" className="self-start" onClick={() => choose(null)}>
          {bn ? "এখন নয়" : "Not now"}
        </Button>
      </div>
    </section>
  );
}

/** The "Offline library" block on the Settings page. */
export function OfflineLibrarySettings() {
  const { interfaceLanguage, contentLanguage } = useLanguage();
  const bn = interfaceLanguage === "bn";
  const state = useOfflineLibrary();
  const sizes = useSizes(true);
  const [plan, setPlan] = useState<OfflinePlan | null>(null);
  // browser-only checks run after mount so the server-rendered page hydrates cleanly
  const [supported, setSupported] = useState<boolean | null>(null);
  const [native, setNative] = useState(false);
  useEffect(() => {
    setSupported(supportsOffline());
    setNative(isNative());
  }, []);
  useEffect(() => setPlan(getPlan()), [state.kind]);

  if (supported === null || (native && !AUDIO_BASE)) return null;
  if (!supported) {
    return (
      <p className="border-b border-rule py-3 text-sm text-muted-foreground">
        {bn
          ? "এই ব্রাউজারে অফলাইন সংরক্ষণ সম্ভব নয়।"
          : "This browser can't save the library for offline use."}
      </p>
    );
  }

  const n = (value: number) => (bn ? toBengaliDigits(String(value)) : String(value));
  const quiet = `inline-flex min-h-11 items-center gap-1.5 rounded-md text-[14px] text-ink-2 transition-colors hover:text-foreground ${focusRing} [&_svg]:size-4`;

  let body;
  if (state.kind === "running") {
    const label =
      state.stage === "text"
        ? bn
          ? "লেখা ও খোঁজার সূচি সংরক্ষণ হচ্ছে"
          : "Saving text and search"
        : bn
          ? "অডিও সংরক্ষণ হচ্ছে"
          : "Saving audio";
    const pct = state.total ? Math.floor((state.done / state.total) * 100) : 0;
    body = (
      <div className="border-b border-rule py-3.5" aria-live="polite">
        <div className="flex items-baseline justify-between gap-3 text-[15.5px]">
          <span className="flex items-center gap-2">
            <Loader2 className="size-4 animate-spin text-ink-3" aria-hidden />
            {label}
          </span>
          <span className="font-serif text-[17px] text-foreground tabular-nums">{n(pct)}%</span>
        </div>
        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
          aria-label={label}
          className="mt-3 h-0.5 rounded-full bg-rule-strong"
        >
          <div className="h-full rounded-full bg-brand" style={{ width: `${pct}%` }} />
        </div>
        <p className="mt-2.5 text-[13px] leading-snug text-muted-foreground">
          {bn
            ? "অ্যাপ খোলা রাখুন। বন্ধ করলে পরের বার যেখানে থেমেছিল সেখান থেকে চলবে।"
            : "Keep the app open. If you close it, it carries on from where it stopped next time."}
        </p>
        <button type="button" className={`${quiet} -mb-2`} onClick={pauseOfflineDownload}>
          <Pause aria-hidden /> {bn ? "বিরতি" : "Pause"}
        </button>
      </div>
    );
  } else if (plan) {
    const status =
      state.kind === "done" && native && plan.audio
        ? bn
          ? `সংরক্ষিত: ${audioName(plan.audio, true)}`
          : `Saved: ${audioName(plan.audio, false)}`
        : state.kind === "done"
          ? bn
            ? `সংরক্ষিত: ${textName(plan.text, true)}${plan.audio ? ` ও ${audioName(plan.audio, true)}` : ""}`
            : `Saved: ${plan.text === "bn" ? "Bengali text" : "text"}${plan.audio ? ` and ${audioName(plan.audio, false)}` : ""}`
          : state.kind === "error"
            ? state.message
            : state.kind === "paused"
              ? bn
                ? "ডাউনলোড বিরতিতে আছে।"
                : "Download paused."
              : bn
                ? "সংরক্ষিত লাইব্রেরি পরীক্ষা করা হচ্ছে…"
                : "Checking the saved library…";
    body = (
      <div className="border-b border-rule py-3.5">
        <p className="flex items-start gap-2.5 text-[15.5px] leading-snug text-foreground">
          {state.kind === "done" ? (
            <Check className="mt-0.5 size-[18px] shrink-0 text-primary" aria-hidden />
          ) : null}
          <span>
            {status}
            {state.kind === "done" ? (
              <span className="block text-[13px] text-muted-foreground">
                {bn ? "ইন্টারনেট ছাড়াও কাজ করবে।" : "Works without internet."}
              </span>
            ) : null}
          </span>
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-x-5 -mb-2">
          {state.kind !== "done" ? (
            <button
              type="button"
              className={`${quiet} font-semibold text-primary hover:text-primary`}
              onClick={() => void startOfflineDownload(plan)}
            >
              <Download aria-hidden /> {bn ? "চালিয়ে যান" : "Resume"}
            </button>
          ) : null}
          {/* rare and destructive: a quiet text action, not a button */}
          <button
            type="button"
            className={`${quiet} text-muted-foreground ${native ? "" : "hover:text-destructive"}`}
            onClick={() => void removeOfflineText()}
          >
            {native ? (
              <>{bn ? "অন্য অডিও বেছে নিন" : "Choose different audio"}</>
            ) : (
              <>
                <Trash2 aria-hidden /> {bn ? "সংরক্ষিত লেখা মুছুন" : "Remove saved text"}
              </>
            )}
          </button>
        </div>
        {plan.audio ? (
          <p className="mt-2 text-[13px] text-muted-foreground">
            {bn
              ? "সংরক্ষিত অডিও প্রতিটি কিতাবের পাতা থেকে মুছতে পারবেন।"
              : "Saved audio can be removed from each book's page."}
          </p>
        ) : null}
      </div>
    );
  } else {
    body = (
      <>
        <p className="border-b border-rule py-3 text-[14px] leading-snug text-muted-foreground">
          {native
            ? bn
              ? "লেখা ও খোঁজা আগে থেকেই অ্যাপে আছে। ইন্টারনেট ছাড়া শোনার জন্য পুরো অডিও সংরক্ষণ করুন।"
              : "Reading and search already work offline in this app. Save all the narration to listen with no internet."
            : bn
              ? "পুরো লাইব্রেরি এই ডিভাইসে সংরক্ষণ করুন, যাতে ইন্টারনেট ছাড়াও পড়া, খোঁজা ও শোনা যায়।"
              : "Save the whole library on this device so you can read, search, and listen with no internet."}
        </p>
        <ul>
          {offlineChoices(contentLanguage, bn, sizes, native).map((c) => (
            <li key={c.key}>
              <button
                type="button"
                onClick={() => void startOfflineDownload(c.plan)}
                className={`flex min-h-[52px] w-full items-center gap-3 border-b border-rule py-2.5 pe-1 text-start transition-colors hover:bg-accent-wash ${focusRing}`}
              >
                <Download
                  className="size-[18px] shrink-0 text-ink-3"
                  strokeWidth={1.6}
                  aria-hidden
                />
                <span className="flex-1 text-[15.5px] text-foreground">{c.label}</span>
                <span className="text-[13px] text-muted-foreground tabular-nums">{c.size}</span>
              </button>
            </li>
          ))}
        </ul>
      </>
    );
  }

  return <div className="font-sans">{body}</div>;
}
