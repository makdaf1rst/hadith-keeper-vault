import { createIsomorphicFn } from "@tanstack/react-start";

import { isNative } from "@/lib/native";
import {
  containsArabic,
  containsBengali,
  normalizeArabic,
  normalizeBangla,
  normalizeEnglish,
} from "@/lib/normalize";
import { getBengaliBookIntro } from "@/lib/bengali-book-intros";

export type Intro = {
  intro_ar_source: string | null;
  intro_ar_display: string | null;
  intro_en_source: string | null;
  intro_en_display: string | null;
};

export type Book = Intro & {
  id: string;
  book_number: number;
  title_ar: string | null;
  title_en: string | null;
  sort_order: number;
};

export type Collection = Intro & {
  id: string;
  book_id: string;
  title_ar: string | null;
  title_en: string | null;
  sort_order: number;
};

export type Chapter = Intro & {
  id: string;
  book_id: string;
  collection_id: string | null;
  chapter_number: number | null;
  title_ar: string | null;
  title_en: string | null;
  sort_order: number;
};

export type HadithStub = {
  id: string;
  hadith_number: number;
  chapter_id: string | null;
};

export type HadithFull = {
  id: string;
  hadith_number: number;
  book_id: string | null;
  collection_id: string | null;
  chapter_id: string | null;
  arabic_source: string | null;
  arabic_display: string | null;
  english_source: string | null;
  english_display: string | null;
  full_source_content: string | null;
  full_display_content: string | null;
  sort_order: number;
  source_document_id: string | null;
};

type BookChaptersFile = {
  collections: Collection[];
  chapters: Chapter[];
};

type HadithIndexEntry = { n: number; b: number };

type StatsFile = {
  books: number;
  hadiths: number;
  chapters: number;
  collections: number;
  documents: number;
};

type AssetsBinding = {
  fetch(input: Request): Promise<Response>;
};

function getWorkerAssetsBinding(): AssetsBinding | null {
  const workerGlobal = globalThis as typeof globalThis & {
    __env__?: { ASSETS?: AssetsBinding };
  };
  return workerGlobal.__env__?.ASSETS ?? null;
}

/**
 * Static content loading.
 *
 * In the browser, files under public/content/ are fetched as `/content/...`.
 * During Cloudflare SSR, Nitro exposes the Worker environment on __env__, so
 * content goes straight through the ASSETS binding instead of fetching the
 * site's custom-domain origin. Vite dev and node builds retain the origin and
 * filesystem fallbacks. createIsomorphicFn keeps server-only imports out of
 * the client bundle.
 */
const fetchContent = createIsomorphicFn()
  .client(async (path: string): Promise<unknown> => {
    if (isNative()) {
      const { readContentOverlay } = await import("@/lib/content-refresh");
      const overlay = await readContentOverlay(path);
      if (overlay !== undefined) return overlay;
    }
    // A unique request URL prevents iOS WKWebView/CDN caches from serving an
    // outdated hadith chunk after a content correction. The service worker still
    // saves the same pathname for offline reading; audio caches are unaffected.
    const url = path.startsWith("hadith-chunks/")
      ? `/content/${path}?sync=${Date.now()}`
      : `/content/${path}`;
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) throw new Error(`Failed to load /content/${path}: ${response.status}`);
    return response.json();
  })
  .server(async (path: string): Promise<unknown> => {
    const assets = getWorkerAssetsBinding();
    if (assets) {
      const request = new Request(new URL(`/content/${path}`, "https://assets.local"));
      const response = await assets.fetch(request);
      if (!response.ok) {
        throw new Error(`Failed to load /content/${path} from ASSETS: ${response.status}`);
      }
      return response.json();
    }

    try {
      const { getRequestUrl } = await import("@tanstack/react-start/server");
      const url = new URL(`/content/${path}`, getRequestUrl().origin);
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) throw new Error(`Failed to load ${url}: ${response.status}`);
      return response.json();
    } catch {
      const { readFile } = await import("node:fs/promises");
      const { join } = await import("node:path");
      const text = await readFile(join(process.cwd(), "public", "content", path), "utf8");
      return JSON.parse(text);
    }
  });

const booksCache = { current: null as Promise<Book[]> | null };
const statsCache = { current: null as Promise<StatsFile> | null };
const hadithIndexCache = { current: null as Promise<HadithIndexEntry[]> | null };
const bookChaptersCache = new Map<number, Promise<BookChaptersFile>>();
const browserBookHadithsCache = {
  current: null as { bookNumber: number; promise: Promise<HadithFull[]> } | null,
};

const canFallbackToWholeBook = createIsomorphicFn()
  .client(() => true)
  .server(() => getWorkerAssetsBinding() === null);

function loadBooks(): Promise<Book[]> {
  booksCache.current ??= fetchContent("books.json") as Promise<Book[]>;
  return booksCache.current;
}

function loadStats(): Promise<StatsFile> {
  statsCache.current ??= fetchContent("stats.json") as Promise<StatsFile>;
  return statsCache.current;
}

function loadHadithIndex(): Promise<HadithIndexEntry[]> {
  hadithIndexCache.current ??= fetchContent("hadith-index.json") as Promise<HadithIndexEntry[]>;
  return hadithIndexCache.current;
}

function loadBookChapters(bookNumber: number): Promise<BookChaptersFile> {
  let cached = bookChaptersCache.get(bookNumber);
  if (!cached) {
    cached = fetchContent(`book-${bookNumber}/chapters.json`) as Promise<BookChaptersFile>;
    bookChaptersCache.set(bookNumber, cached);
  }
  return cached;
}

