import { fetchBengaliBookTranslations } from "@/lib/bengali-translations";
import {
  fetchBookHadiths,
  fetchBooks,
  fetchHadithByNumber,
  hasBanglaIndex,
  isBanglaSearch,
  searchHadiths,
  type HadithFull,
  type SearchLanguage,
  type SearchResult,
} from "@/lib/library-api";
import { containsArabic, normalizeArabic, normalizeEnglish } from "@/lib/normalize";

/**
 * Optional advanced-search refinements. Everything here only READS existing
 * static content; nothing is written or altered.
 */
export type GradeFilter = "any" | "agreed" | "sahih" | "hasan";
export type AdvancedResult = SearchResult & {
  bengali_text?: string | null;
  match_score?: number;
};

export type AdvancedOptions = {
  from: number | null;
  to: number | null;
  grade: GradeFilter;
  exact: boolean;
  phrase: string;
  language: SearchLanguage;
};

const GRADE_PATTERNS: Record<Exclude<GradeFilter, "any">, RegExp[]> = {
  agreed: [/^\s*agreed upon\b/im, /^\s*متفق عليه/m],
  sahih: [/^\s*sa[hḥ][iī][hḥ]\b/im, /^\s*صحيح/m],
  hasan: [/^\s*[hḥ]asan\b/im, /^\s*حسن/m],
};

/** Grade as already written on its own line in the stored text (e.g. "Sahih: Narrated by…"). */
export function hasGrade(hadith: HadithFull, grade: GradeFilter) {
  if (grade === "any") return true;
  const haystack = [
    hadith.full_display_content ?? hadith.full_source_content,
    hadith.english_display ?? hadith.english_source,
    hadith.arabic_display ?? hadith.arabic_source,
  ]
    .filter(Boolean)
    .join("\n");
  return GRADE_PATTERNS[grade].some((pattern) => pattern.test(haystack));
}

export function containsExactPhrase(hadith: HadithFull, phrase: string, language: SearchLanguage) {
  const raw = phrase.trim();
  if (!raw) return true;
  if (containsArabic(raw)) {
    if (language === "en") return false;
    const needle = normalizeArabic(raw);
    const hay = normalizeArabic(
      `${hadith.arabic_display ?? ""} ${hadith.full_display_content ?? ""} ${hadith.full_source_content ?? ""}`,
    );
    return !!needle && hay.includes(needle);
  }
  if (language === "ar") return false;
  const needle = normalizeEnglish(raw);
  const hay = normalizeEnglish(
    `${hadith.english_display ?? ""} ${hadith.full_display_content ?? ""}`,
  );
  return !!needle && ` ${hay} `.includes(` ${needle} `);
}

function inRange(n: number, from: number | null, to: number | null) {
  return (from == null || n >= from) && (to == null || n <= to);
}

export async function refineResults(
  results: AdvancedResult[],
  options: AdvancedOptions,
): Promise<AdvancedResult[]> {
  const needsText = options.grade !== "any" || (options.exact && options.phrase.trim());
  const out: AdvancedResult[] = [];
  for (const result of results) {
    if (!inRange(result.hadith_number, options.from, options.to)) continue;
    if (needsText) {
      const hadith = await fetchHadithByNumber(result.hadith_number);
      if (!hadith) continue;
      if (!hasGrade(hadith, options.grade)) continue;
      if (options.exact && !result.bengali_text) {
        if (!containsExactPhrase(hadith, options.phrase, options.language)) continue;
      }
    }
    out.push(result);
  }
  return out;
}

function toResult(h: HadithFull): AdvancedResult {
  return {
    id: h.id,
    hadith_number: h.hadith_number,
    book_id: h.book_id,
    collection_id: h.collection_id,
    chapter_id: h.chapter_id,
    arabic_display: h.arabic_display,
    english_display: h.english_display,
  };
}

export const RANGE_LIMIT = 200;

