import html
import http.server
import json
import re
import shutil
import socketserver
import subprocess
import sys
import tempfile
import threading
from pathlib import Path
from urllib.parse import parse_qs, urlparse

ROOT = Path(__file__).resolve().parent.parent
TEST = Path(__file__).resolve().parent
CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"

FILES = {
    "/gm-mock.js": (TEST / "gm-mock.js", "application/javascript; charset=utf-8"),
    "/test-seed.js": (TEST / "test-seed.js", "application/javascript; charset=utf-8"),
    "/test-driver.js": (TEST / "test-driver.js", "application/javascript; charset=utf-8"),
    "/userscript.js": (ROOT / "skymods-merged.user.js", "application/javascript; charset=utf-8"),
}

TITLES = {"111": "Mod A", "222": "Mod B", "333": "Mod C", "444": "Mod D"}


def steam_item(qs):
    game = qs.get("game", ["A"])[0]
    if game == "B":
        app_id, app_name = "3450310", "Europa Universalis V"
    else:
        app_id, app_name = "529340", "Victoria 3"
    item_id = qs.get("id", ["0"])[0]
    title = TITLES.get(item_id, "Mod " + item_id)
    return f"""<!doctype html>
<html><head><meta charset="utf-8"><title>Steam Workshop::{title}</title></head>
<body>
<div class="apphub_AppDetails">
  <div class="apphub_AppIcon"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></div>
  <div class="apphub_AppName ellipsis">{app_name}</div>
</div>
<a class="btnv6_blue_hoverfade" href="https://store.steampowered.com/app/{app_id}?snr=test" data-appid="{app_id}"><span>Store Page</span></a>
<div class="breadcrumbs"><a href="https://steamcommunity.com/app/{app_id}">{app_name}</a></div>
<div class="workshopItemTitle">{title}</div>
<div class="game_area_purchase_margin">
  <div class="game_area_purchase_game">
    <h1><span>Subscribe to download</span><br>{title}</h1>
    <div><a onclick="void 0" id="SubscribeItemBtn" class="btn_green_white_innerfade"><span>Subscribe</span></a></div>
  </div>
</div>
<script src="/test-seed.js"></script>
<script src="/gm-mock.js"></script>
<script src="/userscript.js"></script>
<script src="/test-driver.js"></script>
</body></html>"""


SCRIPTS = """<script src="/gm-mock.js"></script>
<script src="/userscript.js"></script>
<script src="/test-driver.js"></script>"""

def new_card(sid, title):
    """One card of the current Steam browse grid: hashed class names, thumbnail anchor, text title anchor."""
    return f"""  <div class="UNowfeldbNg- Panel">
    <div class="_7-YnTYBrWGM- Yd0pZ1PLSk0- aspectratio_square"><a href="https://steamcommunity.com/sharedfiles/filedetails/?id={sid}" class="SxMdVrGe9aY- mMHE23-XFxU-" style="--cursor:pointer"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></a></div>
    <div class="MF-NOtRcYFc-">
      <div class="T0szdMMjqYs-"></div>
      <div class="tool-tip-source Focusable"><div class="Frzkb5XE-n8- Qhm6jOAQZog-">4 of 5</div></div>
      <div class="Sw3NXcvOA4Y-"><a href="https://steamcommunity.com/sharedfiles/filedetails/?id={sid}" class="SxMdVrGe9aY-">{title}</a></div>
      <div class="o14JIlvi52E-"><a href="https://steamcommunity.com/profiles/76561198007230632/myworkshopfiles/?appid=529340" class="SxMdVrGe9aY-">By FreetheBrain</a></div>
      <div class="UEWCsjQUwf4-"><div class="JsnqHsmDlfQ- Panel" tabindex="0" role="button"></div></div>
    </div>
  </div>"""


BROWSE_CARDS = f"""<!doctype html>
<html><head><meta charset="utf-8"><title>The Steam Workshop for Victoria 3</title></head>
<body>
<a class="btn" href="https://store.steampowered.com/app/529340" data-appid="529340">Store Page</a>
<div class="apphub_AppName">Victoria 3</div>
<div class="JnRpQcV2qgY- Panel">
{new_card("111", "Mod A")}
{new_card("222", "Mod B")}
</div>
<script src="/test-seed.js"></script>
<script src="/gm-mock.js"></script>
<script src="/userscript.js"></script>
<script src="/test-driver.js"></script>
</body></html>"""