// Preserve every character of the original Hadith 6379 commentary; append only a separate explanation.
function appendHadith6379Clarification(hadith: HadithFull): HadithFull {
  if (hadith.hadith_number !== 6379) return hadith;
  const clarificationAr =
    "(توضيح: هذا التقسيم متعلق بأحكام الرق في الفقه القديم. والضرر المذكور في الحالة الأولى هو ما كان يلحق المالك من فقدان حق بيع أم الولد عند جمهور الفقهاء، وليس أن صيرورة المرأة أم ولد ضرر عليها. وفي الحالة الثانية المقصود ما يلحق الزوج من أن ولده من أمة مملوكة لغيره يتبع أمه في الرق وفق الأحكام المذكورة آنذاك. وأما العزل عن الزوجة الحرة دون إذنها ففيه خلاف بين الفقهاء؛ فقد ذكر النووي في المذهب الشافعي وجهين، وأصحهما عنده أنه لا يحرم وإن كان مكروهًا، بينما اشترط آخرون إذنها مراعاةً لحقها. المرجع: النووي، المنهاج شرح صحيح مسلم، كتاب النكاح، باب حكم العزل (10/10–12).)";
  const clarificationEn =
    "(Clarification: These three cases concern the historical laws of slavery. In the first case, the disadvantage refers to the owner's loss of the right to sell a woman who became an umm walad, according to the majority of jurists; it does not mean that becoming an umm walad harmed the woman. In the second, the disadvantage concerns the husband because a child born to his enslaved wife, owned by someone else, would ordinarily inherit her enslaved status under the rules then discussed. In the third case, scholars disagreed about withdrawal without a free wife's permission. Al-Nawawi recorded two Shafiʿi opinions, identifying the stronger one as non-prohibition, though he considered withdrawal disliked; other jurists required her permission in recognition of her rights. Reference: Al-Nawawi, Al-Minhaj Sharh Sahih Muslim, Book of Marriage, Chapter on Withdrawal (10/10–12).)";
  const originalAr = hadith.arabic_display ?? hadith.arabic_source;
  const originalEn = hadith.english_display ?? hadith.english_source;
  const newAr =
    originalAr && !originalAr.includes(clarificationAr)
      ? `${originalAr}\n${clarificationAr}`
      : originalAr;
  const newEn =
    originalEn && !originalEn.includes(clarificationEn)
      ? `${originalEn}\n${clarificationEn}`
      : originalEn;
  let fullDisplay = hadith.full_display_content;
  if (fullDisplay && originalAr && originalEn && newAr && newEn) {
    fullDisplay = fullDisplay.replace(originalAr, newAr).replace(originalEn, newEn);
  }
  return {
    ...hadith,
    arabic_display: newAr,
    english_display: newEn,
    full_display_content: fullDisplay,
  };
}

// Approved display-only explanation for Hadith 6380; archival source fields remain untouched.
function appendHadith6380Clarification(hadith: HadithFull): HadithFull {
  if (hadith.hadith_number !== 6380) return hadith;
  const clarificationAr =
    "(توضيح: لا تعارض بين هذا الحديث وحديث أبي سعيد الخدري رقم (6372)، الذي قال فيه النبي ﷺ: «كَذَبَتْ يَهُودُ». والفرق بينهما يتضح من اختلاف التعبيرين: سمّت اليهود العزل «الْمَوْءُودَةَ الصُّغْرَى»، والمَوْءُودَة هي الطفلة التي دُفنت حيّة، فكأنهم جعلوا العزل نوعًا من قتل الولد حقيقةً، وإن كان أصغر من الوأد المعروف. أما النبي ﷺ فسمّاه «الْوَأْدَ الْخَفِيَّ»، أي شبّهه بالوأد من جهة قصد منع حصول الولد، لا من جهة قتل طفل موجود بالفعل. وقد بيّن ابن القيم أن النبي ﷺ كذّب اليهود في زعمهم أن العزل يمنع الحمل قطعًا، وأنه بمنزلة قتل الولد؛ لأن الله إذا أراد خلق ولد لم يستطع العزل منع ذلك. فالوأد الحقيقي يجتمع فيه قصد القتل وفعل القتل، أما العزل ففيه قصد منع الحمل دون قتل نفس موجودة. وهذا فرق في المراد من التعبيرين وسياقهما، لا أن لفظ «الوأد» في ذاته يعني النية دون الفعل. فلا يلزم من هذا التشبيه أن يكون العزل محرّمًا كتحريم قتل الأولاد. المرجع: ابن حجر، فتح الباري (9/271)، نقلًا عن ابن القيم؛ ابن القيم، زاد المعاد (5/131–132).)";
  const clarificationEn =
    "(Clarification: There is no contradiction between this hadith and Hadith 6372, in which the Prophet ﷺ said, “The Jews have lied.” The difference lies in the two expressions and their intended meanings. The Jews called withdrawal “al-maw’ūdah al-ṣughrā” (الْمَوْءُودَة الصُّغْرَى), literally “the lesser buried-alive girl.” Maw’ūdah refers to a girl buried alive, so the expression presents withdrawal as a lesser form of actual child-killing. The Prophet ﷺ, however, called it “al-wa’d al-khafī” (الْوَأْد الْخَفِي), “hidden infanticide,” as a figurative comparison: the person intends to avoid pregnancy, but does not kill an existing child. Ibn al-Qayyim explained that the Prophet ﷺ rejected the claim that withdrawal necessarily prevents the creation of a child or is equivalent to killing one, for no one can prevent a child whom Allah has decreed to create. Actual infanticide involves killing an existing child, whereas withdrawal is an attempt to avoid conception. This distinction comes from the context and the complete Arabic expressions; it does not mean that the word wa’d by itself means only intention. Thus the comparison alone does not make withdrawal equivalent in ruling to killing children. References: Ibn Ḥajar, Fatḥ al-Bārī (9/271), citing Ibn al-Qayyim; Ibn al-Qayyim, Zād al-Maʿād (5/131–132).)";
  const baseAr = hadith.arabic_display ?? hadith.arabic_source;
  const baseEn = hadith.english_display ?? hadith.english_source;
  const displayAr =
    baseAr && !baseAr.includes(clarificationAr) ? `${baseAr}\n${clarificationAr}` : baseAr;
  const displayEn =
    baseEn && !baseEn.includes(clarificationEn) ? `${baseEn}\n${clarificationEn}` : baseEn;
  let fullDisplay = hadith.full_display_content;
  if (fullDisplay && baseAr && displayAr && baseEn && displayEn) {
    fullDisplay = fullDisplay.replace(baseAr, displayAr).replace(baseEn, displayEn);
  }
  return {
    ...hadith,
    arabic_display: displayAr,
    english_display: displayEn,
    full_display_content: fullDisplay,
  };
}

