"""Preview one live Bitpont response in Glance without changing your dashboard."""
import json
import os
from pathlib import Path
import socket
import subprocess
import tempfile
import textwrap
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.request import HTTPRedirectHandler, Request, build_opener, ProxyHandler


HERE = Path(__file__).resolve().parent
API = "https://www.bitpont.com/api/v1/read/gmx.markets"
BINARY = os.environ.get("GLANCE", "glance")


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def fetch():
    request = Request(API, headers={
        "Accept": "application/json",
        "User-Agent": "Bitpont-Glance/1.0 (+https://www.bitpont.com/developers/markets/)",
    })
    with build_opener(NoRedirect()).open(request, timeout=30) as reply:
        body = reply.read(262145)
        if reply.status != 200 or len(body) > 262144:
            raise ValueError("Unexpected Bitpont response")
        if json.loads(body).get("resource") != "gmx.markets":
            raise ValueError("Expected the Bitpont GMX market directory")
        return body


def preview():
    template = (HERE / "bitpont-gmx.yml").read_text()
    if template.count(API) != 1:
        raise ValueError("Check the widget URL before starting Glance")
    subprocess.run([BINARY, "--version"], check=True)
    body = fetch()

    class Snapshot(BaseHTTPRequestHandler):
        def do_GET(self):
            if self.path != "/snapshot":
                self.send_error(404)
                return
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    with socket.socket() as test:
        test.bind(("127.0.0.1", 0))
        port = test.getsockname()[1]
    with tempfile.TemporaryDirectory() as tmp, ThreadingHTTPServer(("127.0.0.1", 0), Snapshot) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        url = f"http://127.0.0.1:{server.server_port}/snapshot"
        config = f"server:\n  host: 127.0.0.1\n  port: {port}\npages:\n"
        config += "  - name: Markets\n    columns:\n      - size: full\n        widgets:\n"
        path = Path(tmp) / "glance.yml"
        path.write_text(config + textwrap.indent(template.replace(API, url), " "*10))
        app = subprocess.Popen([BINARY, "-config", str(path)])
        try:
            base = f"http://127.0.0.1:{port}/"
            local = build_opener(ProxyHandler({}), NoRedirect())
            for _ in range(100):
                if app.poll() is not None:
                    raise RuntimeError("Glance stopped on startup")
                try:
                    local.open(base, timeout=1).close()
                    break
                except OSError:
                    time.sleep(.05)
            else:
                raise TimeoutError("Local Glance did not start")
            print(f"Open {base} for one fixed snapshot. Preview closes in five minutes. Ctrl+C to stop.", flush=True)
            app.wait(timeout=300)
        except (KeyboardInterrupt, subprocess.TimeoutExpired):
            pass
        finally:
            app.terminate()
            app.wait(timeout=10)
            server.shutdown()


if __name__ == "__main__":
    preview()
