// Production rebuild marker: author-translator credits
// Production rebuild marker: Library Menu
// Deployment sync marker: home language toggle
// Lovable sync marker: Book 43 QC deployment
// Lovable sync marker: Book 66 QC deployment
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowLeftRight,
  Bookmark as BookmarkIcon,
  Download,
  Languages,
  Menu,
  Search,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";

import {
  AboutSection,
  BookGrid,
  BooksHeading,
  ContinueBlock,
  HomeHero,
} from "@/components/library/HomeDesktop";
import { LibraryTree } from "@/components/library/LibraryTree";
import { BrandMark, DisplayMenu, headerIconBtn } from "@/components/SiteHeader";
import { Button } from "@/components/ui/button";
import type { Book } from "@/lib/library-api";
import { useLanguage } from "@/lib/language";
import { toBengaliDigits } from "@/lib/normalize";

const SITE = "https://jami-al-kamil.com/";

// One source for the visible FAQ and its FAQPage JSON-LD, so the two never drift.
const FAQ: [string, string][] = [
  [
    "Is there an English translation of Al-Jāmiʿ al-Kāmil?",
    "Yes. The complete English translation of all 16,546 hadiths of Al-Jāmiʿ al-Kāmil, translated by Sadman Zarif Talha, is published free at jami-al-kamil.com alongside the full Arabic text, references and grades.",
  ],
  [
    "Who compiled Al-Jāmiʿ al-Kāmil?",
    "Al-Jāmiʿ al-Kāmil fī al-Ḥadīth al-Ṣaḥīḥ al-Shāmil was compiled by Shaykh Ḍiyāʾ al-Raḥmān al-Aʿẓamī, a scholar of Ḥadīth and professor at the Islamic University of Madinah.",
  ],
  [
    "How many hadiths are in Al-Jāmiʿ al-Kāmil?",
    "The collection contains 16,546 numbered narrations in 66 books. Shaykh al-Aʿẓamī drew on more than 200 books of Ḥadīth and surveyed roughly 60,000 distinct hadith texts to compile it.",
  ],
  [
    "How is Al-Jāmiʿ al-Kāmil organized?",
    "It includes only accepted narrations, Ṣaḥīḥ (authentic) and Ḥasan (good), arranged according to the books and chapters of Islamic jurisprudence (fiqh).",
  ],
];

// Same facts in Bengali for the Bengali interface; the JSON-LD stays English since SSR renders English.
const FAQ_BN: [string, string][] = [
  [
    "আল-জামি‘ আল-কামিলের কি ইংরেজি অনুবাদ আছে?",
    "হ্যাঁ। আল-জামি‘ আল-কামিলের ১৬,৫৪৬টি হাদীসের পূর্ণাঙ্গ ইংরেজি অনুবাদ, অনুবাদক সাদমান জারিফ তালহা, jami-al-kamil.com-এ পূর্ণ আরবি পাঠ, সূত্র ও মান-নির্ণয়সহ বিনামূল্যে প্রকাশিত। বাংলা অনুবাদও এখানে পাওয়া যায়।",
  ],
  [
    "আল-জামি‘ আল-কামিল কে সংকলন করেছেন?",
    "আল-জামি‘ আল-কামিল ফি আল-হাদীস আস-সহীহ আশ-শামিল সংকলন করেছেন শাইখ দিয়াউর রহমান আল-আযমী, যিনি হাদীস বিশারদ এবং মদিনা ইসলামী বিশ্ববিদ্যালয়ের অধ্যাপক।",
  ],
  [
    "আল-জামি‘ আল-কামিলে কতটি হাদীস আছে?",
    "এই সংকলনে ৬৬টি কিতাবে ১৬,৫৪৬টি ক্রমিক নম্বরযুক্ত বর্ণনা রয়েছে। শাইখ আল-আযমী ২০০টিরও বেশি হাদীসগ্রন্থ থেকে প্রায় ৬০,০০০ স্বতন্ত্র হাদীস যাচাই করে এটি সংকলন করেছেন।",
  ],
  [
    "আল-জামি‘ আল-কামিল কীভাবে বিন্যস্ত?",
    "এতে কেবল গ্রহণযোগ্য বর্ণনা, সহীহ ও হাসান, অন্তর্ভুক্ত করা হয়েছে এবং ইসলামী ফিকহের কিতাব ও অধ্যায় অনুযায়ী বিন্যস্ত করা হয়েছে।",
  ],
];