/** Every hadith of one book, from its static per-book file.
 *
 * Optional small qc-overrides.json files are merged at read time so reviewed
 * corrections can ship without rewriting the multi-megabyte base hadith files.
 */
function loadBookHadiths(bookNumber: number): Promise<HadithFull[]> {
  const load = () =>
    (async () => {
      const hadiths = (await fetchContent(`book-${bookNumber}/hadiths.json`)) as HadithFull[];

      try {
        const overrides = (await fetchContent(`book-${bookNumber}/qc-overrides.json`)) as Record<
          string,
          Partial<HadithFull> & { hadith_number: number }
        >;

        return hadiths.map((hadith) => {
          const override = overrides[String(hadith.hadith_number)];
          return appendHadith6379Clarification(
            appendHadith6380Clarification(override ? { ...hadith, ...override } : hadith),
          );
        });
      } catch {
        return hadiths.map((hadith) =>
          appendHadith6379Clarification(appendHadith6380Clarification(hadith)),
        );
      }
    })();

  // Worker isolates never retain parsed whole-book files. Browser navigation
  // keeps only the most recently used book so neighbour/search interactions
  // stay responsive without an unbounded 99 MB cache.
  if (typeof window === "undefined") return load();

  if (browserBookHadithsCache.current?.bookNumber !== bookNumber) {
    browserBookHadithsCache.current = { bookNumber, promise: load() };
  }
  return browserBookHadithsCache.current.promise;
}

async function bookNumberForId(bookId: string): Promise<number | null> {
  const books = await loadBooks();
  return books.find((b) => b.id === bookId)?.book_number ?? null;
}

/**
 * Finds the book_number whose chapters file contains the given chapter or
 * collection id. Checks already-cached books first, then walks the remaining
 * per-book chapter files (they are small) until the id resolves.
 */
async function bookNumberForHeadingId(id: string): Promise<number | null> {
  const matches = (file: BookChaptersFile) =>
    file.chapters.some((c) => c.id === id) || file.collections.some((c) => c.id === id);

  for (const [bookNumber, cached] of bookChaptersCache) {
    try {
      if (matches(await cached)) return bookNumber;
    } catch {
      // ignore unreadable cached file, keep scanning
    }
  }

  const books = await loadBooks();
  const own = books.find((book) => book.id === id); // a book introduction clip
  if (own) return own.book_number;
  for (const book of books) {
    try {
      // no "already cached" skip: a concurrent caller may have cached this book since the loop above
      if (matches(await loadBookChapters(book.book_number))) return book.book_number;
    } catch {
      // book has no chapters file yet, keep scanning
    }
  }
  return null;
}

export async function fetchBooks(): Promise<Book[]> {
  const books = await loadBooks();
  return [...books].sort((a, b) => a.book_number - b.book_number);
}

export async function fetchBookByNumber(bookNumber: number): Promise<Book | null> {
  const books = await loadBooks();
  return books.find((b) => b.book_number === bookNumber) ?? null;
}

export async function fetchCollections(bookId: string): Promise<Collection[]> {
  const bookNumber = await bookNumberForId(bookId);
  if (bookNumber === null) return [];
  const file = await loadBookChapters(bookNumber);
  return file.collections;
}

export async function fetchChapters(bookId: string): Promise<Chapter[]> {
  const bookNumber = await bookNumberForId(bookId);
  if (bookNumber === null) return [];
  const file = await loadBookChapters(bookNumber);
  return file.chapters;
}

export async function fetchChapterHadiths(chapterId: string): Promise<HadithStub[]> {
  const bookNumber = await bookNumberForHeadingId(chapterId);
  if (bookNumber === null) return [];
  const hadiths = await loadBookHadiths(bookNumber);
  return hadiths
    .filter((h) => h.chapter_id === chapterId)
    .map((h) => ({ id: h.id, hadith_number: h.hadith_number, chapter_id: h.chapter_id }))
    .sort((a, b) => a.hadith_number - b.hadith_number);
}

export async function fetchBookHadiths(bookId: string): Promise<HadithFull[]> {
  const bookNumber = await bookNumberForId(bookId);
  if (bookNumber === null) return [];
  return loadBookHadiths(bookNumber);
}

export async function fetchHadithByNumber(hadithNumber: number): Promise<HadithFull | null> {
  const index = await loadHadithIndex();
  const entry = index.find((e) => e.n === hadithNumber);
  if (!entry) return null;

  const chunkNumber = Math.floor((hadithNumber - 1) / 50);
  try {
    const chunk = (await fetchContent(`hadith-chunks/${chunkNumber}.json`)) as HadithFull[];
    const found = chunk.find((h) => h.hadith_number === hadithNumber) ?? null;
    return found ? appendHadith6379Clarification(appendHadith6380Clarification(found)) : null;
  } catch (error) {
    // Generated chunks exist in deployed assets, but not in public/content.
    // Only vite dev/node/browser may fall back to a full source book; a Worker
    // must fail closed rather than parse a 14 MB file inside a 128 MB isolate.
    if (!canFallbackToWholeBook()) throw error;
  }

  const hadiths = await loadBookHadiths(entry.b);
  return hadiths.find((h) => h.hadith_number === hadithNumber) ?? null;
}

