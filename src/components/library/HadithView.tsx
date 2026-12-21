// Deployment sync marker: hadith share, error-report, and 16273 correction refresh
import { splitCommentary } from "@/lib/commentary-split";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { CircleAlert, Copy, MoreHorizontal, Share2 } from "lucide-react";
import { toast } from "sonner";

import { BookmarkButton } from "@/components/library/BookmarkButton";
import { usePlayer } from "@/components/library/AudioDock";
import { ListenButton } from "@/components/library/HadithAudio";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { fetchBengaliStructure, fetchBengaliTranslation } from "@/lib/bengali-translations";
import { getBengaliBookTitle } from "@/lib/bengali-book-titles";
import {
  cleanArabicBookTitle,
  cleanNumberedTitle,
  formatBookTitle,
  formatChapterTitle,
} from "@/lib/display-titles";
import type { Book, Chapter, Collection, HadithFull } from "@/lib/library-api";
import { useInterfaceText, useLanguage } from "@/lib/language";
import { toArabicIndicDigits, toBengaliDigits } from "@/lib/normalize";
import { useReaderSettings } from "@/lib/reader-settings";
import { canonicalUrl, copyText, isNative, isShareCancelled, openExternal } from "@/lib/native";

type Props = {
  hadith: HadithFull;
  context?:
    { book: Book | null; collection: Collection | null; chapter: Chapter | null } | undefined;
  showExactSource?: boolean | undefined;
};

function text(display: string | null, source: string | null) {
  const value = display ?? source;
  return value && value.trim().length > 0 ? value : null;
}

/**
 * Bengali UI labels and digits follow the selected content language.
 * The stored "full" record begins with the Arabic and English texts and then continues
 * with grading, references and commentary. Strip the parts that are already rendered
 * above so nothing is shown twice, while keeping any remaining material in full.
 */
function remainder(full: string | null, parts: (string | null)[]) {
  if (!full) return null;
  let rest = full;
  for (const part of parts) {
    if (!part) continue;
    const at = rest.indexOf(part.trim());
    if (at !== -1) {
      rest = (rest.slice(0, at) + "\n" + rest.slice(at + part.trim().length)).trim();
    }
  }
  return rest.trim().length > 0 ? rest.trim() : null;
}

async function shareHadith(hadithNumber: number, isBengali: boolean) {
  const url = typeof window !== "undefined" ? canonicalUrl() : "";
  const title = `Hadith ${hadithNumber} — Al-Jāmiʿ al-Kāmil`;
  const text = isBengali
    ? `আল-জামিʿ আল-কামিল থেকে হাদিস ${toBengaliDigits(hadithNumber)}`
    : `Hadith ${hadithNumber} from Al-Jāmiʿ al-Kāmil`;

  try {
    if (isNative()) {
      const { Share } = await import("@capacitor/share");
      await Share.share({ title, text, url });
      return;
    }
    if (navigator.share) {
      await navigator.share({ title, text, url });
      return;
    }
    await navigator.clipboard.writeText(url);
    toast.success(isBengali ? "হাদিসের লিংক কপি হয়েছে।" : "Hadith link copied.");
  } catch (error) {
    if (isShareCancelled(error)) return;
    try {
      await copyText(url);
      toast.success(isBengali ? "হাদিসের লিংক কপি হয়েছে।" : "Hadith link copied.");
    } catch {
      toast.error(isBengali ? "শেয়ার করা যায়নি।" : "Sharing failed.");
    }
  }
}

