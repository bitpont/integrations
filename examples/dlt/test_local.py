# /// script
# requires-python = ">=3.12"
# dependencies = ["dlt==1.33.0"]
# ///
"""Exercise dlt with generated pool identities. No Bitpont request."""
import unittest
from unittest.mock import patch

from orca_pools import PAIR, SOL, USDC, load_snapshot, rows


def sample():
    stamp = 1_800_000_000_000
    token0 = {"address": SOL, "decimals": 9}
    token1 = {"address": USDC, "decimals": 6}
    base = {"provider": "orca", "unavailable": False, "feePercent": 0.16,
            "token0": token0, "token1": token1}
    return {
        "resource": "solana-liquidity.pools", "state": "available", "freshness": "observed",
        "observedAt": stamp, "servedAt": stamp, "pagination": None,
        "data": {"at": stamp, "provider": "orca", "failures": [], "total": 2, "limited": False,
                 "pools": [
                     {**base, "feeKind": "Pool trade fee", "address": "A" * 44},
                     {**base, "feeKind": "Base trade fee; adaptive fees apply", "address": "B" * 44}
                 ]},
    }


class Catalog(unittest.TestCase):
    @patch("socket.socket.connect", side_effect=AssertionError("Unexpected network access"))
    def test_native_import_is_repeatable(self, connect):
        payload = sample()
        first = load_snapshot(payload)
        payload["data"]["pools"].reverse()
        self.assertEqual(load_snapshot(payload), first)
        self.assertEqual(len(first), 2)
        self.assertEqual([x["pool_fee_pct"] for x in first], [0.16, None])
        self.assertEqual([x["adaptive_base_pct"] for x in first], [None, 0.16])
        self.assertTrue(all(not x["partial"] and x["pair_url"] == PAIR for x in first))
        connect.assert_not_called()

    def test_unsupported_row_kept_without_rate(self):
        for unavailable, kind in [(True, "unavailable"), (False, "unrecognized")]:
            payload = sample()
            payload["data"]["pools"][0].update(unavailable=unavailable, feeKind="unknown")
            result = rows(payload)
            self.assertEqual(result[0]["fee_type"], kind)
            self.assertIsNone(result[0]["adaptive_base_pct"])
            self.assertIsNone(result[0]["pool_fee_pct"])
            self.assertTrue(all(x["partial"] for x in result))

    def test_partial_coverage_propagates(self):
        for change in (
            lambda p: p.update(state="partial"),
            lambda p: p.update(pagination={"next": "a"}),
            lambda p: p["data"].update(limited=True),
            lambda p: p["data"].update(total=10),
            lambda p: p["data"].update(failures=[{"reason": "unknown"}]),
        ):
            payload = sample()
            change(payload)
            self.assertTrue(all(x["partial"] for x in rows(payload)))

    def test_invalid_rate(self):
        for n in (False, "0.16", None, float("nan"), -1, 101):
            payload = sample()
            payload["data"]["pools"][1]["feePercent"] = n
            with self.assertRaises(ValueError):
                rows(payload)

    def test_reject_ambiguous_data(self):
        for change in (
            lambda p: p.update(state="unavailable"),
            lambda p: p.update(freshness="unknown"),
            lambda p: p.update(observedAt=None),
            lambda p: p["data"].update(provider="other"),
            lambda p: p["data"]["pools"][0].update(address="B" * 44),
            lambda p: p["data"]["pools"][1]["token0"].update(address=USDC),
            lambda p: p["data"]["pools"][1]["token1"].update(decimals=9),
        ):
            payload = sample()
            change(payload)
            with self.assertRaises(ValueError):
                rows(payload)


if __name__ == "__main__":
    unittest.main()