/** Lists existing hadiths inside a number range (capped), optionally within a Kitāb/Collection/Bāb. */
export async function hadithsInRange(
  from: number,
  to: number,
  scope: { bookId: string | null; collectionId: string | null; chapterId: string | null },
): Promise<AdvancedResult[]> {
  const out: AdvancedResult[] = [];
  const end = Math.min(to, from + RANGE_LIMIT - 1);
  for (let n = from; n <= end; n += 1) {
    const h = await fetchHadithByNumber(n);
    if (!h) continue;
    if (scope.bookId && h.book_id !== scope.bookId) continue;
    if (scope.collectionId && h.collection_id !== scope.collectionId) continue;
    if (scope.chapterId && h.chapter_id !== scope.chapterId) continue;
    out.push(toResult(h));
  }
  return out;
}

function normalizeBengali(value: string) {
  return value
    .normalize("NFC")
    .toLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Searches the existing Bengali translation file of one Kitāb. */
export async function searchBengaliInBook(
  bookId: string,
  query: string,
  exact: boolean,
  scope: { collectionId: string | null; chapterId: string | null },
): Promise<AdvancedResult[]> {
  const books = await fetchBooks();
  const book = books.find((b) => b.id === bookId);
  if (!book) return [];
  const needle = normalizeBengali(query);
  if (!needle) return [];
  const words = needle.split(" ");
  const [translations, hadiths] = await Promise.all([
    fetchBengaliBookTranslations(book.book_number),
    fetchBookHadiths(bookId),
  ]);
  const out: AdvancedResult[] = [];
  for (const h of hadiths) {
    if (scope.collectionId && h.collection_id !== scope.collectionId) continue;
    if (scope.chapterId && h.chapter_id !== scope.chapterId) continue;
    const text = translations[String(h.hadith_number)]?.text;
    if (!text) continue;
    const hay = normalizeBengali(text);
    const matched = exact ? hay.includes(needle) : words.every((w) => hay.includes(w));
    if (!matched) continue;
    out.push({ ...toResult(h), bengali_text: text });
    if (out.length >= 200) break;
  }
  return out.sort((a, b) => a.hadith_number - b.hadith_number);
}

function meaningfulWords(value: string, language: "ar" | "en" | "bn") {
  const normalized =
    language === "ar"
      ? normalizeArabic(value)
      : language === "bn"
        ? normalizeBengali(value)
        : normalizeEnglish(value);

  return Array.from(
    new Set(
      normalized
        .split(" ")
        .map((word) => word.trim())
        .filter((word) => word.length >= (language === "en" ? 2 : 1)),
    ),
  ).slice(0, 12);
}

function minimumRememberedWordMatches(wordCount: number) {
  if (wordCount <= 1) return 1;
  if (wordCount <= 3) return 1;
  return Math.max(2, Math.ceil(wordCount * 0.4));
}

/**
 * "I remember some words" search used by Advanced Search.
 *
 * Unlike an exact phrase search, words may appear in any order. Results are
 * ranked by how many remembered words occur in the same hadith. Only hadith
 * records are returned; headings are never part of this result set.
 */
export async function searchRememberedWords(
  query: string,
  scope: { bookId: string | null; collectionId: string | null; chapterId: string | null },
  language: SearchLanguage,
  exact: boolean,
): Promise<AdvancedResult[]> {
  const raw = query.trim();
  if (!raw) return [];

  if (isBanglaSearch(raw, language)) {
    const indexed = await searchBengaliIndexWords(raw, exact, scope);
    return indexed ?? searchBengaliRememberedWords(raw, exact, scope);
  }

  const detected: "ar" | "en" = containsArabic(raw) ? "ar" : "en";
  if ((language === "ar" && detected !== "ar") || (language === "en" && detected !== "en")) {
    return [];
  }

  if (exact) {
    return searchHadiths({
      query: raw,
      ...scope,
      language: detected,
    });
  }

  const words = meaningfulWords(raw, detected);
  if (!words.length) return [];

  const searches = await Promise.all(
    words.map((word) =>
      searchHadiths({
        query: word,
        ...scope,
        language: detected,
      }),
    ),
  );

  const byId = new Map<string, AdvancedResult & { match_score: number }>();
  for (const hits of searches) {
    for (const hit of hits) {
      const existing = byId.get(hit.id);
      if (existing) {
        existing.match_score += 1;
      } else {
        byId.set(hit.id, { ...hit, match_score: 1 });
      }
    }
  }

  const minimum = minimumRememberedWordMatches(words.length);
  return [...byId.values()]
    .filter((result) => result.match_score >= minimum)
    .sort((a, b) => b.match_score - a.match_score || a.hadith_number - b.hadith_number)
    .slice(0, 200);
}

/**
 * Remembered-words search over the Bangla index: one index query per word, ranked by how
 * many words a hadith matches. Exact mode verifies the phrase against the full text of only
 * the candidate books. Returns null when the Bangla index is unavailable (vite dev), so the
 * caller falls back to scanning the translation files.
 */
async function searchBengaliIndexWords(
  query: string,
  exact: boolean,
  scope: { bookId: string | null; collectionId: string | null; chapterId: string | null },
): Promise<AdvancedResult[] | null> {
  if (!(await hasBanglaIndex())) return null;
  const words = meaningfulWords(query, "bn");
  if (!words.length) return [];
  const terms = exact ? [words.join(" ")] : words;
  const searches = await Promise.all(
    terms.map((word) => searchHadiths({ query: word, ...scope, language: "bn" })),
  );

  const byId = new Map<string, AdvancedResult & { match_score: number }>();
  for (const hits of searches) {
    for (const hit of hits) {
      const existing = byId.get(hit.id);
      if (existing) existing.match_score += 1;
      else byId.set(hit.id, { ...hit, match_score: 1 });
    }
  }
  let results = [...byId.values()];

  if (exact) {
    const needle = normalizeBengali(query);
    const books = await fetchBooks();
    const bookNumberById = new Map(books.map((book) => [book.id, book.book_number]));
    const neededBooks = [...new Set(results.map((r) => r.book_id).filter(Boolean))] as string[];
    const texts = new Map<number, string>();
    await Promise.all(
      neededBooks.map(async (bookId) => {
        const bookNumber = bookNumberById.get(bookId);
        if (bookNumber == null) return;
        const translations = await fetchBengaliBookTranslations(bookNumber);
        for (const r of results.filter((x) => x.book_id === bookId)) {
          const text = translations[String(r.hadith_number)]?.text;
          if (text) texts.set(r.hadith_number, text);
        }
      }),
    );
    results = results.filter((r) =>
      normalizeBengali(texts.get(r.hadith_number) ?? "").includes(needle),
    );
  }

  const minimum = exact ? 1 : minimumRememberedWordMatches(words.length);
  return results
    .filter((result) => result.match_score >= minimum)
    .sort((a, b) => b.match_score - a.match_score || a.hadith_number - b.hadith_number)
    .slice(0, 200);
}

async function searchBengaliRememberedWords(
  query: string,
  exact: boolean,
  scope: { bookId: string | null; collectionId: string | null; chapterId: string | null },
): Promise<AdvancedResult[]> {
  const books = await fetchBooks();
  const selectedBooks = scope.bookId ? books.filter((book) => book.id === scope.bookId) : books;
  const needle = normalizeBengali(query);
  const words = meaningfulWords(query, "bn");
  if (!needle || !words.length) return [];

  const perBook = await Promise.all(
    selectedBooks.map(async (book) => {
      const [translations, hadiths] = await Promise.all([
        fetchBengaliBookTranslations(book.book_number),
        fetchBookHadiths(book.id),
      ]);
      const results: AdvancedResult[] = [];

      for (const hadith of hadiths) {
        if (scope.collectionId && hadith.collection_id !== scope.collectionId) continue;
        if (scope.chapterId && hadith.chapter_id !== scope.chapterId) continue;

        const text = translations[String(hadith.hadith_number)]?.text;
        if (!text) continue;
        const hay = normalizeBengali(text);

        const score = exact
          ? hay.includes(needle)
            ? words.length + 10
            : 0
          : words.reduce((count, word) => count + (hay.includes(word) ? 1 : 0), 0);

        if (!score) continue;
        results.push({ ...toResult(hadith), bengali_text: text, match_score: score });
      }
      return results;
    }),
  );

  const minimum = exact ? 1 : minimumRememberedWordMatches(words.length);
  return perBook
    .flat()
    .filter((result) => (result.match_score ?? 0) >= minimum)
    .sort(
      (a, b) => (b.match_score ?? 0) - (a.match_score ?? 0) || a.hadith_number - b.hadith_number,
    )
    .slice(0, 200);
}
