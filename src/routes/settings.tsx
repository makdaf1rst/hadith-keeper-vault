import { createFileRoute, Link } from "@tanstack/react-router";
import { Check, ChevronRight, ExternalLink, Share2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { AboutLibrary } from "@/components/library/AboutLibrary";
import { PracticeFraming } from "@/components/library/PracticeBlock";
import { Switch } from "@/components/ui/switch";
import { toBengaliDigits } from "@/lib/normalize";
import { PORTIONS, updatePractice, usePractice, withPortion } from "@/lib/practice";
import { useInterfaceText, useLanguage } from "@/lib/language";
import { BOOKS_USED_URL, NARRATORS_URL, shareApp } from "@/lib/links";
import { THEMES, useTheme, type Theme } from "@/lib/theme";
import { SHOW_WELCOME_EVENT } from "@/components/WelcomeTour";
import { OfflineLibrarySettings } from "@/components/OfflineLibrary";
import {
  dailyNotificationSettings,
  hasDailyNotifications,
  setDailyNotifications,
} from "@/lib/daily-notifications";

export const Route = createFileRoute("/settings")({
  head: () => ({ meta: [{ title: "Settings — Al-Jāmiʿ al-Kāmil" }] }),
  component: SettingsPage,
});

const focusRing = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";
const rowClass = `flex min-h-[52px] w-full items-center justify-between gap-3 border-b border-rule py-2.5 pr-1 text-left text-[15.5px] text-foreground transition-colors hover:bg-accent-wash ${focusRing}`;
const rowIcon = "size-[18px] shrink-0 text-ink-3";

const THEME_NAMES_BN: Record<Theme, string> = {
  system: "ডিভাইসের মতো",
  light: "হালকা",
  sepia: "সেপিয়া",
  dark: "গাঢ়",
};

function Group({ title, children, bare }: { title: string; children: ReactNode; bare?: boolean }) {
  return (
    <section className="mt-9 first-of-type:mt-7">
      <h2 className="pb-2 font-sans text-[13px] font-semibold text-ink-3">{title}</h2>
      {bare ? (
        <div className="border-t border-rule">{children}</div>
      ) : (
        <ul className="border-t border-rule">{children}</ul>
      )}
    </section>
  );
}

function RouteRow({ to, label }: { to: string; label: string }) {
  return (
    <li>
      <Link to={to} className={rowClass}>
        {label}
        <ChevronRight className={rowIcon} strokeWidth={1.6} aria-hidden />
      </Link>
    </li>
  );
}

function ExternalRow({ href, label }: { href: string; label: string }) {
  return (
    <li>
      <a href={href} target="_blank" rel="noopener noreferrer" className={rowClass}>
        {label}
        <ExternalLink className={rowIcon} strokeWidth={1.6} aria-hidden />
      </a>
    </li>
  );
}

/** Equal-width choices in one hairline frame; the chosen one is filled with the brand colour. */
function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: ReactNode; lang?: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="grid auto-cols-fr grid-flow-col gap-1 rounded-xl border border-rule-strong p-1"
    >
      {options.map((option) => {
        const on = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            lang={option.lang}
            aria-pressed={on}
            onClick={() => onChange(option.value)}
            className={`min-h-11 rounded-lg px-2 text-[15px] transition-colors ${focusRing} ${
              on
                ? "bg-brand font-semibold text-on-brand"
                : "text-ink-2 hover:bg-accent-wash hover:text-foreground"
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

function ThemePicker({ bn }: { bn: boolean }) {
  const [theme, setTheme] = useTheme();
  return (
    <div
      role="group"
      aria-label={bn ? "থিম" : "Theme"}
      className="grid grid-cols-4 gap-2 border-b border-rule py-4"
    >
      {THEMES.map((item) => {
        const on = theme === item.value;
        return (
          <button
            key={item.value}
            type="button"
            aria-pressed={on}
            onClick={() => setTheme(item.value)}
            className={`group flex min-h-11 flex-col items-center gap-2 rounded-xl py-1.5 text-[13.5px] transition-colors ${focusRing} ${
              on ? "font-semibold text-primary" : "text-ink-2 hover:text-foreground"
            }`}
          >
            <span
              aria-hidden
              className={`grid size-12 place-items-center rounded-full border transition-shadow ${
                on
                  ? "border-transparent ring-2 ring-primary ring-offset-2 ring-offset-background"
                  : "border-rule-strong group-hover:border-ink-3"
              }`}
              style={{ background: item.swatch }}
            >
              {on ? (
                <span className="grid size-5 place-items-center rounded-full bg-brand text-on-brand">
                  <Check className="size-3.5" strokeWidth={3} />
                </span>
              ) : null}
            </span>
            {bn ? THEME_NAMES_BN[item.value] : item.label}
          </button>
        );
      })}
    </div>
  );
}

function PracticeSettings({ bn }: { bn: boolean }) {
  const practice = usePractice();
  if (!practice) return null;
  const d = (n: number) => (bn ? toBengaliDigits(n) : String(n));
  return (
    <>
      <div className="flex items-center justify-between gap-4 border-b border-rule py-3">
        <label htmlFor="practice-on" className="min-w-0">
          <span className="block text-[15.5px] text-foreground">
            {bn ? "দৈনিক পাঠের ক্যালেন্ডার" : "Daily reading calendar"}
          </span>
          <span className="mt-0.5 block text-[13px] leading-snug text-muted-foreground">
            {bn
              ? "হোম পেজে একটি শান্ত ক্যালেন্ডার। শুধু এই ডিভাইসে থাকে, বুকমার্ক ব্যাকআপে যায়।"
              : "A quiet calendar on the home page. Kept on this device and in your bookmark backup."}
          </span>
        </label>
        <Switch
          id="practice-on"
          checked={practice.on}
          onCheckedChange={(on) => updatePractice((current) => ({ ...current, on }))}
          className="h-7 w-12 [&>span]:size-6 [&>span]:data-[state=checked]:translate-x-5"
        />
      </div>
      {practice.on ? (
        <div className="border-b border-rule py-3.5">
          <p className="text-[15.5px] text-foreground">{bn ? "প্রতিদিনের অংশ" : "Daily portion"}</p>
          <div className="mt-2.5">
            <Segmented
              label={bn ? "প্রতিদিনের অংশ" : "Daily portion"}
              value={practice.portion}
              onChange={(portion) => updatePractice((current) => withPortion(current, portion))}
              options={PORTIONS.map((portion) => ({
                value: portion,
                label:
                  portion === "10m"
                    ? bn
                      ? "১০ মিনিট"
                      : "10 min"
                    : bn
                      ? `${d(Number(portion))}টি হাদীস`
                      : `${portion} ${portion === "1" ? "hadith" : "hadiths"}`,
              }))}
            />
          </div>
          <PracticeFraming bn={bn} className="mt-3" />
        </div>
      ) : null}
    </>
  );
}

function ReminderSettings({ bn }: { bn: boolean }) {
  const initial = dailyNotificationSettings();
  const [available, setAvailable] = useState(false);
  const [enabled, setEnabled] = useState(initial.enabled);
  const [time, setTime] = useState(initial.time);
  const [message, setMessage] = useState("");

  useEffect(() => setAvailable(hasDailyNotifications()), []);

  async function update(enabledNext: boolean, timeNext = time) {
    setMessage("");
    try {
      const result = await setDailyNotifications(enabledNext, timeNext);
      if (!result.ok) {
        setEnabled(false);
        setMessage(
          bn ? "নোটিফিকেশনের অনুমতি দেওয়া হয়নি।" : "Notification permission was denied.",
        );
        return;
      }
      setEnabled(enabledNext);
    } catch {
      setEnabled(false);
      setMessage(bn ? "রিমাইন্ডার সেট করা যায়নি।" : "Could not schedule the reminder.");
    }
  }

  if (!available) return null;
  return (
    <div className="border-b border-rule py-3">
      <div className="flex min-h-11 items-center justify-between gap-4">
        <label htmlFor="daily-reminder" className="min-w-0">
          <span className="block text-[15.5px] text-foreground">
            {bn ? "দৈনিক পাঠের রিমাইন্ডার" : "Daily reading reminder"}
          </span>
          <span
            id="daily-reminder-note"
            className="mt-0.5 block text-[13px] leading-snug text-ink-3"
          >
            {bn ? "আজকের জন্য কয়েকটি হাদিস" : "A few hadiths for today"}
          </span>
        </label>
        <Switch
          id="daily-reminder"
          aria-describedby="daily-reminder-note"
          checked={enabled}
          onCheckedChange={(on) => void update(on)}
          className="h-7 w-12 [&>span]:size-6 [&>span]:data-[state=checked]:translate-x-5"
        />
      </div>
      <label className="mt-3 flex min-h-11 items-center justify-between gap-4 border-t border-rule pt-3 text-[15.5px] text-foreground">
        <span>{bn ? "সময়" : "Time"}</span>
        <input
          type="time"
          value={time}
          onChange={(event) => {
            const value = event.target.value;
            setTime(value);
            if (enabled) void update(true, value);
          }}
          className={`min-h-11 rounded-lg border border-rule-strong bg-paper-2 px-3 text-foreground ${focusRing}`}
        />
      </label>
      {message ? (
        <p role="status" className="mt-2 text-sm text-destructive">
          {message}
        </p>
      ) : null}
    </div>
  );
}

function SettingsPage() {
  const t = useInterfaceText();
  const { interfaceLanguage, contentLanguage, setInterfaceLanguage } = useLanguage();
  const bn = interfaceLanguage === "bn";
  const docLang = contentLanguage === "bn" ? "bn" : "en";

  return (
    <main className="mx-auto max-w-2xl px-5 pb-10 pt-[calc(1.5rem+env(safe-area-inset-top))] font-sans sm:px-6">
      <h1
        className={`text-[28px] leading-tight font-medium tracking-[-0.01em] text-foreground ${bn ? "" : "font-serif"}`}
      >
        {t.settings}
      </h1>

      <Group title={bn ? "চেহারা" : "Appearance"} bare>
        <ThemePicker bn={bn} />
        {/* the home page header (with its language button) is hidden in the app, so language lives here */}
        <div className="flex items-center justify-between gap-4 border-b border-rule py-3">
          <span className="text-[15.5px] text-foreground">{bn ? "ভাষা" : "Language"}</span>
          <div className="w-44">
            <Segmented
              label={bn ? "ভাষা" : "Language"}
              value={interfaceLanguage}
              onChange={setInterfaceLanguage}
              options={[
                { value: "en", label: "English", lang: "en" },
                { value: "bn", label: "বাংলা", lang: "bn" },
              ]}
            />
          </div>
        </div>
      </Group>

      <Group title={bn ? "দৈনিক পাঠ" : "Daily reading"} bare>
        <PracticeSettings bn={bn} />
        <ReminderSettings bn={bn} />
      </Group>

      <Group title={bn ? "অফলাইন লাইব্রেরি" : "Offline library"} bare>
        <OfflineLibrarySettings />
      </Group>

      <Group title={t.library}>
        <RouteRow to="/downloads" label={bn ? "ডাউনলোড" : "Downloads"} />
        <ExternalRow
          href={BOOKS_USED_URL[docLang]}
          label={bn ? "আল-জামি‘ আল-কামিলে ব্যবহৃত গ্রন্থসমূহ" : "Books Used in al-Jāmiʿ al-Kāmil"}
        />
        <ExternalRow
          href={NARRATORS_URL[docLang]}
          label={
            bn
              ? "আল-জামি‘ আল-কামিলের সাহাবী বর্ণনাকারীগণ"
              : "Sahabah Narrators in al-Jāmiʿ al-Kāmil"
          }
        />
      </Group>

      <Group title={bn ? "সম্পর্কে" : "About"}>
        <li>
          <details className="group border-b border-rule">
            <summary
              className={`${rowClass} cursor-pointer list-none border-b-0 [&::-webkit-details-marker]:hidden`}
            >
              {bn ? "এই লাইব্রেরি সম্পর্কে" : "About this library"}
              <ChevronRight
                className={`${rowIcon} transition-transform group-open:rotate-90`}
                strokeWidth={1.6}
                aria-hidden
              />
            </summary>
            <AboutLibrary bn={bn} className="pb-4 text-[15px]" />
          </details>
        </li>
        <RouteRow to="/acknowledgments" label={bn ? "অবদান ও কৃতজ্ঞতা" : "Acknowledgments"} />
        <RouteRow to="/announcements" label={t.announcements} />
        <RouteRow to="/projects" label={t.otherProjects} />
      </Group>

      <Group title={bn ? "সহায়তা" : "Support"}>
        <li>
          <button type="button" className={rowClass} onClick={() => void shareApp(bn)}>
            {bn ? "অ্যাপটি শেয়ার করুন" : "Share the app"}
            <Share2 className={rowIcon} strokeWidth={1.6} aria-hidden />
          </button>
        </li>
        <li>
          <button
            type="button"
            className={rowClass}
            onClick={() => window.dispatchEvent(new Event(SHOW_WELCOME_EVENT))}
          >
            {bn ? "অ্যাপ পরিচিতি আবার দেখুন" : "How to use the app"}
            <ChevronRight className={rowIcon} strokeWidth={1.6} aria-hidden />
          </button>
        </li>
        <RouteRow to="/contact" label={t.contact} />
        <RouteRow to="/privacy" label={t.privacy} />
      </Group>
    </main>
  );
}
