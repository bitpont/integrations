"""Two read-only examples for Bitpont, a LiMiT product.

Run with Python 3.10+ and the standard library. No wallet or API key needed.
https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/
https://www.bitpont.com/developers/api-reference/
"""
from datetime import datetime, timezone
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


def eth_expiries():
    """Read the expiry timestamp directly and convert it to UTC."""
    item = discover("options.contracts", "/api/v1/read/options.contracts")
    page = 1
    print("ETH option contracts, first two pages")
    for _ in range(2):
        data = read(item["path"], currency="ETH", limit=3, page=page)
        if data["currency"] != "ETH" or data["page"] != page:
            raise ValueError("Unexpected currency or page.")
        for row in data["items"]:
            details = row["option_details"]
            expiry = datetime.fromtimestamp(details["expiry"], tz=timezone.utc)
            print(row["instrument_name"], expiry.isoformat(),
                  details["option_type"], Decimal(details["strike"]))
        page = data.get("nextPage")
        if not page:
            break


def etherlink_pair():
    """Match the exact stXTZ contract and direction through both interfaces."""
    item = discover("swapPairBrowser", "/api/v1/agent/discovery/swap-pairs")
    if item["name"] != "bitpont_swapPairBrowser" or item["access"] != "read-only":
        raise ValueError("Unexpected MCP tool.")
    native = "0x" + "0" * 40
    stxtz = "0x01f07f4d78d47a64f4c3b2b65f513f15be6e1854"
    params = {"network": "etherlink", "anchor": stxtz, "direction": "to"}
    rest = read(item["path"], **params)
    mcp = tool("bitpont_callTool", {
        "name": item["name"],
        "arguments": params,
        "response": {"responseMode": "full", "maxBytes": 100000},
    })

    def lookup(data):
        if data["chainId"] != "evm:42793" or not data["requiresLiveQuote"]:
            raise ValueError("Network or quote requirements have changed.")
        for row in data["items"]:
            if (row["from"]["address"].lower() == native
                    and row["to"]["address"].lower() == stxtz):
                return row["workspace"], row["from"]["decimals"], row["to"]["decimals"]
        raise LookupError("The requested direction was absent from the returned page.")

    workspace, sell_decimals, buy_decimals = lookup(rest)
    if (workspace, sell_decimals, buy_decimals) != lookup(mcp["data"]):
        raise ValueError("The two responses do not agree.")
    print("Etherlink XTZ to stXTZ, decimals", sell_decimals, buy_decimals)
    print("REST and MCP agree. A live quote is still required.", BASE + workspace)


if __name__ == "__main__":
    rpc("initialize", {"protocolVersion": "2025-06-18", "capabilities": {},
                       "clientInfo": {"name": "bitpont-read-examples", "version": "1.0"}})
    rpc("notifications/initialized", {})
    eth_expiries()
    etherlink_pair()
