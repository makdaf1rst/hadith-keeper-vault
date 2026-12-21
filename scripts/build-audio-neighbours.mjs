#!/usr/bin/env node
/**
 * Writes compact, 50-hadith audio reading-order lookups. The player needs one
 * of these small files to cross a chapter or introduction, rather than a
 * complete book's hadith file.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const contentDir = path.join(repoRoot, "public", "content");
const defaultOutput = [".output/public", "dist"].find((directory) =>
  existsSync(path.join(repoRoot, directory)),
);
const outputDir = path.resolve(
  process.env.OUTPUT_DIR ?? path.join(repoRoot, defaultOutput ?? ".output/public"),
);
const neighboursDir = path.join(outputDir, "content", "audio-neighbours");
const chunkSize = 50;

const readJson = async (file) => JSON.parse(await readFile(file, "utf8"));
const hasIntro = (item) => !!item?.intro_en_display?.trim();

// Keep aligned with getBengaliBookIntro. We only need its keys while building
// the ordering: the audio clip is shared by the English and Bangla readers.
const introSource = await readFile(
  path.join(repoRoot, "src", "lib", "bengali-book-intros.ts"),
  "utf8",
);
const banglaBookIntros = new Set(
  [...introSource.matchAll(/^\s*(\d+):\s*`/gm)].map((match) => Number(match[1])),
);

function isIntroductionChapter(chapter, collections) {
  if (chapter.chapter_number != null) return false;
  if (!/^chapter$/i.test((chapter.title_en ?? "").trim())) return false;
  const collection = collections.find((item) => item.id === chapter.collection_id);
  return /introduction/i.test(collection?.title_en ?? "");
}

function sequenceForBook(book, file, hadiths) {
  const sortedHadiths = [...hadiths].sort((a, b) => a.hadith_number - b.hadith_number);
  const hadithsByChapter = new Map();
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

  const stopsAfter = new Map();
  const stopsBefore = new Map();
  const unanchored = [];
  const add = (map, number, chapter) => {
    const list = map.get(number) ?? [];
    list.push(chapter);
    map.set(number, list);
  };

  for (let i = 0; i < structuralChapters.length; i += 1) {
    const chapter = structuralChapters[i];
    if ((hadithsByChapter.get(chapter.id) ?? []).length > 0) continue;

    let previousNumber = null;
    let nextNumber = null;
    for (let j = i - 1; j >= 0; j -= 1) {
      const hadithsInChapter = hadithsByChapter.get(structuralChapters[j].id) ?? [];
      if (hadithsInChapter.length) {
        previousNumber = Math.max(...hadithsInChapter.map((hadith) => hadith.hadith_number));
        break;
      }
    }
    for (let j = i + 1; j < structuralChapters.length; j += 1) {
      const hadithsInChapter = hadithsByChapter.get(structuralChapters[j].id) ?? [];
      if (hadithsInChapter.length) {
        nextNumber = Math.min(...hadithsInChapter.map((hadith) => hadith.hadith_number));
        break;
      }
    }

    if (previousNumber !== null && nextNumber !== null && previousNumber < nextNumber) {
      add(stopsAfter, previousNumber, chapter);
    } else if (
      previousNumber !== null &&
      nextNumber === null &&
      previousNumber === sortedHadiths.at(-1)?.hadith_number
    ) {
      add(stopsAfter, previousNumber, chapter);
    } else if (
      previousNumber === null &&
      nextNumber !== null &&
      nextNumber === sortedHadiths[0]?.hadith_number
    ) {
      add(stopsBefore, nextNumber, chapter);
    } else if (previousNumber !== null) {
      add(stopsAfter, previousNumber, chapter);
    } else if (nextNumber !== null) {
      add(stopsBefore, nextNumber, chapter);
    } else {
      unanchored.push(chapter);
    }
  }

  const sequence = [];
  const chapterById = new Map(file.chapters.map((chapter) => [chapter.id, chapter]));
  const emitted = new Set();
  const pushChapter = (chapter) => {
    if (emitted.has(chapter.id)) return;
    emitted.add(chapter.id);
    sequence.push({ kind: "chapter", id: chapter.id });
  };
  const ordered = (chapters) =>
    chapters
      .sort(
        (a, b) => a.sort_order - b.sort_order || (a.chapter_number ?? 0) - (b.chapter_number ?? 0),
      )
      .forEach(pushChapter);

  unanchored.forEach(pushChapter);
  for (const hadith of sortedHadiths) {
    const before = stopsBefore.get(hadith.hadith_number);
    if (before) ordered(before);
    const ownChapter = hadith.chapter_id ? chapterById.get(hadith.chapter_id) : null;
    if (ownChapter) pushChapter(ownChapter);
    sequence.push({ kind: "hadith", number: hadith.hadith_number });
    const after = stopsAfter.get(hadith.hadith_number);
    if (after) ordered(after);
  }

  const chapterCollection = new Map(
    file.chapters.map((chapter) => [chapter.id, chapter.collection_id]),
  );
  const hadithCollection = new Map(
    sortedHadiths.map((hadith) => [
      hadith.hadith_number,
      hadith.collection_id ?? (hadith.chapter_id ? chapterCollection.get(hadith.chapter_id) : null),
    ]),
  );
  const pendingCollections = new Set(
    file.collections.filter(hasIntro).map((collection) => collection.id),
  );
  const withIntros =
    hasIntro(book) || banglaBookIntros.has(book.book_number)
      ? [{ kind: "chapter", id: book.id, book: book.book_number }]
      : [];
  for (const item of sequence) {
    const collection =
      item.kind === "hadith" ? hadithCollection.get(item.number) : chapterCollection.get(item.id);
    if (collection && pendingCollections.delete(collection))
      withIntros.push({ kind: "chapter", id: collection, book: book.book_number });
    withIntros.push(item);
  }
  return withIntros;
}

const books = (await readJson(path.join(contentDir, "books.json"))).sort(
  (a, b) => a.book_number - b.book_number,
);
const all = [];
for (const book of books) {
  const bookDir = path.join(contentDir, `book-${book.book_number}`);
  const hadiths = await readJson(path.join(bookDir, "hadiths.json"));
  let file = { collections: [], chapters: [] };
  try {
    file = await readJson(path.join(bookDir, "chapters.json"));
  } catch {
    // A book without structure still advances through its numbered hadiths.
  }
  all.push(...sequenceForBook(book, file, hadiths));
}

const tracks = Array(all.length).fill(null);
let followingNumber = null;
for (let index = all.length - 1; index >= 0; index -= 1) {
  const item = all[index];
  if (item.kind === "hadith") {
    followingNumber = item.number;
    tracks[index] = { n: item.number };
  } else if (followingNumber !== null) {
    tracks[index] = {
      n: followingNumber,
      c: item.id,
      ...(item.book ? { b: item.book } : {}),
    };
  }
}
const keyFor = (track) => (track.b ? `b:${track.c}` : track.c ? `c:${track.c}` : `h:${track.n}`);
const chunks = new Map();
for (let index = 0; index < tracks.length; index += 1) {
  const track = tracks[index];
  if (!track) continue;
  const chunkNumber = Math.floor((track.n - 1) / chunkSize);
  const chunk = chunks.get(chunkNumber) ?? {};
  const previous = tracks[index - 1];
  const next = tracks[index + 1];
  chunk[keyFor(track)] = { ...(previous ? { p: previous } : {}), ...(next ? { n: next } : {}) };
  chunks.set(chunkNumber, chunk);
}

await rm(neighboursDir, { recursive: true, force: true });
await mkdir(neighboursDir, { recursive: true });
for (const [chunkNumber, chunk] of chunks) {
  await writeFile(path.join(neighboursDir, `${chunkNumber}.json`), JSON.stringify(chunk));
}
console.log(
  `audio neighbours: ${tracks.filter(Boolean).length} reading steps in ${chunks.size} files -> ${neighboursDir}`,
);