BROWSE_PAGE = BROWSE_CARDS

# the pre-redesign markup, still served for some filtered views
BROWSE_LEGACY = f"""<!doctype html>
<html><head><meta charset="utf-8"><title>The Steam Workshop for Victoria 3</title></head>
<body>
<a class="btn" href="https://store.steampowered.com/app/529340" data-appid="529340">Store Page</a>
<div class="apphub_AppName">Victoria 3</div>
<div class="workshopBrowseItems">
  <div class="workshopItem"><a href="https://steamcommunity.com/sharedfiles/filedetails/?id=111"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></a></div>
  <div class="workshopItem"><a href="https://steamcommunity.com/sharedfiles/filedetails/?id=222"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></a></div>
</div>
<script src="/test-seed.js"></script>
<script src="/gm-mock.js"></script>
<script src="/userscript.js"></script>
<script src="/test-driver.js"></script>
</body></html>"""

COLLECTION_PAGE = f"""<!doctype html>
<html><head><meta charset="utf-8"><title>Steam Workshop::Collection</title></head>
<body>
<a class="btn" href="https://store.steampowered.com/app/529340" data-appid="529340">Store Page</a>
<div class="apphub_AppName">Victoria 3</div>
<div class="collectionChildren">
  <div class="collectionItem" id="sharedfile_111">
    <a href="https://steamcommunity.com/sharedfiles/filedetails/?id=111"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></a>
  </div>
  <div class="collectionItem" id="sharedfile_222">
    <a href="https://steamcommunity.com/sharedfiles/filedetails/?id=222"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></a>
  </div>
</div>
<script src="/test-seed.js"></script>
<script src="/gm-mock.js"></script>
<script src="/userscript.js"></script>
<script src="/test-driver.js"></script>
</body></html>"""

MODSBASE_DETAIL = f"""<!doctype html>
<html><head><meta charset="utf-8"><title>ModsBase - file</title></head>
<body>
<button id="downloadbtn" class="dl-ready">Download</button>
{SCRIPTS}
</body></html>"""

MODSBASE_DOWNLOAD = f"""<!doctype html>
<html><head><meta charset="utf-8"><title>ModsBase - download</title></head>
<body>
<div class="dl2-zone"><a class="dl2-btn" href="/actual/ModB.zip">Download File</a></div>
{SCRIPTS}
</body></html>"""

MODSBASE_UNMARKED = f"""<!doctype html>
<html><head><meta charset="utf-8"><title>ModsBase - own tab</title></head>
<body>
<button id="downloadbtn" class="dl-ready">Download</button>
<div class="dl2-zone"><a class="dl2-btn" href="/actual/Own.zip">Download File</a></div>
{SCRIPTS}
</body></html>"""

# skymods.io ships its results inside a Next.js flight payload with escaped quotes
SKY_PAYLOAD = ('{{\\"steamId\\":{sid},'
               '\\"downloadUrl\\":\\"https://modsbase.com/files/ModB.zip.html\\",'
               '\\"workshopUpdatedAt\\":\\"$D2023-11-15T23:59:00.000Z\\"}}')


def skymods_search(qs):
    sid = qs.get("q", ["222"])[0]
    return f"""<!doctype html>
<html><head><meta charset="utf-8"><title>Search results - Skymods</title></head>
<body>
<h1>Search results</h1>
<p>1 found for "{sid}"</p>
<button data-umami-event="download" data-umami-event-steam-id="{sid}">Download</button>
<script>self.__next_f.push([1,"{SKY_PAYLOAD.format(sid=sid)}"])</script>
{SCRIPTS}
</body></html>"""


