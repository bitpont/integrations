"""Find Jupiter Lend markets that accept Marinade mSOL as the sole collateral.

Python 3, standard library only. Two public, read-only API calls after MCP discovery.
Setup: https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/
Reference: https://www.bitpont.com/developers/api-reference/
"""
import json
from urllib.request import Request, urlopen

HEADERS = {"User-Agent":"Bitpont-Solana-Market-Check/1.0 (+https://www.bitpont.com/earn/solana/borrow/)"}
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
                   "clientInfo":{"name":"solana-market-check","version":"1.0"}}, 1)
rpc("notifications/initialized", {})

def read_resource(name, call_id):
    catalog = rpc("tools/call", {"name": "bitpont_discoverTools",
                               "arguments": {"q": name, "limit": 10}}, call_id)
    if catalog.get("isError"):
        raise RuntimeError(catalog["content"])
    path = "/api/v1/read/" + name
    if not any(t["method"] == "GET" and t["path"] == path
               for t in catalog["structuredContent"]["tools"]):
        raise RuntimeError(f"No public read found for {name}")
    with urlopen(Request(BASE + path, headers=HEADERS), timeout=30) as resp:
        body = json.load(resp)
    if body.get("state") != "available" or body.get("resource") != name:
        raise RuntimeError(f"{name} unavailable")
    return body["data"]


marinade = read_resource("marinade.state", 2)
markets = read_resource("jupiter-lending.vaults", 3)
mint = marinade["mint"]
print("Marinade mint", mint)
print("Vault ID | Collateral | Debt | Vault address")
matched = 0
for vault in markets["vaults"]:
    assets = vault["collateralAssets"]
    if (vault["registeredMarket"] and len(assets) == 1
            and assets[0]["mint"] == mint and not vault["smartCol"]):
        print(vault["id"], vault["collateral"], vault["debt"],
              vault["vaultAddress"], sep=" | ")
        matched += 1
print(f"{matched} matching vaults out of {len(markets['vaults'])} returned")
