# Handoff — Skymods mod manager app

Written 2026-12-24 from the userscript project. This document is meant to be carried into the `Skymods mod manager` workspace (`C:\Programs\Ai`, currently not writable by a normal user — see the note at the bottom). Nothing here is built yet.

## Files to carry over

- `APP-HANDOFF.md` — this file.
- `skymods-merged.user.js` — the finished userscript, v6.4. Read it for the storage schema, the skymods.io parser and the Cloudflare tab handshake; the app has to stay compatible with it.

The test harness stays with the userscript project (`test/verify.py`, `test/realbrowse.py`, `test/realsky.py`) because it depends on the saved HTML captures in this folder's root.

## Where the userscript ended

v6.4, verified with 14 headless-Chrome scenarios plus checks against real saved Steam and skymods.io pages.

- Per-game modpacks (`modpacks.games['app_<appid>']`), one active pack at a time.
- Update checking only on a button click, compared against the download time (`dl_<id> = { at, updated }`).
- Direct download on mod pages, browse pages and collection pages; ModsBase tabs auto-click through to the file and close 8 s later.
- Small per-card squares: blue = in modpack (`✓`/`+`), green = download state (`↓` never, `✓` newest known version, amber `↻` older version downloaded while Steam has a newer one). On mod pages the pair sits inside Steam's own "Subscribe to download" box.
- Source of truth for the ModsBase link is `https://skymods.io/search?q=<workshopId>`; `catalogue.smods.ru` is dead (Cloudflare). Results are scraped out of a Next.js flight payload (`steamId` → `downloadUrl`, `workshopUpdatedAt`).
- Cloudflare workaround: background `GM_xmlhttpRequest` first, then a real-tab fallback with a `skyres_<job>` / `skyack_<job>` storage handshake so the tab is not closed before the Steam tab reads the result.
- Steam times cached in `steamTs = { id: time_updated }`, filled by the batched `ISteamRemoteStorage/GetPublishedFileDetails` call (100 ids per request).

## Deferred: install automation ("option C")

Agreed scope, postponed while the website side was fixed. Browsers cannot extract into Documents paths or move installed mods, so this needs a local process — which is exactly what the app workspace is for.

- Extract downloaded zips into `Documents\Paradox Interactive\<game>\mod`.
- Apply a modpack: install what is missing, make sure the rest does not load, switch between packs.
- Third-party / manually added mods (add a zip or a folder).
- Write the game config: Victoria 3 uses `content_load.json` (`enabledMods` = list of `{ path }`), EU5 uses `playsets.json` (named playsets, `orderedListMods`, `isEnabled`). Only write while the game and launcher are closed.

## Check this first, it may shrink the whole app

Paradox games control which mods load through the config file, not through which folders exist in `mod\`. If that holds for Victoria 3 and EU5, "apply modpack" = extract anything missing, then rewrite the enabled list and order. No stashing, no deleting, no moving files between folders — which removes the riskiest part of the design. Verify against the real game files before designing around either answer.

## Three shapes discussed

1. **Companion** — app owns modpacks, downloads, install and apply; no browsing. Userscript stays the Steam face and calls a localhost API. Smallest build, keeps the Cloudflare handshake that already works. Cost: two UIs to keep in sync.
2. **Workbench** — app embeds Steam/Skymods/ModsBase in its own persistent webview. Knows the exact download path, solves Cloudflare once, and could make the userscript optional. Cost: browsing Steam in a second browser is the part people abandon.
3. **Daemon + thin UI** — headless local service owns the database, downloads and `mod\` folder; tray window, userscript and any later client are all peers. Most flexible, most moving parts.

**Cheap alternative worth considering**: skip Electron/Tauri. A small Node process serving a localhost page opened in the normal browser gives filesystem access, unzipping, and the Steam API batch call without CORS — and the userscript keeps working as it does now. No packaging, no webview bugs. Lost: the embedded browser pane from shape 2.

## Decisions to make

1. **Data ownership** — app as the only writer behind a localhost API (`/packs`, `/mods/<id>`, `/apply`), userscript reaches it via `GM_xmlhttpRequest` + `@connect 127.0.0.1`, GM storage becomes a cache. Alternative: file-backed store the script cannot read, which forces a browser extension with native messaging. Rejected earlier: two independent copies of the same state.
2. **Where downloads happen** — inside the app's webview (knows the path immediately, persistent profile keeps Cloudflare solved) vs the daily browser (app must watch a Downloads folder and match names like `3194757702_Cheat_Menu_Pro.zip`, with races and `(1)` renames).
3. **Electron vs Tauri vs plain Node** — Tauri is lean and its WebView2 pane passes Cloudflare, but the core is Rust; Electron is JavaScript end to end, matching the existing userscript skills; plain Node plus a browser UI is the least code.
4. **Import on first run** — read the current Tampermonkey storage (keys above) so existing packs survive, or start empty.
5. **Game-running guard** — detect the game/launcher process before touching config files.

## Userscript ↔ app API sketch (whatever shape wins)

The script needs, per game: list packs, add/remove a mod id to the active pack, set the active pack, ask "is this id already installed / at which version", and trigger a download+install. The app needs from the script: workshop id, title, and the resolved ModsBase URL when the script already has it. Keep the response shapes close to the current GM storage so the script change stays mechanical.

## Note on the target workspace

`C:\Programs\Ai` is registered as the `Skymods mod manager` workspace but its ACL grants write only to Administrators/SYSTEM (`Użytkownicy: RX`), so files cannot be placed there from a normal process. Either run the copy elevated, or move that workspace's root to a folder the user owns.
