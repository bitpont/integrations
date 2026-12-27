"""No network, credential, model or wallet needed."""

import io
import json
import unittest
from unittest.mock import patch

from coinbase_agentkit import Action, AgentKitConfig
from coinbase_agentkit.network import Network
from pydantic import ValidationError

import bitpont_bridge as bp


CHAIN = "evm:196"
TOKEN = {"chainId": CHAIN, "symbol": "USDC", "isNative": False, "decimals": 6,
         "address": "0xb6ceceab302e2e4948951ee7843fc24e92933061"}


def response(tokens, providers=None):
    return {"resource": "bridge.tokens", "state": "partial", "freshness": "unknown",
            "data": {"tokens": tokens, "unavailableProviders": providers or []}}


class Check(unittest.TestCase):
    def setUp(self):
        provider = bp.BitpontProvider()
        self.assertTrue(provider.supports_network(Network(protocol_family="evm", chain_id="42161")))
        config = AgentKitConfig(action_providers=[provider])
        self.assertIsNone(config.wallet_provider)
        self.action, = config.action_providers[0].get_actions()
        self.assertIsInstance(self.action, Action)

    def invoke(self, reply):
        with patch.object(bp, "read_tokens", return_value=reply):
            return json.loads(self.action.invoke({"chain_id": CHAIN}))

    def test_exact_contract_without_provider(self):
        result = self.invoke(response([TOKEN], [{"provider": "debridge"}]))
        self.assertEqual(result["contractStatus"], "matched")
        self.assertEqual(result["deBridge"], "reported-unavailable")
        self.assertTrue(result["partial"])
        self.assertFalse(result["quoteRequested"])
        self.assertEqual(result["pageForReview"],
                         "https://www.bitpont.com/bridge/arbitrum/usdc/evm-196/usdc/")

    def test_similar_ticker_does_not_match(self):
        result = self.invoke(response([{**TOKEN, "address": "0x" + "0" * 40}]))
        self.assertIsNone(result["pageForReview"])
        self.assertEqual(result["deBridge"], "unconfirmed")

    def test_cross_chain_and_conflicting_rows_stop(self):
        for change in [{"chainId": "evm:480"}, {"decimals": 18}, {"symbol": "USDC.e"},
                       {"isNative": True}]:
            with self.assertRaises(ValueError):
                self.invoke(response([TOKEN, {**TOKEN, **change}]))

    def test_repeated_contract_stops(self):
        with self.assertRaises(ValueError):
            self.invoke(response([TOKEN, TOKEN]))

    def test_arguments_rejected_before_io(self):
        with patch.object(bp, "read_tokens") as send:
            for args in [{}, {"chain_id": "evm:1"}, {"chain_id": CHAIN, "tool": "other"}]:
                with self.assertRaises(ValidationError):
                    self.action.invoke(args)
            send.assert_not_called()

    def test_mcp_scope_and_fixed_dispatch(self):
        for allowed in [False, True]:
            tool = {"name": bp.TOOL, "id": "bridge.tokens", "method": "GET",
                    "scope": "discovery:read", "publicAccess": allowed,
                    "annotations": {"readOnlyHint": True, "destructiveHint": False}}
            calls = []

            def send(req, timeout):
                self.assertEqual(req.full_url, "https://www.bitpont.com/api/v1/mcp?catalog=compact")
                self.assertFalse(req.has_header("Authorization"))
                body = json.loads(req.data)
                calls.append(body)
                results = {1: {"protocolVersion": bp.VERSION, "capabilities": {"tools": {}}},
                           2: {"structuredContent": tool}, 3: {"structuredContent": response([TOKEN])}}
                n = body.get("id")
                reply = io.BytesIO(json.dumps({"jsonrpc": "2.0", "id": n, "result": results.get(n)}).encode())
                reply.headers = {"Mcp-Session-Id": "fixture"}
                return reply

            with patch.object(bp, "build_opener") as client:
                client.return_value.open.side_effect = send
                if allowed:
                    self.action.invoke({"chain_id": CHAIN})
                    self.assertEqual(len(calls), 4)
                    self.assertEqual(calls[-1]["params"], {
                        "name": "bitpont_callTool", "arguments": {
                            "name": "bitpont_read_bridge_tokens",
                            "arguments": {"chainId": CHAIN, "q": "USDC"},
                        },
                    })
                else:
                    with self.assertRaises(ValueError):
                        self.action.invoke({"chain_id": CHAIN})
                    self.assertEqual(len(calls), 3)
