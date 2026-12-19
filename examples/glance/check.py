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


ID = "0x13c42741a359ac4a8aa8287d2be109dcf28344484f91185f9a79bd5a805a55ae"
USDC = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913"
WSTETH = "0xc1cba3fcea344f92d9239c08c0568f6f2f0ee452"
MORPHO_API = "https://www.bitpont.com/api/v1/read/morpho.market?network=base&marketId=" + ID
LINK = "https://www.bitpont.com/earn/base/morpho/" + ID + "/"
MORPHO = (HERE / "bitpont-morpho.yml").read_text(encoding="utf-8")


def morpho_fixture(case):
    at = int(time.time() * 1000) - (300000 if case == "stale" else 0)
    market = dict(at=at, id=ID, network="base", chainId=8453, liquidity="25000000000",
                  state=dict(totalSupplyAssets="100000000000", totalBorrowAssets="75000000000"),
                  params=dict(loanToken=USDC, collateralToken=WSTETH),
                  loan=dict(address=USDC, decimals=6), collateral=dict(address=WSTETH, decimals=18))
    result = dict(state="available", resource="morpho.market", freshness="observed",
                  observedAt=at, servedAt=at, data=dict(market=market, at=at))
    if case == "partial":
        result["partial"] = True
    if case == "wrong-asset":
        market["loan"]["address"] = WSTETH
    if case == "wrong-market":
        market["id"] = "0x" + "0" * 64
    if case == "decimals":
        market["loan"]["decimals"] = 18
    if case == "mismatch":
        market["liquidity"] = "2"
    if case == "zero":
        market["state"]["totalSupplyAssets"] = "0"
    if case == "missing":
        del market["state"]["totalBorrowAssets"]
    if case == "full":
        market["liquidity"] = "0"
        market["state"]["totalBorrowAssets"] = "100000000000"
    if case == "dust":
        market["liquidity"] = "1"
        market["state"]["totalBorrowAssets"] = "99999999999"
    if case == "paged":
        result["pagination"] = {"next": "20"}
    return result


class FixtureServer(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        name = self.path.strip("/")
        COUNTS[name] = COUNTS.get(name, 0) + 1
        case = name.removeprefix("morpho-")
        data = morpho_fixture(case) if name.startswith("morpho-") else fixture(name)
        self.send_response(429 if case == "limited" else 200)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(json.dumps(data).encode())


CASES = ("ok", "reverse", "zero", "duplicate", "missing", "wrong-address", "wrong-chain",
         "unavailable", "partial", "old", "future", "unknown", "invalid", "next", "limited")


CASES += tuple("morpho-" + case for case in (
    "ok", "stale", "partial", "wrong-asset", "wrong-market", "decimals", "mismatch",
    "zero", "missing", "full", "dust", "paged", "limited"))


def run():
    assert MORPHO.count(MORPHO_API) == 1 and MORPHO.count(LINK) == 2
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
            template, api = (MORPHO, MORPHO_API) if name.startswith("morpho-") else (TEMPLATE, API)
            config += textwrap.indent(template.replace(api, url), " "*10) + "\n"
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
                if name.startswith("morpho-"):
                    if name in ("morpho-ok", "morpho-full", "morpho-dust"):
                        assert "USDC AVAILABLE" in html and LINK in html
                        assert ("75.00%" if name == "morpho-ok" else "100.00%") in html
                        if name == "morpho-dust":
                            assert "&lt;1" in html
                    else:
                        assert "USDC AVAILABLE" not in html and "UTILIZATION" not in html, name
                    get(url, timeout=5).close()
                elif name in ("ok", "reverse"):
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
