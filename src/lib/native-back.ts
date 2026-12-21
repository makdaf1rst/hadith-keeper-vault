import { Capacitor } from "@capacitor/core";
import { App } from "@capacitor/app";

const OPEN_LAYER = '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]';

/**
 * Android hardware back inside the Capacitor shell. Registering a listener turns off the
 * plugin's default (goBack or exit), so every case is handled here.
 * Returns a cleanup function.
 */
export function registerNativeBackButton(goBack: () => void) {
  // isPluginAvailable: the site ships live, so an older installed APK may lack the native plugin
  if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable("App")) return () => {};
  const handle = App.addListener("backButton", ({ canGoBack }) => {
    if (document.querySelector(OPEN_LAYER)) {
      // Radix closes dialogs and sheets on Escape, which keeps its own open state in sync
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    } else if (canGoBack) {
      goBack();
    } else {
      void App.minimizeApp();
    }
  });
  return () => void handle.then((h) => h.remove());
}
