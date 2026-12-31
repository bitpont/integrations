"""Look up Hyperliquid book keys via Bitpont MCP and compare quoted spreads.

Python 3. No account or wallet. Setup:
https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/
"""
from decimal import Decimal
import json
from urllib.parse import urlencode
from urllib.request import Request, urlopen

HEADERS = {"User-Agent":"Bitpont-Market-Keys/1.0 (+https://www.bitpont.com/perps/hyperliquid/)"}
BASE = "https://www.bitpont.com"
def rpc(method, params, req_id=None):
    msg = {"jsonrpc": "2.0", "method": method, "params": params}
    if req_id is not None:
        msg["id"] = req_id
    req = Request(BASE+"/api/v1/mcp", data=json.dumps(msg).encode(),
        headers={**HEADERS, "Accept":"application/json, text/event-stream","Content-Type":"application/json"})
    with urlopen(req, timeout=30) as res:
        if req_id is None:
            return
        body = res.read().decode()
        if 'text/event-stream' in res.headers.get('Content-Type',''):
            body = next(line[5:] for line in body.splitlines() if line.startswith("data:"))
        doc = json.loads(body)
        if 'error' in doc:
            raise ValueError(doc['error'])
        return doc["result"]

rpc("initialize", {"protocolVersion":"2025-06-18", "capabilities":{},
                   "clientInfo":{"name":"market-keys","version":"1.0"}}, 1)
rpc("notifications/initialized", {})

def discover(name, request_id):
    response = rpc("tools/call", {
        "name": "bitpont_discoverTools",
        "arguments": {"q": name, "limit": 5},
    }, request_id)
    if response.get("isError"):
        raise RuntimeError(response["content"])
    path = "/api/v1/read/" + name
    for tool in response["structuredContent"]["tools"]:
        if tool["method"] == "GET" and tool["path"] == path:
            return path
    raise LookupError(name)


def read(path, **params):
    req = Request(BASE + path + "?" + urlencode(params), headers=HEADERS)
    with urlopen(req, timeout=30) as res:
        result = json.load(res)
    if result.get("state") != "available" or result.get("resource") != path.split("/")[-1]:
        raise RuntimeError(f"Data unavailable for {path}")
    return result["data"]


markets = discover("hyperliquid.markets", 2)
book = discover("hyperliquid.book", 3)
rows = read(markets, kind="perp")["markets"]
print("Coin | Key | Best bid | Best ask | Spread (bps) | Source time (ms)")
for symbol in ("BTC", "ETH", "SOL"):
    keys = [m["key"] for m in rows if m["coin"] == symbol
            and m["kind"] == "perp" and m["dex"] == ""]
    if len(keys) != 1:
        print(symbol, "requires a unique native perpetual market")
        continue
    snapshot = read(book, kind="perp", market=keys[0])
    bids, asks = snapshot["levels"]
    if snapshot["coin"] != symbol or not bids or not asks:
        print(symbol, "has no matching two-sided snapshot")
        continue
    bid = max(Decimal(row["px"]) for row in bids)
    ask = min(Decimal(row["px"]) for row in asks)
    if not 0 < bid <= ask:
        print(symbol, "has an invalid or crossed book")
        continue
    spread_bps = 20000 * (ask - bid) / (ask + bid)
    print(symbol, keys[0], bid, ask, f"{spread_bps:.4f}", snapshot["time"], sep=" | ")