export async function fetchHadithContext(hadith: HadithFull) {
  const books = await loadBooks();
  const book = hadith.book_id ? (books.find((b) => b.id === hadith.book_id) ?? null) : null;

  let collection: Collection | null = null;
  let chapter: Chapter | null = null;
  if (book && (hadith.collection_id || hadith.chapter_id)) {
    const file = await loadBookChapters(book.book_number);
    collection = hadith.collection_id
      ? (file.collections.find((c) => c.id === hadith.collection_id) ?? null)
      : null;
    chapter = hadith.chapter_id
      ? (file.chapters.find((c) => c.id === hadith.chapter_id) ?? null)
      : null;
  }
  return { book, collection, chapter };
}

export type ReadingTarget =
  | { kind: "hadith"; number: number }
  | {
      kind: "chapter";
      id: string;
      chapterNumber: number | null;
      isIntroduction: boolean;
      /** Set on book/collection introductions, which only the audio sequence includes. */
      bookNumber?: number;
    };

type AudioNeighbourTrack = { n: number; c?: string; b?: number };
type AudioNeighbourFile = Record<string, { p?: AudioNeighbourTrack; n?: AudioNeighbourTrack }>;
const audioNeighbourCache = new Map<number, Promise<AudioNeighbourFile>>();

/**
 * Finds an audio step from a compact build-time reading-order shard. A shard
 * holds 50 hadith anchors, so playback never needs a complete book file.
 */
export async function fetchAudioNeighbour(
  track: { n: number; chapter?: string; book?: number },
  direction: 1 | -1,
): Promise<{ n: number; chapter?: string; book?: number } | null> {
  const chunkNumber = Math.floor((track.n - 1) / 50);
  let shard = audioNeighbourCache.get(chunkNumber);
  if (!shard) {
    shard = fetchContent(`audio-neighbours/${chunkNumber}.json`) as Promise<AudioNeighbourFile>;
    audioNeighbourCache.set(chunkNumber, shard);
  }
  const key = track.book
    ? `b:${track.chapter}`
    : track.chapter
      ? `c:${track.chapter}`
      : `h:${track.n}`;
  const neighbour = (await shard)[key]?.[direction === 1 ? "n" : "p"];
  if (!neighbour) return null;
  return {
    n: neighbour.n,
    ...(neighbour.c ? { chapter: neighbour.c } : {}),
    ...(neighbour.b ? { book: neighbour.b } : {}),
  };
}

function isIntroductionChapter(chapter: Chapter, collections: Collection[]): boolean {
  if (chapter.chapter_number != null) return false;
  if (!/^chapter$/i.test((chapter.title_en ?? "").trim())) return false;
  const collection = collections.find((item) => item.id === chapter.collection_id);
  return /introduction/i.test(collection?.title_en ?? "");
}

async function readingSequenceForBook(
  bookNumber: number,
  withIntros = false,
): Promise<ReadingTarget[]> {
  const [file, hadiths] = await Promise.all([
    loadBookChapters(bookNumber),
    loadBookHadiths(bookNumber),
  ]);

  const sortedHadiths = [...hadiths].sort((a, b) => a.hadith_number - b.hadith_number);
  const hadithsByChapter = new Map<string, HadithFull[]>();

  for (const hadith of sortedHadiths) {
    if (!hadith.chapter_id) continue;
    const list = hadithsByChapter.get(hadith.chapter_id) ?? [];
    list.push(hadith);
    hadithsByChapter.set(hadith.chapter_id, list);
  }

  const collections = [...file.collections].sort((a, b) => a.sort_order - b.sort_order);
  const collectionRank = new Map(collections.map((collection, index) => [collection.id, index]));

  const structuralChapters = [...file.chapters].sort((a, b) => {
    const aCollection = a.collection_id
      ? (collectionRank.get(a.collection_id) ?? Number.MAX_SAFE_INTEGER)
      : -1;
    const bCollection = b.collection_id
      ? (collectionRank.get(b.collection_id) ?? Number.MAX_SAFE_INTEGER)
      : -1;
    if (aCollection !== bCollection) return aCollection - bCollection;
    return a.sort_order - b.sort_order || (a.chapter_number ?? 0) - (b.chapter_number ?? 0);
  });

  const stopsAfter = new Map<number, Chapter[]>();
  const stopsBefore = new Map<number, Chapter[]>();
  const unanchored: Chapter[] = [];

  for (let i = 0; i < structuralChapters.length; i += 1) {
    const chapter = structuralChapters[i];
    if (!chapter) continue;
    if ((hadithsByChapter.get(chapter.id) ?? []).length > 0) continue;

    let previousNumber: number | null = null;
    let nextNumber: number | null = null;

    for (let j = i - 1; j >= 0; j -= 1) {
      const previousChapter = structuralChapters[j];
      if (!previousChapter) continue;
      const previousHadiths = hadithsByChapter.get(previousChapter.id) ?? [];
      if (previousHadiths.length > 0) {
        previousNumber = Math.max(...previousHadiths.map((hadith) => hadith.hadith_number));
        break;
      }
    }

    for (let j = i + 1; j < structuralChapters.length; j += 1) {
      const nextChapter = structuralChapters[j];
      if (!nextChapter) continue;
      const nextHadiths = hadithsByChapter.get(nextChapter.id) ?? [];
      if (nextHadiths.length > 0) {
        nextNumber = Math.min(...nextHadiths.map((hadith) => hadith.hadith_number));
        break;
      }
    }

    // Only insert the chapter when its structural neighbours agree with the
    // numbered hadith reading order. This prevents unrelated collection-only
    // chapters from being dumped at the start of a book (notably Book 48).
    if (previousNumber !== null && nextNumber !== null && previousNumber < nextNumber) {
      const list = stopsAfter.get(previousNumber) ?? [];
      list.push(chapter);
      stopsAfter.set(previousNumber, list);
      continue;
    }

    if (previousNumber !== null && nextNumber === null) {
      const lastHadithNumber = sortedHadiths.at(-1)?.hadith_number ?? null;
      if (lastHadithNumber !== null && previousNumber === lastHadithNumber) {
        const list = stopsAfter.get(previousNumber) ?? [];
        list.push(chapter);
        stopsAfter.set(previousNumber, list);
        continue;
      }
    }

    if (previousNumber === null && nextNumber !== null) {
      const firstHadithNumber = sortedHadiths[0]?.hadith_number ?? null;
      if (firstHadithNumber !== null && nextNumber === firstHadithNumber) {
        const list = stopsBefore.get(nextNumber) ?? [];
        list.push(chapter);
        stopsBefore.set(nextNumber, list);
        continue;
      }
    }

    // Fallback so every chapter stays reachable: attach after the closest
    // structurally preceding hadith, otherwise before the closest following one.
    if (previousNumber !== null) {
      const list = stopsAfter.get(previousNumber) ?? [];
      list.push(chapter);
      stopsAfter.set(previousNumber, list);
    } else if (nextNumber !== null) {
      const list = stopsBefore.get(nextNumber) ?? [];
      list.push(chapter);
      stopsBefore.set(nextNumber, list);
    } else {
      unanchored.push(chapter);
    }
  }

  const sequence: ReadingTarget[] = [];

  const chapterById = new Map(file.chapters.map((chapter) => [chapter.id, chapter]));
  const emitted = new Set<string>();
  const toChapterTarget = (chapter: Chapter): ReadingTarget => ({
    kind: "chapter",
    id: chapter.id,
    chapterNumber: chapter.chapter_number ?? null,
    isIntroduction: isIntroductionChapter(chapter, file.collections),
  });
  const pushChapter = (chapter: Chapter) => {
    if (emitted.has(chapter.id)) return;
    emitted.add(chapter.id);
    sequence.push(toChapterTarget(chapter));
  };
  unanchored.forEach(pushChapter);

  for (const hadith of sortedHadiths) {
    const before = stopsBefore.get(hadith.hadith_number);
    if (before?.length) {
      before
        .sort(
          (a, b) =>
            a.sort_order - b.sort_order || (a.chapter_number ?? 0) - (b.chapter_number ?? 0),
        )
        .forEach(pushChapter);
    }

    // Every chapter is its own reading step, placed before its first hadith.
    const ownChapter = hadith.chapter_id ? chapterById.get(hadith.chapter_id) : undefined;
    if (ownChapter) pushChapter(ownChapter);

    sequence.push({ kind: "hadith", number: hadith.hadith_number });

    const after = stopsAfter.get(hadith.hadith_number);
    if (after?.length) {
      after
        .sort(
          (a, b) =>
            a.sort_order - b.sort_order || (a.chapter_number ?? 0) - (b.chapter_number ?? 0),
        )
        .forEach(pushChapter);
    }
  }

  return withIntros ? withIntroStops(bookNumber, file, sortedHadiths, sequence) : sequence;
}

