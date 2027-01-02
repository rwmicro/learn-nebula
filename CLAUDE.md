# CLAUDE.md

Operational guide for working in this repo. Read **README.md** first for the
product overview, content conventions, and the Docker setup. This file covers
what an agent needs to *change* code safely.

## What this is

"The Gardener" / *Garden of Knowledge* — a personal digital-garden site.
Next.js 16 App Router, **static export** (`output: "export"`), React 19,
TypeScript, Tailwind v4. Notes are fetched at build from the public repo
`rwmicro/pensine` into `content/posts/` by `scripts/fetch-notes.mjs`.

**Deployed as a self-hosted Docker image** (a Node/Hono server in front of the
static `out/`), built for amd64+arm64 and pushed to GHCR. It moved off Cloudflare
Pages because the vault exceeds Pages' 20,000-file-per-deploy cap. The backend is
`server/` (Hono). The old Cloudflare Pages Functions (`functions/`), the CF
deploy workflow, and `_routes.json`/`_redirects` were removed from `main`; they
live on the `cloudflare-deploy` branch, the Cloudflare fallback.

## Commands

Package manager is **pnpm** (`packageManager: pnpm@10.28.0`). `pnpm`/`corepack`
are **not on PATH** here — use `npx pnpm@10.28.0 …` (or `node_modules/.bin/*`).

```bash
node_modules/.bin/tsc --noEmit          # typecheck the app (fast; run after every change)
node_modules/.bin/tsc -p server/tsconfig.json   # typecheck the Node server (server/ is excluded from the root tsconfig)
node scripts/check-public-js.mjs        # typecheck public/js (checkJs, loose): no file may exceed its count in scripts/public-js-type-baseline.json; --update after fixing some
node_modules/.bin/eslint .              # lint (0 errors required; a handful of warnings are known)
node_modules/.bin/vitest run            # unit tests (lib/*.test.ts, server/*.test.ts)
node scripts/bundle-js.mjs              # rebuild public/js/note.bundle.js after editing public/js/*.js
npx pnpm@10.28.0 dev                    # dev server (runs predev: bundle-js, copy-images, build-anki)
npx pnpm@10.28.0 build                  # full static export → out/
npx pnpm@10.28.0 run --stream server    # run the Node backend against a built out/ — see gotcha below
npx pnpm@10.28.0 build:server           # esbuild bundle → build/server/index.mjs (what the image runs)
```

Also: `pnpm format` (prettier), `pnpm test` (build + Playwright), `pnpm
build:docker` (site + RAG chunks, what the Docker CI runs).

```bash
scripts/visual.sh                       # screenshots vs tracked baselines (Docker, ~3 min)
scripts/visual.sh --update-snapshots    # accept a visual change: rewrite, LOOK at the PNGs, commit
```
Visual regression (`tests/style.spec.js`, CI job `visual`): 15 pages × desktop/phone
× light/dark, plus 3 in Arabic, built from the **fixed vault in `tests/fixtures/vault`**
(a frozen copy of a few pensine folders, via `NOTES_LOCAL_DIR`), with a fixed clock
and seeded `Math.random`, inside `mcr.microsoft.com/playwright:v<@playwright/test>-noble`.
Baselines only match in that image: never regenerate them on the host. Bump the
image tag in `ci.yml` together with `@playwright/test`.

### Big gotchas
- **Bare `pnpm server` / `pnpm run server` silently does nothing** — pnpm
  10.28.0's default (non-streamed) reporter exits in ~1.3s with zero output,
  before the script ever prints a line, no error, exit code 0. Confirmed not a
  one-off: reproduced repeatedly, while `pnpm exec tsx server/index.ts` (same
  effective command, bypassing the `run` lifecycle) always works. Fix: add
  `--stream` **between `run` and the script name** —
  `pnpm run --stream server` — which reliably keeps it alive; the bare
  `pnpm --stream server` shorthand does NOT fix it (the flag lands somewhere
  `run`'s shorthand parser doesn't honour the same way). If a future pnpm
  version fixes this upstream, this note (and the `--stream` in the command
  above) can go.
- **`/api/*` do NOT run under `next dev`** — they're served by the Node backend
  in `server/`. To exercise the assistant / comments / translate, build (`out/`)
  then `pnpm server` with the relevant env vars (see `.env.example`).
- **Full-text search (Pagefind) only exists after `pnpm build`** (indexes `out/`).
  In dev the command palette's "Dans le texte" group simply never appears.
- **UI messages ship as files, not inline**: `scripts/build-i18n.ts` writes
  `public/i18n/<locale>.<hash>.js` (git-ignored, immutable cache); the
  `<head>` bootstrap in `app/layout.tsx` loads `fr` + the stored locale, and
  `public/js/i18n.js` fetches any other one on switch. Run predev/build (or
  `tsx scripts/build-i18n.ts`) after editing `messages/*.json`.
- **The image runs the compiled server** (`build/server/index.mjs`, Dockerfile
  `server` stage, `node_modules` external) with a read-only root filesystem
  in prod: write only under `/data` (or `/tmp`). CI bundles and boots it.
- **`public/js/note.bundle.js` is generated** by `bundle-js.mjs` (git-ignored) —
  never edit it; edit the source `public/js/*.js` and re-run bundle-js.
- Verify UI changes **visually** (Playwright screenshots, desktop+mobile) — much
  of this codebase is layout/canvas that tsc can't validate.
- **The prod proxy's WAF refuses file names that start with a Unix command**
  (ModSecurity CRS 932236/932239 at PL2, on the last path segment outside
  `/posts/`): `/js/piper.worker.js` or `/js/pip.js` answer 403 there while
  working everywhere else. That is why the natural voice ships as
  `natural-voice.*`. Before adding a served file, try
  `curl -so /dev/null -w '%{http_code}' https://4d52.net/js/<name>`: 404 is
  fine, 403 means rename it.
- **`scripts/fetch-notes.mjs` keeps a persistent clone at `.cache/pensine`**
  (gitignored; CI restores/saves it via `actions/cache`, key `pensine-vault-*`),
  updated in place rather than re-cloned. The ~700MB of Anki `.apkg` decks are
  git-lfs objects — a throwaway clone re-pulling them on every build/CI run is
  what exhausts the GitHub account's shared LFS bandwidth quota (it ran out in
  Sept 2026). Don't reintroduce a fresh-clone-per-run pattern here. The ~10k
  pronunciation `.mp3` clips (214MB, ≤110KB each) were moved out of LFS into
  plain git for that reason; keep them there. If LFS can't be fetched,
  `copy-vault-images.mjs` skips the pointer stubs and warns in the build log.

## Architecture map

