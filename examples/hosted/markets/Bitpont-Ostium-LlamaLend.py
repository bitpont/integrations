"""BTC/USD quotes and LlamaLend vault identity. Two read-only examples for Bitpont, a LiMiT product.

Run with Python 3.10+ and the standard library. No wallet or API key needed.
https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/
https://www.bitpont.com/developers/api-reference/
"""
from datetime import datetime, timezone
from collections import defaultdict
from decimal import Decimal
import itertools
import json
from urllib.parse import urlencode
from urllib.request import Request, urlopen

BASE = "https://www.bitpont.com"
HEADERS = {"User-Agent": "Bitpont-Read-Examples/1.0 (+https://www.bitpont.com/developers/)"}
IDS = itertools.count(1)


def rpc(method, params):
    msg = {"jsonrpc": "2.0", "method": method, "params": params}
    if not method.startswith("notifications/"):
        msg["id"] = next(IDS)
    req = Request(
        BASE + "/api/v1/mcp",
        data=json.dumps(msg).encode(),
        headers={**HEADERS, "Accept": "application/json, text/event-stream",
                 "Content-Type": "application/json"},
    )
    with urlopen(req, timeout=30) as res:
        if "id" not in msg:
            return
        if "text/event-stream" in res.headers.get("Content-Type", ""):
            for line in res:
                if line.startswith(b"data:"):
                    doc = json.loads(line[5:])
                    if doc.get("id") == msg["id"]:
                        break
            else:
                raise RuntimeError("The server did not return an MCP result.")
        else:
            doc = json.load(res)
    if "error" in doc:
        raise RuntimeError(doc["error"])
    return doc["result"]


def tool(name, arguments):
    result = rpc("tools/call", {"name": name, "arguments": arguments})
    if result.get("isError"):
        raise RuntimeError(result["content"])
    return result["structuredContent"]


def discover(query, expected_path):
    found = tool("bitpont_discoverTools", {"q": query, "limit": 5})
    for item in found["tools"]:
        if item["method"] == "GET" and item["path"] == expected_path:
            return item
    raise LookupError(f"Could not verify {expected_path} in the MCP catalog.")


def read(path, **params):
    req = Request(BASE + path + "?" + urlencode(params), headers=HEADERS)
    with urlopen(req, timeout=30) as res:
        response = json.load(res)
    if response.get("state") != "available":
        raise RuntimeError(f"No data for {path}")
    return response["data"]


def btc_quote():
    """Only print BTC/USD when the quote is current and the spread is valid."""
    quote = read("/api/v1/read/ostium.quote", pairId=0)["quote"]
    if (quote.get("from"), quote.get("to")) != ("BTC", "USD"):
        raise ValueError("Unexpected pair")
    if quote.get("stale") is not False or quote.get("open") is not True:
        print("BTC/USD quote is stale or the market is closed.")
        return
    bid, ask = (Decimal(str(quote[key])) for key in ("bid", "ask"))
    if not (bid.is_finite() and ask.is_finite() and 0 < bid <= ask):
        raise ValueError("Invalid bid or ask")
    when = datetime.fromtimestamp(quote["time"], tz=timezone.utc)
    print(f"Ostium BTC/USD at {when.isoformat()}")
    print(f"Bid {bid:.2f} USD, ask {ask:.2f} USD, spread {ask - bid:.2f} USD")


def vaults():
    """Discover the route over MCP, then check the first page of market data."""
    item = discover("llamalend.markets", "/api/v1/read/llamalend.markets")
    if item.get("walletRequired") is not False or item.get("access") != "read-only":
        raise RuntimeError("The operation is no longer a public read.")
    print("MCP discovery returned", item["method"], item["path"])
    grouped = defaultdict(dict)
    for row in read(item["path"])["rows"]:
        pair = row["asset"]["symbol"], row["collateral"]["symbol"]
        grouped[pair][row["vault"]] = row["collateral"]["address"]
    print("LlamaLend vaults on the returned page")
    for (asset, collateral), entries in grouped.items():
        print(f"Loan {asset}, collateral {collateral}, distinct vaults {len(entries)}")
        for vault, token in entries.items():
            print(f"  Vault {vault}  Collateral token {token}")
    print("Compare vault and token addresses on the same chain before using a symbol.")


if __name__ == "__main__":
    btc_quote()
    rpc("initialize", {"protocolVersion": "2025-06-18", "capabilities": {},
                       "clientInfo": {"name": "bitpont-read-examples", "version": "1.0"}})
    rpc("notifications/initialized", {})
    vaults()