const hasIntro = (item: Intro | undefined) => !!item?.intro_en_display?.trim();

/** Book and collection introductions, read before the first step that belongs to them. */
async function withIntroStops(
  bookNumber: number,
  file: BookChaptersFile,
  hadiths: HadithFull[],
  sequence: ReadingTarget[],
): Promise<ReadingTarget[]> {
  const book = (await loadBooks()).find((item) => item.book_number === bookNumber);
  const stop = (id: string): ReadingTarget => ({
    kind: "chapter",
    id,
    chapterNumber: null,
    isIntroduction: true,
    bookNumber,
  });
  const chapterCollection = new Map(file.chapters.map((c) => [c.id, c.collection_id]));
  const hadithCollection = new Map(
    hadiths.map((h) => [
      h.hadith_number,
      h.collection_id ?? (h.chapter_id ? chapterCollection.get(h.chapter_id) : null),
    ]),
  );
  const pending = new Set(file.collections.filter(hasIntro).map((c) => c.id));
  // 22 books have a Bangla intro only; the English player skips that missing clip
  const bookIntro = book && (hasIntro(book) || getBengaliBookIntro(bookNumber));
  const out: ReadingTarget[] = bookIntro ? [stop(book.id)] : [];
  for (const item of sequence) {
    const collection =
      item.kind === "hadith" ? hadithCollection.get(item.number) : chapterCollection.get(item.id);
    if (collection && pending.delete(collection)) out.push(stop(collection));
    out.push(item);
  }
  return out;
}

async function readingSequenceForHadith(hadithNumber: number, withIntros = false) {
  const index = await loadHadithIndex();
  const entry = index.find((item) => item.n === hadithNumber);
  if (!entry) return null;

  const sequence = await readingSequenceForBook(entry.b, withIntros);
  const position = sequence.findIndex(
    (item) => item.kind === "hadith" && item.number === hadithNumber,
  );

  return position < 0 ? null : { bookNumber: entry.b, sequence, position };
}

async function adjacentAcrossBooks(
  bookNumber: number,
  sequence: ReadingTarget[],
  position: number,
  withIntros = false,
): Promise<{ previous: ReadingTarget | null; next: ReadingTarget | null }> {
  const books = [...(await loadBooks())].sort((a, b) => a.book_number - b.book_number);
  const bookIndex = books.findIndex((book) => book.book_number === bookNumber);

  let previous: ReadingTarget | null = position > 0 ? (sequence[position - 1] ?? null) : null;
  let next: ReadingTarget | null =
    position < sequence.length - 1 ? (sequence[position + 1] ?? null) : null;

  if (!previous && bookIndex > 0) {
    for (let i = bookIndex - 1; i >= 0; i -= 1) {
      const previousBook = books[i];
      if (!previousBook) continue;
      const previousSequence = await readingSequenceForBook(previousBook.book_number, withIntros);
      if (previousSequence.length > 0) {
        previous = previousSequence[previousSequence.length - 1] ?? null;
        break;
      }
    }
  }

  if (!next && bookIndex >= 0 && bookIndex < books.length - 1) {
    for (let i = bookIndex + 1; i < books.length; i += 1) {
      const nextBook = books[i];
      if (!nextBook) continue;
      const nextSequence = await readingSequenceForBook(nextBook.book_number, withIntros);
      if (nextSequence.length > 0) {
        next = nextSequence[0] ?? null;
        break;
      }
    }
  }

  return { previous, next };
}

