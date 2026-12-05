# Gates: SSR content routes

Scope: Render real library content and SEO metadata on hadith, chapter, and book SSR responses without loading whole book files for a single hadith.

- [x] G1: All three routes load first-paint data on the server, seed matching React Query keys, and reject invalid entities with real 404 responses.
      CHECK: rg -n 'loader:|initialData:|notFound\(' 'src/routes/hadith.$number.tsx' 'src/routes/chapter.$id.tsx' 'src/routes/book.$number.tsx'
      EXPECT: /loader:|initialData:|notFound\(/
      EVIDENCE: src/routes/hadith.$number.tsx:176:    initialData: loaderData.hadith, | src/routes/hadith.$number.tsx:183:    initialData: loaderData.context,

- [x] G2: The deployed build contains generated, bounded hadith chunks and server lookup uses them without retaining an unbounded per-book cache.
      CHECK: test -d .output/public/content/hadith-chunks && test "$(find .output/public/content/hadith-chunks -type f -name '*.json' | wc -l | tr -d ' ')" -gt 300 && ! rg 'bookHadithsCache = new Map' src/lib/library-api.ts && echo bounded-chunks-ok
      EXPECT: bounded-chunks-ok
      EVIDENCE: bounded-chunks-ok

- [x] G3: Route heads derive canonical, titled metadata and JSON-LD from loader data without paraphrasing source text.
      CHECK: rg -n 'loaderData|canonical|application/ld\+json|BreadcrumbList|CreativeWork|Article' 'src/routes/hadith.$number.tsx' 'src/routes/chapter.$id.tsx' 'src/routes/book.$number.tsx' >/dev/null && echo seo-head-ok
      EXPECT: seo-head-ok
      EVIDENCE: seo-head-ok

- [x] G4: Scoped lint, TypeScript, and final production build pass.
      CHECK: bunx eslint scripts/build-hadith-chunks.mjs src/lib/library-api.ts src/lib/seo.ts 'src/routes/hadith.$number.tsx' 'src/routes/chapter.$id.tsx' 'src/routes/book.$number.tsx' && bunx tsc --noEmit && test -f .output/server/index.mjs && test -f .output/public/sitemap.xml && echo static-build-ok
      EXPECT: static-build-ok
      EVIDENCE: static-build-ok

- [x] G5: The built Worker SSR returns content, canonical metadata, and JSON-LD for first/last hadith, Book 60, and a real chapter; invalid hadith returns HTTP 404.
      EVIDENCE: Exact .output/server/index.mjs fetch returned 200 with Arabic and English, canonical true, JSON-LD true, loadingShell false for all four routes; /hadith/99999 returned 404.

- [x] G6: Existing protected TTS/audio, HadithView, .gitignore, and BookAudioDownload work remains intact.
      EVIDENCE: Initial and final status retain the same protected paths; BookAudioDownload remains imported at line 6 and rendered at line 252; _backups is untouched.

- [ ] G7: Browser hydration and client navigation complete without console errors, if the local browser toolchain is available.
      EVIDENCE: Browser tooling unavailable and local socket creation fails with listen EPERM.

- [ ] G8: Repository-wide bun run lint passes.
      EVIDENCE: bun run lint reports 70 pre-existing Prettier errors in protected TTS files and unrelated tracked UI files.

ABANDON: G7 Playwright is not installed and the sandbox denies local preview sockets with EPERM.
ABANDON: G8 Fixing the unrelated and explicitly protected files is outside the authorized scope.
