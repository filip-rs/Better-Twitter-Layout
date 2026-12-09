# NeoTwitter

Firefox (LibreWolf) extension that turns x.com into a wide, dense reader:
- its own left sidebar: pinned open on wide windows, an icon rail + hamburger below 1400px
- no right column
- the Home feed as a masonry grid (up to 3 columns), with For you / Following / list tabs
- replies open inline under a post (X's real reply box + replies), no navigation
- seen posts are remembered; after "N new posts", already-seen posts collapse into a bar

How it works: the extension never calls X's API itself. It reads the timeline JSON that
X's own code downloads, and does likes, reposts and bookmarks by clicking X's real
buttons in a hidden frame.

## Develop

    pnpm install
    pnpm watch     # rebuilds dist/ on change
    pnpm dev       # LibreWolf with a persistent dev profile (~/.neotwitter-dev-profile); log in to X once
    pnpm test && pnpm typecheck

Debug panel: Alt+Shift+D on x.com, or turn on the sidebar button in the extension options.

## Install permanently (LibreWolf)

1. `about:config` → `xpinstall.signatures.required` = `false`
2. `pnpm package` → `artifacts/neotwitter-<version>.zip`
3. about:addons → gear → Install Add-on From File → pick the zip
4. If x.com isn't affected: about:addons → NeoTwitter → Permissions → allow x.com

## When X changes something

All DOM hooks are in `src/content/selectors.ts`; the JSON parser is
`src/content/timeline/parse.ts` (it skips anything it doesn't understand).