/** withIntros: include book/collection introductions (the audio player reads them; page links skip them). */
export async function fetchNeighbours(hadithNumber: number, withIntros = false) {
  const result = await readingSequenceForHadith(hadithNumber, withIntros);
  if (!result) return { previous: null, next: null };

  return adjacentAcrossBooks(result.bookNumber, result.sequence, result.position, withIntros);
}

export async function fetchChapterContext(chapterId: string) {
  const bookNumber = await bookNumberForHeadingId(chapterId);
  if (bookNumber === null) return null;

  const [books, file] = await Promise.all([loadBooks(), loadBookChapters(bookNumber)]);
  const chapter = file.chapters.find((item) => item.id === chapterId) ?? null;
  if (!chapter) return null;

  const book = books.find((item) => item.book_number === bookNumber) ?? null;
  const collection = chapter.collection_id
    ? (file.collections.find((item) => item.id === chapter.collection_id) ?? null)
    : null;

  return { book, collection, chapter };
}

export async function fetchChapterNeighbours(chapterId: string, withIntros = false) {
  const bookNumber = await bookNumberForHeadingId(chapterId);
  if (bookNumber === null) return { previous: null, next: null };

  const sequence = await readingSequenceForBook(bookNumber, withIntros);
  const position = sequence.findIndex((item) => item.kind === "chapter" && item.id === chapterId);
  if (position < 0) return { previous: null, next: null };

  return adjacentAcrossBooks(bookNumber, sequence, position, withIntros);
}

/** The hadith a chapter leads into: its own first, else the next in reading order, across books. */
export async function fetchChapterFirstHadith(
  chapterId: string,
  withIntros = false,
): Promise<number | null> {
  const bookNumber = await bookNumberForHeadingId(chapterId);
  if (bookNumber === null) return null;

  const sequence = await readingSequenceForBook(bookNumber, withIntros);
  const position = sequence.findIndex((item) => item.kind === "chapter" && item.id === chapterId);
  if (position < 0) return null;

  const inBook = sequence.slice(position).find((item) => item.kind === "hadith");
  if (inBook?.kind === "hadith") return inBook.number;

  const books = [...(await loadBooks())].sort((a, b) => a.book_number - b.book_number);
  for (const book of books.filter((item) => item.book_number > bookNumber)) {
    const later = (await readingSequenceForBook(book.book_number)).find(
      (item) => item.kind === "hadith",
    );
    if (later?.kind === "hadith") return later.number;
  }
  return null;
}

export type SearchFilters = {
  query: string;
  bookId?: string | null;
  collectionId?: string | null;
  chapterId?: string | null;
  language?: SearchLanguage;
};

export type SearchLanguage = "all" | "ar" | "en" | "bn";

export type SearchResult = {
  id: string;
  hadith_number: number;
  book_id: string | null;
  collection_id: string | null;
  chapter_id: string | null;
  arabic_display: string | null;
  english_display: string | null;
  /** Bangla excerpt around the match, set only on results from the Bangla index. */
  bengali_text?: string | null;
};

type PagefindResult = {
  data: () => Promise<{ url: string; meta: Record<string, string>; excerpt?: string }>;
};
type PagefindApi = {
  init: () => Promise<void>;
  search: (
    term: string,
    options?: { filters?: Record<string, string[]> },
  ) => Promise<{ results: PagefindResult[] }>;
};

/**
 * Loads the static pagefind index built by scripts/build-search-index.mjs.
 * Browser-only and resolved at runtime (the file is generated post-build, so
 * it must stay out of the Vite bundle). Resolves to null during SSR and in
 * dev, where /pagefind/ does not exist — callers then fall back to the
 * legacy cached-book search below.
 */
function importPagefind(bundlePath: string): Promise<PagefindApi | null> {
  return (async () => {
    if (typeof window === "undefined") return null;
    try {
      const pagefind = (await import(/* @vite-ignore */ bundlePath)) as PagefindApi;
      await pagefind.init();
      return pagefind;
    } catch {
      return null;
    }
  })();
}

const pagefindCache = { current: null as Promise<PagefindApi | null> | null };

function loadPagefind(): Promise<PagefindApi | null> {
  pagefindCache.current ??= importPagefind("/pagefind/pagefind.js");
  return pagefindCache.current;
}

/**
 * The Bangla full-text index is a separate bundle (/pagefind-bn/), imported only
 * on the first Bangla search so English and Arabic readers never download it.
 */
const pagefindBnCache = { current: null as Promise<PagefindApi | null> | null };

function loadPagefindBn(): Promise<PagefindApi | null> {
  pagefindBnCache.current ??= importPagefind("/pagefind-bn/pagefind.js");
  return pagefindBnCache.current;
}

export async function hasBanglaIndex(): Promise<boolean> {
  return (await loadPagefindBn()) !== null;
}

/** True when a search belongs to the Bangla index: Bangla filter, or Bangla script under "all". */
export function isBanglaSearch(query: string, language: SearchLanguage = "all"): boolean {
  return language === "bn" || (language === "all" && containsBengali(query));
}

export async function searchHadiths(filters: SearchFilters): Promise<SearchResult[]> {
  if (!filters.query.trim()) return [];
  if (isBanglaSearch(filters.query, filters.language)) return pagefindSearchBangla(filters);
  return pagefindSearchHadiths(filters);
}

