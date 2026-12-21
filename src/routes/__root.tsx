// Deployment sync marker: restore current homepage and hadith actions
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { SiteFooter } from "../components/SiteFooter";
import { SiteHeader } from "../components/SiteHeader";
import { TabBar } from "../components/TabBar";
import { AudioDock } from "../components/library/AudioDock";
import { Toaster } from "../components/ui/sonner";
import { AUDIO_BASE } from "../lib/audio";
import { LanguageProvider } from "../lib/language";
import { OfflineBanner } from "../components/OfflineBanner";
import { WelcomeTour } from "../components/WelcomeTour";
import { OfflinePrompt } from "../components/OfflineLibrary";
import { GetTheAppPrompt } from "../components/GetTheApp";
import { registerServiceWorker } from "../lib/register-sw";
import { registerNativeBackButton } from "../lib/native-back";
import { initializeNativeBridge } from "../lib/native-bridge";
import { initializeDailyNotifications } from "../lib/daily-notifications";
import { reportLovableError } from "../lib/lovable-error-reporting";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: Error; reset: () => void }) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

const FONTS_CSS =
  "https://fonts.googleapis.com/css2?family=Amiri:ital,wght@0,400;0,700;1,400&family=Newsreader:ital,opsz,wght@0,6..72,300..600;1,6..72,300..500&family=Noto+Serif+Bengali:wght@400;500&family=Source+Sans+3:wght@400;500;600&display=swap";
// A script-inserted stylesheet doesn't hold up first render the way a <link> in the markup does:
// text paints in the fallback font and swaps when the web fonts arrive (display=swap).
// React 19 hydration skips head nodes it didn't render, so this tag is left alone.
const fontsLoaderScript = `(function(){var l=document.createElement("link");l.rel="stylesheet";l.href=${JSON.stringify(FONTS_CSS)};document.head.appendChild(l);})();`;

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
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
          "The Complete Comprehensive Collection of Authentic Hadith, Arranged According to the Chapters of Fiqh — a bilingual Arabic–English hadith library by Ḍiyāʾ al-Raḥmān al-Aʿẓamī.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      // fetched early but applied by fontsLoaderScript, so it never blocks first paint
      { rel: "preload", as: "style", href: FONTS_CSS },
      {
        rel: "icon",
        href: "/favicon.ico?v=book-1",
        type: "image/x-icon",
        sizes: "16x16 32x32 48x48 64x64",
      },
      { rel: "icon", href: "/favicon-96x96.png", type: "image/png", sizes: "96x96" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png", sizes: "180x180" },
      { rel: "manifest", href: "/manifest.webmanifest" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

// retired-theme map mirrors RETIRED_THEMES in src/lib/theme.ts
const themeInitScript = `(function(){try{var t=localStorage.getItem("jami-theme");var m={"soft-gray":"light",green:"light","warm-night":"dark",black:"dark"};if(t&&Object.prototype.hasOwnProperty.call(m,t)){t=m[t];localStorage.setItem("jami-theme",t);}if(!t||t==="system"){t=window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";}var e=document.documentElement;e.classList.remove("dark","sepia");if(t==="dark")e.classList.add("dark");if(t==="sepia")e.classList.add("sepia");}catch(e){}try{var q=location.search;if(/[?&]app=1/.test(q))localStorage.setItem("jami-app-preview","1");if(/[?&]app=0/.test(q))localStorage.removeItem("jami-app-preview");var c=window.Capacitor;if((c&&c.isNativePlatform&&c.isNativePlatform())||localStorage.getItem("jami-app-preview"))document.documentElement.classList.add("app");}catch(e){}})();`;
// "app" class = running inside the Capacitor shell (or ?app=1 preview); app-only UI keys off it in CSS so desktop never flashes it

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        <script dangerouslySetInnerHTML={{ __html: fontsLoaderScript }} />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const router = useRouter();

  useEffect(() => {
    registerServiceWorker();
  }, []);

  useEffect(() => registerNativeBackButton(() => router.history.back()), [router]);

  useEffect(() => initializeNativeBridge(router), [router]);

  useEffect(() => {
    void initializeDailyNotifications(router);
  }, [router]);

  return (
    <QueryClientProvider client={queryClient}>
      <LanguageProvider>
        {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
        {/* app only: bottom padding keeps page content clear of the fixed TabBar */}
        <SiteHeader />
        <div className="[.app_&]:pb-[calc(3.5rem+env(safe-area-inset-bottom))]">
          <Outlet />
        </div>
        <SiteFooter />
        <TabBar />
        {AUDIO_BASE ? <AudioDock /> : null}
        <Toaster />
        <OfflineBanner />
        <WelcomeTour />
        <OfflinePrompt />
        <GetTheAppPrompt />
      </LanguageProvider>
    </QueryClientProvider>
  );
}
