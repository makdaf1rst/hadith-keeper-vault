import type { QueryClient } from "@tanstack/react-query";
import type { AnyRouter } from "@tanstack/react-router";

declare global {
  interface Window {
    Capacitor?: { isNativePlatform?: () => boolean };
  }
}

export function isNative() {
  return typeof window !== "undefined" && window.Capacitor?.isNativePlatform?.() === true;
}

export function canonicalUrl(value: string | URL = window.location.href) {
  const url = new URL(String(value), window.location.href);
  return isNative() ? `https://jami-al-kamil.com${url.pathname}${url.search}${url.hash}` : url.href;
}

// Closing the share sheet rejects: AbortError on the web, a "Share canceled" message from the plugin.
export function isShareCancelled(error: unknown) {
  if (error instanceof DOMException) return error.name === "AbortError";
  return error instanceof Error && error.message.toLowerCase().includes("cancel");
}

// navigator.clipboard loses the user gesture across awaits in WKWebView; UIPasteboard has no such limit.
export async function copyText(value: string) {
  if (!isNative()) return navigator.clipboard.writeText(value);
  const { Clipboard } = await import("@capacitor/clipboard");
  await Clipboard.write({ string: value });
}

export async function openExternal(url: string) {
  if (!isNative()) {
    window.open(url, "_blank", "noopener,noreferrer");
    return;
  }
  window.open(url, "_system");
}

// Each step is isolated: one failed plugin must never leave the user behind the splash.
export function startNativeApp(router: AnyRouter) {
  if (!isNative()) return;

  document.addEventListener("click", (event) => {
    const anchor = (event.target as Element | null)?.closest("a");
    if (!anchor) return;
    const url = new URL(anchor.href, window.location.href);
    if (url.origin === "https://jami-al-kamil.com") {
      event.preventDefault();
      void router.navigate({ to: `${url.pathname}${url.search}${url.hash}` });
    } else if (anchor.target === "_blank" || url.protocol === "mailto:") {
      event.preventDefault();
      void openExternal(url.href);
    }
  });

  void import("@capacitor/splash-screen")
    .then(({ SplashScreen }) => SplashScreen.hide())
    .catch(() => undefined);

  // deep links and the daily notification tap are handled in __root via native-bridge / daily-notifications

  // Content corrections: check on every open (launch and return from background).
  // When files changed, refetch what is on screen; module-level caches refresh on next launch.
  const refreshContent = () => {
    void import("./content-refresh")
      .then(({ refreshNativeContent }) => refreshNativeContent())
      .then((updated) => {
        const { queryClient } = router.options.context as { queryClient?: QueryClient };
        if (updated) void queryClient?.invalidateQueries();
      })
      .catch(() => undefined);
  };
  const idle = window.requestIdleCallback ?? ((callback: IdleRequestCallback) => window.setTimeout(callback, 1));
  idle(refreshContent);
  void import("@capacitor/app")
    .then(({ App }) => App.addListener("resume", refreshContent))
    .catch(() => undefined);
}
