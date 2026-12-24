"""Runs the userscript's extractSkymods parser against the saved real skymods.io pages."""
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
PAGES = ["tmp_skymods_search.html", "tmp_skymods_byid.html", "tmp_skymods_cheat.html",
         "tmp_skymods_v3.html", "tmp_skymods_home.html"]

PAGE = """<!doctype html><html><body><pre id="result">pending</pre>
<script>
const pages = %r;
const ids = ['3194757702', '3243508530'];
(async () => {
  const src = await (await fetch('/skymods-merged.user.js')).text();
  const a = src.indexOf('function decodeEntities');
  const b = src.indexOf('function skymodsResult');
  const extract = new Function(src.slice(a, b) + '; return extractSkymods;')();
  const rows = [];
  for (const f of pages) {
    const raw = await (await fetch('/' + f)).text();
    for (const id of ids) {
      let r;
      try { r = extract(raw, id); } catch (e) { r = { error: String(e) }; }
      rows.push({ page: f, id, url: r && r.url || null,
                  revision: r && r.revision ? new Date(r.revision).toISOString() : null,
                  missing: !!(r && r.missing), null: r === null });
    }
  }
  document.getElementById('result').textContent = JSON.stringify(rows);
})();
</script></body></html>"""


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        name = self.path.lstrip("/")
        if not name:
            body = (PAGE % (PAGES,)).encode("utf-8")
            ctype = "text/html; charset=utf-8"
        else:
            f = ROOT / name
            if not f.is_file():
                self.send_response(404)
                return self.end_headers()
            body = f.read_bytes()
            ctype = "text/plain; charset=utf-8"
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


class Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


def main():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    srv = Server(("127.0.0.1", 0), Handler)
    port = srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    with tempfile.TemporaryDirectory() as td:
        out, _ = subprocess.run(
            [CHROME, "--headless", "--disable-gpu", "--no-first-run", "--no-proxy-server",
             "--user-data-dir=" + td, "--virtual-time-budget=15000", "--dump-dom",
             f"http://127.0.0.1:{port}/"],
            capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120).stdout, None
    m = re.search(r'<pre id="result">(.*?)</pre>', out, re.S)
    rows = json.loads(m.group(1)) if m else []
    for r in rows:
        print(f"{r['page']:26s} id={r['id']} url={r['url']} rev={r['revision']} missing={r['missing']} null={r['null']}")
    found = sum(1 for r in rows if r["url"])
    print(f"\n{found}/{len(rows)} page/id combinations produced a ModsBase url")
    srv.shutdown()
    return 0


if __name__ == "__main__":
    sys.exit(main())