- **Pages**: `app/page.tsx` (home), `app/posts/[...slug]/page.tsx` (notes via
  `components/note/SinglePage.tsx`), `app/graph/`, `app/cartes/` (Anki). Note `<main>`
  is built as an HTML string (`dangerouslySetInnerHTML`). The dropcap goes to
  the `.dropcap` paragraph `rehypeOutline` (`lib/node/markdown/outline.ts`) marks — the one
  the note opens on, never a bold-only `.lead-in` or past a list; the same
  plugin lifts `###`-only notes to `##` and numbers sections (`.sec-n`). From
  640px the reading tools are a liquid-glass bar at the bottom
  (`noteDockHtml`, `public/js/note-dock.js`) (one bar, the same whichever way one scrolls);
  phones keep `lib/node/note-app.ts`'s own toolbar: one row of icons (Sommaire,
  Écouter, Affichage, which also opens a note's Leçon, the sprout that unfolds the question field) and
  the green "next", hidden while reading down (`data-na-reading`). The text is one centred column
  at every width (the aside is a drawer, sidenotes inline); from 1100px it has
  the contents on its left (`toc.js` rail: sections, the current one's
  lead-ins, progress) and `noteSideHtml` on its right (path card, cited
  notes, backlinks, questions), unless "élargir" or focus is on.
- **Content/build libs**: `lib/node/content.ts` (loading, tree, slugs, wikilinks,
  backlinks, `getPdfAssets`, `getHomeTree`, `IGNORE_DIRS`), `lib/node/markdown/`
  (unified pipeline in `index.ts`, one file per plugin family: `math`,
  `hast` (shared helpers, unsafe-URL strip), `callouts` (quiz, predict),
  `outline`, `media` (vault assets, figures, YouTube facade, manim),
  `widgets` (iso figures, prix), `sidenotes`, `links` (wikilinks)),
  `lib/node/graph-data.ts` (`buildGraph`; `theme` = level-2 discipline), `lib/node/html.ts`
  (note HTML fragments), `lib/site.ts` (config + CSP), `lib/node/seo.ts`/`lib/jsonld.ts`.
- **Search** is the command palette, `public/js/palette.js` (⌘K / Ctrl K, "/",
  or the home's search field): note titles (`/notes-index.json`), disciplines,
  tags, PDFs and Anki decks (`/palette-extra.json`), and note bodies via
  Pagefind; "?" opens the keyboard shortcuts help.
- **Note picture** (`lib/node/note-photo.ts`, CSS `assets/css/note/photo.css`):
  a note about a person or a place can carry `image` (vault path relative to
  the note), `image_legende`, `image_credit` (required, or nothing shows) and
  `image_source` in its frontmatter. From 1100px it is the figure at the top of
  the right-hand column, narrower a small picture beside the title (round on
  phones); both open one native `popover` with the full credit, no script. The
  sepia is CSS only: the vault keeps the original colours.
- **"Modifiée depuis ta lecture"**: `scripts/build-note-changes.ts` (after
  `fetch-notes`) reads pensine's whole git history (a throwaway blobless bare
  clone, no LFS) and compares every version of a note with today's, section by
  section (`lib/node/note-diff.ts`: words only; layout, clips and typos don't
  count, a figure does) → `content/note-changes.json` (git-ignored; no file or
  the fixture vault: no mark). A read keeps the vault's date of the page it was
  read on (`v` in `gkReading`, else `r` is used). The note shows a line under
  its title (`lib/node/note-changes.ts`, shown before the first paint by the
  inlined `showNoteChanges`, which must stay self-contained), the lists a
  "modifiée" mark from `/note-changes.json` (`lib/client/note-changes.ts`).
  "C'est vu", or reading to the end again, clears it.
- **Components** are sorted by area: `components/layout/` (site chrome: `Header`,
  `SiteBar`, `MobileTabBar`, `Footer`, `LangSwitcher`…), `home/`, `note/`,
  `review/` (cards, SRS), `paths/` (parcours), `explore/` (notes browser, graph,
  map, timeline, themes, stats), `progress/` (Moi, progression, défis),
  `account/`, `admin/`, `chat/`, `play/` (duel, chess) and `ui/` (shared
  pieces: `PageHeader`, `FamilyIcon`…). A new component goes in its area's
  folder, never at the root of `components/`.
- **Backend** (`server/`, Hono on Node, typecheck with `tsc -p server/tsconfig.json`):
  `index.ts` mounts `routes/ask.ts` (RAG: embed the question via an
  OpenAI-compatible endpoint → hybrid search over `data/rag-chunks.json`, in-memory
  cosine + BM25 (`bm25.ts`) fused by RRF, optional TEI reranker via `RERANK_URL`
  → Anthropic or OpenAI-compatible generation, NDJSON stream), `routes/comments.ts`
  (SQLite via better-sqlite3, Turnstile), `routes/translate.ts` (translations
  cached in the same SQLite file, keyed on model + languages + source).
  Chunks (`scripts/build-rag-chunks.mjs`) are split at headings and start with a
  `Title › Section` breadcrumb line; the vector cache on `/data` records the
  embedding model and is discarded when it changes. Config is
  centralised in `server/env.ts` (all `process.env`); everything degrades to
  "disabled" when its vars are unset.
  **Reader accounts** (same SQLite file): magic-link login by e-mail
  (`routes/auth.ts`, nodemailer via `SMTP_*`, or `AUTH_DEV_LOG=true` to print
  the link in dev), `gk_session` HttpOnly cookie (only SHA-256 hashes of login
  tokens and sessions are stored), and `routes/account.ts`: `/api/me`,
  `/api/progress/sync` (merges with `lib/progress-transfer.ts`'s
  `validateImport`/`mergeValue`, so new `PROGRESS_KEYS` sync with no server
  change), `/api/account`, `/api/shop` (items from `lib/avatar.ts`). Coins are
  decided server-side only, from the stored-vs-merged diff (`accounts.ts`,
  pure + tested; SQL in `account-store.ts`) into an append-only `coin_events`
  ledger. Mutating account routes require a same-site `Origin`
  (`session.ts`). `progress-transfer.ts` is the format and merge
  rules only; its browser glue (storage, download) is
  `lib/client/progress-storage.ts`. `server/tsconfig.json` still includes the
  DOM lib (fetch typings in the server tests, `personal.ts`).
