# AGENTS.md: NeoTwitter

Guide for coding agents (and humans) working on this repo. User-facing docs are in
`README.md`; this file covers how the extension works, the rules that keep it working, and
how to debug it when X changes something (which happens often).

NeoTwitter is a Firefox MV3 extension (Firefox/LibreWolf ≥ 128) that replaces x.com's narrow
layout with its own sidebar, a masonry grid of the Home feed, inline replies under posts, and
"posts you've already seen" folding. Stack: TypeScript, Preact, esbuild, vitest, web-ext, pnpm,
Node 20.

## Quick reference

| Task | Command |
| --- | --- |
| Install deps | `pnpm install` (pnpm ignores esbuild's build script; the binary works anyway) |
| Build once / on change | `pnpm build` / `pnpm watch` → `dist/` |
| Tests | `pnpm test` (vitest) |
| Types | `pnpm typecheck` |
| Lint the built extension | `pnpm lint` (expect 0 errors, 2 known warnings: `data_collection_permissions`, Preact's `innerHTML`) |
| Installable zip | `pnpm package` → `artifacts/neotwitter-<version>.zip` |
| Run in a browser | `pnpm dev` (LibreWolf + dev profile `~/.neotwitter-dev-profile`, see `web-ext-config.cjs`) |

Dev-dependency versions are pinned for Node 20 (vitest 3, TypeScript 5.9, web-ext 10).
Don't upgrade them to versions that need Node 22.

**Before handing work back:** `pnpm typecheck && pnpm test && pnpm build && pnpm lint`.
If the change is meant to be installed, bump the version (see "Shipping a build").

## Ground rules

These are the decisions everything else rests on. Breaking one usually breaks the extension
quietly, on x.com only, where tests can't see it.

1. **Never call X's API yourself.** X requires a per-request `x-client-transaction-id`, and its
   algorithm and query ids rotate. To *read*, we passively copy responses to requests X's own
   code makes (`src/main-world/intercept.ts`). To *write* (like, repost, bookmark, reply), we
   click X's real buttons in a same-origin iframe.
2. **Never re-flow X's DOM into the grid.** X's timelines are virtualized lists (absolutely
   positioned rows that unmount off-screen). The grid is drawn by us from captured JSON; X's
   own Home timeline stays mounted underneath as the "data pump".
3. **Everything that makes X fetch goes through the `LoadGate`** (`timeline/loadGate.ts`).
   X rate-limits timeline requests per account. An early version asked for a new page about
   once a second whenever pages added nothing visible, which can lock the account out for
   minutes. Don't add timers or observers that scroll X's page or click its controls without
   the gate.
4. **All knowledge of X's markup lives in `src/content/xdom.ts`** (plus `selectors.ts` for the
   old app's `data-testid`s). Use attributes and structure (`aria-*`, `role`, `data-*`, `href`),
   never X's generated class names, and never visible text (X is localized). The few
   `aria-label` matches are English-only fallbacks and are commented as such.
5. **The parser never throws and reads both JSON shapes.** Unknown entries are skipped and
   counted; old (`legacy.*`) and new (`details`/`counts`/`perspective`/…) post fields are both
   read, old first (`mergedLegacy()` in `parse.ts`).
6. **Only strings cross the MAIN-world ↔ content-script boundary** (CustomEvent `detail`),
   because of Firefox Xray wrappers. Our iframes are driven directly through
   `iframe.contentDocument` (same origin), not through messages.
7. **Private data never enters git.** Captured responses and page snapshots contain the
   user's timeline. They belong in git-ignored places: `test/fixtures/captured/` and
   `neotwitter-snapshot-*.html`. Don't paste their contents into commits, tests or docs; derive
   synthetic fixtures instead (see `test/fixtures/sample.ts`, `test/parse-new-shape.test.ts`).
8. **Commit or push only when asked.** The maintainer commits themselves.

## How it works

### Frames and modes
`src/content/index.tsx` runs in every x.com frame and sets `<html data-neo="…">`:
- `top`: the normal tab. Mounts our UI in a shadow root on `#neo-root` (`position:fixed`,
  z-index 1000, dropped to 0 while X shows a dialog so X's compose/media dialogs stay on top).
- `embed`: an inline thread iframe; `worker`: the hidden action iframe. Both are **driven from
  the top window**; nothing runs in them besides marking the mode. Frames are recognised by the
  iframe element's `data-neo-frame` attribute (X's page can change `window.name`).
- `other`: anything else; untouched.

### Read path (timeline)
```
X's own XHR/fetch ──(MAIN world: intercept.ts, matched by GraphQL op name)──▶ CustomEvent "neo:capture"
  ──▶ bridge.ts ──▶ TimelineDriver.handleCapture (driver.ts)
        ├─ parseTimeline (parse.ts)  → FeedItem[] + cursors + "show N posts" alert
        ├─ FeedStore.ingest (store.ts) → per-feed segments, pending new posts, dedupe
        └─ LoadGate.result / pause on 429 or low x-rate-limit-remaining
  ──▶ Grid.tsx renders segments as masonry (grid/masonry.ts: sticky shortest-column placement)
```
- Captured ops: `HomeTimeline`, `HomeLatestTimeline`, `ListLatestTweetsTimeline`,
  `CommunityTweetsTimeline`, `TweetDetail` (`shared/protocol.ts`). Other GraphQL ops are only
  counted (`other:<op>` in the debug report), which shows when X renames something.
- Feed keys: `foryou`, `following`, `list:<id>`, `community:<id>`. Pinned tabs are bound to
  feeds by watching which feed loads when the tab is selected (`learnSelectedTab`), persisted in
  storage as `tabBindings`.
- **Load more** = scroll X's hidden window to the bottom so X fetches the next page.
  **Refresh** = click X's Home link. **Tabs** = click X's tab buttons.

### New posts and "already seen"
- `seen/seenStore.ts`: posts count as seen after 600 ms at least half visible, or filling much
  of the viewport for tall cards (`ui/seenTracker.ts`).
  Stored as day shards `seen:YYYYMMDD` in `storage.local`, pruned after 14 days / 30k ids.
- New posts arriving at the top wait in `pending` (the pill) unless the user is at the top.
  Revealing them creates a new top segment and freezes already-seen items of older segments
  into a "N posts you've already seen" bar. This is the fix for X's "Show N posts" scrolling you
  back into posts you've read.

### Write path (like / repost / bookmark)
`actions/worker.ts`: optimistic update on the card, then a hidden iframe at `/i/status/<id>`.
From the top window we find the post (`xdom.findPost`), read the button state (`aria-pressed`),
click if it differs, open the repost menu if needed, and wait until X shows the new state. On
failure the card reverts with a toast.

### Inline replies
`ui/Thread.tsx` renders `<iframe src="/i/status/<id>">` under the card.
`embed/controller.ts` (`attachEmbed`) polls the frame's document every 250 ms. On each poll it:
- marks the frame's document as embed mode and injects `embed/embed.css`;
- hides X's sidebar, right column and sticky header with inline `!important` styles;
- hides the post itself and the conversation above it, keeping X's reply box (`planHiding`);
- closes the gap the virtual list leaves;
- reports the frame's height and focuses the reply box when the user clicked "reply";
- sends navigation to non-post routes back to the main window.

The frame stays hidden behind a spinner until the post is hidden, or for at most 8 s.
`background.ts` strips `X-Frame-Options` / CSP `frame-ancestors`, but only for x.com sub-frames
whose ancestors are all x.com.

### X-Posed compatibility
[X-Posed](https://github.com/xaitax/x-account-location-device) shows account country and
device, and hides or highlights posts by country, region and other rules. It works on X's own
page, so it can't see our grid (shadow root). `xposed/bridge.ts` hands posts to it instead:
1. **Hand-off copies:** for each card within 1.5 screens of the viewport, the bridge puts an
   invisible copy of every post's author line into `ul#neo-xposed-mirror`. The list is fixed
   inside the viewport (X-Posed only processes what it can see), at opacity 0 and z-index -1.
2. **Markup:** the copies use X-Posed's own markup contract: `li[data-xp-cell] >
   article[data-xp-post] > [data-xp-author]` with a `[data-anchor-to-hovered-child]` holding
   the profile link and an `@handle` `span[dir=ltr]`, plus `div[dir=auto][lang][data-xp-text]`.
3. **Read back:** the bridge reads X-Posed's verdict from the copy: `data-x-country`,
   `data-x-block`, the article's `x-tweet-blocked` / `x-tweet-highlighted` classes,
   `data-x-lang-block`, and its `.x-info-badge` (flag image, device, VPN warning).
4. **On the card** (`ui/XPosed.tsx`, `Grid.tsx`), the verdict becomes:
   - a flag/device badge in the post header;
   - an amber outline for Highlight;
   - for Hide, the card collapses in place, so the masonry doesn't jump.

   Clicking the badge moves the copy's badge over ours and clicks it, which opens X-Posed's own
   account card. `layout.css` raises that card above the grid.

All rules and settings stay in X-Posed; NeoTwitter only has the `xposed` on/off option. The
contract was read from X-Posed 5.0's source and is restated in `test/xposed.test.ts`. If
X-Posed changes its markup, update both. Don't execute X-Posed's code in tests: it's
third-party, and isn't a dependency.

### Styling
- `src/content/layout.css` restyles X's page in the top window (hide X's nav/right column, widen
  native pages, stacking fix). `build.mjs` appends `src/content/embed/embed.css` into
  `dist/layout.css`.
- Our own UI's CSS is `src/content/ui/styles.css`, loaded as text into the shadow root. Theme
  follows X's background colour (`theme.ts`).

### Storage (`browser.storage.local`)
`settings` (see `settings.ts` defaults: 3 columns, min/max column 420/680 px, nav breakpoint
1400 px, seen mode `collapse`, `xposed` on), `seen:YYYYMMDD` shards, `tabBindings`.

## Code map

| Path | What |
| --- | --- |
| `src/manifest.json` | MV3 manifest. Two `document_start`, `all_frames` content scripts: `main-world.js` (`world: MAIN`) and `content.js` + `layout.css` |
| `src/background.ts`, `src/shared/csp.ts` | Header stripping for our same-origin iframes |
| `src/main-world/intercept.ts` | XHR/fetch/history hooks in X's JS context; SPA navigation on `neo:navigate` |
| `src/shared/protocol.ts` | Event names, captured ops, capture encoding, rate-limit header parsing |
| `src/shared/frames.ts` | iframe names/attributes, sandbox flags, `waitFor` |
| `src/content/index.tsx` | Entry point: mode detection, wiring, capture queue until storage is loaded |
| `src/content/xdom.ts` | **All X DOM lookups** (old + 2026 app) |
| `src/content/selectors.ts` | Old app's `data-testid` selectors (used as first choice / fallback) |
| `src/content/timeline/` | `parse.ts` (URT JSON → model), `model.ts`, `text.ts` (entities → rich text), `store.ts` (feeds/segments), `driver.ts` (drives X's timeline), `loadGate.ts` (request pacing) |
| `src/content/embed/` | Inline-thread iframe controller + its CSS |
| `src/content/actions/worker.ts` | Like/repost/bookmark via hidden iframe |
| `src/content/seen/seenStore.ts` | Seen-post persistence |
| `src/content/grid/masonry.ts` | Column placement |
| `src/content/xposed/bridge.ts` | X-Posed hand-off (mirror copies in, verdicts out) |
| `src/content/ui/` | Preact UI: `App`, `Nav`, `Grid`, `Card`, `Media`, `Thread`, `Lightbox`, `DebugPanel`; `report.ts`/`domReport.ts` (debug report, page snapshot) |
| `src/options/` | Options page |
| `test/` | vitest; `fixtures/sample.ts` is a synthetic timeline; `fixtures/captured/` is private and git-ignored |

## X's two web apps

X serves two different front-ends. Since Dec 2026 the maintainer gets the new one:

- **Old app** (React Native Web): `data-testid` everywhere (`primaryColumn`, `cellInnerDiv`,
  `tweet`, `like`/`unlike`, `tweetTextarea_0`…), `header[role=banner]`, `#layers` for modals.
- **2026 app** (Tailwind + Base UI/React Aria, almost no testids):
  - X's sidebar is the column holding `nav[aria-label="Primary"]`.
    - Profile link: the nav link with a single-segment href.
    - Messages: `/i/chat`. Post button: `#sidebar-compose-post`.
    - Account button: `button[aria-label="Account menu"]`.
    - Unread badges: a child element whose `aria-label` is just the number.
  - Page area: `main`, with a sticky `[data-top-chrome]` header; Home tabs are
    `[role=tablist] > button[role=tab]` inside it.
  - Lists are virtual `ul > li[data-index]` rows (absolute `translateY`).
  - Posts are `article` elements.
    - Replies are wrapped in `[role=link][data-href="/user/status/<id>"]`.
    - The focal post on a status page has no such wrapper.
  - Buttons: `[data-engagement-action=like|retweet|bookmark|reply|share] button[aria-pressed]`.
  - Inline reply box: `main form textarea`, inside the focal post's own block (in a
    `hidden … sm:flex` container that X hides at narrow widths).
  - Right column: `<aside>` next to `<main>`. Dialogs: `[role=dialog]`, toasts in
    `[data-react-aria-top-layer]`.
- **Timeline JSON** (same op names in both):
  - Posts carry `details.full_text`, `details.display_text_range`, `details.created_at_ms`,
    `counts.*_count` and `perspective.favorited/retweeted`.
  - Links, mentions and media are top-level lists: `url_entities`, `mention_entities`,
    `media_entities2` (old-style media entities inside).
  - `legacy` keeps only `conversation_id_str`, `entities` and `lang`.
  - Reposts are under `retweeted_status_results`; quotes under `quoted_tweet_results`.
  - Cursors use `cursor_type`; entries use `entry_id`; ads have `promotedMetadata` on the
    TimelineTweet content.

## When X changes something

The maintainer runs the **installed** build in their main LibreWolf profile. The dev profile
isn't logged in to X, so an agent can't reproduce live behaviour itself. Diagnosis goes
through the user:

1. **Debug report.** The bug icon in the grid's top bar opens the debug panel (Alt+Shift+D also
   works on some keyboard layouts; on many Linux setups Alt+Shift switches layout, so don't rely
   on it). Ask for **Copy report**, or the **Report** button in an open reply panel. The report
   contains:
   - capture counts per GraphQL op;
   - each feed's state and the last error / rate-limit pause;
   - the last response's post field names and JSON layout (names only);
   - which of our selectors match on the page and inside open reply panels;
   - the recent log.
2. **Page snapshot.** Ask for **Save snapshot** in the debug panel, or **Snapshot** in a reply
   panel. It saves X's rendered HTML (no scripts/styles) of the page plus open reply panels to a
   file of the user's choosing. Copy it to `test/fixtures/captured/x2026-snapshot.html` (git-ignored).
3. **Fix against the snapshot, not by guessing:**
   - Update `xdom.ts`.
   - Extend `test/xdom.snapshot.test.ts`, which runs the helpers on the real snapshot and is
     skipped when the file is absent. The post ids in it belong to that snapshot; update them
     when replacing it.
   - For JSON changes, add a synthetic case to `test/parse-new-shape.test.ts` that mirrors
     the field names from the report.
4. Ship a new build (below) and ask the user to retest.

## Testing notes

- DOM tests opt in per file with `// @vitest-environment happy-dom`.
- **happy-dom evaluates `:has(> a > b)` as if it were `:has(a b)`.** CSS `:has` selectors from
  `layout.css` are therefore checked structurally in tests; Firefox evaluates them correctly.
- The parser, store, load gate, masonry, seen store, text builder and CSP helpers are pure and
  unit-tested. UI components aren't; verify them in the browser.

## Shipping a build

The maintainer installs `artifacts/neotwitter-<version>.zip` from about:addons
(`xpinstall.signatures.required=false`). For every build meant to be installed:
1. Bump `"version"` in **both** `src/manifest.json` and `package.json`.
2. `pnpm package`, then lint.
3. Tell the user which zip to install and what to check.

## Status (0.3.0) and known gaps

- Ported to the 2026 app and verified against a real snapshot in tests, **not yet confirmed
  live**: inline reply panel stripping, like/repost/bookmark (the repost menu's markup is unseen;
  the worker falls back to a full pointer press), sidebar account info and badges, the
  dialog z-index handover, native-page layout CSS.
- SPA navigation for routes without a native link (Bookmarks, Lists, Settings) uses
  `history.pushState` + a synthetic `popstate`; it's unknown whether X's new router follows it.
- Load-more relies on X's new Home list loading on window scroll; check that more than one
  `HomeTimeline` capture arrives while scrolling.
- X-Posed hand-off (0.3.0) is unit-tested against its contract but not yet confirmed live.
  Replies inside the inline reply panel get no X-Posed badges: X-Posed doesn't run in frames,
  and the bridge only copies grid posts. Quoted posts' authors aren't handed over either.
- Not started: j/k keyboard navigation between cards; a persistent pre-booted thread frame
  for instant expansion.

## Conventions

- Comments explain *why* (X quirks, rate limits, browser limits), not what the next line does.
- Keep X-specific knowledge out of UI components: they call `xdom.ts`, `driver.ts` or the worker.
- Preact function components with hooks; global stores expose `subscribe()`, which components
  read through `useSubscription`.
- No new runtime dependencies without a strong reason. The bundle is plain IIFE scripts
  (`format: 'iife'`), no code splitting.
