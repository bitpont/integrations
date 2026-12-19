"""Look up an exact directed USDC pair in Bitpont's public catalog."""

import json
from collections.abc import Generator
from http.client import HTTPException
from typing import Any
from urllib.request import HTTPRedirectHandler, Request, build_opener

from dify_plugin import Tool
from dify_plugin.entities.tool import ToolInvokeMessage

API = "https://www.bitpont.com/api/v1/agent/research/bridge-routes"
BROWSE = "https://www.bitpont.com/bridge/"
# Mainnet ERC-20 interfaces from Circle's USDC contract list, checked 2026-12-19.
# The 18-decimal native gas balance on Arc is a different representation.
CONTRACTS = {
    "evm:42161": "0xaf88d065e77c8cc2239327c5edb3a432268e5831",
    "evm:5042": "0x3600000000000000000000000000000000000000",
    "evm:81224": "0xd996633a415985dbd7d6d12f4a4343e31f5037cf",
    "evm:999": "0xb88339cb7199b77e23db6e890353e22632ba630f",
    "evm:9745": "0x2d661c89d812261039af9764eceaaee884f5f67f",
    "evm:480": "0x79a02482a880bce3f13e09da970dc34db4cd24d1",
    "evm:196": "0xb6ceceab302e2e4948951ee7843fc24e92933061",
}


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def read_catalog(body: dict) -> dict:
    request = Request(API, data=json.dumps(body).encode(), method="POST",
                      headers={"Content-Type": "application/json", "Accept": "application/json",
                               "User-Agent": "Bitpont-Dify/0.1.0"})
    with build_opener(NoRedirect()).open(request, timeout=18) as response:
        raw = response.read(65537)
        if response.status != 200 or len(raw) > 65536:
            raise ValueError("Invalid response")
        return json.loads(raw)


def matches(asset: object, chain: str) -> bool:
    return (isinstance(asset, dict) and asset.get("chainId") == chain
            and isinstance(asset.get("address"), str)
            and asset["address"].lower() == CONTRACTS[chain]
            and asset.get("symbol") == "USDC" and asset.get("decimals") == 6)


def segment(chain: str) -> str:
    return "arbitrum" if chain == "evm:42161" else chain.replace(":", "-")


def lookup(source: object, destination: object) -> dict:
    if (not isinstance(source, str) or source not in CONTRACTS
            or not isinstance(destination, str) or destination not in CONTRACTS
            or source == destination):
        return {"status": "invalid_input", "route_url": None,
                "message": "Choose two different networks from the lists."}

    query = {"sourceNetwork": source, "destinationNetwork": destination,
             "from": CONTRACTS[source], "to": CONTRACTS[destination], "limit": 2}
    result = {"source": source, "destination": destination, "source_contract": query["from"],
              "destination_contract": query["to"], "route_url": None, "freshness": "unknown"}
    try:
        reply = read_catalog(query)
    except (OSError, HTTPException, ValueError, RecursionError):
        return {**result, "status": "unavailable", "message": f"Catalog unavailable. Check manually at {BROWSE}"}

    # Fail closed on partial, paginated, ambiguous or inconsistent replies.
    rejected = {**result, "status": "unverified",
                "message": f"No unique, verified catalog result. Check manually at {BROWSE}"}
    if (not isinstance(reply, dict) or reply.get("resource") != "agent.bridgeRouteSearch"
            or reply.get("state") != "available" or not isinstance(reply.get("data"), dict)):
        return rejected
    data = reply["data"]
    items = data.get("items")
    if (data.get("isPartial", False) is not False or "nextOffset" not in data
            or data["nextOffset"] is not None or not isinstance(items, list)
            or type(data.get("total")) is not int or data["total"] != len(items) or len(items) > 1):
        return rejected
    if reply.get("freshness") in ("fresh", "stale", "observed"):
        result["freshness"] = reply["freshness"]
    if not items:
        return {**result, "status": "not_returned",
                "message": f"No exact pair was returned. Check manually at {BROWSE}"}

    item = items[0]
    path = f"/bridge/{segment(source)}/usdc/{segment(destination)}/usdc/"
    if (not isinstance(item, dict) or not matches(item.get("from"), source)
            or not matches(item.get("to"), destination) or item.get("path") != path):
        return rejected
    url = "https://www.bitpont.com" + path
    return {**result, "status": "listed", "route_url": url,
            "message": f"USDC pair listed. Availability and fees are unconfirmed. Review at {url}"}


class USDCRoute(Tool):
    def _invoke(self, tool_parameters: dict[str, Any]) -> Generator[ToolInvokeMessage, None, None]:
        result = lookup(tool_parameters.get("source"), tool_parameters.get("destination"))
        yield self.create_json_message(result)
        yield self.create_text_message(result["message"])