function plainExcerpt(html: string | undefined): string | null {
  if (!html) return null;
  const text = html
    .replace(/<[^>]*>/g, "")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .trim();
  return text || null;
}

/**
 * Bangla full-text search over /pagefind-bn/ (one record per hadith). The match-centred
 * pagefind excerpt is shown; the stored opening excerpt is the fallback. With no Bangla
 * bundle (vite dev) there are no Bangla results.
 */
async function pagefindSearchBangla(filters: SearchFilters): Promise<SearchResult[]> {
  const raw = filters.query.trim();
  const pagefind = await loadPagefindBn();
  if (!pagefind) return [];

  const term = normalizeBangla(raw) || raw;
  const pfFilters: Record<string, string[]> = { kind: ["hadith"] };
  if (filters.bookId) pfFilters["book"] = [filters.bookId];
  if (filters.collectionId) pfFilters["collection"] = [filters.collectionId];
  if (filters.chapterId) pfFilters["chapter"] = [filters.chapterId];

  const { results } = await pagefind.search(term, { filters: pfFilters });
  const records = await Promise.all(results.slice(0, 200).map((result) => result.data()));

  const out = records
    .map(({ meta, excerpt }): SearchResult | null => {
      const hadithNumber = Number(meta["hadith_number"]);
      if (!hadithNumber) return null;
      return {
        id: meta["id"] ?? String(hadithNumber),
        hadith_number: hadithNumber,
        book_id: meta["book_id"] ?? null,
        collection_id: meta["collection_id"] ?? null,
        chapter_id: meta["chapter_id"] ?? null,
        arabic_display: null,
        english_display: null,
        bengali_text: plainExcerpt(excerpt) ?? meta["bn"] ?? null,
      };
    })
    .filter((result): result is SearchResult => result !== null);
  return out.sort((a, b) => a.hadith_number - b.hadith_number);
}

/**
 * Full-text search over the static pagefind index. Each hadith is indexed as
 * two records (lang filter "ar" / "en") holding the display text plus the
 * folded search_*_normalized columns, so the query is run through the same
 * normalization before searching. Arabic and English records for the same
 * hadith share one result here (deduped by hadith_number).
 */
async function pagefindSearchHadiths(filters: SearchFilters): Promise<SearchResult[]> {
  const raw = filters.query.trim();
  const pagefind = await loadPagefind();
  if (!pagefind) return legacySearchHadiths(filters);

  const normalized = containsArabic(raw) ? normalizeArabic(raw) : normalizeEnglish(raw);
  const term = normalized || raw;

  const pfFilters: Record<string, string[]> = { kind: ["hadith"] };
  if (filters.bookId) pfFilters["book"] = [filters.bookId];
  if (filters.collectionId) pfFilters["collection"] = [filters.collectionId];
  if (filters.chapterId) pfFilters["chapter"] = [filters.chapterId];
  const language = filters.language ?? "all";
  if (language !== "all") pfFilters["lang"] = [language];

  const { results } = await pagefind.search(term, { filters: pfFilters });

  // Up to 2 records per hadith (ar + en), so 400 records covers the 200-result cap.
  // Fragments load in parallel and carry the display text: no book-file downloads.
  const records = await Promise.all(results.slice(0, 400).map((result) => result.data()));

  const seen = new Set<number>();
  const out: SearchResult[] = [];
  for (const { meta } of records) {
    const hadithNumber = Number(meta["hadith_number"]);
    if (!hadithNumber || seen.has(hadithNumber)) continue;
    seen.add(hadithNumber);
    out.push({
      id: meta["id"] ?? String(hadithNumber),
      hadith_number: hadithNumber,
      book_id: meta["book_id"] ?? null,
      collection_id: meta["collection_id"] ?? null,
      chapter_id: meta["chapter_id"] ?? null,
      arabic_display: meta["ar"] ?? null,
      english_display: meta["en"] ?? null,
    });
    if (out.length >= 200) break;
  }
  out.sort((a, b) => a.hadith_number - b.hadith_number);
  return out;
}

/**
 * Legacy fallback used when the pagefind index is unavailable (vite dev, SSR).
 * With no book filter, only books whose hadith files are already cached in
 * this session are searched — usually none — so an unfiltered global text
 * search returns no results in dev. Set a book filter to search a whole book.
 */
async function legacySearchHadiths(filters: SearchFilters): Promise<SearchResult[]> {
  const raw = filters.query.trim();
  if (!raw) return [];

  let bookNumbers: number[];
  if (filters.bookId) {
    const bookNumber = await bookNumberForId(filters.bookId);
    bookNumbers = bookNumber === null ? [] : [bookNumber];
  } else if (filters.chapterId || filters.collectionId) {
    const bookNumber = await bookNumberForHeadingId((filters.chapterId ?? filters.collectionId)!);
    bookNumbers = bookNumber === null ? [] : [bookNumber];
  } else {
    bookNumbers = browserBookHadithsCache.current
      ? [browserBookHadithsCache.current.bookNumber]
      : [];
  }

  const language = filters.language ?? "all";
  const arTerm = normalizeArabic(raw);
  const enTerm = normalizeEnglish(raw);

  const searchAr = language !== "en" && (containsArabic(raw) || !enTerm) && !!arTerm;
  const searchEn = language !== "ar" && (!containsArabic(raw) || !arTerm) && !!enTerm;
  if (!searchAr && !searchEn) return [];

  const results: SearchResult[] = [];
  for (const bookNumber of bookNumbers) {
    const hadiths = await loadBookHadiths(bookNumber);
    for (const h of hadiths) {
      if (filters.collectionId && h.collection_id !== filters.collectionId) continue;
      if (filters.chapterId && h.chapter_id !== filters.chapterId) continue;

      let matched = false;
      if (searchAr) {
        const haystack = normalizeArabic(
          `${h.arabic_display ?? ""} ${h.full_source_content ?? ""}`,
        );
        matched = haystack.includes(arTerm);
      }
      if (!matched && searchEn) {
        const haystack = normalizeEnglish(
          `${h.english_display ?? ""} ${h.full_display_content ?? ""}`,
        );
        matched = haystack.includes(enTerm);
      }
      if (!matched) continue;

      results.push({
        id: h.id,
        hadith_number: h.hadith_number,
        book_id: h.book_id,
        collection_id: h.collection_id,
        chapter_id: h.chapter_id,
        arabic_display: h.arabic_display,
        english_display: h.english_display,
      });
      if (results.length >= 200) {
        results.sort((a, b) => a.hadith_number - b.hadith_number);
        return results;
      }
    }
  }
  results.sort((a, b) => a.hadith_number - b.hadith_number);
  return results;
}

