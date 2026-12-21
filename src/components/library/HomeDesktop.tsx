// Home page sections. HomeHero, BookGrid and AboutSection are website-only; ContinueBlock and
// BooksHeading are shared with the app home (which lists books with LibraryTree).
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowDownUp,
  Bookmark,
  BookOpen,
  ChevronRight,
  Headphones,
  HelpCircle,
  History,
  List,
  Pause,
  Play,
  Search,
} from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";

import { AboutLibrary } from "@/components/library/AboutLibrary";
import { playHadith, usePlayer } from "@/components/library/AudioDock";
import { BookProgressLine, PracticeRow } from "@/components/library/PracticeBlock";
import { AUDIO_BASE } from "@/lib/audio";
import { getBengaliBookTitle } from "@/lib/bengali-book-titles";
import { cleanArabicBookTitle, cleanNumberedTitle } from "@/lib/display-titles";
import { useLanguage } from "@/lib/language";
import { fetchBooks, fetchLibraryStats } from "@/lib/library-api";
import { toArabicIndicDigits, toBengaliDigits } from "@/lib/normalize";
import { usePractice } from "@/lib/practice";
import { labelNumber, useReadingHistory } from "@/lib/reading-history";

const focusRing = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

const entryLink = `inline-flex min-h-11 items-center gap-2 px-3 text-[14.5px] sm:px-3.5 font-medium text-ink-2 transition-colors hover:text-primary ${focusRing} rounded-md`;

export function HomeHero({ bn, onGuide }: { bn: boolean; onGuide: () => void }) {
  const navigate = useNavigate();
  const [q, setQ] = useState("");

  return (
    <section className="border-b border-rule font-sans [.app_&]:hidden">
      <div className="mx-auto max-w-3xl px-5 pt-9 pb-7 text-center sm:pt-16 sm:pb-12">
        <p
          lang="ar"
          dir="rtl"
          className="arabic-text text-center! text-[46px]! leading-[1.35]! text-primary sm:text-7xl!"
        >
          الجامع الكامل
        </p>
        <h1
          lang={bn ? "bn" : "en"}
          className={`mt-1 text-[28px] leading-tight font-medium tracking-[-0.01em] text-foreground sm:text-4xl ${bn ? "" : "font-serif"}`}
        >
          {bn ? "আল-জামি‘ আল-কামিল" : "Al-Jāmiʿ al-Kāmil"}
        </h1>
        <p
          className={`mx-auto mt-2 max-w-xl text-[16px] leading-snug text-ink-2 sm:text-lg ${bn ? "" : "font-serif italic"}`}
        >
          {bn
            ? "সহীহ হাদীসের পূর্ণাঙ্গ ও সর্বব্যাপী সংকলন, ফিকহের অধ্যায় অনুযায়ী বিন্যস্ত"
            : "The Complete Comprehensive Collection of Authentic Hadith, Arranged According to the Chapters of Fiqh"}
        </p>
        <p className="mt-3 text-[13px] text-muted-foreground">
          <span className="whitespace-nowrap">
            {bn ? "দিয়াউর রহমান আল-আযমী" : "Ḍiyāʾ al-Raḥmān al-Aʿẓamī"}
          </span>
          {" · "}
          <span className="whitespace-nowrap">
            {bn ? "অনুবাদ: " : "Translated by "}
            <span className="text-foreground">
              {bn ? "সাদমান জারিফ তালহা" : "Sadman Zarif Talha"}
            </span>
          </span>
        </p>

        <form
          id="site-search-guide"
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            void navigate({ to: "/search", search: q.trim() ? { q: q.trim() } : {} });
          }}
          className="relative mx-auto mt-7 max-w-xl rounded-xl"
        >
          <Search
            className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground"
            strokeWidth={1.6}
            aria-hidden
          />
          <input
            value={q}
            onChange={(event) => setQ(event.target.value)}
            type="search"
            enterKeyHint="search"
            aria-label={bn ? "হাদীস অনুসন্ধান" : "Search hadith"}
            placeholder={
              bn ? "নম্বর, শব্দ বা বিষয় দিয়ে খুঁজুন…" : "Search by number, word or topic…"
            }
            className="h-12 w-full rounded-xl border border-input bg-card pr-24 pl-12 text-base text-foreground outline-none placeholder:text-muted-foreground focus:border-primary/60"
          />
          <button
            type="submit"
            className={`absolute top-1/2 right-1.5 h-9 -translate-y-1/2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 ${focusRing}`}
          >
            {bn ? "খুঁজুন" : "Search"}
          </button>
        </form>

        <nav
          aria-label={bn ? "দ্রুত লিংক" : "Quick links"}
          className="mt-3 flex flex-wrap items-center justify-center divide-x divide-rule"
        >
          <a href="#collection" className={entryLink}>
            <List className="hidden size-[18px] sm:block" strokeWidth={1.6} aria-hidden />
            {bn ? "কিতাবের তালিকা" : "Book list"}
          </a>
          <Link to="/bookmarks" className={entryLink}>
            <Bookmark className="hidden size-[18px] sm:block" strokeWidth={1.6} aria-hidden />
            {bn ? "বুকমার্ক" : "Bookmarks"}
          </Link>
          <button type="button" onClick={onGuide} className={entryLink}>
            <HelpCircle className="hidden size-[18px] sm:block" strokeWidth={1.6} aria-hidden />
            {bn ? "ওয়েবসাইট গাইড" : "Website guide"}
          </button>
        </nav>
      </div>
    </section>
  );
}

