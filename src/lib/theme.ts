import { useEffect, useState } from "react";

export type Theme = "system" | "light" | "sepia" | "dark";

const STORAGE_KEY = "jami-theme";
const EVENT = "jami-theme-change";
const DARK_QUERY = "(prefers-color-scheme: dark)";

// swatch = the theme's --paper in styles.css, so the picker previews the real page color
export const THEMES: Array<{ value: Theme; label: string; swatch: string }> = [
  { value: "system", label: "System", swatch: "linear-gradient(135deg, #f3eee2 50%, #111613 50%)" },
  { value: "light", label: "Light", swatch: "#f3eee2" },
  { value: "sepia", label: "Sepia", swatch: "#efe4cc" },
  { value: "dark", label: "Dark", swatch: "#111613" },
];

// themes removed in the Manuscript redesign; keep in sync with themeInitScript in theme-init.ts
const RETIRED_THEMES: Record<string, Theme> = {
  "soft-gray": "light",
  green: "light",
  "warm-night": "dark",
  black: "dark",
};

function isTheme(value: string | null): value is Theme {
  return THEMES.some((item) => item.value === value);
}

// no stored choice = follow the device, same as the pre-paint script in __root.tsx
function readStoredTheme(): Theme {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (isTheme(stored)) return stored;
    const migrated =
      stored && Object.prototype.hasOwnProperty.call(RETIRED_THEMES, stored)
        ? RETIRED_THEMES[stored]
        : undefined;
    if (!migrated) return "system";
    localStorage.setItem(STORAGE_KEY, migrated);
    return migrated;
  } catch {
    return "system";
  }
}

function applyTheme(theme: Theme) {
  const resolved =
    theme === "system" ? (window.matchMedia(DARK_QUERY).matches ? "dark" : "light") : theme;
  const root = document.documentElement;
  root.classList.remove("dark", "sepia");

  if (resolved === "dark") root.classList.add("dark");
  if (resolved === "sepia") root.classList.add("sepia");
  if (typeof window !== "undefined" && window.Capacitor?.isNativePlatform?.()) {
    // Capacitor Style names the background: Style.Dark = light text for a dark page
    void import("@capacitor/status-bar")
      .then(({ StatusBar, Style }) =>
        StatusBar.setStyle({ style: resolved === "dark" ? Style.Dark : Style.Light }),
      )
      .catch(() => undefined);
  }
}

export function applyStoredTheme() {
  applyTheme(readStoredTheme());
}

export function useTheme(): [Theme, (theme: Theme) => void] {
  const [theme, setTheme] = useState<Theme>("system");

  useEffect(() => {
    // header popover + footer select both hold a copy; keep them in sync
    const sync = () => setTheme(readStoredTheme());
    sync();
    window.addEventListener(EVENT, sync);

    // device flips light/dark while the app is open: follow it if the user chose System
    const media = window.matchMedia(DARK_QUERY);
    const onDeviceChange = () => {
      if (readStoredTheme() === "system") applyTheme("system");
    };
    media.addEventListener("change", onDeviceChange);

    return () => {
      window.removeEventListener(EVENT, sync);
      media.removeEventListener("change", onDeviceChange);
    };
  }, []);

  const selectTheme = (next: Theme) => {
    applyTheme(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // private mode: theme still applies for this session
    }
    setTheme(next);
    window.dispatchEvent(new Event(EVENT));
  };

  return [theme, selectTheme];
}
