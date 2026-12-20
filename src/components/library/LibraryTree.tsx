import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useState } from "react";

import { ListenButton } from "@/components/library/HadithAudio";
import {
  fetchBookHadiths,
  fetchBooks,
  fetchChapterHadiths,
  fetchChapters,
  fetchCollections,
  type Book as BookRow,
  type Chapter,
  type Collection,
  type HadithStub,
} from "@/lib/library-api";
import { IntroText } from "@/components/library/IntroText";
import {
  cleanArabicBookTitle,
  cleanNumberedTitle,
  formatChapterTitle,
  orderCollectionChapters,
} from "@/lib/display-titles";
import { useInterfaceText, useLanguage } from "@/lib/language";
import {
  fetchBengaliChapterTranslation,
  fetchBengaliCollectionTranslation,
} from "@/lib/bengali-translations";
import { getBengaliBookTitle } from "@/lib/bengali-book-titles";
import { getBengaliBookIntro } from "@/lib/bengali-book-intros";
import { toArabicIndicDigits, toBengaliDigits } from "@/lib/normalize";
import { BookProgressLine } from "@/components/library/PracticeBlock";
import { usePractice, type Practice } from "@/lib/practice";
import { labelNumber, useReadingHistory } from "@/lib/reading-history";
import { cn } from "@/lib/utils";

function Title({
  ar,
  en,
  className,
}: {
  ar: string | null;
  en: string | null;
  className?: string;
}) {
  return (
    <span className={cn("flex min-w-0 flex-1 flex-col gap-0.5 text-left", className)}>
      {en ? <span className="text-sm leading-snug font-medium">{en}</span> : null}
      {ar ? (
        <span className="arabic-text text-base! leading-relaxed! text-muted-foreground">{ar}</span>
      ) : null}
      {!ar && !en ? <span className="text-sm text-muted-foreground italic">Untitled</span> : null}
    </span>
  );
}

function Toggle({
  open,
  onClick,
  children,
  className,
}: {
  open: boolean;
  onClick: () => void;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={open}
      className={cn(
        "flex w-full items-start gap-2 rounded-md px-2 py-2 text-left transition-colors hover:bg-sidebar-accent",
        className,
      )}
    >
      {open ? (
        <ChevronDown className="mt-1 size-4 shrink-0 text-muted-foreground" />
      ) : (
        <ChevronRight className="mt-1 size-4 shrink-0 text-muted-foreground" />
      )}
      {children}
    </button>
  );
}

function HadithChips({ hadiths }: { hadiths: HadithStub[] }) {
  const { contentLanguage } = useLanguage();
  const isBengali = contentLanguage === "bn";
  return (
    <ul className="flex flex-wrap gap-1.5 px-2 py-2">
      {hadiths.map((h) => (
        <li key={h.id} className="flex items-center gap-1">
          <Link
            to="/hadith/$number"
            params={{ number: String(h.hadith_number) }}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1 text-sm transition-colors hover:border-primary hover:text-primary"
          >
            {isBengali ? toBengaliDigits(h.hadith_number) : h.hadith_number}
            <span className="arabic-text text-sm! leading-none! text-muted-foreground">
              {toArabicIndicDigits(h.hadith_number)}
            </span>
          </Link>
          <ListenButton number={h.hadith_number} compact />
        </li>
      ))}
    </ul>
  );
}

function HadithList({ chapterId }: { chapterId: string }) {
  const t = useInterfaceText();
  const { data, isLoading } = useQuery({
    queryKey: ["chapter-hadiths", chapterId],
    queryFn: () => fetchChapterHadiths(chapterId),
  });

  if (isLoading) return <p className="px-2 py-1 text-xs text-muted-foreground">{t.loading}</p>;
  if (!data?.length)
    return <p className="px-2 py-1 text-xs text-muted-foreground">{t.noHadithsImported}</p>;

  return <HadithChips hadiths={data} />;
}

/**
 * Hadiths of a book that has no collections or chapters. Their chapter_id
 * values are orphans, so they are grouped by chapter_id into neutral
 * "Section N" labels (ordered by each group's first hadith number); a book
 * whose hadiths all share one orphan id renders as a flat list.
 */
