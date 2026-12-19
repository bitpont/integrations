"""Exercise the actual Glance renderer with local fixtures and no Bitpont calls."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import socket
import subprocess
import tempfile
import textwrap
import threading
import time
from urllib.request import build_opener, ProxyHandler


HERE = Path(__file__).resolve().parent
API = "https://www.bitpont.com/api/v1/read/gmx.markets"
BINARY = os.environ.get("GLANCE", "glance")
TEMPLATE = (HERE / "bitpont-gmx.yml").read_text()
COUNTS = {}


def fixture(name):
    now = int(time.time() * 1000)
    eth = dict(id="eth", address="0x70d95587d40a2caf56bd97485ab3eec10bee6336",
               available=True, updatedAt=now, longInterest="3" + "0"*35, shortInterest="1" + "0"*35)
    btc = dict(eth, id="btc", address="0x47c031236e19d024b42f8ae6780e44a573170703",
               longInterest="1" + "0"*35)
    data = dict(network="arbitrum", markets=[eth, btc])
    response = dict(resource="gmx.markets", state="available", freshness="observed",
                    observedAt=now, pagination=None, data=data)
    if name == "reverse":
        data["markets"].reverse()
    elif name == "zero":
        eth.update(longInterest="0", shortInterest="0")
    elif name == "duplicate":
        data.update(markets=[btc, btc])
    elif name == "missing":
        data.update(markets=[eth])
    elif name == "wrong-address":
        eth.update(address=btc["address"])
    elif name == "wrong-chain":
        data.update(network="base")
    elif name == "unavailable":
        btc.update(available=False)
    elif name == "partial":
        data.update(isPartial=True)
    elif name == "old":
        eth.update(updatedAt=now-301000)
    elif name == "future":
        response.update(observedAt=now+60000)
    elif name == "unknown":
        response.update(freshness="unknown")
    elif name == "invalid":
        eth.update(shortInterest="-14.42")
    elif name == "next":
        response.update(pagination={"next": "page2"})
    return response


class FixtureServer(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        name = self.path.strip("/")
        COUNTS[name] = COUNTS.get(name, 0) + 1
        self.send_response(429 if name == "limited" else 200)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(json.dumps(fixture(name)).encode())


CASES = ("ok", "reverse", "zero", "duplicate", "missing", "wrong-address", "wrong-chain",
         "unavailable", "partial", "old", "future", "unknown", "invalid", "next", "limited")


def run():
    with socket.socket() as test:
        test.bind(("127.0.0.1", 0))
        port = test.getsockname()[1]
    with tempfile.TemporaryDirectory() as tmp, ThreadingHTTPServer(("127.0.0.1", 0), FixtureServer) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        path = Path(tmp) / "glance.yml"
        base = f"http://127.0.0.1:{port}"
        config = f"server:\n  host: 127.0.0.1\n  port: {port}\npages:\n"
        for name in CASES:
            url = f"http://127.0.0.1:{server.server_port}/{name}"
            config += f"  - name: {name}\n    columns:\n      - size: full\n        widgets:\n"
            config += textwrap.indent(TEMPLATE.replace(API, url), " "*10) + "\n"
        path.write_text(config)
        app = subprocess.Popen([BINARY, "-config", str(path)])
        get = build_opener(ProxyHandler({})).open
        try:
            for _ in range(100):
                if app.poll() is not None:
                    raise RuntimeError("Glance exited on startup")
                try:
                    get(base, timeout=1).close()
                    break
                except OSError:
                    time.sleep(.05)
            for name in CASES:
                url = f"{base}/api/pages/{name}/content/"
                with get(url, timeout=10) as r:
                    html = r.read().decode()
                assert "ZgotmplZ" not in html, name
                if name in ("ok", "reverse"):
                    assert "Long 75.0%" in html and "Short 25.0%" in html and "Long 50.0%" in html, html[:2000]
                    for market in ("btc", "eth"):
                        assert f'https://www.bitpont.com/perps/arbitrum/{market}/' in html
                elif name == "zero":
                    assert "No open interest" in html and "Long 50.0%" in html and "NaN" not in html
                else:
                    assert "Long " not in html and "Short " not in html, name
                    assert "Snapshot unavailable" in html or (name == "limited" and "ERROR" in html), name
            get(f"{base}/api/pages/ok/content/", timeout=5).close()
            assert COUNTS == dict.fromkeys(CASES, 1), COUNTS
            print(f"{len(CASES)} Glance cases and cache reuse passed")
        finally:
            app.terminate()
            app.wait(timeout=10)
            server.shutdown()


if __name__ == "__main__":
    run()