- **`/admin/`** (`components/admin/AdminPanel.tsx`, `robots: {index:false}`): owner-only
  console, not linked from the public nav. Sections, cards and dashboard tiles
  are declared in `components/admin/config.tsx`; data is shared through
  `components/admin/store.ts`. Signed in by the owner's reader session
  (`ADMIN_EMAILS`) or the pasted `COMMENTS_ADMIN_TOKEN` (`server/auth.ts`).
  Server side: `server/routes/admin.ts`, `admin-tools.ts`, `admin-console.ts`
  (LLM usage, 30-day activity, the `admin_events` journal written by
  `audit()`, owner replies with an author badge, ignored prerequisites,
  webhook test). Its UI deliberately doesn't follow the site's typography
  (compact sans, dense sortable tables); "?" lists the keyboard shortcuts.
  "À traiter" (the first section) holds the tiles; a tile marked `later` is
  one line under them and never counts in the sidebar. Published comments are
  `seen = 0` until the owner replies or marks them seen (with Turnstile on they
  skip the queue); `server/notify.ts` pings `COMMENT_WEBHOOK_URL` for every new
  comment and report. An account's gains open under its row (`coin_checks`
  remembers when its flag was last cleared).
- **Retrieval scope**: `/api/ask` takes an optional `scope` — a slugified folder
  path validated by `scopePrefix()` (`server/rag.ts`), which filters the cosine
  search to chunks whose URL starts with `/posts/<scope>/`. It feeds the
  assistant's language picker (`getLanguageScopes()` in `lib/node/content.ts` lists
  the `Languages - Dialects` sub-folders at build), so a question about one
  language stops retrieving chunks from the seventeen others. The slug charset
  is what makes it safe to echo the folder name into the system prompt.
- **Share images**: `scripts/build-og-images.ts` (tsx, before `next build`)
  draws a 1200×630 card per note into `public/og/` (git-ignored; fonts in
  `assets/og/`). Files are named by a hash of what they show (`lib/node/og.ts`), so
  rebuilds only draw new/renamed notes. Note pages use the card only when the
  file exists and the note has no image of its own. Never fails the build.
- **`/jardin/`** (vault in numbers, `lib/garden-stats.ts`, server-only SVG) and
  **`/parcours/<slug>/fiche/`** (printable revision sheet: definitions,
  `[!important]` key points via `lib/path-sheet.ts`, quiz questions, answers on
  the last page) are pure build-time pages.
- **Final test of a path** (`/parcours/<slug>/test/`, `components/paths/PathExam.tsx`,
  pure rules in `lib/path-exam.ts`): 20 `[!quiz]` questions spread over the
  path, answered without help, then marked (choices by themselves, the rest by
  the reader), the notes to read again, and a badge from 80 % (`gkPathExam`,
  synced; shown on the path and in Jalons). Only paths with ≥ 10 questions over
  ≥ a quarter of their notes have the page and its links (`examOpen`).
- **Cyber widgets** (pack `cyber`, `public/js/cyber/*.js` → `widgets-cyber.bundle.js`,
  CSS `assets/css/widgets-cyber.css`): `echange` (protocol step by step),
  `pare-feu`, `cors`, `nat`, `tunnel-ssh`, `jwt` (real HS256 via Web Crypto),
  `chemin-ad`, `kill-chain`, `cassage`. Every rule they show is a pure function
  in `lib/cyber.ts` (tested). Lists come as numbered keys (`m1`, `r1`, `e1`…)
  because `widgetProps` keeps one value per key, and no widget prop is called
  `cible` (the goal-condition key).
- **Calcul widgets** (pack `calcul`, `public/js/calcul/*.js` → `widgets-calcul.bundle.js`,
  CSS `assets/css/widgets-calcul.css`): the arithmetic of public-key crypto
  (`puissances-mod`, `rsa`, `courbe-elliptique` over ℝ or F_p, `anniversaire`)
  and of LLMs (`moe-routeur` with DeepSeek-V3's bias balancing, `memoire-llm`:
  weights, KV cache for MHA/GQA/MLA, full/LoRA/QLoRA). Every number they show
  comes from `lib/calcul.ts` (tested; `MODELS` holds published configs only).
