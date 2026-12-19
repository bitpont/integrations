"""Run with python3 test.py and jq 1.7+. No network requests or Langflow install."""
import json
import subprocess
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
QUERY = HERE / "lookup.jq"
FLOW = json.loads((HERE / "token-symbol-audit.json").read_text(encoding="utf-8"))
NODES = {n["data"]["type"]: n["data"]["node"]["template"] for n in FLOW["data"]["nodes"]}
SOURCE = NODES["APIRequest"]["url_input"]["value"]
TOKEN = dict(chainId="evm:5042", address="0x" + "ab" * 20,
             decimals=6, isNative=False, symbol="USDC")


def lookup(tokens, url=SOURCE, status=200):
    response = dict(resource="bridge.tokens", state="partial", freshness="unknown",
                    data=dict(tokens=tokens, isPartial=True))
    payload = dict(source=url, status_code=status, result=response)
    data = subprocess.run(["jq", "-e", "-f", str(QUERY)], input=json.dumps(payload),
                          capture_output=True, text=True, timeout=8, check=True)
    return json.loads(data.stdout)


class SymbolAudit(unittest.TestCase):
    def test_components(self):
        self.assertEqual(NODES["Operations"]["query"]["value"], QUERY.read_text().strip())
        self.assertEqual(NODES["APIRequest"]["method"]["value"], "GET")
        self.assertFalse(NODES["APIRequest"]["follow_redirects"]["value"])
        self.assertFalse(NODES["ChatOutput"]["should_store_message"]["value"])
        self.assertEqual(SOURCE, "https://www.bitpont.com/api/v1/read/bridge.tokens?chainId=evm%3A5042&q=USDC")

    def test_identity(self):
        result = lookup([TOKEN, dict(TOKEN, address="0x" + "AB" * 20),
                         dict(TOKEN, isNative=True, decimals=18), dict(TOKEN, symbol="USDC.e")])
        self.assertEqual((result["returned"], result["exact"], result["unique_count"]), (4, 3, 2))
        self.assertEqual(result["conflicts"], 0)
        self.assertEqual((result["coverage"], result["freshness"]), ("partial", "unknown"))

    def test_conflict(self):
        self.assertEqual(lookup([TOKEN, dict(TOKEN, decimals=18)])["conflicts"], 1)

    def test_exact_only(self):
        self.assertEqual(lookup([dict(TOKEN, symbol="usdc")])["unique_count"], 0)

    def test_reject_bad_metadata(self):
        for changes in (dict(address="invalid"), dict(chainId="evm:1"), dict(isNative=0),
                        dict(decimals=-1), dict(decimals="6"), dict(decimals=2.3)):
            with self.subTest(changes=changes), self.assertRaises(subprocess.CalledProcessError):
                lookup([dict(TOKEN, **changes)])

    def test_reject_bad_requests(self):
        for url, status in ((SOURCE + "&q=USD", 200), (SOURCE, 429),
                            (SOURCE.replace("www.bitpont.com", "example.org"), 200)):
            with self.subTest(url=url, status=status), self.assertRaises(subprocess.CalledProcessError):
                lookup([TOKEN], url, status)


if __name__ == "__main__":
    unittest.main()
