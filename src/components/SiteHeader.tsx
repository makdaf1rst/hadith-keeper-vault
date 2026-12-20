import { Link } from "@tanstack/react-router";
import {
  Bookmark,
  Check,
  ChevronRight,
  Download,
  ExternalLink,
  Menu,
  Moon,
  Search,
  Settings,
  Share2,
} from "lucide-react";
import type { ReactNode } from "react";

import { Stepper } from "@/components/library/ReaderControls";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { useInterfaceText, useLanguage } from "@/lib/language";
import { BOOKS_USED_URL, NARRATORS_URL, shareApp } from "@/lib/links";
import { useReaderSettings } from "@/lib/reader-settings";
import { THEMES, useTheme } from "@/lib/theme";

export const headerIconBtn =
  "inline-flex size-11 items-center justify-center rounded-xl text-ink-2 transition-colors hover:bg-accent-wash hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none data-[state=open]:bg-accent-wash data-[state=open]:text-foreground";

const LANGUAGES = [
  ["en", "English"],
  ["bn", "বাংলা"],
] as const;

export function BrandMark({ className = "" }: { className?: string }) {
  return <span aria-hidden className={`brand-mark h-[25px] w-[37px] shrink-0 ${className}`} />;
}

// Website-only top bar: mark + name, then Display and Menu. Everything else lives in the menu.
export function SiteHeader() {
  const { interfaceLanguage } = useLanguage();
  const bn = interfaceLanguage === "bn";

  return (
    <header className="sticky top-0 z-40 border-b border-rule bg-background/90 font-sans backdrop-blur-md supports-[backdrop-filter]:bg-background/75 [.app_&]:hidden">
      <div className="mx-auto flex h-[58px] max-w-6xl items-center gap-2 pr-2.5 pl-5 sm:px-6">
        <Link
          to="/"
          className="flex min-w-0 items-center gap-[11px] rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <BrandMark />
          <span className="truncate font-serif text-[21px] leading-none font-medium tracking-[-0.005em] text-foreground">
            Al-Jāmiʿ al-Kāmil
          </span>
        </Link>

        <nav aria-label={bn ? "সাইট" : "Site"} className="ml-auto flex items-center">
          <DisplayMenu bn={bn} guideId="language-switch-guide" />
          <MenuSheet bn={bn} />
        </nav>
      </div>
    </header>
  );
}

const choiceClass =
  "flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left text-[15px] text-foreground transition-colors hover:bg-accent-wash focus-visible:bg-accent-wash focus-visible:outline-none aria-pressed:font-semibold";

/** Theme + interface language, one tap away on every screen (Sadman's rule). */
export function DisplayMenu({ bn, guideId }: { bn: boolean; guideId?: string }) {
  const { interfaceLanguage, setInterfaceLanguage } = useLanguage();
  const [theme, setTheme] = useTheme();

  return (
    <Popover>
      <PopoverTrigger
        id={guideId}
        className={headerIconBtn}
        aria-label={bn ? "রং ও ভাষা" : "Theme and language"}
      >
        <Moon className="size-[22px]" strokeWidth={1.6} aria-hidden />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-1.5 font-sans">
        <p className="px-3 pt-1.5 pb-1 text-[13px] text-muted-foreground">{bn ? "রং" : "Theme"}</p>
        {THEMES.map((item) => (
          <button
            key={item.value}
            type="button"
            aria-pressed={theme === item.value}
            onClick={() => setTheme(item.value)}
            className={choiceClass}
          >
            <span
              className="size-5 shrink-0 rounded-full border border-rule-strong"
              style={{ background: item.swatch }}
              aria-hidden
            />
            <span className="flex-1">{item.label}</span>
            {theme === item.value ? <Check className="size-4 text-primary" aria-hidden /> : null}
          </button>
        ))}
        <p className="mt-1 border-t border-rule px-3 pt-2.5 pb-1 text-[13px] text-muted-foreground">
          {bn ? "ভাষা" : "Language"}
        </p>
        {LANGUAGES.map(([value, label]) => (
          <button
            key={value}
            type="button"
            lang={value}
            aria-pressed={interfaceLanguage === value}
            onClick={() => setInterfaceLanguage(value)}
            className={choiceClass}
          >
            <span className="flex-1">{label}</span>
            {interfaceLanguage === value ? (
              <Check className="size-4 text-primary" aria-hidden />
            ) : null}
          </button>
        ))}
      </PopoverContent>
    </Popover>
  );
}