def skymods_empty(qs):
    sid = qs.get("q", ["222"])[0]
    return f"""<!doctype html>
<html><head><meta charset="utf-8"><title>Search results - Skymods</title></head>
<body>
<h1>Search results</h1>
<p>0 found for "{sid}"</p>
{SCRIPTS}
</body></html>"""


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send(self, body, ctype="text/html; charset=utf-8", code=200):
        if isinstance(body, str):
            body = body.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        host = (self.headers.get("Host") or "").split(":")[0].lower()
        u = urlparse(self.path)
        path, qs = u.path, parse_qs(u.query)

        if path in FILES:
            f, ctype = FILES[path]
            return self.send(f.read_bytes(), ctype)

        if host == "steamcommunity.com":
            if "browse" in path:
                if qs.get("test", [""])[0] == "browse_legacy":
                    return self.send(BROWSE_LEGACY)
                return self.send(BROWSE_PAGE)
            if "filedetails" in path:
                if qs.get("test", [""])[0] == "collection_flow":
                    return self.send(COLLECTION_PAGE)
                return self.send(steam_item(qs))
            return self.send("not found", code=404)

        if host in ("modsbase.com", "www.modsbase.com"):
            if path.startswith("/download/"):
                return self.send(MODSBASE_DOWNLOAD)
            if path.startswith("/files/"):
                if qs.get("test", [""])[0] == "mb_unmarked":
                    return self.send(MODSBASE_UNMARKED)
                return self.send(MODSBASE_DETAIL)
            return self.send("not found", code=404)

        if host in ("skymods.io", "www.skymods.io", "beta.skymods.io"):
            if path == "/search":
                if qs.get("empty", [""])[0] == "1":
                    return self.send(skymods_empty(qs))
                return self.send(skymods_search(qs))
            return self.send(f"""<!doctype html>
<html><head><meta charset="utf-8"><title>Skymods</title></head>
<body><h1>Skymods</h1>{SCRIPTS}</body></html>""")

        return self.send("not found: " + host, code=404)


class Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


