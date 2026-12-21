import { App } from "@capacitor/app";
import { Capacitor, registerPlugin } from "@capacitor/core";
import type { AnyRouter } from "@tanstack/react-router";

const HISTORY_KEY = "jami-reading-history.v1";
const PRACTICE_KEY = "jami-practice";

type JamiNativePlugin = {
  updateWidgets(options: { json: string }): Promise<void>;
};

const JamiNative = registerPlugin<JamiNativePlugin>("JamiNative");

export function hasWidgetBridge() {
  return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable("JamiNative");
}

function widgetPayload() {
  const history = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]") as unknown;
  const practice = JSON.parse(localStorage.getItem(PRACTICE_KEY) || "null") as unknown;
  return {
    language: localStorage.getItem("jami-content-language") === "bn" ? "bn" : "en",
    history: Array.isArray(history) ? (history[0] ?? null) : null,
    practice,
  };
}

/** Copies device-local reader state into native storage; unavailable shells and the website no-op. */
export async function syncNativeWidgets() {
  if (!hasWidgetBridge() || typeof localStorage === "undefined") return;
  try {
    await JamiNative.updateWidgets({ json: JSON.stringify(widgetPayload()) });
  } catch {
    // Widgets are optional and must never interrupt reading.
  }
}

function pathFromAppUrl(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && url.hostname === "jami-al-kamil.com") {
      return `${url.pathname}${url.search}${url.hash}`;
    }
    if (url.protocol === "jamialkamil:") {
      // iOS widgets: jamialkamil://hadith/<n>, jamialkamil://settings, anything else opens home
      if (url.hostname === "hadith" && /^\/\d+$/.test(url.pathname))
        return `/hadith${url.pathname}`;
      return url.hostname === "settings" ? "/settings" : "/";
    }
  } catch {
    return null;
  }
  return null;
}

export function initializeNativeBridge(router: AnyRouter) {
  if (!Capacitor.isNativePlatform()) return () => {};
  void syncNativeWidgets();
  const navigate = (url: string) => {
    const path = pathFromAppUrl(url);
    if (path) router.history.push(path);
  };
  let removeListener: (() => Promise<void>) | undefined;
  void App.addListener("appUrlOpen", ({ url }) => navigate(url)).then((handle) => {
    removeListener = () => handle.remove();
  });
  void App.getLaunchUrl().then((launch) => {
    if (launch?.url) navigate(launch.url);
  });
  return () => {
    void removeListener?.();
  };
}