async function reportIssue(hadithNumber: number, isBengali: boolean) {
  if (typeof window === "undefined") return;

  const subject = isBengali
    ? `হাদিস ${toBengaliDigits(hadithNumber)} — সংশোধন / ত্রুটি প্রতিবেদন`
    : `Hadith ${hadithNumber} — Correction / Error Report`;

  const body = isBengali
    ? [
        `আসসালামু আলাইকুম,`,
        ``,
        `আমি হাদিস ${toBengaliDigits(hadithNumber)}-এ একটি সম্ভাব্য ভুল বা সংশোধনযোগ্য বিষয় পেয়েছি।`,
        ``,
        `হাদিসের লিংক: ${canonicalUrl()}`,
        ``,
        `সমস্যার ধরন (যেমন: আরবি, বাংলা অনুবাদ, ইংরেজি অনুবাদ, রেফারেন্স, গ্রেড, প্রদর্শন):`,
        ``,
        `সমস্যার বিস্তারিত:`,
        ``,
        `সম্ভব হলে স্ক্রিনশট সংযুক্ত করুন।`,
      ].join("\n")
    : [
        `Assalamu alaikum,`,
        ``,
        `I found a possible error or correction needed in Hadith ${hadithNumber}.`,
        ``,
        `Hadith link: ${canonicalUrl()}`,
        ``,
        `Type of issue (for example: Arabic, English/Bengali translation, reference, grade, or display):`,
        ``,
        `Details of the issue:`,
        ``,
        `Please attach a screenshot if possible.`,
      ].join("\n");

  const mailto = `mailto:Aljamiushshamil@gmail.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  if (isNative()) await openExternal(mailto);
  else window.location.href = mailto;
}

async function copy(value: string | null, label: string) {
  if (!value) {
    toast.error(`No ${label} text stored for this hadith.`);
    return;
  }
  try {
    await copyText(value);
    toast.success(`${label} copied in full.`);
  } catch {
    toast.error("Copying failed.");
  }
}

export function HadithView({ hadith, context, showExactSource = false }: Props) {
  const { contentLanguage } = useLanguage();
  const isBengali = contentLanguage === "bn";
  const t = useInterfaceText();
  const [readerSettings] = useReaderSettings();
  const { track } = usePlayer();
  const bengali = useQuery({
    queryKey: ["bengali-hadith", hadith.hadith_number],
    queryFn: () => fetchBengaliTranslation(hadith.hadith_number),
    enabled: contentLanguage === "bn",
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  });
  // Revalidate translated text on iOS foreground resume, without touching
  // any downloaded narration or offline-library caches.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible" && navigator.onLine && contentLanguage === "bn") {
        void bengali.refetch();
      }
    };
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("pageshow", refresh);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("pageshow", refresh);
    };
  }, [bengali.refetch, contentLanguage]);

  const bengaliStructure = useQuery({
    queryKey: ["bengali-structure", context?.book?.book_number],
    queryFn: () => fetchBengaliStructure(context!.book!.book_number),
    enabled: contentLanguage === "bn" && !!context?.book?.book_number,
  });
  const bengaliCollection = context?.collection
    ? (bengaliStructure.data?.collections.find((item) => item.id === context.collection?.id) ??
      bengaliStructure.data?.collections.find(
        (item) => item.sort_order === context.collection?.sort_order,
      ))
    : null;
  const bengaliChapter = context?.chapter
    ? (bengaliStructure.data?.chapters.find((item) => item.id === context.chapter?.id) ??
      bengaliStructure.data?.chapters.find(
        (item) =>
          item.sort_order === context.chapter?.sort_order &&
          (context.chapter?.chapter_number == null ||
            item.chapter_number === context.chapter.chapter_number),
      ))
    : null;

  const arabic = showExactSource
    ? hadith.arabic_source
    : text(hadith.arabic_display, hadith.arabic_source);
  const englishRaw = showExactSource
    ? hadith.english_source
    : text(hadith.english_display, hadith.english_source);
  const fullRaw = showExactSource
    ? hadith.full_source_content
    : text(hadith.full_display_content, hadith.full_source_content);
  const correctHadith16273 = (value: string | null) =>
    hadith.hadith_number === 16273 && value
      ? value.replace(
          "Yes. By the One in whose hand is my soul,",
          "No. By the One in whose hand is my soul,",
        )
      : value;
  const english = correctHadith16273(englishRaw);
  const full = correctHadith16273(fullRaw);
  const extra = remainder(full, [arabic, english]);
  const selectedTranslation = contentLanguage === "bn" ? (bengali.data?.text ?? null) : english;
  const displayedTranslation =
    contentLanguage === "bn" && selectedTranslation
      ? toBengaliDigits(selectedTranslation)
      : selectedTranslation;

  const whole =
    contentLanguage === "bn"
      ? [arabic, selectedTranslation, extra].filter(Boolean).join("\n\n")
      : (full ?? [arabic, english, extra].filter(Boolean).join("\n\n"));

  const current =
    !!track && !track.chapter && track.n === hadith.hadith_number && track.lang === contentLanguage;
  const digits = (n: number) => (isBengali ? toBengaliDigits(n) : String(n));
  const book = context?.book ?? null;
  const collection = context?.collection ?? null;
  const chapter = context?.chapter ?? null;
  const bookName = book
    ? cleanNumberedTitle(
        (isBengali ? getBengaliBookTitle(book.book_number) : null) ?? book.title_en,
        "book",
      )
    : null;
  const collectionName = cleanNumberedTitle(
    (isBengali ? bengaliCollection?.title_bn : null) ?? collection?.title_en,
    "chapter",
  );
  const chapterName = chapter
    ? cleanNumberedTitle(
        (isBengali ? bengaliChapter?.title_bn : null) ?? chapter.title_en,
        "chapter",
      )
    : null;
  const shown = (value: string | null | undefined) =>
    value ? (isBengali ? toBengaliDigits(value) : value) : null;

  return (
    <>
      {book || collection || chapter ? (
        <section className="pb-5 font-sans">
          <MetaRow en={shown(bookName)} ar={cleanArabicBookTitle(book?.title_ar)} />
          <MetaRow en={shown(collectionName)} ar={cleanArabicBookTitle(collection?.title_ar)} />
          {chapter?.chapter_number != null ? (
            <p className="mt-3 text-[13px] leading-none text-muted-foreground">
              {isBengali ? "অধ্যায়" : "Chapter"} {digits(chapter.chapter_number)}
            </p>
          ) : null}
          {chapterName ? (
            <h2
              lang={isBengali ? "bn" : undefined}
              className="mt-2 font-serif text-[25px] leading-[1.15] font-medium tracking-[-0.012em] text-foreground"
            >
              {shown(chapterName)}
            </h2>
          ) : null}
          {chapter?.title_ar ? (
            <p lang="ar" className="arabic-text mt-1 text-[20px]! leading-[1.6]! text-ink-2">
              {cleanArabicBookTitle(chapter.title_ar)}
            </p>
          ) : null}
        </section>
      ) : null}

      <article
        className={`relative -mx-4 border-t border-rule px-4 pt-3.5 pb-8 sm:-mx-6 sm:px-6 ${current ? "bg-accent-wash" : ""}`}
      >
        {current ? (
          <span aria-hidden className="absolute inset-y-0 start-0 w-[3px] bg-primary" />
        ) : null}
        <header className="flex flex-wrap items-center gap-x-2 font-sans">
          <h1 className="flex min-w-0 flex-1 items-center gap-3">
            <span className="sr-only">{t.hadith} </span>
            <span
              className={`font-serif text-[34px] leading-none font-light tabular-nums ${current ? "text-primary" : "text-foreground"}`}
            >
              {digits(hadith.hadith_number)}
            </span>
            <span aria-hidden className="h-px min-w-4 flex-1 translate-y-[3px] bg-rule-strong" />
            <span
              aria-hidden
              lang="ar"
              className="translate-y-[3px] font-arabic text-[22px] leading-none text-ink-3"
            >
              {toArabicIndicDigits(hadith.hadith_number)}
            </span>
          </h1>
          <div className="-me-2.5 ms-auto flex items-center">
            <ListenButton number={hadith.hadith_number} className={quiet} />
            <BookmarkButton
              className={quiet}
              number={hadith.hadith_number}
              bookTitle={book ? formatBookTitle(book.book_number, book.title_en) : null}
              collectionTitle={collection?.title_en ?? null}
              chapterTitle={
                chapter ? formatChapterTitle(chapter.chapter_number, chapter.title_en) : null
              }
            />
            <Button
              variant="ghost"
              className={quiet}
              aria-label={isBengali ? "শেয়ার" : "Share"}
              onClick={() => void shareHadith(hadith.hadith_number, isBengali)}
            >
              <Share2 />
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  className={quiet}
                  aria-label={isBengali ? "আরও" : "More actions"}
                >
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="font-sans">
                <DropdownMenuItem onSelect={() => copy(arabic, t.arabic)}>
                  <Copy /> {t.arabic}
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={() =>
                    copy(selectedTranslation, contentLanguage === "bn" ? t.bengali : t.english)
                  }
                >
                  <Copy /> {contentLanguage === "bn" ? t.bengali : t.english}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => copy(whole, t.fullEntry)}>
                  <Copy /> {t.fullEntry}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => reportIssue(hadith.hadith_number, isBengali)}>
                  <CircleAlert /> {isBengali ? "ত্রুটি জানান" : "Report error"}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        {arabic ? (
          <p
            lang="ar"
            className="arabic-text mt-2.5 text-foreground"
            style={{ fontSize: `calc(1.375rem * ${readerSettings.arabicScale})` }}
          >
            <Spaced text={arabic} />
          </p>
        ) : null}
        {contentLanguage === "bn" ? (
          bengali.isLoading ? (
            <p className="mt-4 font-sans text-sm text-muted-foreground">{t.loading}</p>
          ) : displayedTranslation ? (
            <div
              lang="bn"
              className="mt-4 leading-[1.8] whitespace-pre-wrap text-foreground"
              style={{ fontSize: `calc(1.0625rem * ${readerSettings.translationScale})` }}
            >
              <Spaced text={displayedTranslation} />
            </div>
          ) : (
            <p className="mt-4 border-s-2 border-rule-strong ps-3 font-sans text-sm text-muted-foreground">
              {t.noBengaliTranslation}
            </p>
          )
        ) : english ? (
          <div
            className="english-text mt-4 text-foreground"
            style={{ fontSize: `calc(1.09375rem * ${readerSettings.translationScale})` }}
          >
            <Spaced text={english} />
          </div>
        ) : null}
        {extra ? (
          <div
            className="english-text mt-6 border-t border-rule pt-5 text-foreground"
            style={{ fontSize: `calc(1.09375rem * ${readerSettings.translationScale})` }}
          >
            {extra}
          </div>
        ) : null}
        {!arabic && !selectedTranslation && !english && !extra ? (
          <p className="mt-4 text-sm text-destructive">
            No content is stored for this hadith number yet.
          </p>
        ) : null}
      </article>
    </>
  );
}

const quiet =
  "size-11 rounded-full border-transparent bg-transparent p-0 text-ink-2 shadow-none hover:bg-accent-wash hover:text-foreground focus-visible:ring-2 aria-pressed:text-primary [&_svg]:size-[21px]";

/** Book or collection line: English (or Bangla) left, Arabic right, as in the mock's reader head. */
function MetaRow({ en, ar }: { en: string | null | undefined; ar: string | null | undefined }) {
  if (!en && !ar) return null;
  return (
    <p className="flex flex-wrap items-baseline justify-between gap-x-4 text-[13px] leading-snug text-muted-foreground mt-1 first:mt-0">
      {en ? <span>{en}</span> : null}
      {ar ? (
        <span lang="ar" dir="rtl" className="ms-auto font-arabic text-[15px] leading-normal">
          {ar}
        </span>
      ) : null}
    </p>
  );
}

// Gap between the hadith (ending at its grading line) and any explanation after it.
function Spaced({ text }: { text: string | null }) {
  const [body, commentary] = splitCommentary(text);
  if (!commentary) return <>{text}</>;
  return (
    <>
      {body}
      <span className="mt-6 block">{commentary}</span>
    </>
  );
}