function BookHadiths({ bookId }: { bookId: string }) {
  const t = useInterfaceText();
  const { contentLanguage } = useLanguage();
  const isBengali = contentLanguage === "bn";
  const { data, isLoading } = useQuery({
    queryKey: ["book-hadiths", bookId],
    queryFn: () => fetchBookHadiths(bookId),
  });

  if (isLoading) return <p className="px-2 py-1 text-xs text-muted-foreground">{t.loading}</p>;
  if (!data?.length)
    return <p className="px-2 py-1 text-xs text-muted-foreground">{t.nothingInBook}</p>;

  const byChapter = new Map<string, HadithStub[]>();
  for (const h of data) {
    const key = h.chapter_id ?? "";
    const group = byChapter.get(key);
    const stub = { id: h.id, hadith_number: h.hadith_number, chapter_id: h.chapter_id };
    if (group) group.push(stub);
    else byChapter.set(key, [stub]);
  }
  const sections = [...byChapter.values()]
    .map((group) => group.sort((a, b) => a.hadith_number - b.hadith_number))
    .sort((a, b) => a[0]!.hadith_number - b[0]!.hadith_number);

  if (sections.length === 1) return <HadithChips hadiths={sections[0]!} />;

  return (
    <ul className="space-y-0.5">
      {sections.map((section, i) => (
        <li key={section[0]!.id} className="border-l border-border pl-2">
          <p className="px-2 py-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            {t.section} {isBengali ? toBengaliDigits(i + 1) : i + 1}
          </p>
          <HadithChips hadiths={section} />
        </li>
      ))}
    </ul>
  );
}

function ChapterNode({ chapter, bookNumber }: { chapter: Chapter; bookNumber: number }) {
  const t = useInterfaceText();
  const { contentLanguage } = useLanguage();
  const [open, setOpen] = useState(false);
  const bengali = useQuery({
    queryKey: ["bengali-chapter", bookNumber, chapter.id],
    queryFn: () =>
      fetchBengaliChapterTranslation(
        bookNumber,
        chapter.id,
        chapter.sort_order,
        chapter.chapter_number,
      ),
    enabled: contentLanguage === "bn",
  });
  const bn = contentLanguage === "bn" ? bengali.data : null;
  return (
    <li className="border-l border-border pl-2">
      <Toggle open={open} onClick={() => setOpen((v) => !v)}>
        <Title
          ar={chapter.title_ar}
          en={
            bn?.title_bn ?? (formatChapterTitle(chapter.chapter_number, chapter.title_en) || null)
          }
        />
      </Toggle>
      {open ? (
        <>
          <IntroText
            intro={chapter}
            bengaliIntro={bn}
            className="mx-2 my-2"
            label={t.chapterIntroduction}
          />
          <HadithList chapterId={chapter.id} />
        </>
      ) : null}
    </li>
  );
}

