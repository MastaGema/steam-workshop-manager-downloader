"""Runs the userscript's card/subscribe detection against the real saved Steam pages.

Needs tmp_browse.html (workshop browse page) and tmp_item.html (filedetails page) in the project root.
"""
import http.server
import json
import re
import socketserver
import subprocess
import sys
import tempfile
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
PAGES = ["tmp_browse.html", "tmp_item.html"]

SCRIPT = (ROOT / "skymods-merged.user.js").read_text(encoding="utf-8")
DETECT = SCRIPT[SCRIPT.index("function idsIn(el)"):SCRIPT.index("const isBrowsePage")]
assert "cardRootFor" in DETECT and "cardsOnPage" in DETECT, "detection block not found"

PAGE = """<!doctype html><html><head><meta charset="utf-8"><title>detect</title></head><body>
<pre id="result">pending</pre>
<script>
const panel = document.createElement('div'); document.body.append(panel);
let manager = null;
</script>
<script>
__DETECT__
async function run(file) {
  const raw = await (await fetch('/' + file)).text();
  const doc = new DOMParser().parseFromString(raw, 'text/html');
  doc.querySelectorAll('script').forEach(s => s.remove());
  const result = document.getElementById('result');
  document.body.innerHTML = '';
  document.body.append(...doc.body.childNodes, panel, result);
  const found = cardsOnPage();
  const links = new Set([...document.querySelectorAll('a[href*="filedetails/?id="]')]
      .map(a => new URL(a.href).searchParams.get('id')).filter(Boolean));
  const host = document.querySelector('.game_area_purchase_game, .subscribeButton, .subContainer')
      || (document.getElementById('SubscribeItemBtn') || {}).parentElement || null;
  return {
    file,
    cardCount: found.length,
    ids: found.map(c => c.id).slice(0, 4),
    distinctLinkIds: links.size,
    cardsWithoutThumbnail: found.filter(c => !c.card.querySelector('img')).length,
    duplicateTargets: found.length !== new Set(found.map(c => c.card)).size,
    subscribeHost: host ? (host.className || host.tagName) : null,
  };
}
(async () => {
  const out = [];
  for (const f of __PAGES__) { try { out.push(await run(f)) } catch (e) { out.push({ file: f, error: String(e) }) } }
  document.getElementById('result').textContent = JSON.stringify(out);
})();
</script></body></html>""".replace("__DETECT__", DETECT).replace("__PAGES__", json.dumps(PAGES))


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send(self, body, ctype="text/html; charset=utf-8"):
        if isinstance(body, str):
            body = body.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        name = self.path.strip("/")
        if not name:
            return self.send(PAGE)
        f = ROOT / name
        if name in PAGES and f.exists():
            return self.send(f.read_bytes())
        return self.send("nope", "text/plain")


class Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


def main():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    missing = [p for p in PAGES if not (ROOT / p).exists()]
    if missing:
        print("missing saved pages:", missing)
        return 1
    srv = Server(("127.0.0.1", 0), Handler)
    port = srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        with tempfile.TemporaryDirectory() as profile:
            out = subprocess.run(
                [CHROME, "--headless", "--disable-gpu", "--no-first-run", "--no-proxy-server",
                 "--user-data-dir=" + profile, "--virtual-time-budget=8000", "--dump-dom",
                 f"http://127.0.0.1:{port}/"],
                capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
    finally:
        srv.shutdown()
    m = re.search(r'<pre id="result">(.*?)</pre>', out.stdout, re.S)
    if not m:
        print("no result element;", out.stdout[-400:])
        return 1
    rows = json.loads(m.group(1))
    for r in rows:
        print(json.dumps(r, indent=2))
    browse = next(r for r in rows if r["file"] == "tmp_browse.html")
    item = next(r for r in rows if r["file"] == "tmp_item.html")
    ok = (browse.get("cardCount", 0) >= 10
          and browse.get("cardCount") == browse.get("distinctLinkIds")
          and not browse.get("duplicateTargets")
          and browse.get("cardsWithoutThumbnail") == 0
          and bool(item.get("subscribeHost")))
    print("OK" if ok else "PROBLEM")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
