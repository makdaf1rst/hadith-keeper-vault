// Gentle daily reading (owner decision 4): the quiet calendar in the home Continue block, the
// one-time completion note and the per-book progress line. No streak counter, flames or points.
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CalendarDays, Check, X } from "lucide-react";

import { getBengaliBookTitle } from "@/lib/bengali-book-titles";
import { cleanNumberedTitle } from "@/lib/display-titles";
import { fetchBooks } from "@/lib/library-api";
import { toBengaliDigits } from "@/lib/normalize";
import {
  bookProgress,
  dayKey,
  daysInMonth,
  longestRun,
  pendingNote,
  portionLabel,
  portionMet,
  updatePractice,
  usePractice,
  type Practice,
} from "@/lib/practice";

const focusRing = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

const grouped = (n: number, bn: boolean) => {
  const text = n.toLocaleString("en-US");
  return bn ? toBengaliDigits(text) : text;
};

/** The framing line: the two hadiths on small, steady deeds, linked rather than quoted. */
export function PracticeFraming({ bn, className = "" }: { bn: boolean; className?: string }) {
  const link = (n: number) => (
    <Link
      to="/hadith/$number"
      params={{ number: String(n) }}
      className={`rounded-sm text-ink-2 underline decoration-rule-strong underline-offset-[3px] hover:text-primary hover:decoration-primary ${focusRing}`}
    >
      {bn ? `হাদীস ${toBengaliDigits(n)}` : `hadith ${n}`}
    </Link>
  );
  return (
    <p className={`text-[13px] leading-snug text-muted-foreground ${className}`}>
      {bn ? "অল্প হলেও নিয়মিত: দেখুন " : "Small and steady: see "}
      {link(2773)}
      {bn ? " ও " : " and "}
      {link(2776)}
      {bn ? "।" : "."}
    </p>
  );
}

function MonthDots({ practice, bn }: { practice: Practice; bn: boolean }) {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const today = now.getDate();
  const length = new Date(year, month + 1, 0).getDate();
  const offset = new Date(year, month, 1).getDay();
  const met = daysInMonth(practice, year, month);
  const locale = bn ? "bn-BD" : "en-US";
  const monthName = new Intl.DateTimeFormat(locale, { month: "long" }).format(now);
  // 1 January 2023 was a Sunday
  const weekdays = Array.from({ length: 7 }, (_, i) =>
    new Intl.DateTimeFormat(locale, { weekday: "narrow" }).format(new Date(2023, 0, 1 + i)),
  );
  const label = bn
    ? `${monthName}: ${toBengaliDigits(met.size)} দিন পড়া হয়েছে`
    : `${monthName}: read on ${met.size} ${met.size === 1 ? "day" : "days"}`;

  return (
    <figure className="shrink-0">
      <figcaption className="pb-1.5 text-[12.5px] text-ink-3">{monthName}</figcaption>
      <div role="img" aria-label={label} className="grid grid-cols-7 gap-x-[5px] gap-y-[3px]">
        {weekdays.map((day, i) => (
          <span
            key={`w${i}`}
            aria-hidden
            className="w-4 text-center text-[10.5px] leading-4 text-ink-3"
          >
            {day}
          </span>
        ))}
        {Array.from({ length: offset }, (_, i) => (
          <span key={`o${i}`} aria-hidden />
        ))}
        {Array.from({ length }, (_, i) => {
          const day = i + 1;
          const done = met.has(day);
          return (
            <span key={day} aria-hidden className="grid size-4 place-items-center">
              <span
                className={`size-[7px] rounded-full ${
                  done ? "bg-brand" : day === today ? "ring-[1.5px] ring-brand" : "bg-rule-strong"
                }`}
              />
            </span>
          );
        })}
      </div>
    </figure>
  );
}

function CompletionNote({ practice, book, bn }: { practice: Practice; book: number; bn: boolean }) {
  const books = useQuery({ queryKey: ["books"], queryFn: fetchBooks, enabled: book > 0 });
  const row = books.data?.find((item) => item.book_number === book);
  if (book > 0 && !row) return null;
  const total = book > 0 ? (practice.totals[String(book)] ?? 0) : practice.all;
  const title = row
    ? cleanNumberedTitle((bn ? getBengaliBookTitle(row.book_number) : null) ?? row.title_en, "book")
    : null;
  const text =
    book > 0
      ? bn
        ? `আপনি ${title} সম্পূর্ণ করেছেন: ${grouped(total, true)}টি হাদীস`
        : `You've completed ${title}: ${grouped(total, false)} hadiths`
      : bn
        ? `আপনি পুরো আল-জামি‘ আল-কামিল সম্পূর্ণ করেছেন: ${grouped(total, true)}টি হাদীস`
        : `You've completed the whole of al-Jāmiʿ al-Kāmil: ${grouped(total, false)} hadiths`;

  return (
    <div
      role="status"
      className="mt-3.5 flex items-start gap-2 border-l-2 border-primary bg-accent-wash py-1 pl-3"
    >
      <p
        className={`flex-1 py-2 text-[15px] leading-snug text-foreground ${bn ? "" : "font-serif"}`}
      >
        {text}
      </p>
      <button
        type="button"
        aria-label={bn ? "বন্ধ করুন" : "Close"}
        onClick={() =>
          updatePractice((current) => ({ ...current, noted: [...current.noted, book] }))
        }
        className={`grid size-11 shrink-0 place-items-center rounded-md text-ink-3 transition-colors hover:text-foreground ${focusRing}`}
      >
        <X className="size-[18px]" strokeWidth={1.6} aria-hidden />
      </button>
    </div>
  );
}

