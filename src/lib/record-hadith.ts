import { formatBookTitle, formatChapterTitle } from "@/lib/display-titles";
import { fetchHadithByNumber, fetchHadithContext } from "@/lib/library-api";
import { readHistory, recordHistory } from "@/lib/reading-history";

/** Adds a hadith to "continue reading" with the same labels the hadith page writes. */
export async function recordHadithHistory(number: number) {
  if (readHistory()[0]?.number === number) return;
  const hadith = await fetchHadithByNumber(number);
  if (!hadith) return;
  const context = await fetchHadithContext(hadith);
  recordHistory({
    number: hadith.hadith_number,
    bookTitle: context.book
      ? formatBookTitle(context.book.book_number, context.book.title_en)
      : null,
    collectionTitle: context.collection?.title_en ?? null,
    chapterTitle: context.chapter
      ? formatChapterTitle(context.chapter.chapter_number, context.chapter.title_en)
      : null,
  });
}
