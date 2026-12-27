"""One wallet-free Coinbase AgentKit action for Bitpont's public token directory."""

import argparse
import json
from typing import Literal
from urllib.request import HTTPRedirectHandler, Request, build_opener

from coinbase_agentkit import Action, ActionProvider
from pydantic import BaseModel, ConfigDict

MCP = "https://www.bitpont.com/api/v1/mcp?catalog=compact"
VERSION = "2025-11-25"
TOOL = "bitpont_read_bridge_tokens"
# Circle mainnet USDC ERC-20 references, checked 2026-12-19.
# https://developers.circle.com/stablecoins/usdc-contract-addresses
CONTRACTS = {
    "evm:196": "0xb6ceceab302e2e4948951ee7843fc24e92933061",  # X Layer
    "evm:480": "0x79a02482a880bce3f13e09da970dc34db4cd24d1",  # World Chain
    "evm:5042": "0x3600000000000000000000000000000000000000",  # Arc
}


class Destination(BaseModel):
    """X Layer (196), World Chain (480) or Arc (5042), starting on Arbitrum."""

    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)
    chain_id: Literal["evm:196", "evm:480", "evm:5042"]


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def read_tokens(chain):
    client = build_opener(NoRedirect())
    headers = {
        "Content-Type": "application/json", "Accept": "application/json, text/event-stream",
        "User-Agent": "bitpont-agentkit-usdc/1.0.0 (+https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/)",
    }

    def rpc(number, method, params):
        body = {"jsonrpc": "2.0", "method": method, "params": params}
        if number is not None:
            body["id"] = number
        req = Request(MCP, data=json.dumps(body).encode(), headers=headers)
        with client.open(req, timeout=25) as response:
            if number is None:
                return
            message = json.load(response)
            result = message.get("result")
            if (message.get("jsonrpc") != "2.0" or message.get("id") != number
                    or "error" in message or not isinstance(result, dict) or result.get("isError")):
                raise ValueError("Invalid Bitpont MCP response")
            session = response.headers.get("Mcp-Session-Id")
            if number == 1 and session:
                headers["Mcp-Session-Id"] = session
            return result

    hello = rpc(1, "initialize", {
        "protocolVersion": VERSION, "capabilities": {},
        "clientInfo": {"name": "bitpont-agentkit-usdc", "version": "1.0.0"},
    })
    if hello.get("protocolVersion") != VERSION or "tools" not in hello.get("capabilities", {}):
        raise ValueError("Unsupported MCP capabilities")
    headers["MCP-Protocol-Version"] = VERSION
    rpc(None, "notifications/initialized", {})
    tool = rpc(2, "tools/call", {
        "name": "bitpont_getTool", "arguments": {"name": TOOL},
    })["structuredContent"]
    flags = tool.get("annotations", {})
    if (tool.get("name") != TOOL or tool.get("id") != "bridge.tokens"
            or tool.get("scope") != "discovery:read" or tool.get("method") != "GET"
            or tool.get("publicAccess") is not True or flags.get("readOnlyHint") is not True
            or flags.get("destructiveHint") is not False):
        raise ValueError("Expected the public read-only bridge token tool")
    return rpc(3, "tools/call", {
        "name": "bitpont_callTool",
        "arguments": {"name": TOOL, "arguments": {"chainId": chain, "q": "USDC"}},
    })["structuredContent"]


def inspect_usdc(args):
    chain = Destination.model_validate(args).chain_id
    address = CONTRACTS[chain]
    result = read_tokens(chain)
    if result.get("resource") != "bridge.tokens" or result.get("state") not in ("available", "partial"):
        raise ValueError("Bitpont token data unavailable")
    data = result["data"]
    tokens = data.get("tokens")
    if not isinstance(tokens, list) or not all(
        isinstance(t, dict) and t.get("chainId") == chain and isinstance(t.get("address"), str)
        for t in tokens
    ):
        raise ValueError("Unexpected token data or destination")
    rows = [t for t in tokens if t["address"].lower() == address]
    if len(rows) > 1:
        raise ValueError("Duplicate USDC contract in token directory")
    if any(t.get("symbol") != "USDC" or t.get("decimals") != 6 or t.get("isNative") is not False
           for t in rows):
        raise ValueError("Conflicting USDC metadata")
    # Absence from the unavailable list never establishes quote availability.
    unavailable = data.get("unavailableProviders", [])
    if not isinstance(unavailable, list) or not all(
        isinstance(p, dict) and isinstance(p.get("provider"), str) for p in unavailable
    ):
        raise ValueError("Invalid provider data")
    blocked = any(p["provider"].lower() == "debridge" for p in unavailable)
    return json.dumps({
        "from": "evm:42161", "to": chain, "expectedContract": address,
        "contractStatus": "matched" if rows else "not-returned",
        "deBridge": "reported-unavailable" if blocked else "unconfirmed",
        "partial": result["state"] == "partial" or data.get("isPartial") is True,
        "freshness": "observed" if result.get("freshness") == "observed" else "unknown",
        "quoteRequested": False,
        "pageForReview": (
            "https://www.bitpont.com/bridge/arbitrum/usdc/" + chain.replace(":", "-") + "/usdc/"
            if rows else None
        ),
    })


class BitpontProvider(ActionProvider):
    def __init__(self):
        super().__init__("bitpont", [])

    def supports_network(self, network):
        return network.chain_id == "42161"

    def get_actions(self, wallet_provider=None):
        # Expose only the read action. Never inspect a wallet or register a generic MCP dispatcher.
        return [Action(
            name="bitpont_check_usdc_destination",
            description="Check USDC and deBridge coverage from Arbitrum to X Layer (evm:196), "
                        "World Chain (evm:480) or Arc (evm:5042). No quote or transaction.",
            args_schema=Destination,
            invoke=inspect_usdc,
        )]


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--live", choices=CONTRACTS, metavar="CHAIN_ID")
    args = cli.parse_args()
    action, = BitpontProvider().get_actions()
    if args.live:
        print(action.invoke({"chain_id": args.live}))
    else:
        print(json.dumps(action.args_schema.model_json_schema(), indent=2))
