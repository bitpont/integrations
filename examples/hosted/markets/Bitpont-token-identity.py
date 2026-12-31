"""Token identity across networks · Bitpont API and MCP

Run with Python 3.10+ using only the standard library.
    python Bitpont-token-identity.py

Hosted MCP guide: https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/
HTTP reference: https://www.bitpont.com/developers/api-reference/
The public searches cover a subset of providers. Counts are observations
at query time, not evidence that any token is authentic or bridgeable.
"""

import json
from urllib.parse import urlencode
from urllib.request import Request, urlopen

BASE = "https://www.bitpont.com"
MCP = BASE + "/api/v1/mcp"
HEADERS = {"User-Agent": "Bitpont-Token-Identity/1.0 (+https://www.bitpont.com/bridge/)"}
NETWORKS = ("evm:1", "evm:8453", "evm:42161", "solana:mainnet")


def rpc(method, params, req_id=None):
    """Send an MCP request or notification to the hosted endpoint."""
    msg = {"jsonrpc": "2.0", "method": method, "params": params}
    if req_id is not None:
        msg["id"] = req_id
    headers = {
        **HEADERS,
        "Accept": "application/json, text/event-stream",
        "Content-Type": "application/json",
    }
    req = Request(MCP, data=json.dumps(msg).encode(), headers=headers)
    with urlopen(req, timeout=30) as response:
        if req_id is None:
            return
        if response.headers.get_content_type() == "text/event-stream":
            doc = None
            for line in response:
                if line.startswith(b"data:") and line[5:].strip():
                    event = json.loads(line[5:])
                    if event.get("id") == req_id:
                        doc = event
                        break
            if doc is None:
                raise RuntimeError("No matching MCP response in the stream")
        else:
            doc = json.load(response)
    if "error" in doc:
        raise RuntimeError(doc["error"])
    return doc["result"]


def discover():
    rpc("initialize", {
        "protocolVersion": "2025-06-18", "capabilities": {},
        "clientInfo": {"name": "token-identity", "version": "1.0"},
    }, 1)
    rpc("notifications/initialized", {})
    catalog = rpc("tools/call", {
        "name": "bitpont_discoverTools",
        "arguments": {"q": "bridge.tokens", "limit": 10},
    }, 2)
    if not catalog.get("isError"):
        for tool in catalog.get("structuredContent", {}).get("tools", []):
            if (tool.get("method"), tool.get("path")) == ("GET", "/api/v1/read/bridge.tokens"):
                return tool["path"]
    raise RuntimeError("Discovery did not return the expected public read operation")


def search(path, chain_id, symbol):
    query = urlencode({"chainId": chain_id, "q": symbol})
    request = Request(BASE + path + "?" + query, headers=HEADERS)
    with urlopen(request, timeout=30) as response:
        payload = json.load(response)
    if payload.get("state") not in {"available", "partial"}:
        raise ValueError(f"{chain_id} has no usable data")
    return payload


def token_key(token):
    """EVM hexadecimal addresses are case-insensitive. Solana mint addresses are not."""
    network = token["chainId"]
    address = token["address"]
    return network, address.lower() if network.startswith("evm:") else address


def exact_matches(rows, chain, symbol):
    return {
        token_key(token) for token in rows
        if token.get("symbol") == symbol and token.get("chainId") == chain
        and token.get("address") and not token.get("isNative")
    }


def main():
    path = discover()
    print("MCP discovery returned GET", path)
    print(f"{'Network':<17} {'State':<12} {'Rows':>6} {'Distinct USDC addresses':>26}")
    observed = set()
    for chain in NETWORKS:
        result = search(path, chain, "USDC")
        rows = result["data"]["tokens"]
        identities = exact_matches(rows, chain, "USDC")
        state = "partial" if result["data"].get("isPartial") else result["state"]
        print(f"{chain:<17} {state:<12} {len(rows):>6} {len(identities):>26}")
        observed.update(identities)
    print(f"Distinct network and address pairs across these responses: {len(observed)}")
    print("A partial result covers a subset of providers. Symbol equality does not prove authenticity.")


if __name__ == "__main__":
    main()
