// Production rebuild marker: reader controls
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { ArrowLeft, ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { ReaderControls } from "@/components/library/ReaderControls";
import { pageLink, ReaderSubBar, subBarBack, subBarPill } from "@/components/library/ReaderSubBar";
import { getBengaliBookTitle } from "@/lib/bengali-book-titles";
import { fetchBengaliStructure } from "@/lib/bengali-translations";
import { HadithView } from "@/components/library/HadithView";
import {
  fetchHadithByNumber,
  fetchHadithContext,
  fetchNeighbours,
  type ReadingTarget,
} from "@/lib/library-api";
import { useInterfaceText, useLanguage } from "@/lib/language";
import { toBengaliDigits } from "@/lib/normalize";
import { cleanNumberedTitle, formatBookTitle, formatChapterTitle } from "@/lib/display-titles";
import { recordHistory } from "@/lib/reading-history";
import { useReaderSettings } from "@/lib/reader-settings";
import {
  makeBreadcrumbList,
  SITE_ORIGIN,
  sourceExcerpt,
  WORK_AUTHOR,
  WORK_NAME,
  WORK_TRANSLATOR,
} from "@/lib/seo";

const appHeaderButton =
  "inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl text-ink-2 transition-colors hover:bg-accent-wash hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

// ponytail: hardcoded total for the progress line; read library-stats if the count changes
const TOTAL_HADITHS = 16546;

function ReadingLink({
  target,
  children,
  className,
}: {
  target: ReadingTarget;
  children: ReactNode;
  className?: string;
}) {
  return target.kind === "hadith" ? (
    <Link to="/hadith/$number" params={{ number: String(target.number) }} className={className}>
      {children}
    </Link>
  ) : (
    <Link to="/chapter/$id" params={{ id: target.id }} className={className}>
      {children}
    </Link>
  );
}

function targetLabel(target: ReadingTarget, isBengali: boolean, chapterLabel: string) {
  if (target.kind === "hadith") {
    return isBengali ? toBengaliDigits(target.number) : target.number;
  }

  if (target.isIntroduction) {
    return isBengali ? "ভূমিকা" : "Introduction";
  }

  if (target.chapterNumber != null) {
    return `${chapterLabel} ${isBengali ? toBengaliDigits(target.chapterNumber) : target.chapterNumber}`;
  }

  return chapterLabel;
}

export const Route = createFileRoute("/hadith/$number")({
  loader: async ({ params }) => {
    const hadithNumber = Number(params.number);
    if (!Number.isSafeInteger(hadithNumber) || hadithNumber < 1) throw notFound();

    const hadith = await fetchHadithByNumber(hadithNumber);
    if (!hadith) throw notFound();

    const context = await fetchHadithContext(hadith);
    return { hadith, context };
  },
  head: ({ loaderData }) => {
    if (!loaderData) return {};
    const { hadith, context } = loaderData;
    const canonical = `${SITE_ORIGIN}/hadith/${hadith.hadith_number}`;
    const bookTitle = context.book
      ? formatBookTitle(context.book.book_number, context.book.title_en)
      : WORK_NAME;
    const chapterTitle = context.chapter
      ? formatChapterTitle(context.chapter.chapter_number, context.chapter.title_en)
      : null;
    const title = [`Hadith ${hadith.hadith_number}`, chapterTitle, bookTitle, "Al-Jāmiʿ al-Kāmil"]
      .filter(Boolean)
      .join(" — ");
    const description =
      sourceExcerpt(hadith.english_display) ||
      `Hadith ${hadith.hadith_number} in Arabic and English from ${WORK_NAME}.`;
    const breadcrumbs = [
      { name: "Home", url: `${SITE_ORIGIN}/` },
      ...(context.book
        ? [
            {
              name: bookTitle,
              url: `${SITE_ORIGIN}/book/${context.book.book_number}`,
            },
          ]
        : []),
      ...(context.chapter
        ? [
            {
              name: chapterTitle ?? "Chapter",
              url: `${SITE_ORIGIN}/chapter/${encodeURIComponent(context.chapter.id)}`,
            },
          ]
        : []),
      { name: `Hadith ${hadith.hadith_number}`, url: canonical },
    ];

    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:type", content: "article" },
        { property: "og:url", content: canonical },
        { name: "twitter:card", content: "summary" },
      ],
      links: [{ rel: "canonical", href: canonical }],
      scripts: [
        {
          type: "application/ld+json",
          children: JSON.stringify({
            "@context": "https://schema.org",
            "@graph": [
              {
                "@type": ["CreativeWork", "Article"],
                name: `Hadith ${hadith.hadith_number}`,
                headline: title,
                url: canonical,
                inLanguage: ["ar", "en"],
                isPartOf: {
                  "@type": "Book",
                  name: WORK_NAME,
                  author: { "@type": "Person", name: WORK_AUTHOR },
                  translator: { "@type": "Person", name: WORK_TRANSLATOR },
                  inLanguage: ["ar", "en"],
                  url: `${SITE_ORIGIN}/`,
                },
              },
              makeBreadcrumbList(breadcrumbs),
            ],
          }),
        },
      ],
    };
  },
  component: HadithPage,
});

