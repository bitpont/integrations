"""Offline contract checks for the CLI, the Tools method and the distributed archive."""

import asyncio
import importlib.util
import json
import subprocess
import sys
import time
import unittest
from unittest.mock import patch
from zipfile import ZipFile

from pack import ARCHIVE, FILES, ROOT

script = FILES["scripts/quote.py"]
spec = importlib.util.spec_from_file_location("bitpont_tool", script)
tool = importlib.util.module_from_spec(spec)
spec.loader.exec_module(tool)
SOL = "So11111111111111111111111111111111111111112"
USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"


def fixture():
    return {
        "state": "available", "resource": "agent.solQuote", "servedAt": time.time_ns() // 1_000_000,
        "data": {
            "inputMint": SOL, "outputMint": USDC, "amount": "10000000", "slippageBps": 50,
            "submitted": False, "feeReady": True, "outAmount": "996000", "minOut": "991020",
            "fee": {"amount": "4000", "mint": USDC, "side": "output", "bps": 40,
                    "feeBps": 40, "amountSource": "provider"},
        },
    }


class Quotes(unittest.TestCase):
    def test_tool_request(self):
        with patch.object(tool.http.client, "HTTPSConnection") as https:
            response = https.return_value.getresponse.return_value
            response.status = 200
            response.read.return_value = json.dumps(fixture()).encode()
            answer = json.loads(asyncio.run(tool.Tools().get_solana_swap_quote("SOL", "0.01")))
            https.assert_called_once_with("www.bitpont.com", timeout=10)
            method, path, body, _ = https.return_value.request.call_args.args
            self.assertEqual((method, path), ("POST", "/api/v1/agent/swap/solana/quote"))
            self.assertEqual(json.loads(body), {
                "inputMint": SOL, "outputMint": USDC, "amount": "10000000", "slippageBps": 50,
            })
            https.return_value.close.assert_called_once()
        self.assertEqual(answer["estimated_receive"], "0.996 USDC")
        self.assertEqual(answer["minimum_receive"], "0.99102 USDC")
        self.assertEqual(answer["quoted_fee"], "0.004 USDC")
        self.assertEqual(answer["review"], "https://www.bitpont.com/swap/sol/usdc/")

    def test_reverse_direction(self):
        reply = fixture()
        reply["data"].update(inputMint=USDC, outputMint=SOL, amount="10000001")
        reply["data"]["fee"]["mint"] = SOL
        with patch.object(tool, "_request", return_value=reply):
            answer = tool._estimate("USDC", "10.000001")
        self.assertEqual(answer["estimated_receive"], "0.000996 SOL")
        self.assertEqual(answer["review"], "https://www.bitpont.com/swap/usdc/sol/")

    def test_exact_input(self):
        reply = fixture()
        reply["data"]["amount"] = "9007199254740993"
        with patch.object(tool, "_request", return_value=reply):
            self.assertEqual(tool._estimate("SOL", "9007199.254740993")["sell"], "9007199.254740993 SOL")

    def test_invalid_inputs_stay_local(self):
        with patch.object(tool, "_request") as send:
            for value in ["0", True, -1, "1e2", "0.0000001", "18446744073709.551616", "1\n"]:
                self.assertIn("error", tool._estimate("USDC", value))
            self.assertIn("error", tool._estimate("USDT", "1"))
            send.assert_not_called()

    def test_unavailable_or_inconsistent(self):
        for key, value in [
            ("outputMint", SOL), ("amount", "1"), ("minOut", "991019"), ("minOut", "996001"),
            ("feeReady", False), ("submitted", True), ("expiresAt", 1), ("stale", True),
            ("fee", dict(fixture()["data"]["fee"], amount="1")), ("outAmount", "1e7"),
        ]:
            response = fixture()
            response["data"][key] = value
            with self.subTest(key=key), patch.object(tool, "_request", return_value=response):
                self.assertIn("error", tool._estimate("SOL", "0.01"))
        for response in [None, dict(fixture(), servedAt=1), dict(fixture(), state="partial")]:
            with patch.object(tool, "_request", return_value=response):
                self.assertIn("error", tool._estimate("SOL", "0.01"))

    def test_network_failure(self):
        with patch.object(tool.http.client, "HTTPSConnection") as https:
            connection = https.return_value
            for status in (206, 302, 429):
                connection.getresponse.return_value.status = status
                self.assertIn("error", tool._estimate("SOL", "0.01"))
            connection.request.side_effect = TimeoutError
            self.assertIn("error", tool._estimate("SOL", "0.01"))
            self.assertEqual(connection.close.call_count, 4)

    def test_cli_failure_has_no_quote(self):
        result = subprocess.run([sys.executable, "-I", str(script), "SOL", "-1"], capture_output=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(result.stdout, b"")
        self.assertIn(b"positive", result.stderr)

    def test_archive_matches_reviewed_files(self):
        with ZipFile(ARCHIVE) as archive:
            self.assertEqual(archive.namelist(), [f"{ROOT.name}/{name}" for name in FILES])
            for name, path in FILES.items():
                self.assertEqual(archive.read(f"{ROOT.name}/{name}"), path.read_text(encoding="utf-8").encode())


if __name__ == "__main__":
    unittest.main()