def run_chrome(profile, url, budget=25000):
    args = [
        CHROME, "--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
        "--disable-extensions", "--disable-background-networking", "--no-proxy-server",
        "--user-data-dir=" + str(profile),
        "--host-resolver-rules=MAP steamcommunity.com 127.0.0.1, MAP modsbase.com 127.0.0.1, MAP www.modsbase.com 127.0.0.1, MAP skymods.io 127.0.0.1, MAP www.skymods.io 127.0.0.1, MAP beta.skymods.io 127.0.0.1",
        "--virtual-time-budget=%d" % budget,
        "--dump-dom", url,
    ]
    p = subprocess.run(args, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
    return p.stdout, p.stderr


def parse_result(dom):
    m = re.search(r'<pre id="result">(.*?)</pre>', dom, re.S)
    if not m:
        return None
    return json.loads(html.unescape(m.group(1)))


def main():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    server = Server(("127.0.0.1", 0), Handler)
    PORT = server.server_address[1]
    threading.Thread(target=server.serve_forever, daemon=True).start()
    print("mock server on port", PORT)

    results = []
    failures = 0

    def run_case(name, profile, url, budget=25000):
        nonlocal failures
        dom, err = run_chrome(profile, url, budget)
        res = parse_result(dom)
        if res is None:
            failures += 1
            results.append((name, False, {"error": "no result element in DOM"}))
            print(f"[FAIL] {name}: no result element in DOM")
            errEl = re.search(r'<pre id="driver-error">(.*?)</pre>', dom, re.S)
            if errEl:
                print("--- driver error ---")
                print(html.unescape(errEl.group(1))[:2000])
            print("--- DOM excerpt ---")
            print(re.sub(r"<script[\s\S]*?</script>", "", dom)[-1500:])
            print("--- stderr excerpt ---")
            print((err or "")[:800])
            return
        ok = bool(res.get("ok"))
        if not ok:
            failures += 1
        results.append((name, ok, res))
        print(f"[{'PASS' if ok else 'FAIL'}] {name}")
        if not ok:
            print("  fails:", json.dumps(res.get("fails"), indent=2))
            print("  info:", json.dumps(res.get("info"), indent=2)[:3000])
        else:
            info = res.get("info", {})
            brief = {k: info[k] for k in info if k in (
                "initialPanel", "afterAddPanel", "options", "options2", "panel",
                "opened", "reportButtons", "closeDelay", "dl", "finalClicks",
                "btnClicks", "linkClicks", "xhrBeforeClick"
            )}
            if brief:
                print("  info:", json.dumps(brief))

    tmp = Path(tempfile.mkdtemp(prefix="smverify-"))
    try:
        # 1) per-game modpacks
        p1 = tmp / "profile-games"
        run_case("game A: legacy migration, add mod, names, new pack",
                 p1,
                 f"http://steamcommunity.com:{PORT}/sharedfiles/filedetails/?id=222&game=A&test=gameA_add&seed=legacy")
        run_case("game B: independent empty modpack, add mod",
                 p1,
                 f"http://steamcommunity.com:{PORT}/sharedfiles/filedetails/?id=333&game=B&test=gameB")
        run_case("game A: unchanged after game B edits",
                 p1,
                 f"http://steamcommunity.com:{PORT}/sharedfiles/filedetails/?id=111&game=A&test=gameA_check")

        # 2) check for updates flow
        p2 = tmp / "profile-updates"
        run_case("check for updates -> download updated mod",
                 p2,
                 f"http://steamcommunity.com:{PORT}/sharedfiles/filedetails/?id=111&game=A&test=updates_flow&seed=updates",
                 budget=35000)

        # 3) ModsBase auto-download and close, across the detail -> download navigation
        p3 = tmp / "profile-modsbase"
        run_case("ModsBase: auto-click steps, record download, close tab",
                 p3,
                 f"http://modsbase.com:{PORT}/files/ModB.zip.html?test=mb_detail#sm=222&u=1700005000",
                 budget=40000)

        # 4) own (unmarked) ModsBase tab is left alone
        p4 = tmp / "profile-unmarked"
        run_case("ModsBase: unmarked tab left alone",
                 p4,
                 f"http://modsbase.com:{PORT}/files/Own.zip.html?test=mb_unmarked",
                 budget=6000)

        # 5) Cloudflare block on direct request -> real tab fallback
        p5 = tmp / "profile-blocked"
        run_case("Cloudflare 403 -> real tab fallback -> modsbase tab opened",
                 p5,
                 f"http://steamcommunity.com:{PORT}/sharedfiles/filedetails/?id=222&game=A&test=blocked_flow&seed=blocked",
                 budget=20000)

        # 6) the Skymods tab page itself scrapes the Next.js payload and closes after acknowledgement
        p6 = tmp / "profile-skyjob"
        run_case("Skymods tab job scrapes skymods.io search payload and closes after ack",
                 p6,
                 f"http://skymods.io:{PORT}/search?q=222&test=sky_job#smjob=job-123&id=222",
                 budget=12000)
        run_case("Skymods tab job reports a mod that is not on skymods.io",
                 p6,
                 f"http://skymods.io:{PORT}/search?q=222&empty=1&test=sky_job_missing#smjob=job-456&id=222",
                 budget=12000)

        # 7) direct download button on a mod page
        p7 = tmp / "profile-direct"
        run_case("mod page: Direct download button -> Skymods fallback -> ModsBase opened",
                 p7,
                 f"http://steamcommunity.com:{PORT}/sharedfiles/filedetails/?id=222&game=A&test=direct_flow&seed=direct",
                 budget=12000)

        # 8) browse page: small card squares in normal flow + panel actions
        p8 = tmp / "profile-browse"
        run_case("browse page (current card markup): card squares (states, no overlap), version check, direct download",
                 p8,
                 f"http://steamcommunity.com:{PORT}/workshop/browse/?appid=529340&game=A&test=browse_panel&seed=cards",
                 budget=25000)

        # 9) collection page: direct download button in the panel, no card overlays
        p9 = tmp / "profile-collection"
        run_case("collection page: card squares plus Direct download collection",
                 p9,
                 f"http://steamcommunity.com:{PORT}/sharedfiles/filedetails/?id=999&appid=529340&game=A&test=collection_flow&seed=cards",
                 budget=25000)

        # 10) the pre-redesign browse markup must keep working
        p10 = tmp / "profile-browse-legacy"
        run_case("browse page (old card markup): squares still found",
                 p10,
                 f"http://steamcommunity.com:{PORT}/workshop/browse/?appid=529340&game=A&test=browse_legacy&seed=cards",
                 budget=15000)

        # 11) mod page: the square pair sits in Steam's own Subscribe to download box
        p11 = tmp / "profile-modbox"
        run_case("mod page: squares inside the Subscribe to download box",
                 p11,
                 f"http://steamcommunity.com:{PORT}/sharedfiles/filedetails/?id=111&game=A&test=modpage_squares&seed=cards",
                 budget=15000)
    finally:
        server.shutdown()
        shutil.rmtree(tmp, ignore_errors=True)

    print()
    print(f"{len(results) - failures}/{len(results)} checks passed")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
