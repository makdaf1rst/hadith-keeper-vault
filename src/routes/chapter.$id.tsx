import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { ArrowLeft, ChevronLeft, ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

import { ChapterListenButton } from "@/components/library/HadithAudio";
import { IntroText } from "@/components/library/IntroText";
import { pageLink, ReaderSubBar, subBarBack, subBarPill } from "@/components/library/ReaderSubBar";
import { fetchBengaliStructure } from "@/lib/bengali-translations";
import { getBengaliBookTitle } from "@/lib/bengali-book-titles";
import {
  cleanArabicBookTitle,
  cleanNumberedTitle,
  formatBookTitle,
  formatChapterTitle,
} from "@/lib/display-titles";
import { fetchChapterContext, fetchChapterNeighbours, type ReadingTarget } from "@/lib/library-api";
import { useInterfaceText, useLanguage } from "@/lib/language";
import { toBengaliDigits } from "@/lib/normalize";
import { makeBreadcrumbList, SITE_ORIGIN, sourceExcerpt, WORK_NAME } from "@/lib/seo";

export const Route = createFileRoute("/chapter/$id")({
  loader: async ({ params }) => {
    const context = await fetchChapterContext(params.id);
    if (!context) throw notFound();
    return { context };
  },
  head: ({ loaderData }) => {
    if (!loaderData) return {};
    const { context } = loaderData;
    const canonical = `${SITE_ORIGIN}/chapter/${encodeURIComponent(context.chapter.id)}`;
    const chapterTitle =
      formatChapterTitle(context.chapter.chapter_number, context.chapter.title_en) || "Chapter";
    const bookTitle = context.book
      ? formatBookTitle(context.book.book_number, context.book.title_en)
      : WORK_NAME;
    const title = `${chapterTitle} — ${bookTitle} — Al-Jāmiʿ al-Kāmil`;
    const description =
      sourceExcerpt(context.chapter.intro_en_display) || `${chapterTitle} in ${bookTitle}.`;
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
      { name: chapterTitle, url: canonical },
    ];

    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:url", content: canonical },
      ],
      links: [{ rel: "canonical", href: canonical }],
      scripts: [
        {
          type: "application/ld+json",
          children: JSON.stringify({
            "@context": "https://schema.org",
            ...makeBreadcrumbList(breadcrumbs),
          }),
        },
      ],
    };
  },
  component: ChapterReadingPage,
});

const appHeaderButton =
  "inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl text-ink-2 transition-colors hover:bg-accent-wash hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