export type HeadingHit = {
  kind: "book" | "collection" | "chapter";
  id: string;
  bookNumber?: number;
  chapterNumber?: number | null;
  title_ar: string | null;
  title_en: string | null;
  title_bn?: string | null;
};

function titleMatches(title: string | null, term: string): boolean {
  return title ? title.toLowerCase().includes(term) : false;
}

/**
 * Heading search over the pagefind index. Every book, collection and chapter
 * title (raw + normalized) is indexed with a shared "heading" value on the
 * kind filter (pagefind ANDs multiple query values on one filter, so the
 * shared tag is how all three kinds are covered by a single query), keeping
 * heading hits separate from hadith text hits.
 */
async function pagefindSearchHeadings(
  query: string,
  bookId?: string | null,
): Promise<HeadingHit[]> {
  const raw = query.trim();
  const pagefind = await loadPagefind();
  if (!pagefind) return legacySearchHeadings(query);

  const normalized = containsBengali(raw)
    ? normalizeBangla(raw)
    : containsArabic(raw)
      ? normalizeArabic(raw)
      : normalizeEnglish(raw);
  const term = normalized || raw;

  const { results } = await pagefind.search(term, {
    filters: { kind: ["heading"], ...(bookId ? { book: [bookId] } : {}) },
  });

  const hits: HeadingHit[] = [];
  const counts = { book: 0, collection: 0, chapter: 0 };
  for (const result of results) {
    const { meta } = await result.data();
    const kind = meta["kind"] as HeadingHit["kind"];
    const id = meta["id"];
    if ((kind !== "book" && kind !== "collection" && kind !== "chapter") || !id) continue;
    if (counts[kind] >= 20) continue;
    counts[kind] += 1;
    const bookNumber = meta["book_number"];
    const chapterNumber = meta["chapter_number"];
    hits.push({
      kind,
      id,
      ...(bookNumber ? { bookNumber: Number(bookNumber) } : {}),
      ...(kind === "chapter"
        ? { chapterNumber: chapterNumber != null ? Number(chapterNumber) : null }
        : {}),
      title_ar: meta["title_ar"] ?? null,
      title_en: meta["title_en"] ?? null,
      title_bn: meta["title_bn"] ?? null,
    });
    if (counts.book >= 20 && counts.collection >= 20 && counts.chapter >= 20) break;
  }
  return hits;
}

export async function searchHeadings(query: string, bookId?: string | null): Promise<HeadingHit[]> {
  if (query.trim().length < 2) return [];
  return pagefindSearchHeadings(query, bookId);
}

/**
 * Legacy heading-search fallback for when the pagefind index is unavailable
 * (vite dev, SSR). Book titles always match; collection and chapter titles
 * only match within books whose chapters file is already cached in this
 * session (loading all 66 files per keystroke is too heavy).
 */
async function legacySearchHeadings(query: string): Promise<HeadingHit[]> {
  const raw = query.trim();
  const term = raw.toLowerCase();

  const hits: HeadingHit[] = [];
  const books = await loadBooks();
  for (const b of books) {
    if (titleMatches(b.title_ar, term) || titleMatches(b.title_en, term)) {
      hits.push({
        kind: "book",
        id: b.id,
        bookNumber: b.book_number,
        title_ar: b.title_ar,
        title_en: b.title_en,
      });
      if (hits.filter((h) => h.kind === "book").length >= 20) break;
    }
  }

  let collectionCount = 0;
  let chapterCount = 0;
  for (const cached of bookChaptersCache.values()) {
    if (collectionCount >= 20 && chapterCount >= 20) break;
    let file: BookChaptersFile;
    try {
      file = await cached;
    } catch {
      continue;
    }
    if (collectionCount < 20) {
      for (const c of file.collections) {
        if (titleMatches(c.title_ar, term) || titleMatches(c.title_en, term)) {
          hits.push({ kind: "collection", id: c.id, title_ar: c.title_ar, title_en: c.title_en });
          collectionCount += 1;
          if (collectionCount >= 20) break;
        }
      }
    }
    if (chapterCount < 20) {
      for (const c of file.chapters) {
        if (titleMatches(c.title_ar, term) || titleMatches(c.title_en, term)) {
          hits.push({
            kind: "chapter",
            id: c.id,
            chapterNumber: c.chapter_number,
            title_ar: c.title_ar,
            title_en: c.title_en,
          });
          chapterCount += 1;
          if (chapterCount >= 20) break;
        }
      }
    }
  }
  return hits;
}

/** Hadiths per book and in all, from the index every hadith page already loads. */
export async function fetchHadithCounts(): Promise<{
  perBook: Record<number, number>;
  all: number;
}> {
  const index = await loadHadithIndex();
  const perBook: Record<number, number> = {};
  for (const entry of index) perBook[entry.b] = (perBook[entry.b] ?? 0) + 1;
  return { perBook, all: index.length };
}

export async function fetchLibraryStats() {
  const stats = await loadStats();
  return {
    books: stats.books,
    hadiths: stats.hadiths,
    documents: stats.documents,
  };
}
