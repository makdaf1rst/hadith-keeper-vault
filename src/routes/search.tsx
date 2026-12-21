import { createFileRoute } from "@tanstack/react-router";

import { SearchPanel } from "@/components/library/SearchPanel";
import { useInterfaceText } from "@/lib/language";

export const Route = createFileRoute("/search")({
  head: () => ({ meta: [{ title: "Search — Al-Jāmiʿ al-Kāmil" }] }),
  validateSearch: (search: Record<string, unknown>): { q?: string; book?: number } => {
    const q = search["q"];
    const book = search["book"];
    const bookNumber =
      typeof book === "number"
        ? book
        : typeof book === "string" && /^\d+$/.test(book)
          ? Number(book)
          : null;
    return {
      ...(typeof q === "string" && q.trim() ? { q: q.slice(0, 200) } : {}),
      ...(bookNumber != null && Number.isSafeInteger(bookNumber) && bookNumber > 0
        ? { book: bookNumber }
        : {}),
    };
  },
  component: SearchPage,
});

function SearchPage() {
  const t = useInterfaceText();
  const { q, book } = Route.useSearch();
  return (
    <main className="mx-auto max-w-3xl px-4 pt-[calc(1.5rem+env(safe-area-inset-top))] sm:px-6 web:pt-12 sm:web:pt-16">
      <h1 className="mb-4 font-sans text-3xl font-bold text-foreground web:mb-6 web:text-center web:text-4xl web:tracking-tight">
        {t.search}
      </h1>
      <SearchPanel key={`${q ?? ""}-${book ?? "all"}`} initialQuery={q} initialBookNumber={book} />
    </main>
  );
}
