import unittest
from unittest.mock import patch
from urllib.error import HTTPError

import reserves


T = 1_800_000_000_000
A = "0x" + "a" * 40
B = "0x" + "b" * 40


def snapshot(block=9):
    row = dict(asset=A, symbol="TEST", liquidity="123456789012345678901", decimals=18,
               active=True, paused=False, frozen=False, borrowing=True)
    return dict(resource="sparklend.markets", state="available", freshness="observed",
                observedAt=T, servedAt=T, pagination=None,
                data=dict(network="ethereum", block=hex(block), rows=[row], at=T, unavailable=[]))


class Checks(unittest.TestCase):
    def test_exact_snapshot(self):
        row, = reserves.report(snapshot(), now_ms=T)["reserves"]
        self.assertEqual(row["liquidity"], "123.456789012345678901")
        self.assertTrue(row["market"].endswith("/" + A + "/"))
        self.assertIsNone(row["prior_flags"])
        self.assertIsNone(row["liquidity_change"])

    def test_flag_change_and_last_digit(self):
        doc = snapshot()
        doc["data"]["rows"][0].update(paused=True, liquidity="123456789012345678900")
        row, = reserves.report(doc, snapshot(8))["reserves"]
        self.assertEqual(row["comparison"], "flags_changed")
        self.assertFalse(row["prior_flags"]["paused"])
        self.assertTrue(row["flags"]["paused"])
        self.assertEqual(row["liquidity_change"], "-0.000000000000000001")

    def test_same_symbol_different_address(self):
        doc = snapshot()
        doc["data"]["rows"][0].update(asset=B, decimals=6, liquidity="1")
        before, after = reserves.report(doc, snapshot(8))["reserves"]
        self.assertEqual(before["comparison"], "only_in_baseline")
        self.assertIsNone(before["market"])
        self.assertEqual(after["comparison"], "only_in_latest")
        self.assertEqual(after["liquidity"], "0.000001")
        self.assertIsNone(after["liquidity_change"])

    def test_no_delta_for_changed_decimals(self):
        doc = snapshot()
        doc["data"]["rows"][0].update(decimals=0)
        row, = reserves.report(doc, snapshot(8))["reserves"]
        self.assertEqual(row["comparison"], "metadata_changed")
        self.assertIsNone(row["liquidity_change"])

    def test_ambiguous_or_malformed(self):
        for update in ({"asset": "0x" + "A" * 40}, {"asset": "../"}, {"paused": "false"},
                       {"decimals": True}, {"liquidity": "1.1"}, {"liquidity": str(2**256)}):
            doc = snapshot()
            rows = doc["data"]["rows"]
            rows.append({**rows[0], "asset": B, **update})
            with self.subTest(update=update), self.assertRaises(ValueError):
                reserves.report(doc)

    def test_wrong_network_partial_or_stale(self):
        for update in ({"data": {**snapshot()["data"], "network": "base"}},
                       {"state": "partial"}, {"freshness": "stale"}, {"partial": True},
                       {"pagination": {"next": "x"}}, {"observedAt": T - 120_001}):
            with self.subTest(update=update), self.assertRaises(ValueError):
                reserves.report({**snapshot(), **update})
        for now in (T - 5001, T + 120_001):
            with self.assertRaises(ValueError):
                reserves.report(snapshot(), now_ms=now)

    def test_incomplete_block(self):
        for change in ({"unavailable": [B]}, {"nextCursor": "20"}, {"at": T - 5000}):
            doc = snapshot()
            doc["data"].update(change)
            with self.subTest(change=change), self.assertRaises(ValueError):
                reserves.report(doc)

    def test_prevent_same_or_later_baseline(self):
        for block in (9, 10):
            with self.assertRaises(ValueError):
                reserves.report(snapshot(), snapshot(block))

    @patch("reserves.build_opener")
    def test_no_retries(self, opener):
        request = opener.return_value.open
        request.side_effect = HTTPError(reserves.API, 429, "Slow down", {"Retry-After": "60"}, None)
        with self.assertRaisesRegex(ValueError, "429, Retry-After 60"):
            reserves.fetch()
        request.assert_called_once()
        self.assertEqual(request.call_args.args[0].get_method(), "GET")


if __name__ == "__main__":
    unittest.main()