- **Widget goals**: a widget block can carry `objectif`, `cible`, `indice`,
  `bravo`, `erreur` lines (syntax in pensine's `sources/CLAUDE.md`); builders in
  `public/js/widgets.js` publish their values through `ctx.report()` and
  `withGoals()` checks them. A reached goal fires `gk:widget-goal`.
- **Pronunciation practice** (`public/js/pronounce.js`): after a clip plays, a
  mic button opens a coach that records the reader (MediaRecorder, max 6 s,
  nothing leaves the browser) and draws both waveforms. Playback goes through
  Web Audio, not a `blob:` URL, so no CSP `media-src` change is needed; the
  server's `Permissions-Policy` allows `microphone=(self)`.
- **Card audio** (`components/review/CardAudio.tsx`, `lib/client/use-card-audio.ts`,
  pure rules in `lib/card-audio.ts`, CSS `assets/css/site/card-audio.css`): under
  an Anki card with `[sound:]` clips (the `.pron-btn`s of `build-anki.mjs`), a
  player that plays them all in order (R), a chip per clip named by the deck's
  short text beside it, and the speed (1×/0.75×/0.5×, `gk-card-audio-rate`).
  Its own `<audio>`; a click on a card button stops it. On a phone the round
  button plays all and the chips replace the card's clips (`.cau-src`).
  Deck CSS `url()`s (fonts) are rewritten to `/anki/<slug>/` (`rewriteCssUrls`).
- **Écouter** (read aloud): `public/js/audio.js` (in the note bundle) only
  shows the button and fetches `read-aloud.bundle.js` (`public/js/read-aloud.js`)
  on the first hover/tap. The note is cut into passages, one language each
  (`lib/read-aloud-dom.ts`: a `lang` attribute, a table whose header names
  languages, else the script, with `data-speech-lang` on `.article-body`, the
  language the note studies, from its slug), each read by the voice of its
  language (`lib/read-aloud.ts`: `LANGS`, `voiceOptions`, `chooseVoice`,
  choices in localStorage `gk-voices`) and played in order by
  `lib/read-aloud-player.ts` (pure, fake engines in its tests). Engines:
  SpeechSynthesis, and three downloadable ones in one worker
  (`public/js/natural-voice-worker.js`, two voices in memory): Piper
  (`lib/client/piper-voice.ts`, the default, the fastest), Kokoro (one 92 MB model,
  eSpeak phonemes rewritten by `kokoroPhonemes`: en, fr, es, it, pt, hi) and
  MMS (114 MB per language, letter by letter, CC BY-NC: Javanese, Hakka in
  Pha̍k-fa-sṳ, Indonesian…), both in `lib/natural-voices.ts`. A language added
  to Kokoro needs its eSpeak dictionary in `scripts/copy-piper.mjs`. While it reads, the relay (pause in a ring cut by language, who
  reads, "Voix", stop) replaces the section title in the reading bar, and
  sits above the toolbar on a phone (`assets/css/note/read-aloud.css`). A
  language no voice can read is skipped, and "Voix" says so. Browser tests:
  `tests/read-aloud.spec.js` (fake SpeechSynthesis).
- **Mains libres** (`/cartes/entrainer/mains-libres/`, a practice mode:
  `components/review/HandsFree.tsx`, CSS `assets/css/hands-free.css`): question
  read, silence, answer read, next card; nothing is graded. Same voices and
  player as Écouter. What a card says: `lib/card-speech-dom.ts`, with one entry
  per Anki deck in `lib/card-speech.ts` (the language of each side: **a new
  deck that isn't French needs one**); a card with a picture, a formula or a
  language without a voice is left out (`lib/hands-free.ts`). Natural voice,
  clips and silences all play through one `<audio>` as files (`lib/wav.ts`,
  `lib/client/hands-free-audio.ts`, CSP `media-src blob:`), the best chance of
  going on with the screen locked; installed voices may stop there, so the
  screen is kept on. Browser tests: `tests/hands-free.spec.js`.
- **Mermaid diagrams** are SVG rendered at build (`scripts/render-mermaid.mjs`,
  Chromium). `lib/mermaid-theme.js` then moves the rules every diagram of a
  type shares into one hashed `/_next/static/css/mermaid.<hash>.css`, with
  the theme's hex swapped for the site's colour tokens: the diagrams follow
  light/dark, and each SVG keeps only its author's `classDef`/`style` rules.
  `pinLabelInk()` (`lib/mermaid-source.js`) gives a pale custom fill dark
  text so it stays legible in dark mode. `public/js/diagram-zoom.js` adds
  "Agrandir" (full-screen pan/zoom). The browser fallback
  (`mermaid-render.js`) keeps mermaid's inline light theme in a `.keep-light`
  card.

## Conventions that bite

- **i18n**: custom. `lib/i18n.ts` `t()` resolves at build against the **default
  locale `fr`**; `messages/{fr,en,es,zh,ar,id}.json` — keep all **six in key sync**
  when adding a key. Runtime swap is `public/js/i18n.js` via `data-i18n*`
  attributes; it only re-runs on load when a **non-default** locale is stored, so
  build-time output must already be correct for `fr` (e.g. `formatDateLong` uses
  `fr-FR`).
  A first visit follows the browser/system language: the `<head>` bootstrap
  inlines `detectLocale` (`lib/locale-detect.ts`, self-contained on purpose:
  it ships as `toString()`) over `navigator.languages` + the Intl locale,
  languages first, then the country ("jv-ID" → id), else `fr`; the result
  (`__i18n.detected`) is never stored, a saved `locale` always wins, and
  crawlers/automated browsers (`navigator.webdriver`) keep `fr`, so the
  other Playwright specs and the screenshots stay French. Browser tests:
  `tests/locale.spec.js` (it fakes `webdriver: false`).
  Reading path names come from the vault in French; their translations are
  `pathName.<slug>` (`title` / `sub`, the parts around " : ") in the bundles,
  read through `pathName()` / `pathNameProps()` / `pathNameRef()` (a `{ $t }`
  placeholder value, resolved by both `t()`s). `lib/path-names.test.ts` fails
  on a path without one (CI reruns it on the fetched vault after the build).
- **CSS scoping**: `assets/css/global.css` (Tailwind `@theme` + everywhere; the
  `--color-garden` CTA token and the shared `--title-page`, `--measure-*`,
  `--sheet-*`, `--chip-*`, `--btn-*` tokens live here, plus the palettes),
  `site/` (site-wide rules by area, right after it: frame, lightbox, site
  bar, theme menu, account, pronunciation, tulip…), `note/` (note pages
  `/posts/*` only, one file per area, imported in cascade order by
  `note/index.ts`), `phone/` (the phone layer, site-wide, same pattern),
  `graph.css` (graph page). Add a file to an `index.ts`, never through CSS
  `@import`: that hands the files to Tailwind, which rewrites them. Fluid type via `clamp()` + `cqi`
  container units. `app/not-found.tsx` is a global boundary — must NOT import
  route-scoped CSS.
- **Page widths** live in `assets/css/site/page-widths.css`: from 1024px the
  tool pages share `min(75rem, 100vw - 4rem)`, the reading pages
  `--measure-text`, and 640–1023px is one 46rem column. Add a new page to a
  group there rather than giving it its own `max-width`. A box wider than
  `<body>` centred with `left: 50%` needs its `[dir="rtl"]` mirror.
- **Dark theme, written twice**: every `:root[data-theme="dark"] X` rule
  (the reader picked dark) needs its twin `@media (prefers-color-scheme: dark)
  { :root:not([data-theme="light"]) X }` (the OS asks, nothing picked) with
  the same declarations, inside the same other media queries.
  `lib/dark-theme-css.test.ts` fails on a missing or drifted twin.
- **Note-page scripts**: `public/js/*.js` are vanilla IIFEs bundled by **esbuild**
  (`scripts/bundle-js.mjs`) into `note.bundle.js`, loaded once via
  `components/note/NoteScripts.tsx` (the `SCRIPTS` array lists them). Only
  `i18n.js`/`lightbox.js`/`theme.js`/`palette.bundle.js`… load site-wide from
  `layout.tsx`, through `jsAsset()` (`lib/node/js-assets.ts`): hashed copies under
  `/js/h/`, immutable.
  Shared client logic lives in `lib/*.ts` imported by **both** the vanilla bundle
  and React — e.g. `lib/ask-stream.ts` (the NDJSON parser).
- **Site events** (`gk:*`, `theme:change`, `i18n:change`) are how the note
  scripts, React and `lib/client` talk without importing each other. Each one
  is listed in `lib/events.ts` (`SITE_EVENTS`: meaning, sender; `GkEventDetail`:
  its `detail`, merged into `WindowEventMap` by `types/gk-events.d.ts`, so
  listeners are typed in TS and in `public/js`). `lib/events.test.ts` fails on
  a name used in the code but not listed, or listed but unused.
- **`lib/` layout**, by where the code runs: `lib/node/` needs Node (fs, the
  vault: content, markdown, html, seo, og…; build, server components,
  `server/`), `lib/client/` needs a browser (hooks, storage, WebGPU, the
  glass kit), and `lib/*` at the root is shared and runs anywhere (pure
  logic, formats, i18n, SRS…). ESLint (`no-restricted-imports`) refuses a
  shared module importing either side, browser code importing `lib/node/`,
  and Node code importing `lib/client/`; `scripts/check-public-js.mjs` does
  the same for `public/js`. Type-only imports and tests cross freely. Put a
  new module in the narrowest folder it can live in.
- **ESLint**: flat config (`eslint-config-next` 16). `react-hooks/set-state-in-effect`
  is intentionally a warning (false positives for the client-only init this
  static export uses).

## Deployment

- **`.github/workflows/docker.yml`** ("Docker image (GHCR)"): on push to `main`,
  after CI passes and if repo var `ENABLE_DOCKER_BUILD=true`, builds the static
  site + RAG chunks and pushes a multi-arch image to
  `ghcr.io/rwmicro/learn-nebula:latest`. A "Free disk space" step is required or
  the multi-arch buildx runs the runner out of disk.
- The pushed digest is **cosign-signed** (key-based, secrets `COSIGN_PRIVATE_KEY` + `COSIGN_PASSWORD`; skipped when unset) for the server's podman signature policy; `ghcr-retention.yml` keeps the `sha256-*.sig` tags of the images it keeps.
- Runtime secrets are passed at `docker run` / compose (`.env.example` is the
  canonical list — every var, what it enables, what it degrades to when unset),
  never baked into the image. Comments + the RAG vector cache live on a `/data`
  volume, so they survive rebuilds — don't drop that volume.
- **Production deployment lives OUTSIDE this repo**, in a separate private
  infra project (`soc-infrastructure`, Ansible + podman-compose, **branch
  `raspberry-pi`** — that repo's `main` is stale; its CI checks that every
  var of this `.env.example` is passed in `compose.pensine.yml`) that pulls
  `ghcr.io/rwmicro/learn-nebula:latest` and renders its own `.env` from
  `.env.example`'s contract, plus its own TEI sidecar (with the same amd64 vs
  `cpu-arm64-*` split noted above, under its own var name). This repo's
  `docker-compose.test.yml` is **local dev/test only** (`build: .`, e.g. a local
  LM Studio as the generation backend) — don't treat it as prod config, and
  don't assume a change here needs to be mirrored there or vice versa.
- The tracked lockfile is **`pnpm-lock.yaml`** (what Docker/CI use). A stale,
  untracked npm `package-lock.json` may linger locally; it's unused — safe to delete.

## Reader feedback
- `public/js/error-beacon.js` (site-wide) posts uncaught errors to
  `/api/client-error` (deduped by message+source, ≤5 per page, capped table
  `client_errors`); "Signaler" in the selection menu posts a passage + remark
  to `/api/report` (`error_reports`). Both show in /admin (Site / Contenu).
  Normalisation is `lib/feedback.ts` (tested). `app/error.tsx` and
  `app/admin/error.tsx` are the React error boundaries.

## Newer browser features (all feature-detected, hidden when absent)
- **Passkeys** (`server/routes/passkey.ts`, `@simplewebauthn`, RP from
  PUBLIC_URL/SITE_URL) beside the magic link; **Web Push reminders**
  (`server/push*.ts`, VAPID_*; Declarative Web Push payload, handled in
  `public/sw.js`); app badge = cards due (`lib/client/app-badge.ts`).
- **Garden chat** (`components/chat/GardenChat.tsx`, `assets/css/chat.css`,
  mounted site-wide in `layout.tsx`): the one assistant. Full screen on
  phones, a right panel from 640px. Opened by the note's "Demander" pill
  (`.gk-pinned-trigger.gc-trigger`, which note-dock/note-app click), the phone
  toolbar's question field (`gk:chat-ask {question, here: true}`),
  the home field and palette (`gk:chat-ask {question}`), the selection menu
  (`gk:explain`, `gk:explain-own`) and `gk:pin-chat`; `gk:ai-setup` opens only
  the download / "not available here" sheet. Modes: answer, socratic, "Avec
  mes mots" (`TIENT/MANQUE/QUESTION` feedback, `lib/ask-prompts.ts`); answers
  can become a card in the note's SRS deck (`RECTO/VERSO`, `lib/note-quiz.ts`).
  Conversations live in localStorage only (`lib/chat-history.ts`: "Reprendre"
  on the chat home, "Mes questions" grouped by note).
  Desktop tools (from 640px): history column with search, "Élargir", a
  draggable width, the ⋯ menu (rename, pin, Markdown export, delete),
  shortcuts (Ctrl/⌘ J, Ctrl/⌘ ⇧ O, Ctrl/⌘ \\). **"Côte à côte"** (the default from
  1100px, until the reader picks "par-dessus") shows the page
  in a same-origin iframe exactly as wide as the room left of the chat
  (`lib/client/chat-dock.ts`), so every layout rule behaves as on a screen that size;
  the page's own chat in the frame only forwards its events up. That is why
  the server sends `X-Frame-Options: SAMEORIGIN` / `frame-ancestors 'self'`
  (never `DENY`/`'none'`). Answers render formulas with KaTeX (lazy-loaded)
  and the prompt numbers its excerpts so `[n]` becomes a source pastille
  (`markdownToHtml`'s `math`/`cite` hooks; pure helpers in `lib/chat-tools.ts`).
  Its screens are pieces with props (`ChatRail`, `ChatHistory`,
  `ChatSettings`, `ChatDownload`, `ChatComposer`; icons in `chat-icons.tsx`,
  React-free helpers in `chat-helpers.ts`); the conversations live in the
  `useConversations` hook, the rest of the state in `GardenChat`. Browser
  tests: `tests/chat.spec.js` (fake `LanguageModel`, stubbed `/api/ask/context`).
- **Engines** (`lib/ai-engines.ts`: the contract, `pickEngine`, the fallback
  chain; tested with fake engines): every AI feature asks `lib/client/garden-ai.ts`,
  which tries the engines of `lib/client/ai/` in the reader's order
  (localStorage `gk-ai-order`; default: provider, nano, local). **The reader's
  own provider** (`lib/ai-providers.ts`: presets, OpenAI-compatible / Anthropic /
  Gemini streaming; `lib/client/ai/provider.ts`; settings in
  `components/chat/ChatProvider.tsx`): Ollama, LM Studio, or an API key, called
  from the browser, key in localStorage (`gk-ai-provider`, never synced, never
  sent to the server). The CSP's `connect-src` lists `PROVIDER_CONNECT_SRC`
  (cloud presets + `http://localhost:*`): a custom server must be on localhost.
- **Everything else is generated on the device** (`lib/client/garden-ai.ts` `aiRoute()`):
  Chrome's Gemini Nano (`lib/client/browser-ai.ts`) when it covers the language, else
  the opt-in downloaded Qwen3.5-2B (`lib/client/local-llm.ts`: Transformers.js on
  WebGPU in a module worker, `public/js/local-llm-worker.js` →
  `local-llm.worker.js`, ort runtime self-hosted in `public/ort/` by
  `scripts/copy-ort.mjs`, weights from Hugging Face, hence `https://*.hf.co` in
  `connect-src`; consent sheet, then a settings page to delete it). The
  weights are stored in 8 MB parts as they arrive (`lib/model-parts.ts`, the
  worker's `env.customCache`): iOS cuts the download when the app is left, so
  it resumes from the last part; never go back to one big cache entry. The server
  only retrieves: `/api/ask/context` (same retrieval and prompt as `/api/ask`,
  no LLM backend). **`SERVER_LLM_OFFERED = false`**: the server's own
  generation (`/api/ask`, `/api/ask/explain`, `/api/translate`) and its client
  paths are kept but never offered (no budget); flip the flag to bring them
  back as the last fallback. Translation: `translate.js` (note bundle) is the button, the menu
  and the state; `translate-device.js` (`createTranslator`, fetched when the
  menu opens) does the work: Translator API, else the device model, several
  blocks per call (`lib/translate-plan.ts`: `planBatches`, `[n]` lines,
  `parseBatch`; inline markup swapped for `<tN>`/`<kN>` tags and restored),
  in place, kept in localStorage after each batch so "Arrêter" then
  "Reprendre" goes on where it stopped. A block that fails is asked again
  alone, then marked with a "Réessayer" note (a `<span>` inside a cell);
  columns a table gives to another language are left alone; `dir="rtl"` for
  ar/he/fa/ur. With no model: the download sheet (`gk:ai-setup`, `detail:
  {for: "translate", after}`). Browser tests: `tests/translate.spec.js`
  (fake `LanguageModel`). On-device speech
  check in the pronunciation coach (`lib/speech-match.ts`, `processLocally`).
- **Installed app launch + top of page**: `scripts/build-splash.ts` draws
  the iOS launch screens (`public/splash/`, git-ignored, every iPhone/iPad
  size of `lib/splash.ts`, light + dark) linked by `appleWebApp.startupImage`;
  Android composes its own from the manifest. `public/js/tulip-pull.js`
  grows a tulip ("Aube" print, `.gk-bloom` in `global.css`) above the page
  while Safari rubber-bands it (negative `scrollY`, or the root's top below
  the screen's), in a band fixed to the top of the screen as tall as the gap:
  iOS never paints what lies above the document. `?tulipe=debug` shows what
  the browser reports during the gesture; nothing elsewhere.
- **Home at launch** (no "first visit" flash, no wait): the `<head>` bootstrap
  marks `<html data-returning>` from localStorage (`lib/returning.ts`) and, for
  a regular, draws the phone's "Reprendre" card kept from last time
  (`lib/home-resume.ts`, key `gkHomeResume`) through CSS custom properties on
  `<html>` into `.dash-wait` (phone/home.css), so nothing in the React tree
  changes before hydration. `/home-data.json` is preloaded from `app/page.tsx`.
  `/parcours/` is marked too: its desktop shelf waits for `.pcd[data-settled]`
  (`ParcoursDeskHero`), its phone list holds the place of "Reprendre"
  (`.parcours-resume-wait`, sized by `gkPathsGoing`).
  The greeting, the date, the week and the blocks under the card (paths under
  way, to discover, to refresh) are drawn before hydration too, by **slots**
  (`lib/home-kept.ts`): an element whose server HTML is an inline script that
  fills its own parent, and which React adopts without looking inside. The
  blocks are kept as the HTML React drew (`gkHomeKept`, bump `v` when their
  markup or classes change). `homeSlots`, `resumeVars`, `reviewCard` are
  inlined from their source: no import, no helper outside their body.
  The painting (`HomePainting.tsx`) starts as a 16-px blurred copy in
  `phone/home.css` and comes into focus once loaded.
  Each layout (phone dashboard, desktop almanac, tablet tree) is hydrated only
  at the widths that show it (`components/home/ByWidth.tsx`: elsewhere an empty
  `<section dangerouslySetInnerHTML>` adopts the server HTML untouched). Not a
  Suspense + lazy: Fizz outlines a boundary that large to the end of the HTML.
- **Waits** are silhouettes of what comes, at its size: `.sk` shapes
  (`assets/css/site/skeleton.css`, light and dark) and the `Sprout`
  (`components/ui/GrowLoader.tsx`). Réviser's card (`data-rv`, `reviewCard` in
  `lib/returning.ts`) and the account (`data-account`) are told which one
  before the first paint; the graph has `GraphSketch.tsx`, a deck `DeckWait`.
  `tests/loading.spec.js` checks them with every script chunk refused.
- **Big Anki decks in parts** (`scripts/deck-parts.mjs`, `lib/deck-parts.ts`):
  a deck over 400 000 characters is also written as an index (ids, no text)
  and parts of 200 cards, `/anki/<slug>.<hash>.{index,0,1…}.json`, the hash
  being `parts` in the manifest. `openDeck()` fetches the index, then the parts
  of today's cards, then the whole file behind (cards without their text yet
  are `todo`). Any failure falls back to the whole `/anki/<slug>.json`.
- **`/api/search`**: embedding-only nearest notes for the palette's "Proches
  par le sens" group (`server/routes/search.ts`, needs RAG).
- **Parler** (`/parler/`, `components/play/LanguagePartner.tsx`, CSS
  `assets/css/parler.css`): a spoken partner per language, like /echecs/'s
  bot. Scenes, partners and expressions are data (`lib/partner-scenes.ts`);
  prompts, reply parsing, the word diff and progress are pure and tested
  (`lib/partner.ts`); recognition and voices in `lib/client/partner-voice.ts`.
  The reader's line is never corrected by the partner's prompt (small models
  don't, measured 0/45): it is diffed against the scene's closest expression
  (`closestExpr`/`wordDiff`), and on a desktop with WebGPU and ≥ 8 GB an
  opt-in second model (`CORRECTOR`, Qwen3.5-4B, in the same worker beside
  the main one) rewrites it in its own prompt (`CORRIGE/POURQUOI`). Cards
  go to the language's "Situations" note deck.
  Ears: the browser's SpeechRecognition, or, opt-in (`gk-device-ears`),
  TinyASR on the device (`lib/tiny-asr.ts`: models per language, pinned
  Hugging Face revision; `lib/client/device-ears.ts`: microphone;
  `public/js/device-ears-worker.js` → `device-ears.worker.js`; the library's
  own WebAssembly builds in `public/ears/`, Apache 2.0, named by commit: bump
  them with the revision). When it is on, a failed load is an error, never a
  silent return to the browser's cloud service. The expressions are not given
  to it as context: it would hear what the reader should have said.
  Where the browser can't listen (Firefox) the conversation offers it in the
  microphone's place; the ring follows the voice (`--lvl`) because no word
  shows before the button is released. Unticking keeps the files.
- **Écrire** (`/ecrire/`, `components/play/HanziPractice.tsx` + `HanziPad.tsx`,
  CSS `assets/css/ecrire.css`): the Chinese characters of the Mandarin,
  Teochew and Hakka notes, written by hand. hanzi-writer draws and accepts
  the strokes; `lib/hanzi.ts` (pure, tested) says what a refused one was
  (drawn too early, backwards, too short) and reads each character's word,
  reading, meaning and clip out of the notes' tables (`wordsOf`, `bestWords`;
  pinyin is ignored in Teochew and Hakka notes, it is Mandarin's).
  `lib/node/hanzi.ts` builds `/hanzi-index.json`; `scripts/build-hanzi.ts`
  copies the strokes used to `public/hanzi/<code point>.json`, unmodified and
  with their licence (Arphic PL: keep both), and logs the characters that have
  none. A new character is traced, then written from memory; states are an
  `lib/srs.ts` Progress under `gkHanzi`, synced. Ways in: a card under those
  notes (`lib/hanzi-invite.ts`, `#note=<slug>`) and /parler/ in Mandarin.
- **Dictée** (`/dictee/`, `components/play/Dictation.tsx` = the choices,
  `DictationRun.tsx` = the ten sounds in a full-screen `<dialog>`,
  `DictationVine.tsx` = the plant; CSS `assets/css/dictee.css`, bird and
  colours in `dictee-bird.css`): hear a clip of the language notes, write it.
  `lib/dictation.ts` (pure, tested) reads word, reading, meaning and clip out
  of the notes' tables (`clipsOf`), picks the ten (`draw`) and judges
  (`check`: capitals and punctuation never count, a lone accent does;
  the transcription is accepted where the script isn't Latin, where pieces to
  put in order are the default). `lib/node/dictation.ts` builds one
  `/dictee-sons/<lang>.json` per language. Misses become cards of the note's
  own SRS deck (`lib/client/dictation-cards.ts`). Ways in: S'entraîner and a
  card under those notes (`lib/dictation-invite.ts`, `#note=<slug>`).
  Browser tests: `tests/dictee.spec.js`.
- **Terminal** (`/terminal/`, `components/play/Terminal.tsx`, CSS
  `assets/css/terminal.css`): LFCS missions in a simulated Linux. Three pure
  layers, tested in `lib/shell.test.ts`: `lib/shell-fs.ts` (inodes, modes,
  umask, ACLs, `chattr`; every access checked like the kernel does),
  `lib/shell-commands.ts` (GNU options and messages), `lib/shell.ts` (syntax,
  pipes, redirections, Tab). What isn't simulated throws `Unsupported` and is
  said so (`terminal.no_*`): never let a command answer something a real
  machine wouldn't. Missions are data (`lib/shell-missions.ts`, in French like
  the notes): a check reads the file system, never what was typed; the test
  runs every `solution` and refuses a task already passing at the start.
  `note` is the end of the slug of the note it goes with, which gets a card
  (`lib/shell-invite.ts`). Missions done: `gkShell` (`lib/shell-progress.ts`).
- **Échecs** (`/echecs/`, `components/play/ChessHub.tsx`: "Jouer" =
  `ChessPlay`, "S'entraîner" = `ChessTraining` → `ChessRun` in
  `ChessPuzzle.tsx`; `#entrainer=<motif>` opens a run). Problems are a sample
  of Lichess's open base (CC0), `public/echecs/niveau-*.json`, one file per
  200 points, redrawn by hand with `scripts/update-puzzles.py`: rows are
  `id;fen;moves;rating;motif`, the first move is the opponent's. Rules, levels
  and draws are pure (`lib/chess-train.ts`). What is stored is
  `lib/chess-records.ts`: it never imports chess.js, because
  `progress-transfer.ts` (every page, the server) merges it (`gkChessElo`,
  `gkChessTrain`). **Playable cards**: a note question with a `chess` task
  (`ChessTask`, `lib/note-quiz.ts`) is played on the board in a review
  (`components/review/ChessCard.tsx`, loaded only for those cards), which
  suggests the grade and never gives it. **Positions to play out**
  (`#positions`, `#position=<id>`; endgames, and middlegames won by keeping the
  advantage `moves` moves; data and rules in `lib/chess-positions.ts`,
  no chess.js: the notes' `echiquier` widget imports it for its "Jouer cette
  position" link, or `#depuis=<fen>|<moves>` for a game from any other board):
  `use-position.ts` judges each move by one Stockfish search (goal gone = the
  score crosses `CLEAR`, confirmed by a longer search); `book` holds the
  right moves a short search misses. A missed problem and "En faire une
  carte" after a game write them (`lib/client/chess-cards.ts`).
- **Échecs, the clock** (`#pendule`, `ChessClock.tsx`): a timed game against
  Stockfish, off by default. Rules in `lib/chess-clock.ts` (tested), shared
  with the game with a friend; Stockfish spends its own time (`botDelay`), the
  clock stops when the page is left, and a timed game has no take-back.
  Sounds are drawn by Web Audio (`lib/client/chess-sound.ts`, no file).
- **Échecs, import** (`#importer`, `ChessImport.tsx`): the public games of a
  Lichess or Chess.com name, asked by the browser itself (`connect-src` in
  `lib/site.ts`), or a PGN. `lib/chess-sites.ts` reads their answers (tested):
  300 games read, 100 added at once, ids made from the site's so none comes
  twice. `gkChessSite` (this device) remembers the name, and adds the next ones
  on each visit to "Mes parties" when asked to.
- **Échecs, by correspondence** (`#ami=differe`, `#differe`, `#differe=<id>`,
  `ChessMail.tsx`): one move per 1, 3 or 7 days. Unlike the live game the server
  keeps it and referees it, so both need an account: `server/routes/chess.ts`,
  `server/chess-store.ts` (table `chess_mail`, time settled when somebody
  looks), the shared rules in `lib/chess-mail.ts`. A move is tried on the board
  and leaves with "Envoyer ce coup". "Me prévenir quand c'est à moi" is its own
  table (`push_chess`, `server/chess-push.ts`), apart from the daily reminder:
  a browser has one endpoint for both, so it unsubscribes only when neither
  wants it (`kept`). Hidden when the server has no accounts.
- **Échecs, after the game** (CSS `assets/css/echecs-games.css`; every screen
  is a hash of `/echecs/`, routed by `ChessHub`): "Mes parties" (`#parties`,
  `#partie=<id>[.<ply>]`, `#pourquoi=<id>.<ply>`, `#semaine`, `#erreurs`,
  `#plan=<area>`, `#coach`), openings (`#ouvertures`, `#ouverture=<id>`,
  `#apprendre=<line>`) and a game with a friend (`#ami`, `#ami=<code>`, live).
  Stores: `gkChessGames` and `gkChessLines` (synced, merged in
  `chess-records.ts`, read with `lib/client/chess-games.ts`); `gkChessPlan`
  (today's session) and `gkChessFriend` (the game going on) stay on this device. Pure and tested:
  `lib/chess-review.ts` (accuracy, moments), `chess-explain.ts`,
  `chess-openings.ts`, `chess-friend.ts`. **The coach never writes chess with a
  model**: an explanation is a list of facts checked on the board
  (`chess-explain.ts`), each said by a fixed sentence (`chessCoach.f_*`). A
  model only answers the reader's own question, with those facts in its prompt,
  and an answer naming an impossible move or a wrong number is withheld
  (`lib/chess-coach.ts`). Opening percentages are counted at build in the
  vault's games (`lib/node/chess-shares.ts`). The friend game is browser to
  browser (`DuoLink`, room kind `chess`, which outlives a dropped connection so
  a reload can join again: `server/rooms.ts`), unrated, and each side checks
  every move it receives.
- **Duel / tandem** (`/duel/`, `components/play/Duel.tsx`, `lib/client/duo-rtc.ts`):
  WebSocket signaling at `/api/room/:code` (`server/rooms.ts`, @hono/node-ws,
  two peers, nothing stored), RTCDataChannel / audio, optional Cloudflare
  TURN via TURN_KEY_ID/TURN_KEY_API_TOKEN. The duel only appears on notes with
  ≥ 2 `[!quiz]` cards that have a `- [x]` choice (`public/js/duo-invite.js`).
- **Navigation**: plain `<a>` between documents, made instant without a SPA.
  Speculation rules in `app/layout.tsx` (`moderate`: hover on desktop, the
  settled-scroll heuristic on Android) prerender the next page in Chromium;
  in Safari/Firefox `public/js/sw-register.js` posts a pressed/hovered link to
  the service worker, which fetches it early ("warm", 30 s, memory only).
  `public/sw.js` uses navigation preload. Cross-document view transitions
  (`palette.css`): root cross-fade, the note title morphs, and the bottom bar
  (`.tabbar` / `.na-toolbar`), its pill and `.site-bar` are named so they stay
  put. Keep page-wide listeners off `beforeunload`/`unload` (bfcache): use
  `pagehide`.
- **Liquid glass** (`lib/client/glass/`): the floating chrome (phone tab bar, its
  search button and mini player, the title pill at the top on phones
  (`TopBarScroll.tsx`), the note's reading bar, the phone note's
  top pill and round buttons (its bottom toolbar keeps the CSS glass), the chat's composer pill on phones, look `chat`, whose backdrop
  is the chat panel and not the page under it) is drawn by the kit of bilalgursen/liquid-glass (MIT,
  `lib/client/glass/LICENSE`): `engine.ts` (one WebGL2 context, the shader) and
  `dom-snapshot.ts` (paints the page behind into a texture) are copied
  verbatim, don't edit or "simplify" them; `layer.ts` is its
  `glass-layer.tsx` without React (`attachGlass`), `site.ts` the looks: the
  kit's clear glass, smoked (a grey `--glass-tint` from phone/base.css, 45%, 62% when dark, a 4 px softening, saturation 0.8,
  `mirror: 0.5`; `bar` holds still, `button` swells, `tinted` for a filled
  button). The frosted look (6 px, 40%) read as grey plastic; no blur at all
  let the text behind fight the labels. Not GlassCard on the bars:
  its 70% tint and 5 px frost read as flat paper on an iPhone. It ships as its own
  `/js/liquid-glass.bundle.js`, fetched by `lib/client/glass/load.ts`
  (`liquidGlassLater`) only with WebGL2 on a GPU (a software renderer:
  SwiftShader, llvmpipe… keeps the CSS glass, so CI and headless runs never
  draw it; localStorage `gk-glass=on` forces it for screenshots, `off`
  disables it) and no reduced transparency / more contrast; until its first frame (and without it) the element keeps the CSS
  `.glass` (phone/base.css), which `[data-glass-ready]` turns off. The
  snapshot sees no pseudo-elements, masks or CSS filters.
- Native CSS: anchor-positioned popovers (`lib/client/anchor-popover.ts`) for the
  link preview and glossary, `scroll-state` sticky bar and scroll-driven
  progress (JS fallbacks kept), `@starting-style`, `field-sizing`; Wake Lock
  (`lib/client/wake-lock.ts`) in review and lesson mode; Document PiP review
  (`components/review/ReviewPip.tsx`).

## CI

`.github/workflows/security.yml` (`pnpm audit --prod --audit-level high`, gitleaks; weekly too; CodeQL is GitHub's default setup, so no workflow for it) and `.github/dependabot.yml` (npm, the digest-pinned `node` base image, actions; `@playwright/test` is ignored, bump it by hand with the image in `ci.yml`). docker.yml scans the pushed image with Trivy (fixable CRITICAL fails) **before** cosign signs it, so a failing image is never signed. `ws` is forced ≥ 8.23.4 through `package.json`'s `pnpm.overrides` (the one pnpm 10.28 applies here; the `overrides` in `pnpm-workspace.yaml` don't reach the lockfile).

`.github/workflows/ci.yml` (typecheck app **and** `server/`, compile + boot
the server, oxlint + ESLint, unit tests, a full static-export build on
push/PR, and the screenshot comparison on the fixture vault) and `docker.yml` (image build/push, above; its actions are pinned by
SHA since it holds the GHCR write token). `uptime.yml` probes
`https://4d52.net/healthz` (503 when `out/index.html` can't be read,
`server/static-health.ts`, so the image healthcheck and the Pi's rollback
catch a container that serves only 404s) and `/` every 15 min from outside and opens/closes a
`site-down` issue (optional ntfy via secret `UPTIME_NTFY_URL`).
`ghcr-retention.yml` (weekly) keeps `latest` + the 10 newest `sha-*` images
and every manifest they reference; dry run unless repo var `GHCR_PRUNE=true`.
pensine's own `check-notes.yml` runs `scripts/vault-health.ts` on each vault
PR (base vs head) and fails only on what the PR adds — keep that script's
JSON shape stable. The Cloudflare deploy workflow lives on `cloudflare-deploy`.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
