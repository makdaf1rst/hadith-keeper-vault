import { Link, useLocation } from "@tanstack/react-router";
import { Bookmark, Library, Search, Settings } from "lucide-react";

import { useInterfaceText } from "@/lib/language";

const TABS = [
  { to: "/", icon: Library, label: "library" },
  { to: "/bookmarks", icon: Bookmark, label: "bookmarks" },
  { to: "/search", icon: Search, label: "search" },
  { to: "/settings", icon: Settings, label: "settings" },
] as const;

export function TabBar() {
  const t = useInterfaceText();
  const { pathname } = useLocation();
  // ponytail: "/" only matches exactly; reader routes (/book, /chapter, /hadith) leave no tab active
  const isActive = (to: string) => (to === "/" ? pathname === "/" : pathname.startsWith(to));

  return (
    <nav
      aria-label="Main"
      className="fixed right-[env(safe-area-inset-right)] bottom-0 left-[env(safe-area-inset-left)] z-40 hidden border-t border-rule bg-background pb-[env(safe-area-inset-bottom)] font-sans [.app_&]:block"
    >
      <ul className="mx-auto grid max-w-2xl grid-cols-4 px-2">
        {TABS.map(({ to, icon: Icon, label }) => {
          const active = isActive(to);
          return (
            <li key={to}>
              <Link
                to={to}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-14 flex-col items-center justify-center gap-[3px] rounded-md text-[11.5px] leading-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
                  active
                    ? "font-semibold text-primary"
                    : "font-medium text-muted-foreground hover:text-foreground"
                }`}
              >
                <Icon className="size-6" aria-hidden strokeWidth={1.6} />
                {t[label]}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