const BOOK = {
  "@type": "Book",
  "@id": `${SITE}#book`,
  name: "Al-Jāmiʿ al-Kāmil fī al-Ḥadīth al-Ṣaḥīḥ al-Shāmil",
  alternateName: ["الجامع الكامل في الحديث الصحيح الشامل", "Al-Jami al-Kamil", "Jami al-Kamil"],
  author: { "@type": "Person", name: "Ḍiyāʾ al-Raḥmān al-Aʿẓamī" },
  translator: { "@type": "Person", name: "Sadman Zarif Talha" },
  inLanguage: ["ar", "en", "bn"],
  isAccessibleForFree: true,
  url: SITE,
};

const JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      "@id": `${SITE}#website`,
      name: "Al-Jāmiʿ al-Kāmil",
      url: SITE,
      about: { "@id": `${SITE}#book` },
      potentialAction: {
        "@type": "SearchAction",
        target: `${SITE}search?q={search_term_string}`,
        "query-input": "required name=search_term_string",
      },
    },
    BOOK,
    {
      "@type": "FAQPage",
      mainEntity: FAQ.map(([q, a]) => ({
        "@type": "Question",
        name: q,
        acceptedAnswer: { "@type": "Answer", text: a },
      })),
    },
  ],
};

export const Route = createFileRoute("/")({
  head: () => ({
    scripts: [{ type: "application/ld+json", children: JSON.stringify(JSON_LD) }],
    meta: [
      {
        title: "Al-Jāmiʿ al-Kāmil Hadith — Arabic & English Translation",
      },
      {
        name: "description",
        content:
          "Al-Jāmiʿ al-Kāmil by Ḍiyāʾ al-Raḥmān al-Aʿẓamī: all 16,546 authentic hadiths with Arabic text, full English translation, grades and references.",
      },
      {
        property: "og:title",
        content: "Al-Jāmiʿ al-Kāmil Hadith — Arabic & English Translation",
      },
      {
        property: "og:description",
        content:
          "The Complete Comprehensive Collection of Authentic Hadith, Arranged According to the Chapters of Fiqh — a scholarly bilingual Arabic–English hadith library by Ḍiyāʾ al-Raḥmān al-Aʿẓamī.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [{ rel: "canonical", href: "https://jami-al-kamil.com/" }],
  }),
  component: Index,
});

// Bengali library summary and numerals follow the selected interface language.
function Index() {
  const [selectedBook, setSelectedBook] = useState<Book | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [tourStep, setTourStep] = useState<number | null>(null);
  const { interfaceLanguage } = useLanguage();
  const isBengali = interfaceLanguage === "bn";

  const tourSteps = isBengali
    ? [
        {
          title: "দ্রুত অনুসন্ধান",
          text: "হাদীস নম্বর, ইংরেজি বা বাংলা শব্দ দিয়ে পুরো গ্রন্থাগারে অনুসন্ধান করুন।",
          target: "site-search-guide",
        },
        {
          title: "ভাষা পরিবর্তন",
          text: "এক ট্যাপে ইংরেজি ও বাংলা ইন্টারফেস এবং অনুবাদের মধ্যে পরিবর্তন করুন।",
          target: "language-switch-guide",
        },
        {
          title: "লাইব্রেরি মেনু",
          text: "বুকমার্ক, ডাউনলোড, ব্যবহৃত গ্রন্থ, সাহাবী বর্ণনাকারী, ঘোষণা, অন্যান্য প্রকল্প ও যোগাযোগ এখানে পাবেন।",
          target: "library-menu-guide",
        },
        {
          title: "বুকমার্ক",
          text: "যেকোনো হাদীস ডিভাইসে সংরক্ষণ করুন। My Bookmarks থেকে ব্যাকআপ ফাইল তৈরি করে অন্য ডিভাইসে পুনরুদ্ধার করতে পারবেন।",
          target: null,
        },
        {
          title: "আগের ও পরের হাদীস",
          text: "হাদীস পড়ার সময় Previous ও Next ব্যবহার করে ধারাবাহিকভাবে পুরো সংগ্রহে এগিয়ে যান।",
          target: null,
        },
      ]
    : [
        {
          title: "Search quickly",
          text: "Search the entire library by hadith number or by English or Bangla words.",
          target: "site-search-guide",
        },
        {
          title: "Switch language",
          text: "Change between the English and Bangla interface and translations with one tap.",
          target: "language-switch-guide",
        },
        {
          title: "Library Menu",
          text: "Find bookmarks, downloads, books used, Sahabah narrators, announcements, other projects, and contact here.",
          target: "library-menu-guide",
        },
        {
          title: "Bookmarks",
          text: "Save any hadith on your device. From My Bookmarks you can create a backup file and restore it on another device.",
          target: null,
        },
        {
          title: "Previous and Next",
          text: "While reading a hadith, use Previous and Next to move continuously through the collection.",
          target: null,
        },
      ];

  useEffect(() => {
    if (tourStep === null) return;
    const target = tourSteps[tourStep]?.target;
    if (!target) return;
    const el = document.getElementById(target);
    const ring = ["ring-4", "ring-primary", "ring-offset-4", "ring-offset-background"];
    el?.classList.add(...ring);
    const timer = window.setTimeout(() => {
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 80);
    return () => {
      window.clearTimeout(timer);
      el?.classList.remove(...ring);
    };
  }, [tourStep, isBengali]);

  function markGuideSeen() {
    try {
      window.localStorage.setItem("jami-al-kamil-website-guide-seen-v1", "1");
    } catch {
      // Ignore storage failures.
    }
  }

  function closeGuide() {
    markGuideSeen();
    setGuideOpen(false);
  }

  function startTour() {
    markGuideSeen();
    setGuideOpen(false);
    setTourStep(0);
  }

  return (
    <div className="min-h-screen bg-background">
      {/* app only: the website gets SiteHeader + HomeHero instead */}
      <header className="hidden font-sans [.app_&]:block">
        <div className="flex h-[58px] items-center gap-[11px] pr-2.5 pl-[22px]">
          <BrandMark />
          <h1 className="min-w-0 flex-1 truncate font-serif text-[21px] leading-none font-medium tracking-[-0.005em] text-foreground">
            {isBengali ? "আল-জামি‘ আল-কামিল" : "Al-Jāmiʿ al-Kāmil"}
          </h1>
          <Link
            to="/downloads"
            className={headerIconBtn}
            aria-label={isBengali ? "অফলাইন ডাউনলোড" : "Offline downloads"}
          >
            <Download className="size-[22px]" strokeWidth={1.6} aria-hidden />
          </Link>
          <DisplayMenu bn={isBengali} />
        </div>
        <p className="px-[22px] text-[13px] leading-snug text-muted-foreground">
          {isBengali ? "দিয়াউর রহমান আল-আযমী" : "Ḍiyāʾ al-Raḥmān al-Aʿẓamī"}
          {" · "}
          {isBengali ? "অনুবাদ: সাদমান জারিফ তালহা" : "Translated by Sadman Zarif Talha"}
        </p>
      </header>
      <HomeHero bn={isBengali} onGuide={() => setGuideOpen(true)} />

      <main className="mx-auto max-w-6xl px-4 pt-6 pb-10 sm:px-6 [.app_&]:px-4 [.app_&]:pt-4 [.app_&]:pb-6">
        <div className="web:lg:grid web:lg:grid-cols-[24rem_minmax(0,1fr)] web:lg:items-start web:lg:gap-14">
          <div className="web:lg:sticky web:lg:top-24">
            <ContinueBlock bn={isBengali} />
          </div>
          <div className="mt-8 web:lg:mt-0 [.app_&]:mt-6">
            <div className="[.app_&]:hidden">
              <BookGrid bn={isBengali} />
            </div>
            {/* app only: books expand in place; the website links each book to its page */}
            <section aria-labelledby="app-books-heading" className="hidden [.app_&]:block">
              <div className="px-1.5">
                <BooksHeading bn={isBengali} id="app-books-heading" />
              </div>
              <div className="-mr-4 ml-1.5">
                <LibraryTree
                  selectedBookId={selectedBook?.id ?? null}
                  onSelectBook={setSelectedBook}
                />
              </div>
            </section>
          </div>
        </div>
        <div className="mt-14 space-y-14 [.app_&]:hidden">
          <AboutSection bn={isBengali} />
          <HomeFaq bn={isBengali} />
        </div>
      </main>

      {guideOpen ? (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="website-guide-title"
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-border bg-background p-5 shadow-2xl sm:p-7"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="website-guide-title" className="text-2xl font-semibold text-foreground">
                  {isBengali ? "আল-জামি‘ আল-কামিলে স্বাগতম" : "Welcome to Al-Jāmiʿ al-Kāmil"}
                </h2>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">
                  {isBengali
                    ? "কয়েক সেকেন্ডে গুরুত্বপূর্ণ সুবিধাগুলো জেনে নিন, যাতে এই হাদীস গ্রন্থাগার থেকে সর্বোচ্চ উপকার নিতে পারেন।"
                    : "Learn the most useful features in a few seconds so you can benefit from the hadith library immediately."}
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={closeGuide}
                aria-label="Close guide"
              >
                <X aria-hidden />
              </Button>
            </div>

            <div className="mt-6 grid gap-3 sm:grid-cols-2">
              {[
                [
                  Search,
                  isBengali ? "অনুসন্ধান" : "Search",
                  isBengali
                    ? "নম্বর বা শব্দ দিয়ে হাদীস খুঁজুন।"
                    : "Find hadiths by number or words.",
                ],
                [
                  Languages,
                  isBengali ? "ভাষা" : "Language",
                  isBengali
                    ? "ইংরেজি ও বাংলার মধ্যে পরিবর্তন করুন।"
                    : "Switch between English and Bangla.",
                ],
                [
                  BookmarkIcon,
                  isBengali ? "বুকমার্ক" : "Bookmarks",
                  isBengali
                    ? "ডিভাইসে সংরক্ষণ, ব্যাকআপ ও পুনরুদ্ধার করুন।"
                    : "Save on your device, then backup and restore.",
                ],
                [
                  Download,
                  isBengali ? "ডাউনলোড" : "Downloads",
                  isBengali
                    ? "অফলাইনে পড়ার জন্য উপলভ্য কনটেন্ট নিন।"
                    : "Get available content for offline study.",
                ],
                [
                  Menu,
                  isBengali ? "লাইব্রেরি মেনু" : "Library Menu",
                  isBengali
                    ? "গুরুত্বপূর্ণ সব টুল এক জায়গায়।"
                    : "All important library tools in one place.",
                ],
                [
                  ArrowLeftRight,
                  isBengali ? "আগের / পরের" : "Previous / Next",
                  isBengali
                    ? "হাদীস থেকে হাদীসে ধারাবাহিকভাবে যান।"
                    : "Move continuously from hadith to hadith.",
                ],
              ].map(([Icon, title, text], index) => {
                const FeatureIcon = Icon as typeof Search;
                return (
                  <div
                    key={index}
                    className="flex gap-3 rounded-xl border border-border bg-card p-3"
                  >
                    <FeatureIcon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
                    <div>
                      <p className="font-medium text-foreground">{title as string}</p>
                      <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
                        {text as string}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="outline" onClick={closeGuide}>
                {isBengali ? "পড়া শুরু করুন" : "Start Reading"}
              </Button>
              <Button type="button" onClick={startTour}>
                {isBengali ? "আমাকে দেখিয়ে দিন" : "Show Me Around"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {tourStep !== null ? (
        <div className="pointer-events-none fixed inset-0 z-[90] bg-black/20">
          <div className="pointer-events-auto absolute right-4 bottom-4 left-4 mx-auto max-w-md rounded-2xl border border-border bg-background p-5 shadow-2xl sm:right-6 sm:bottom-6 sm:left-auto">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs font-medium text-muted-foreground">
                {isBengali
                  ? `${toBengaliDigits(tourStep + 1)} / ${toBengaliDigits(tourSteps.length)}`
                  : `${tourStep + 1} / ${tourSteps.length}`}
              </p>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setTourStep(null)}
                aria-label="End tour"
              >
                <X aria-hidden />
              </Button>
            </div>
            <h3 className="mt-1 text-lg font-semibold text-foreground">
              {tourSteps[tourStep]?.title}
            </h3>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              {tourSteps[tourStep]?.text}
            </p>
            <div className="mt-4 flex items-center justify-between gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={tourStep === 0}
                onClick={() => setTourStep((step) => (step === null ? 0 : Math.max(0, step - 1)))}
              >
                {isBengali ? "পেছনে" : "Back"}
              </Button>
              <Button
                type="button"
                onClick={() => {
                  if (tourStep >= tourSteps.length - 1) {
                    setTourStep(null);
                  } else {
                    setTourStep(tourStep + 1);
                  }
                }}
              >
                {tourStep >= tourSteps.length - 1
                  ? isBengali
                    ? "শেষ"
                    : "Finish"
                  : isBengali
                    ? "পরবর্তী"
                    : "Next"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function HomeFaq({ bn }: { bn: boolean }) {
  return (
    <section
      id="faq"
      aria-labelledby="faq-heading"
      className="scroll-mt-20 border-t border-border pt-14 font-sans"
      lang={bn ? "bn" : "en"}
    >
      <h2
        id="faq-heading"
        className="text-xs font-semibold tracking-[0.18em] text-muted-foreground uppercase"
      >
        {bn ? "সচরাচর জিজ্ঞাসা" : "Frequently asked questions"}
      </h2>
      <div className="mt-6 grid max-w-4xl gap-8 md:grid-cols-2">
        {(bn ? FAQ_BN : FAQ).map(([q, a]) => (
          <div key={q}>
            <h3 className="text-base font-semibold text-foreground">{q}</h3>
            <p className="mt-2 text-[15px] leading-7 text-muted-foreground">{a}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
