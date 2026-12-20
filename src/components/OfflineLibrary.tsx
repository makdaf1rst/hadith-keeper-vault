import { Download, Loader2, Pause, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { WELCOME_CLOSED_EVENT } from "@/components/WelcomeTour";
import { Button } from "@/components/ui/button";
import { AUDIO_BASE } from "@/lib/audio";
import { useLanguage, type ContentLanguage } from "@/lib/language";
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
function offlineChoices(first: ContentLanguage, bn: boolean, sizes: Sizes | null) {
  const langs: ContentLanguage[] = first === "bn" ? ["bn", "en"] : ["en", "bn"];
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

  useEffect(() => {
    if (!supportsOffline()) return;
    const cancelResume = scheduleOfflineResume();
    const onOnline = () => resumeOfflineDownload();
    window.addEventListener("online", onOnline);

    const maybeShow = () => {
      if (
        document.documentElement.classList.contains("app") &&
        !wasPrompted() &&
        !getPlan()?.audio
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
            {bn ? "অফলাইনে পড়ুন" : "Read offline"}
          </h2>
          <p className="mt-0.5 text-sm leading-snug text-muted-foreground">
            {bn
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
        {offlineChoices(contentLanguage, bn, sizes).map((c) => (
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
  useEffect(() => setSupported(supportsOffline()), []);
  useEffect(() => setPlan(getPlan()), [state.kind]);

  if (supported === null) return null;
  if (!supported) {
    return (
      <p className="px-4 py-3 text-sm text-muted-foreground">
        {bn
          ? "এই ব্রাউজারে অফলাইন সংরক্ষণ সম্ভব নয়।"
          : "This browser can't save the library for offline use."}
      </p>
    );
  }

  const n = (value: number) => (bn ? toBengaliDigits(String(value)) : String(value));
  const startButtons = (
    <div className="flex flex-col gap-2">
      {offlineChoices(contentLanguage, bn, sizes).map((c) => (
        <Button
          key={c.key}
          variant="outline"
          className="justify-between"
          onClick={() => void startOfflineDownload(c.plan)}
        >
          <span className="flex items-center gap-2">
            <Download />
            {c.label}
          </span>
          <span className="font-normal text-muted-foreground">{c.size}</span>
        </Button>
      ))}
    </div>
  );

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
      <div className="flex flex-col gap-3" aria-live="polite">
        <div className="flex items-center gap-2 text-sm">
          <Loader2 className="size-4 animate-spin" aria-hidden />
          {label}: {n(pct)}%
        </div>
        <progress className="h-1.5 w-full accent-primary" value={state.done} max={state.total} />
        <p className="text-xs text-muted-foreground">
          {bn
            ? "অ্যাপ খোলা রাখুন। বন্ধ করলে পরের বার যেখানে থেমেছিল সেখান থেকে চলবে।"
            : "Keep the app open. If you close it, it carries on from where it stopped next time."}
        </p>
        <Button variant="ghost" size="sm" className="self-start" onClick={pauseOfflineDownload}>
          <Pause /> {bn ? "বিরতি" : "Pause"}
        </Button>
      </div>
    );
  } else if (plan) {
    const status =
      state.kind === "done"
        ? bn
          ? `সংরক্ষিত: ${textName(plan.text, true)}${plan.audio ? ` ও ${audioName(plan.audio, true)}` : ""}। ইন্টারনেট ছাড়াও কাজ করবে।`
          : `Saved: ${plan.text === "bn" ? "Bengali text" : "text"}${plan.audio ? ` and ${audioName(plan.audio, false)}` : ""}. Works without internet.`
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
      <div className="flex flex-col gap-3">
        <p className="text-sm">{status}</p>
        <div className="flex flex-wrap gap-2">
          {state.kind !== "done" ? (
            <Button size="sm" onClick={() => void startOfflineDownload(plan)}>
              <Download /> {bn ? "চালিয়ে যান" : "Resume"}
            </Button>
          ) : null}
          <Button variant="ghost" size="sm" onClick={() => void removeOfflineText()}>
            <Trash2 /> {bn ? "সংরক্ষিত লেখা মুছুন" : "Remove saved text"}
          </Button>
        </div>
        {plan.audio ? (
          <p className="text-xs text-muted-foreground">
            {bn
              ? "সংরক্ষিত অডিও প্রতিটি কিতাবের পাতা থেকে মুছতে পারবেন।"
              : "Saved audio can be removed from each book's page."}
          </p>
        ) : null}
      </div>
    );
  } else {
    body = (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">
          {bn
            ? "পুরো লাইব্রেরি এই ডিভাইসে সংরক্ষণ করুন, যাতে ইন্টারনেট ছাড়াও পড়া, খোঁজা ও শোনা যায়।"
            : "Save the whole library on this device so you can read, search, and listen with no internet."}
        </p>
        {startButtons}
      </div>
    );
  }

  return <li className="px-4 py-4">{body}</li>;
}
