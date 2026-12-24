# Steam Workshop → Skymods / ModsBase modpack manager

Tampermonkey userscript for Paradox games (Victoria 3, EU5 and anything else on Steam Workshop) that keeps per-game modpacks and pulls the matching ModsBase download straight from a Workshop page.

Merge of the original per-game modpack script with [Greasy Fork 581183 – ModsBase auto download](https://greasyfork.org/en/scripts/581183-modsbase-auto-download), plus a skymods.io lookup that replaced the dead `catalogue.smods.ru` mirror.

Project page: <https://mastagema.github.io/steam-workshop-manager-downloader/> · Direct install: <https://raw.githubusercontent.com/MastaGema/steam-workshop-manager-downloader/main/skymods-merged.user.js>

## Install

1. Install [Tampermonkey](https://www.tampermonkey.net/).
2. Add `skymods-merged.user.js` (drag it onto the Tampermonkey dashboard, or new script → paste).
3. Open a Steam Workshop page. A panel sits at the bottom right of the page.

## What it does

- **Per-game modpacks.** Each `appid` has its own set of named packs and one active pack. Nothing leaks between games.
- **Add mods** individually, from a collection ("Add whole collection to modpack"), or from a browse page ("Add visible mods").
- **Check for updates** only when you click it. It compares each mod's Steam `time_updated` against the time you last downloaded it, then lists what is outdated and what was never tracked.
- **Download a pack** or **Direct download** a single mod: opens the ModsBase page resolved through skymods.io and lets the ModsBase auto-download click through to the file, then closes the tabs it opened.
- **Small squares on every card** and inside the "Subscribe to download" box on mod pages:
  - blue = modpack membership, `✓` in the active pack, `+` not in it, click toggles;
  - green = download state, `✓` you downloaded the newest known version, amber `↻` you downloaded an older one, `↓` never downloaded.
  - They are inserted in normal document flow, so they never cover the card art.
- **Manage modpacks** window: rename, create, switch and clear packs, remove mods, and fetch missing titles.

## How the download lookup works

`catalogue.smods.ru` is Cloudflare-blocked for scripted requests, so the script uses `https://skymods.io/search?q=<workshopId>` and reads the Next.js flight payload embedded in the page (`steamId` → `downloadUrl`, `workshopUpdatedAt`).

Cloudflare can still reject the background `GM_xmlhttpRequest`. In that case the script opens a real skymods.io tab, lets your browser pass the challenge, scrapes the result there, and reports it back through cross-tab storage keys (`skyres_<job>` / `skyack_<job>`) so the tab is only closed after the Steam tab has read the answer.

## Storage keys

| key | contents |
| --- | --- |
| `modpacks` | `{ games: { app_<appid>: { name, active, packs: { <name>: [{ id, name }] } } } }` |
| `dl_<id>` | `{ at, updated }` — when you downloaded it and which Steam revision you got |
| `file_<id>` | last known downloaded file name (legacy, kept for old records) |
| `steamTs` | `{ <id>: time_updated }` — cached Steam update times, so card states survive a reload |
| `gameNames` | `{ <appid>: <name> }` |

Old single-list and `collection` formats migrate into the current game's pack on first run.

## Development and verification

Requires Chrome and Python.

```
python -I test/verify.py      # 14 headless-Chrome scenarios against mock Steam / skymods.io / ModsBase hosts
python -I test/realbrowse.py  # card + subscribe-box detection against saved real Steam pages
python -I test/realsky.py     # skymods.io payload parser against saved real search pages
```

`test/verify.py` maps the real hostnames onto a local Python server, loads the script in headless Chrome and reads a JSON verdict out of the dumped DOM. The two `real*.py` scripts need the saved HTML captures in the project root (`tmp_*.html`), which are not committed.

## Known limits

- The script cannot unzip or install into `Documents\Paradox Interactive\<game>\mod`. That needs a local companion app, which is the next project.
- If skymods.io ever renders results purely client-side, the scrape would report "Not on Skymods" even for mods that exist there.
- Update detection trusts Steam's `time_updated`; a mod can be re-uploaded on ModsBase without Steam changing.

No tokens or chats were harmed in the making of this wibecoded mess thanks https://greasyfork.org/en/users/1575945-star-tanuki07 for his script 