function HadithPage() {
  const { number } = Route.useParams();
  const loaderData = Route.useLoaderData();
  const t = useInterfaceText();
  const { interfaceLanguage, contentLanguage, setInterfaceLanguage, setContentLanguage } =
    useLanguage();
  const isBengali = contentLanguage === "bn";
  const [readerSettings, updateReaderSettings] = useReaderSettings();
  const hadithNumber = Number(number);

  const hadith = useQuery({
    queryKey: ["hadith", hadithNumber],
    queryFn: () => fetchHadithByNumber(hadithNumber),
    enabled: Number.isFinite(hadithNumber),
    initialData: loaderData.hadith,
    // Server-preloaded content can be old in an iPhone WebView session.
    // Always check the current chunk after mounting the hadith reader.
    initialDataUpdatedAt: 0,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  });

  // iOS can resume a WebView without firing a normal browser focus event.
  // Re-check the hadith when the reader is brought back to the foreground.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible" && navigator.onLine) {
        void hadith.refetch();
      }
    };
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("pageshow", refresh);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("pageshow", refresh);
    };
  }, [hadith.refetch]);

  const context = useQuery({
    queryKey: ["hadith-context", hadith.data?.id],
    queryFn: () => fetchHadithContext(hadith.data!),
    enabled: !!hadith.data,
    initialData: loaderData.context,
  });

  const neighbours = useQuery({
    queryKey: ["hadith-neighbours", hadithNumber],
    queryFn: () => fetchNeighbours(hadithNumber),
    enabled: typeof window !== "undefined" && Number.isFinite(hadithNumber),
  });

  const bengaliStructure = useQuery({
    queryKey: ["bengali-structure", context.data?.book?.book_number],
    queryFn: () => fetchBengaliStructure(context.data!.book!.book_number),
    enabled:
      typeof window !== "undefined" &&
      contentLanguage === "bn" &&
      !!context.data?.book?.book_number,
  });
  const bengaliChapter = context.data?.chapter
    ? (bengaliStructure.data?.chapters.find((item) => item.id === context.data?.chapter?.id) ??
      bengaliStructure.data?.chapters.find(
        (item) =>
          item.sort_order === context.data?.chapter?.sort_order &&
          (context.data?.chapter?.chapter_number == null ||
            item.chapter_number === context.data.chapter.chapter_number),
      ))
    : null;

  useEffect(() => {
    if (!hadith.data) return;

    recordHistory({
      number: hadith.data.hadith_number,
      bookTitle: context.data?.book
        ? formatBookTitle(context.data.book.book_number, context.data.book.title_en)
        : null,
      collectionTitle: context.data?.collection?.title_en ?? null,
      chapterTitle: context.data?.chapter
        ? formatChapterTitle(context.data.chapter.chapter_number, context.data.chapter.title_en)
        : null,
    });
  }, [hadith.data, context.data]);

  const book = context.data?.book;
  const num = isBengali ? toBengaliDigits(hadithNumber) : hadithNumber;
  const bookName = book
    ? cleanNumberedTitle(
        (isBengali ? getBengaliBookTitle(book.book_number) : null) ?? book.title_en,
        "book",
      )
    : null;

  return (
    <div className="min-h-screen bg-background">
      <ReaderSubBar
        progress={hadithNumber / TOTAL_HADITHS}
        left={
          book ? (
            <Link
              to="/book/$number"
              params={{ number: String(book.book_number) }}
              className={subBarBack}
            >
              <ArrowLeft className="size-4 shrink-0" />
              <span className="truncate">
                {isBengali
                  ? (getBengaliBookTitle(book.book_number) ??
                    formatBookTitle(book.book_number, book.title_en))
                  : formatBookTitle(book.book_number, book.title_en)}
              </span>
            </Link>
          ) : (
            <Link to="/" className={subBarBack}>
              <ArrowLeft className="size-4 shrink-0" /> {t.library}
            </Link>
          )
        }
        title={`${t.hadith} ${num}`}
        right={
          <>
            <ReaderControls settings={readerSettings} update={updateReaderSettings} />
            {neighbours.data?.previous ? (
              <ReadingLink target={neighbours.data.previous} className={subBarPill}>
                <ChevronLeft className="size-3.5" aria-label={t.previousHadith} />
              </ReadingLink>
            ) : null}
            {neighbours.data?.next ? (
              <ReadingLink target={neighbours.data.next} className={subBarPill}>
                <ChevronRight className="size-3.5" aria-label={t.nextHadith} />
              </ReadingLink>
            ) : null}
          </>
        }
      />
      <header className="hidden border-b border-rule bg-background font-sans [.app_&]:block">
        <div className="mx-auto flex h-[50px] max-w-2xl items-center gap-1 px-1">
          <Link to="/" className={appHeaderButton} aria-label={t.library}>
            <ChevronLeft className="size-6" strokeWidth={1.6} aria-hidden />
          </Link>
          <div className="min-w-0 flex-1">
            <p className="truncate font-serif text-[15px] leading-tight font-medium text-foreground">
              {book ? bookName : t.library}
            </p>
            {book ? (
              <p className="mt-0.5 text-[12px] leading-tight text-muted-foreground">
                {isBengali ? "কিতাব" : "Book"}{" "}
                {isBengali ? toBengaliDigits(book.book_number) : book.book_number}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => {
              const next = interfaceLanguage === "bn" ? "en" : "bn";
              setInterfaceLanguage(next);
              setContentLanguage(next);
            }}
            className={`${appHeaderButton} px-2 text-[14px] font-medium`}
            lang={interfaceLanguage === "bn" ? "en" : "bn"}
            aria-label={interfaceLanguage === "bn" ? "Switch to English" : "বাংলায় পরিবর্তন করুন"}
            title={interfaceLanguage === "bn" ? "Switch to English" : "বাংলায় পরিবর্তন করুন"}
          >
            {interfaceLanguage === "bn" ? "EN" : "বাংলা"}
          </button>
          <ReaderControls settings={readerSettings} update={updateReaderSettings} />
        </div>
      </header>

      <main
        className={
          readerSettings.readerMode
            ? "mx-auto max-w-3xl px-4 pt-6 pb-8 sm:px-6"
            : "mx-auto max-w-4xl px-4 pt-6 pb-8 sm:px-6 [.app_&]:max-w-2xl"
        }
      >
        {hadith.isLoading ? <p className="text-muted-foreground">{t.loadingHadith}</p> : null}
        {hadith.error ? <p className="text-destructive">{t.hadithLoadFailed}</p> : null}
        {!hadith.isLoading && !hadith.data ? (
          <div className="border-y border-rule py-6">
            <h1 className="font-serif text-xl font-medium">
              {t.hadith} {isBengali ? toBengaliDigits(number) : number} {t.hadithNotImported}
            </h1>
            <p className="mt-2 font-sans text-sm text-muted-foreground">{t.hadithNumberRange}</p>
          </div>
        ) : null}
        {hadith.data ? (
          <>
            <HadithView hadith={hadith.data} context={context.data} />
            <nav
              aria-label={t.hadithNavigation}
              className="-mx-4 grid grid-cols-2 border-y border-rule font-sans sm:-mx-6"
            >
              {neighbours.data?.previous ? (
                <ReadingLink target={neighbours.data.previous} className={pageLink}>
                  <ChevronLeft className="size-5 shrink-0" strokeWidth={1.6} aria-hidden />
                  <span className="truncate">
                    {neighbours.data.previous.kind === "chapter"
                      ? targetLabel(neighbours.data.previous, isBengali, t.chapter)
                      : `${t.previousHadith} ${targetLabel(neighbours.data.previous, isBengali, t.chapter)}`}
                  </span>
                </ReadingLink>
              ) : (
                <span />
              )}
              {neighbours.data?.next ? (
                <ReadingLink
                  target={neighbours.data.next}
                  className={`${pageLink} justify-end border-s border-rule text-end`}
                >
                  <span className="truncate">
                    {neighbours.data.next.kind === "chapter"
                      ? targetLabel(neighbours.data.next, isBengali, t.chapter)
                      : `${t.nextHadith} ${targetLabel(neighbours.data.next, isBengali, t.chapter)}`}
                  </span>
                  <ChevronRight className="size-5 shrink-0" strokeWidth={1.6} aria-hidden />
                </ReadingLink>
              ) : (
                <span />
              )}
            </nav>
          </>
        ) : null}
      </main>
    </div>
  );
}
