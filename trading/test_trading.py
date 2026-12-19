import json
import os
import subprocess
import unittest
from decimal import Decimal
from pathlib import Path
from unittest.mock import patch

from trading import get_quote, matching_routes, QuoteUnavailable, search_tokens

HERE = Path(__file__).resolve().parent
SWAP = "swap-base-usdc-weth"
BRIDGE = "bridge-base-usdc-ethereum-usdc"
WALLET = json.loads((HERE.parent / "tests/fixtures.json").read_text())[SWAP]["data"]["wallet"]
run = subprocess.run


class StrategyTests(unittest.TestCase):
    def setUp(self):
        def replay(args, **opts):
            self.assertEqual(args[1:], [str(HERE / "worker.mjs")])
            expected = {"SystemRoot": os.environ["SystemRoot"]} if os.name == "nt" else {}
            self.assertEqual(opts["env"], expected)
            self.assertNotIn(WALLET, str(args))
            return run([args[0], "--import", (HERE / "offline.mjs").as_uri(), args[1]], **opts)
        mock = patch("trading.subprocess.run", side_effect=replay)
        mock.start()
        self.addCleanup(mock.stop)

    def test_exact_provider_floor(self):
        q = get_quote(SWAP, Decimal("100"), public_address=WALLET)
        self.assertNotIn(WALLET, json.dumps(q))
        self.assertEqual(len(matching_routes(q, "0.067396860943894328")), 2)
        self.assertEqual([r["name"] for r in matching_routes(q, Decimal("0.067396860943894329"))], ["LI.FI"])
        self.assertEqual(matching_routes(q, "0.067513759347091025"), [])
        with self.assertRaises(QuoteUnavailable):
            matching_routes(q, "0.01", now_ms=q["expiresAt"])

    def test_bridge_and_solana(self):
        q = get_quote(BRIDGE, "100")
        self.assertEqual(matching_routes(q, "98.9274")[0]["fee"], "0.4 USDC")
        self.assertIn("0.001 ETH", " ".join(q["notes"]))
        self.assertEqual(get_quote("swap-sol-usdc", "1")["rows"][0]["name"], "Jupiter")

    def test_worker_does_not_inherit_parent_settings(self):
        with patch.dict(os.environ, {"NODE_OPTIONS": "--invalid-option", "BITPONT_API_KEY": "test"}):
            self.assertEqual(get_quote("swap-sol-usdc", "1")["rows"][0]["name"], "Jupiter")

    def test_no_retry_or_address_fallback(self):
        with self.assertRaises(QuoteUnavailable) as error:
            get_quote(BRIDGE, "100", 99)
        self.assertEqual(error.exception.retry_after, 90)
        for args in [(SWAP, "100"), (BRIDGE, "100", 50, WALLET), ("swap-unknown", "1")]:
            with self.assertRaises(QuoteUnavailable):
                get_quote(*args)

    def test_no_floats_keys_or_command_injection(self):
        for args in [(BRIDGE, 1.0), (BRIDGE, "1e2"), (SWAP, "1", 50, "0x"+"1"*64),
                     ("swap-x; echo", "1"), (BRIDGE, Decimal("NaN")), (BRIDGE, "0")]:
            with self.assertRaises(ValueError):
                get_quote(*args)
        subprocess.run.assert_not_called()

    def test_widget_market_and_catalogue(self):
        usdc = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913"
        eth_usdc = "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48"
        results = search_tokens("bridge", "base", "USDC")
        self.assertIn(usdc, [t["address"].lower() for t in results["items"]])
        market = f"b~base~{usdc}~ethereum~{eth_usdc}"
        quote = get_quote(market, "100")
        self.assertEqual(quote["market"], market)
        self.assertEqual(quote["review_url"], "https://www.bitpont.com/bridge/base/usdc/ethereum/usdc/")
        self.assertEqual(matching_routes(quote, "98.9274")[0]["name"], "deBridge")
        with self.assertRaises(QuoteUnavailable):
            get_quote(market, "100", public_address=WALLET)

    def test_catalogue_search_rejects_unexpected_arguments_before_worker(self):
        for args in [("bridge", "base", "USDC", -1), ("swap", "base", "USDC", 0, 31),
                     ("swap", "base", "https://example.invalid")]:
            with self.assertRaises(ValueError):
                search_tokens(*args)
        subprocess.run.assert_not_called()
