import { ALargeSmall, BookOpenText, Minus, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useLanguage } from "@/lib/language";
import { SCALE_MAX, SCALE_MIN, SCALE_STEP, type ReaderSettings } from "@/lib/reader-settings";

type Props = {
  settings: ReaderSettings;
  update: (patch: Partial<ReaderSettings>) => void;
};

export function Stepper({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-sm">{label}</span>
      <div className="flex items-center gap-1">
        <Button
          variant="outline"
          size="icon"
          className="size-8"
          aria-label={`${label} −`}
          disabled={value <= SCALE_MIN}
          onClick={() => onChange(value - SCALE_STEP)}
        >
          <Minus />
        </Button>
        <span className="w-12 text-center text-sm tabular-nums" aria-live="polite">
          {Math.round(value * 100)}%
        </span>
        <Button
          variant="outline"
          size="icon"
          className="size-8"
          aria-label={`${label} +`}
          disabled={value >= SCALE_MAX}
          onClick={() => onChange(value + SCALE_STEP)}
        >
          <Plus />
        </Button>
      </div>
    </div>
  );
}

// same as SiteHeader's headerIconBtn (SiteHeader imports Stepper from here, so no import back)
const headerIconBtn =
  "inline-flex size-11 items-center justify-center rounded-xl text-ink-2 transition-colors hover:bg-accent-wash hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none data-[state=open]:bg-accent-wash data-[state=open]:text-foreground";

export function ReaderControls({ settings, update }: Props) {
  const { interfaceLanguage } = useLanguage();
  const bn = interfaceLanguage === "bn";

  return (
    <div className="flex items-center font-sans">
      <Popover>
        <PopoverTrigger className={headerIconBtn} aria-label={bn ? "লেখার আকার" : "Text size"}>
          <ALargeSmall className="size-6" strokeWidth={1.6} aria-hidden />
        </PopoverTrigger>
        <PopoverContent align="end" className="w-72 space-y-3 font-sans">
          <Stepper
            label={bn ? "আরবি" : "Arabic"}
            value={settings.arabicScale}
            onChange={(arabicScale) => update({ arabicScale })}
          />
          <Stepper
            label={bn ? "অনুবাদ" : "Translation"}
            value={settings.translationScale}
            onChange={(translationScale) => update({ translationScale })}
          />
          <Button
            variant="ghost"
            size="sm"
            onClick={() => update({ arabicScale: 1, translationScale: 1 })}
          >
            {bn ? "ডিফল্টে ফিরুন" : "Reset"}
          </Button>
        </PopoverContent>
      </Popover>
      <button
        type="button"
        className={`${headerIconBtn} aria-pressed:bg-accent-wash aria-pressed:text-primary`}
        aria-pressed={settings.readerMode}
        aria-label={
          settings.readerMode
            ? bn
              ? "রিডার মোড বন্ধ"
              : "Exit reader mode"
            : bn
              ? "রিডার মোড"
              : "Reader mode"
        }
        title={bn ? "রিডার মোড" : "Reader mode"}
        onClick={() => update({ readerMode: !settings.readerMode })}
      >
        <BookOpenText className="size-[22px]" strokeWidth={1.6} aria-hidden />
      </button>
    </div>
  );
}
