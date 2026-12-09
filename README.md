# NeoTwitter

Firefox extension that turns x.com into a wide, dense reader:

- left sidebar: open on wide windows but collapses below 1400px
- no right column (nuke that slop)
- the Home feed as a grid (up to 3 columns)
- replies open inline under a post
- seen posts are remembered so after "N new posts" already-seen posts are collapsed

Works by reading the timeline JSON that X downloads itself, and likes, reposts and bookmarks
are sorted by clicking X's official buttons in a hidden frame.

## Develop

    pnpm install
    pnpm watch     # rebuilds dist/ on change
    pnpm dev       # Firefox with a persistent dev profile (~/.neotwitter-dev-profile)
    pnpm test && pnpm typecheck

Debug panel: Alt+Shift+D on x.com, or turn on the sidebar button in the extension options.

## Install permanently

1. `about:config` → `xpinstall.signatures.required` = `false`
2. `pnpm package` → `artifacts/neotwitter-<version>.zip`
3. about:addons → gear → Install Add-on From File → pick the zip
4. If x.com isn't affected: about:addons → NeoTwitter → Permissions → allow x.com

## When X changes something

All DOM hooks are in `src/content/selectors.ts`; the JSON parser is
`src/content/timeline/parse.ts` (it skips anything it doesn't understand).