const rowLabel = "flex-1 text-[14.5px] leading-tight font-semibold text-foreground";
const rowIcon = "size-6 shrink-0 text-ink-2";

/** "Where you left off": the last hadith read, a listen control and recent hadiths. */
export function ContinueBlock({ bn }: { bn: boolean }) {
  const history = useReadingHistory();
  const { contentLanguage } = useLanguage();
  const { track, paused } = usePlayer();
  const latest = history[0];
  const number = latest?.number ?? 1;
  const digits = (n: number) => {
    const grouped = n.toLocaleString("en-US");
    return bn ? toBengaliDigits(grouped) : grouped;
  };
  const bookNumber = labelNumber(latest?.bookTitle);
  const chapterNumber = labelNumber(latest?.chapterTitle);
  const bookName =
    bookNumber == null
      ? null
      : ((bn ? cleanNumberedTitle(getBengaliBookTitle(bookNumber), "book") || null : null) ??
        cleanNumberedTitle(latest?.bookTitle, "book"));
  const where = [
    bookName,
    chapterNumber == null ? null : `${bn ? "অধ্যায়" : "Chapter"} ${digits(chapterNumber)}`,
  ]
    .filter(Boolean)
    .join(" · ");
  const title = latest?.chapterTitle ? cleanNumberedTitle(latest.chapterTitle, "chapter") : null;
  const playing =
    !paused && !track?.chapter && track?.n === number && track.lang === contentLanguage;
  const hadithWord = bn ? "হাদীস" : "hadith";

  return (
    <section
      aria-labelledby="continue-heading"
      className="rounded-[14px] bg-paper-2 px-[18px] pt-4 pb-1 font-sans"
    >
      <h2
        id="continue-heading"
        className={`text-[15px] leading-none font-normal text-ink-3 ${bn ? "font-sans" : "font-serif italic"}`}
      >
        {latest
          ? bn
            ? "যেখানে থেমেছিলেন"
            : "Where you left off"
          : bn
            ? "এখান থেকে শুরু করুন"
            : "Begin here"}
      </h2>
      <Link
        to="/hadith/$number"
        params={{ number: String(number) }}
        className={`group mt-2 block rounded-md ${focusRing}`}
      >
        <span className="flex items-center gap-3">
          <span className="font-serif text-[44px] leading-none font-light tracking-[-0.01em] text-foreground tabular-nums">
            {digits(number)}
          </span>
          <span aria-hidden className="h-px flex-1 translate-y-[3px] bg-rule-strong" />
          <span
            lang="ar"
            aria-hidden
            className="translate-y-[3px] font-arabic text-[30px] leading-none text-ink-3"
          >
            {toArabicIndicDigits(number)}
          </span>
        </span>
        {where ? (
          <span className="mt-2.5 block text-[13px] leading-snug text-muted-foreground">
            {where}
          </span>
        ) : null}
        {title ? (
          <span className="mt-[3px] block font-serif text-[19px] leading-[1.25] font-medium tracking-[-0.005em] text-foreground decoration-rule-strong underline-offset-4 group-hover:underline">
            {title}
          </span>
        ) : null}
      </Link>

      <div className="mt-3">
        <Link
          to="/hadith/$number"
          params={{ number: String(number) }}
          className={`flex min-h-[54px] items-center gap-3 border-t border-rule py-1.5 ${focusRing}`}
        >
          <BookOpen className={rowIcon} strokeWidth={1.6} aria-hidden />
          <span className={rowLabel}>
            {bn ? "পড়ুন" : "Read"}
            <span className="font-normal text-muted-foreground">
              {" "}
              · {hadithWord} {digits(number)}
            </span>
          </span>
          <ChevronRight className="mr-2.5 size-5 text-ink-2" strokeWidth={1.6} aria-hidden />
        </Link>
        {AUDIO_BASE ? (
          <div className="flex min-h-[54px] items-center gap-3 border-t border-rule py-1.5">
            <Headphones className={rowIcon} strokeWidth={1.6} aria-hidden />
            <span className={rowLabel}>
              {playing ? (bn ? "চলছে" : "Playing") : bn ? "শুনুন" : "Listen"}
              <span className="font-normal text-muted-foreground">
                {" "}
                · {contentLanguage === "bn" ? "বাংলা" : "English"}
              </span>
            </span>
            <button
              type="button"
              aria-pressed={playing}
              aria-label={
                playing
                  ? `${bn ? "থামান" : "Pause"} ${hadithWord} ${digits(number)}`
                  : `${bn ? "শুনুন" : "Listen to"} ${hadithWord} ${digits(number)}`
              }
              onClick={() => playHadith(number, contentLanguage)}
              className={`grid size-11 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground transition-opacity hover:opacity-90 ${focusRing} focus-visible:ring-offset-2 focus-visible:ring-offset-paper-2`}
            >
              {playing ? (
                <Pause className="size-5" fill="currentColor" strokeWidth={0} aria-hidden />
              ) : (
                <Play
                  className="size-5 translate-x-px"
                  fill="currentColor"
                  strokeWidth={0}
                  aria-hidden
                />
              )}
            </button>
          </div>
        ) : null}
        {history.length > 1 ? (
          <div className="flex min-h-[54px] items-center gap-3 border-t border-rule py-1">
            <History className={rowIcon} strokeWidth={1.6} aria-hidden />
            <span className="text-[14.5px] font-semibold text-foreground">
              {bn ? "সাম্প্রতিক" : "Recent"}
            </span>
            <ul className="-my-1 flex min-w-0 flex-1 justify-end overflow-x-auto">
              {history.slice(1, 6).map((entry) => (
                <li key={entry.number}>
                  <Link
                    to="/hadith/$number"
                    params={{ number: String(entry.number) }}
                    aria-label={`${hadithWord} ${digits(entry.number)}`}
                    title={entry.chapterTitle ?? entry.bookTitle ?? undefined}
                    className={`inline-grid min-h-11 min-w-11 place-items-center rounded-md px-1.5 font-serif text-[17px] text-ink-2 tabular-nums transition-colors hover:bg-accent-wash hover:text-primary ${focusRing}`}
                  >
                    {digits(entry.number)}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <PracticeRow bn={bn} />
      </div>
    </section>
  );
}

/** "Books" title with the collection totals, as in the Manuscript mock. */
export function BooksHeading({
  bn,
  id,
  children,
}: {
  bn: boolean;
  id: string;
  children?: ReactNode;
}) {
  const stats = useQuery({ queryKey: ["library-stats"], queryFn: fetchLibraryStats });
  const digits = (n: number) => {
    const grouped = n.toLocaleString("en-US");
    return bn ? toBengaliDigits(grouped) : grouped;
  };
  return (
    <div className="flex items-center gap-3 pb-1.5 font-sans">
      <h2
        id={id}
        className={`text-[22px] leading-none font-medium tracking-[-0.01em] text-foreground ${bn ? "" : "font-serif"}`}
      >
        {bn ? "কিতাবসমূহ" : "Books"}
      </h2>
      {stats.data ? (
        <span className="ml-auto text-[13px] text-muted-foreground">
          {bn
            ? `${digits(stats.data.books)}টি কিতাব · ${digits(stats.data.hadiths)}টি হাদীস`
            : `${digits(stats.data.books)} books · ${digits(stats.data.hadiths)} hadiths`}
        </span>
      ) : null}
      {children}
    </div>
  );
}

export function BookGrid({ bn }: { bn: boolean }) {
  const books = useQuery({ queryKey: ["books"], queryFn: fetchBooks });
  const history = useReadingHistory();
  const practice = usePractice();
  const [desc, setDesc] = useState(false);
  const list = desc ? [...(books.data ?? [])].reverse() : (books.data ?? []);
  const digits = (n: number) => (bn ? toBengaliDigits(n) : String(n));
  const latest = history[0];
  const currentBook = labelNumber(latest?.bookTitle);

  return (
    <section
      id="collection"
      aria-labelledby="collection-heading"
      className="scroll-mt-20 font-sans"
    >
      <BooksHeading bn={bn} id="collection-heading">
        <button
          type="button"
          onClick={() => setDesc((d) => !d)}
          aria-pressed={desc}
          aria-label={
            desc
              ? bn
                ? "ক্রম: অবরোহী"
                : "Order: descending"
              : bn
                ? "ক্রম: আরোহী"
                : "Order: ascending"
          }
          title={desc ? (bn ? "অবরোহী" : "Descending") : bn ? "আরোহী" : "Ascending"}
          className={`-mr-2.5 grid size-11 place-items-center rounded-xl text-ink-2 transition-colors hover:bg-accent-wash hover:text-foreground aria-pressed:text-primary ${focusRing}`}
        >
          <ArrowDownUp className="size-[18px]" strokeWidth={1.6} aria-hidden />
        </button>
      </BooksHeading>

      {books.isLoading ? (
        <ul className="border-t border-rule" aria-hidden>
          {Array.from({ length: 8 }, (_, i) => (
            <li key={i} className="h-16 animate-pulse border-b border-rule bg-accent-wash" />
          ))}
        </ul>
      ) : null}
      {books.error ? (
        <p className="text-sm text-destructive">
          {bn ? "কিতাবগুলো লোড করা যায়নি।" : "Could not load the books."}
        </p>
      ) : null}

      <ol className="border-t border-rule">
        {list.map((book) => {
          const title = bn
            ? cleanNumberedTitle(getBengaliBookTitle(book.book_number) ?? book.title_en, "book")
            : cleanNumberedTitle(book.title_en, "book");
          const current = book.book_number === currentBook;
          return (
            <li key={book.id}>
              <Link
                to="/book/$number"
                params={{ number: String(book.book_number) }}
                aria-current={current ? "true" : undefined}
                className={`grid min-h-16 grid-cols-[1fr_auto] items-center border-b border-rule py-[9px] pr-1 transition-colors hover:bg-accent-wash ${focusRing}`}
              >
                <span className="flex min-w-0 items-baseline">
                  <span
                    className={`w-[34px] shrink-0 font-serif text-[17px] tabular-nums ${current ? "font-semibold text-primary" : "text-ink-3"}`}
                  >
                    {digits(book.book_number)}
                  </span>
                  <span className="min-w-0">
                    <span
                      lang={bn ? "bn" : "en"}
                      className={`block leading-[1.25] text-foreground ${bn ? "text-[16px]" : "font-serif text-[17.5px]"}`}
                    >
                      {title || book.title_ar}
                    </span>
                    {current && latest ? (
                      <span className="mt-[3px] block text-[12.5px] leading-tight text-primary">
                        {bn
                          ? `পড়ছেন · হাদীস ${digits(latest.number)}`
                          : `Reading · hadith ${latest.number.toLocaleString("en-US")}`}
                      </span>
                    ) : null}
                    <BookProgressLine practice={practice} book={book.book_number} bn={bn} />
                  </span>
                </span>
                {book.title_ar ? (
                  <span
                    lang="ar"
                    dir="rtl"
                    className="max-w-[11rem] pl-2 text-right font-arabic text-[19px] leading-[1.4] text-ink-2"
                  >
                    {cleanArabicBookTitle(book.title_ar)}
                  </span>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export function AboutSection({ bn }: { bn: boolean }) {
  const stats = useQuery({ queryKey: ["library-stats"], queryFn: fetchLibraryStats });
  const digits = (n: number) => {
    const grouped = n.toLocaleString("en-US");
    return bn ? toBengaliDigits(grouped) : grouped;
  };
  const items: [string, string][] = [
    [stats.data ? digits(stats.data.books) : "66", bn ? "কিতাব" : "Books"],
    [stats.data ? digits(stats.data.hadiths) : "16,546", bn ? "হাদীস" : "Hadiths"],
    [bn ? "২০০+" : "200+", bn ? "উৎস গ্রন্থ" : "Source works"],
  ];

  return (
    <section
      id="about"
      aria-labelledby="about-heading"
      className="grid scroll-mt-20 gap-10 border-t border-rule pt-12 lg:grid-cols-[1fr_16rem]"
    >
      <div>
        <h2
          id="about-heading"
          className={`text-[22px] leading-none font-medium text-foreground ${bn ? "" : "font-serif"}`}
        >
          {bn ? "এই গ্রন্থাগার সম্পর্কে" : "About this library"}
        </h2>
        <AboutLibrary bn={bn} className="mt-4 max-w-3xl text-[15px]" />
      </div>
      <dl className="grid grid-cols-3 divide-x divide-rule self-start border-y border-rule font-sans lg:grid-cols-1 lg:divide-x-0 lg:divide-y">
        {items.map(([value, label]) => (
          <div key={label} className="px-4 py-3 first:pl-0 lg:px-0">
            <dt className="text-[13px] text-muted-foreground">{label}</dt>
            <dd className="mt-0.5 font-serif text-[28px] leading-none font-light text-primary tabular-nums">
              {value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
