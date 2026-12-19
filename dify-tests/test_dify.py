"""Offline checks for the Dify plugin. Run with Python 3.12 and dify/requirements.txt."""

import json
import sys
import unittest
from http.client import IncompleteRead
from pathlib import Path
from unittest.mock import patch

import yaml

PLUGIN = Path(__file__).resolve().parents[1] / 'dify'
sys.path.insert(0, str(PLUGIN))
from tools import usdc_route as route


SOURCE = "evm:42161"
DESTINATION = "evm:480"
SRC = "0xaf88d065e77c8cc2239327c5edb3a432268e5831"
DST = "0x79a02482a880bce3f13e09da970dc34db4cd24d1"
PATH = "/bridge/arbitrum/usdc/evm-480/usdc/"


def catalog():
    source = {"chainId": SOURCE, "address": SRC, "symbol": "USDC", "decimals": 6}
    destination = {**source, "chainId": DESTINATION, "address": DST}
    pair = {"from": source, "to": destination, "path": PATH}
    return {"resource": "agent.bridgeRouteSearch", "state": "available",
            "data": {"total": 1, "items": [pair], "nextOffset": None}}


class RouteTest(unittest.TestCase):
    def run_with(self, reply):
        with patch.object(route, 'read_catalog', return_value=reply) as read:
            result = route.lookup(SOURCE, DESTINATION)
            read.assert_called_once_with({"sourceNetwork": SOURCE, "destinationNetwork": DESTINATION,
                                          "from": SRC, "to": DST, "limit": 2})
            return result

    def test_select_options(self):
        definition = yaml.safe_load((PLUGIN / "tools/usdc_route.yaml").read_text())
        self.assertEqual(len(route.CONTRACTS), 7)
        self.assertEqual([p["name"] for p in definition["parameters"]], ["source", "destination"])
        for field in definition["parameters"]:
            self.assertTrue(field["required"])
            self.assertEqual(field["type"], "select")
            self.assertEqual(field["form"], "form")
            self.assertEqual([o["value"] for o in field["options"]], list(route.CONTRACTS))

    def test_bad_input_never_calls_api(self):
        with patch.object(route, 'read_catalog') as read:
            for src in (None, [], {}, 123, "evm:1", DESTINATION, "https://example.org"):
                self.assertEqual(route.lookup(src, DESTINATION)["status"], "invalid_input")
                self.assertEqual(route.lookup(DESTINATION, src)["status"], "invalid_input")
            read.assert_not_called()

    def test_listed(self):
        reply = catalog()
        reply["data"]["items"][0]["from"]["address"] = SRC.upper()
        result = self.run_with(reply)
        self.assertEqual(result["status"], "listed")
        self.assertEqual(result["route_url"], "https://www.bitpont.com" + PATH)
        self.assertEqual(result["freshness"], "unknown")

    def test_no_match(self):
        reply = catalog()
        reply["data"].update(items=[], total=0)
        result = self.run_with(reply)
        self.assertEqual(result["status"], "not_returned")
        self.assertIsNone(result["route_url"])

    def test_incomplete_or_ambiguous(self):
        for change in ({"state": "partial"}, {"data": None}, {"resource": "other"}):
            self.assertEqual(self.run_with({**catalog(), **change})["status"], "unverified")
        items = catalog()["data"]["items"]
        for change in ({"isPartial": True}, {"nextOffset": 2}, {"items": None}, {"total": True},
                       {"items": items * 2, "total": 2}, {"items": []}):
            reply = catalog()
            reply["data"].update(change)
            self.assertEqual(self.run_with(reply)["status"], "unverified")

    def test_identity_conflicts(self):
        for side in ("from", "to"):
            for change in ({"address": "0x" + "0" * 40}, {"symbol": "USDC.e"},
                           {"chainId": "evm:1"}, {"decimals": 18}):
                reply = catalog()
                reply["data"]["items"][0][side].update(change)
                self.assertEqual(self.run_with(reply)["status"], "unverified")

    def test_redirects_and_paths(self):
        self.assertIsNone(route.NoRedirect().redirect_request(None, 302, "", {}, "https://example.org"))
        for path in ("//example.org", PATH + "?x", "/bridge/evm-480/usdc/arbitrum/usdc/"):
            reply = catalog()
            reply["data"]["items"][0]["path"] = path
            result = self.run_with(reply)
            self.assertEqual(result["status"], "unverified")
            self.assertIsNone(result["route_url"])
            self.assertNotIn(path, result["message"])

    def test_fixed_api(self):
        with patch.object(route, 'build_opener') as opener:
            send = opener.return_value.open
            response = send.return_value.__enter__.return_value
            response.status = 200
            response.read.return_value = json.dumps(catalog()).encode()
            self.assertEqual(route.lookup(SOURCE, DESTINATION)["status"], "listed")
            send.assert_called_once()
            req = send.call_args.args[0]
            self.assertEqual(req.full_url, "https://www.bitpont.com/api/v1/agent/research/bridge-routes")
            self.assertEqual(req.get_method(), "POST")
            self.assertEqual(send.call_args.kwargs["timeout"], 18)
            self.assertFalse(req.has_header("Authorization"))
            self.assertEqual(json.loads(req.data), {"sourceNetwork": SOURCE, "destinationNetwork": DESTINATION,
                                                   "from": SRC, "to": DST, "limit": 2})

    def test_invalid_provider_response(self):
        for error in (TimeoutError("private"), ValueError("private"), IncompleteRead(b"private")):
            with patch.object(route, "read_catalog", side_effect=error):
                result = route.lookup(SOURCE, DESTINATION)
                self.assertEqual(result["status"], "unavailable")
                self.assertNotIn("private", result["message"])
                self.assertIsNone(result["route_url"])


if __name__ == "__main__":
    unittest.main()