/** The last row of the home Continue block. Hidden when the reader turns it off in Settings. */
export function PracticeRow({ bn }: { bn: boolean }) {
  const practice = usePractice();
  if (!practice?.on) return null;

  const now = new Date();
  const thisMonth = daysInMonth(practice, now.getFullYear(), now.getMonth()).size;
  const longest = longestRun(practice.days);
  const note = pendingNote(practice);
  const d = (n: number) => (bn ? toBengaliDigits(n) : String(n));
  const met = practice.today.day === dayKey(now) && portionMet(practice);
  const todaySoFar =
    practice.today.day === dayKey(now)
      ? practice.portion === "10m"
        ? Math.floor(practice.today.seconds / 60)
        : practice.today.hadiths.length
      : 0;
  const goal = practice.portion === "10m" ? 10 : Number(practice.portion);
  const today = met ? (
    <span className="inline-flex items-center gap-1 text-primary">
      <Check className="size-4" strokeWidth={2.2} aria-hidden />
      {bn ? "আজ পড়া হয়েছে" : "Done today"}
    </span>
  ) : bn ? (
    `আজ ${d(todaySoFar)}/${d(goal)}${practice.portion === "10m" ? " মিনিট" : ""}`
  ) : (
    `Today ${todaySoFar} of ${goal}${practice.portion === "10m" ? " min" : ""}`
  );

  const stat = (value: number, label: string) => (
    <div className="flex flex-col-reverse">
      <dt className="text-[12.5px] leading-tight text-muted-foreground">{label}</dt>
      <dd className="font-serif text-[28px] leading-none font-light text-foreground tabular-nums">
        {d(value)}
      </dd>
    </div>
  );

  return (
    <section aria-labelledby="practice-heading" className="border-t border-rule pt-3.5 pb-4">
      <div className="flex min-h-6 items-center gap-3">
        <CalendarDays className="size-6 shrink-0 text-ink-2" strokeWidth={1.6} aria-hidden />
        <h3
          id="practice-heading"
          className="min-w-0 flex-1 text-[14.5px] leading-tight font-semibold text-foreground"
        >
          <Link to="/settings" className={`-my-3 inline-block rounded-sm py-3 ${focusRing}`}>
            {bn ? "দৈনিক পাঠ" : "Daily portion"}
            <span className="font-normal text-muted-foreground">
              {" "}
              · {portionLabel(practice.portion, bn)}
            </span>
          </Link>
        </h3>
        <span className="shrink-0 text-[13px] text-muted-foreground">{today}</span>
      </div>
      <div className="mt-3.5 flex items-end gap-6 pl-9">
        <MonthDots practice={practice} bn={bn} />
        <dl className="grid gap-3 pb-0.5">
          {stat(thisMonth, bn ? "এই মাসে দিন" : "days this month")}
          {stat(longest, bn ? "দীর্ঘতম ধারা" : "longest run")}
        </dl>
      </div>
      <PracticeFraming bn={bn} className="mt-3.5 pl-9" />
      {note != null ? <CompletionNote practice={practice} book={note} bn={bn} /> : null}
    </section>
  );
}

/** "312 of 1,081 read" with a hairline track, under a book's title. Only where the total is known. */
export function BookProgressLine({
  practice,
  book,
  bn,
}: {
  practice: Practice | null;
  book: number;
  bn: boolean;
}) {
  const progress = practice?.on ? bookProgress(practice, book) : null;
  if (!progress) return null;
  const pct = Math.min(100, (progress.read / progress.total) * 100);
  return (
    <span className="mt-1.5 flex items-center gap-2 font-sans text-[12.5px] leading-tight text-muted-foreground">
      <span aria-hidden className="relative h-0.5 w-14 shrink-0 rounded-full bg-rule-strong">
        <span
          className="absolute inset-y-0 left-0 rounded-full bg-primary"
          style={{ width: `${pct}%` }}
        />
      </span>
      {bn
        ? `${grouped(progress.total, true)}টির ${grouped(progress.read, true)}টি পড়া হয়েছে`
        : `${grouped(progress.read, false)} of ${grouped(progress.total, false)} read`}
    </span>
  );
}