function BookNode({
  book,
  open,
  onToggle,
  reading,
  practice,
}: {
  book: BookRow;
  open: boolean;
  onToggle: () => void;
  /** last-read hadith when this is the book being read */
  reading: number | null;
  practice: Practice | null;
}) {
  const t = useInterfaceText();
  const { contentLanguage } = useLanguage();
  const collections = useQuery({
    queryKey: ["collections", book.id],
    queryFn: () => fetchCollections(book.id),
    enabled: open,
  });
  const chapters = useQuery({
    queryKey: ["chapters", book.id],
    queryFn: () => fetchChapters(book.id),
    enabled: open,
  });

  const bn = contentLanguage === "bn";
  const title = bn
    ? cleanNumberedTitle(getBengaliBookTitle(book.book_number) ?? book.title_en, "book")
    : cleanNumberedTitle(book.title_en, "book");
  const loose = (chapters.data ?? []).filter((c) => !c.collection_id);
  const headingsLoaded = !collections.isLoading && !chapters.isLoading;
  const noHeadings = headingsLoaded && !(collections.data ?? []).length && !loose.length;

  return (
    <li>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="grid min-h-16 w-full grid-cols-[1fr_auto] items-center border-b border-rule py-[9px] pr-[22px] text-left transition-colors hover:bg-accent-wash focus-visible:bg-accent-wash focus-visible:outline-none"
      >
        <span className="flex min-w-0 items-baseline">
          <span
            className={cn(
              "w-[30px] shrink-0 font-serif text-[17px] tabular-nums",
              reading != null || open ? "font-semibold text-primary" : "text-ink-3",
            )}
          >
            {bn ? toBengaliDigits(book.book_number) : book.book_number}
          </span>
          <span className="min-w-0">
            <span
              lang={bn ? "bn" : "en"}
              className={cn(
                "block leading-[1.25] text-foreground",
                bn ? "text-[16px]" : "font-serif text-[17.5px]",
              )}
            >
              {title}
            </span>
            {reading != null ? (
              <span className="mt-[3px] block font-sans text-[12.5px] leading-tight text-primary">
                {bn
                  ? `পড়ছেন · হাদীস ${toBengaliDigits(reading)}`
                  : `Reading · hadith ${reading.toLocaleString("en-US")}`}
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
      </button>
      {open ? (
        <div className="border-b border-rule py-2 pr-4">
          <IntroText
            intro={book}
            bengaliIntro={contentLanguage === "bn" ? getBengaliBookIntro(book.book_number) : null}
            className="mx-2 my-2"
            label={t.bookIntroduction}
          />
          {headingsLoaded ? null : (
            <p className="px-2 py-1 text-xs text-muted-foreground">{t.loading}</p>
          )}
          <ul className="space-y-0.5">
            {(collections.data ?? []).map((collection) => {
              const own = orderCollectionChapters(
                (chapters.data ?? []).filter((c) => c.collection_id === collection.id),
              );
              return (
                <CollectionNode
                  key={collection.id}
                  collection={collection}
                  chapters={own}
                  bookNumber={book.book_number}
                />
              );
            })}
            {loose.map((chapter) => (
              <ChapterNode key={chapter.id} chapter={chapter} bookNumber={book.book_number} />
            ))}
          </ul>
          {noHeadings ? <BookHadiths bookId={book.id} /> : null}
        </div>
      ) : null}
    </li>
  );
}

function CollectionNode({
  collection,
  chapters,
  bookNumber,
}: {
  collection: Collection;
  chapters: Chapter[];
  bookNumber: number;
}) {
  const t = useInterfaceText();
  const { contentLanguage } = useLanguage();
  const [open, setOpen] = useState(false);
  const bengali = useQuery({
    queryKey: ["bengali-collection", bookNumber, collection.id],
    queryFn: () =>
      fetchBengaliCollectionTranslation(bookNumber, collection.id, collection.sort_order),
    enabled: contentLanguage === "bn",
  });
  const bn = contentLanguage === "bn" ? bengali.data : null;
  return (
    <li className="border-l border-border pl-2">
      <Toggle open={open} onClick={() => setOpen((v) => !v)}>
        <Title ar={collection.title_ar} en={bn?.title_bn ?? collection.title_en} />
      </Toggle>
      {open ? (
        <>
          <IntroText
            intro={collection}
            bengaliIntro={bn}
            className="mx-2 my-2"
            label={t.collectionIntroduction}
          />
          <ul className="space-y-0.5 pl-4">
            {chapters.length ? (
              chapters.map((chapter) => (
                <ChapterNode key={chapter.id} chapter={chapter} bookNumber={bookNumber} />
              ))
            ) : (
              <li className="px-2 py-1 text-xs text-muted-foreground">{t.noChaptersYet}</li>
            )}
          </ul>
        </>
      ) : null}
    </li>
  );
}

export function LibraryTree({
  selectedBookId,
  onSelectBook,
}: {
  selectedBookId: string | null;
  onSelectBook: (book: BookRow | null) => void;
}) {
  const t = useInterfaceText();
  const { data, isLoading, error } = useQuery({ queryKey: ["books"], queryFn: fetchBooks });
  const latest = useReadingHistory()[0];
  const practice = usePractice();
  const currentBook = labelNumber(latest?.bookTitle);

  if (isLoading) return <p className="px-2 py-3 text-sm text-muted-foreground">{t.loadingBooks}</p>;
  if (error) return <p className="px-2 py-3 text-sm text-destructive">{t.libraryLoadFailed}</p>;
  if (!data?.length)
    return (
      <p className="px-2 py-3 text-sm text-muted-foreground">
        No documents have been imported yet. Books, collections, chapters and hadiths appear here as
        each source document is imported.
      </p>
    );

  return (
    <ol className="border-t border-rule">
      {data.map((book) => (
        <BookNode
          key={book.id}
          book={book}
          open={book.id === selectedBookId}
          onToggle={() => onSelectBook(book.id === selectedBookId ? null : book)}
          reading={book.book_number === currentBook ? (latest?.number ?? null) : null}
          practice={practice}
        />
      ))}
    </ol>
  );
}