function ReadingLink({
  target,
  children,
  className,
  "aria-label": ariaLabel,
}: {
  target: ReadingTarget;
  children: ReactNode;
  className?: string;
  "aria-label"?: string;
}) {
  return target.kind === "hadith" ? (
    <Link
      to="/hadith/$number"
      params={{ number: String(target.number) }}
      className={className}
      aria-label={ariaLabel}
    >
      {children}
    </Link>
  ) : (
    <Link to="/chapter/$id" params={{ id: target.id }} className={className} aria-label={ariaLabel}>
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

function ChapterReadingPage() {
  const { id } = Route.useParams();
  const loaderData = Route.useLoaderData();
  const t = useInterfaceText();
  const { contentLanguage } = useLanguage();
  const isBengali = contentLanguage === "bn";

  const context = useQuery({
    queryKey: ["chapter-reading-context", id],
    queryFn: () => fetchChapterContext(id),
    initialData: loaderData.context,
  });

  const neighbours = useQuery({
    queryKey: ["chapter-reading-neighbours", id],
    queryFn: () => fetchChapterNeighbours(id),
    enabled: typeof window !== "undefined",
  });

  const bengaliStructure = useQuery({
    queryKey: ["bengali-structure", context.data?.book?.book_number],
    queryFn: () => fetchBengaliStructure(context.data!.book!.book_number),
    enabled:
      typeof window !== "undefined" &&
      contentLanguage === "bn" &&
      !!context.data?.book?.book_number,
  });

  const bengaliCollection = context.data?.collection
    ? (bengaliStructure.data?.collections.find(
        (item) => item.id === context.data?.collection?.id,
      ) ??
      bengaliStructure.data?.collections.find(
        (item) => item.sort_order === context.data?.collection?.sort_order,
      ))
    : null;

  const bengaliChapter = context.data?.chapter
    ? (bengaliStructure.data?.chapters.find((item) => item.id === context.data?.chapter?.id) ??
      bengaliStructure.data?.chapters.find(
        (item) =>
          item.sort_order === context.data?.chapter?.sort_order &&
          (context.data?.chapter?.chapter_number == null ||
            item.chapter_number === context.data.chapter.chapter_number),
      ))
    : null;

  const isIntroductionChapter =
    !!context.data?.chapter &&
    context.data.chapter.chapter_number == null &&
    /^chapter$/i.test((context.data.chapter.title_en ?? "").trim()) &&
    /introduction/i.test(context.data.collection?.title_en ?? "");

  const digits = (n: number) => (isBengali ? toBengaliDigits(n) : String(n));
  const neighbourLabel = (target: ReadingTarget, prefix: string) =>
    target.kind === "chapter"
      ? String(targetLabel(target, isBengali, t.chapter))
      : `${prefix}: ${targetLabel(target, isBengali, t.chapter)}`;
  const shown = (value: string) => (isBengali ? toBengaliDigits(value) : value);
  const chapterTitle = context.data?.chapter
    ? contentLanguage === "bn" && bengaliChapter?.title_bn
      ? shown(cleanNumberedTitle(bengaliChapter.title_bn, "chapter"))
      : isIntroductionChapter
        ? contentLanguage === "bn"
          ? "ভূমিকা"
          : "Introduction"
        : shown(cleanNumberedTitle(context.data.chapter.title_en, "chapter")) || t.chapter
    : t.chapter;
  const book = context.data?.book;
  const bookName = book
    ? shown(
        cleanNumberedTitle(
          (isBengali ? getBengaliBookTitle(book.book_number) : null) ?? book.title_en,
          "book",
        ),
      )
    : null;
  const collectionName =
    shown(
      cleanNumberedTitle(
        (isBengali ? bengaliCollection?.title_bn : null) ?? context.data?.collection?.title_en,
        "chapter",
      ),
    ) || null;

  return (
    <div className="min-h-screen bg-background">
      <ReaderSubBar
        left={
          <Link to="/" className={subBarBack}>
            <ArrowLeft className="size-4 shrink-0" /> {t.library}
          </Link>
        }
        title={t.chapter}
        right={
          <>
            {neighbours.data?.previous ? (
              <ReadingLink target={neighbours.data.previous} className={subBarPill}>
                <ChevronLeft className="size-3.5 shrink-0" />
                <span>{targetLabel(neighbours.data.previous, isBengali, t.chapter)}</span>
              </ReadingLink>
            ) : null}
            {neighbours.data?.next ? (
              <ReadingLink target={neighbours.data.next} className={subBarPill}>
                <span>{targetLabel(neighbours.data.next, isBengali, t.chapter)}</span>
                <ChevronRight className="size-3.5 shrink-0" />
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
              {bookName ?? t.library}
            </p>
            {context.data?.book ? (
              <p className="mt-0.5 text-[12px] leading-tight text-muted-foreground">
                {isBengali ? "কিতাব" : "Book"} {digits(context.data.book.book_number)}
              </p>
            ) : null}
          </div>
          {neighbours.data?.previous ? (
            <ReadingLink
              target={neighbours.data.previous}
              className={appHeaderButton}
              aria-label={neighbourLabel(neighbours.data.previous, t.previousHadith)}
            >
              <ChevronLeft className="size-5" strokeWidth={1.6} aria-hidden />
            </ReadingLink>
          ) : null}
          {neighbours.data?.next ? (
            <ReadingLink
              target={neighbours.data.next}
              className={appHeaderButton}
              aria-label={neighbourLabel(neighbours.data.next, t.nextHadith)}
            >
              <ChevronRight className="size-5" strokeWidth={1.6} aria-hidden />
            </ReadingLink>
          ) : null}
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 pt-6 pb-8 sm:px-6 [.app_&]:max-w-2xl">
        {context.isLoading ? <p className="text-muted-foreground">{t.loading}</p> : null}
        {!context.isLoading && !context.data ? (
          <p className="text-destructive">Chapter information could not be loaded.</p>
        ) : null}

        {context.data ? (
          <>
            <article>
              <header className="font-sans">
                {bookName || collectionName ? (
                  <p className="text-[13px] leading-snug text-muted-foreground">
                    {[bookName, collectionName].filter(Boolean).join(" · ")}
                  </p>
                ) : null}
                {context.data.chapter.chapter_number != null ? (
                  <p className="mt-3 text-[13px] leading-none text-muted-foreground">
                    {t.chapter} {digits(context.data.chapter.chapter_number)}
                  </p>
                ) : null}
                <div className="mt-2 flex items-start justify-between gap-3">
                  <h1
                    lang={isBengali ? "bn" : undefined}
                    className="min-w-0 font-serif text-[25px] leading-[1.15] font-medium tracking-[-0.012em] text-foreground"
                  >
                    {chapterTitle}
                  </h1>
                  <ChapterListenButton
                    chapterId={context.data.chapter.id}
                    className="-me-2.5 -mt-2 size-11 shrink-0 rounded-full border-transparent bg-transparent text-ink-2 shadow-none hover:bg-accent-wash aria-pressed:text-primary [&_svg]:size-[21px]"
                  />
                </div>
                {context.data.chapter.title_ar ? (
                  <p lang="ar" className="arabic-text mt-1 text-[20px]! leading-[1.6]! text-ink-2">
                    {cleanArabicBookTitle(context.data.chapter.title_ar)}
                  </p>
                ) : null}
              </header>
              <div className="mt-5 border-t border-rule pt-5 pb-8">
                <IntroText
                  className="rounded-none border-0 bg-transparent p-0"
                  intro={context.data.chapter}
                  bengaliIntro={bengaliChapter}
                  label={t.chapterIntroduction}
                />
              </div>
            </article>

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