const rowClass =
  "flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-[15px] text-foreground transition-colors hover:bg-accent-wash focus-visible:bg-accent-wash focus-visible:outline-none";

function MenuGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="px-3 pb-1 font-sans text-[13px] font-normal text-muted-foreground">{title}</h3>
      <ul>{children}</ul>
    </section>
  );
}

function ReadingSettings({ bn }: { bn: boolean }) {
  const [settings, update] = useReaderSettings();
  return (
    <section className="space-y-4 px-3">
      <h3 className="font-sans text-[13px] font-normal text-muted-foreground">
        {bn ? "পড়ার সেটিংস" : "Reading settings"}
      </h3>
      <Stepper
        label={bn ? "আরবি লেখা" : "Arabic text"}
        value={settings.arabicScale}
        onChange={(arabicScale) => update({ arabicScale })}
      />
      <Stepper
        label={bn ? "অনুবাদ" : "Translation"}
        value={settings.translationScale}
        onChange={(translationScale) => update({ translationScale })}
      />
      <label className="flex min-h-11 items-center justify-between gap-3 text-[15px]">
        {bn ? "রিডার মোড" : "Reader mode"}
        <Switch
          checked={settings.readerMode}
          onCheckedChange={(readerMode) => update({ readerMode })}
        />
      </label>
    </section>
  );
}

function MenuSheet({ bn }: { bn: boolean }) {
  const t = useInterfaceText();
  const { contentLanguage } = useLanguage();
  const docLang = contentLanguage === "bn" ? "bn" : "en";
  const route = (to: string, label: string, icon?: ReactNode) => (
    <li key={to}>
      <Link to={to} className={rowClass}>
        <span className="flex items-center gap-3">
          {icon}
          {label}
        </span>
        <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
      </Link>
    </li>
  );
  const external = (href: string, label: string) => (
    <li key={href}>
      <a href={href} target="_blank" rel="noopener noreferrer" className={rowClass}>
        {label}
        <ExternalLink className="size-4 text-muted-foreground" aria-hidden />
      </a>
    </li>
  );
  const icon = "size-[18px] text-ink-2";

  return (
    <Sheet>
      <SheetTrigger
        id="library-menu-guide"
        className={headerIconBtn}
        aria-label={bn ? "মেনু" : "Menu"}
      >
        <Menu className="size-[22px]" strokeWidth={1.6} aria-hidden />
      </SheetTrigger>
      <SheetContent side="right" className="w-80 overflow-y-auto font-sans">
        <SheetHeader>
          <SheetTitle className="font-serif text-xl font-medium">{t.library}</SheetTitle>
        </SheetHeader>
        <div className="space-y-6 px-1 pb-6">
          <ul>
            {route("/search", bn ? "অনুসন্ধান" : "Search", <Search className={icon} aria-hidden />)}
            {route(
              "/bookmarks",
              bn ? "বুকমার্ক" : "Bookmarks",
              <Bookmark className={icon} aria-hidden />,
            )}
            {route(
              "/downloads",
              bn ? "ডাউনলোড" : "Downloads",
              <Download className={icon} aria-hidden />,
            )}
            {route(
              "/settings",
              bn ? "সেটিংস" : "Settings",
              <Settings className={icon} aria-hidden />,
            )}
          </ul>
          <ReadingSettings bn={bn} />
          <MenuGroup title={t.library}>
            {external(BOOKS_USED_URL[docLang], bn ? "ব্যবহৃত গ্রন্থসমূহ" : "Books Used")}
            {external(NARRATORS_URL[docLang], bn ? "সাহাবী বর্ণনাকারীগণ" : "Sahabah Narrators")}
          </MenuGroup>
          <MenuGroup title={bn ? "সম্পর্কে" : "About"}>
            {route("/announcements", t.announcements)}
            {route("/projects", t.otherProjects)}
          </MenuGroup>
          <MenuGroup title={bn ? "সহায়তা" : "Support"}>
            <li>
              <button type="button" className={rowClass} onClick={() => void shareApp(bn)}>
                {bn ? "শেয়ার করুন" : "Share"}
                <Share2 className="size-4 text-muted-foreground" aria-hidden />
              </button>
            </li>
            {route("/contact", t.contact)}
            {route("/privacy", t.privacy)}
          </MenuGroup>
        </div>
      </SheetContent>
    </Sheet>
  );
}
