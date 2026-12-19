"""Offline regression tests for Bitpont's Arbitrum GMX Singer stream."""

import json
import unittest
from unittest.mock import patch

from tap_bitpont import API, MARKETS, MAX_BYTES, TapBitpont, read_snapshot, records

NOW_MS = 1_700_000_000_123
ETH = "0x70d95587d40a2caf56bd97485ab3eec10bee6336"


def snapshot(**market_changes):
    market = {
        "available": True,
        "id": "eth",
        "symbol": "ETH/USD [WETH-USDC]",
        "address": ETH,
        "updatedAt": NOW_MS - 1000,
        "longInterest": "900719925474099300000000000000000001",
        "shortInterest": "900719925474099300000000000000000002",
    }
    market.update(market_changes)
    return {
        "resource": "gmx.markets",
        "state": "available",
        "freshness": "observed",
        "observedAt": NOW_MS,
        "pagination": None,
        "data": {"network": "arbitrum", "markets": [market]},
    }


class TapTests(unittest.TestCase):
    @patch("tap_bitpont.build_opener")
    def test_discovery_is_offline(self, opener):
        tap = TapBitpont(config={})
        self.assertEqual(list(tap.streams), ["gmx_open_interest"])
        stream = tap.streams["gmx_open_interest"]
        self.assertEqual(list(stream.primary_keys), ["network", "market_address", "updated_at"])
        self.assertEqual(stream.replication_method, "FULL_TABLE")
        opener.assert_not_called()

    @patch("tap_bitpont.build_opener")
    def test_public_get_once(self, opener):
        response = opener.return_value.open.return_value.__enter__.return_value
        response.status = 200
        response.read.return_value = json.dumps(snapshot()).encode()
        self.assertEqual(read_snapshot(), snapshot())
        opener.return_value.open.assert_called_once()
        request, = opener.return_value.open.call_args.args
        self.assertEqual(request.full_url, API)
        self.assertEqual(request.get_method(), "GET")
        self.assertIsNone(request.data)
        self.assertFalse(request.has_header("Authorization"))
        self.assertEqual(opener.return_value.open.call_args.kwargs["timeout"], 20)
        response.read.assert_called_once_with(MAX_BYTES + 1)

    @patch("tap_bitpont.build_opener")
    def test_rejects_bad_response(self, opener):
        response = opener.return_value.open.return_value.__enter__.return_value
        for status, body in [(206, b"{}"), (200, b"<!doctype html>"), (200, b" " * MAX_BYTES + b"0")]:
            response.status = status
            response.read.return_value = body
            with self.assertRaises(ValueError):
                read_snapshot()

    def test_raw_precision_and_timestamps(self):
        item = snapshot()
        row, = records(item, NOW_MS)
        market = item["data"]["markets"][0]
        self.assertEqual(row["long_interest_raw"], market["longInterest"])
        self.assertEqual(row["short_interest_raw"], market["shortInterest"])
        self.assertEqual(row["long_minus_short_raw"], "-1")
        self.assertEqual(row["observed_at"], "2023-11-14T22:13:20.123Z")
        self.assertEqual(row["updated_at"], "2023-11-14T22:13:19.123Z")
        self.assertEqual(row["market_url"], MARKETS + "eth/")

    def test_shares_round_and_sum_to_100_percent(self):
        for long, short, expected in [(0, 0, None), (0, 3, 0), (1, 2, 3333), (2, 0, 10000), (1, 19999, 1)]:
            row, = records(snapshot(longInterest=str(long), shortInterest=str(short)), NOW_MS)
            self.assertEqual(row["long_share_bps"], expected)
            self.assertEqual(row["short_share_bps"], None if expected is None else 10000 - expected)

    def test_unrecognized_market_cannot_set_an_external_link(self):
        for fields in ({"id": "//example.invalid"}, {"address": "0x" + "0" * 40}):
            row, = records(snapshot(**fields), NOW_MS)
            self.assertEqual(row["market_url"], MARKETS)

    def test_rejects_incomplete_response(self):
        for changes in ({"resource": "other"}, {"state": "error"}, {"freshness": "cached"},
                        {"pagination": {"next": 2}}, {"observedAt": NOW_MS - 300001}):
            with self.assertRaises(ValueError):
                records(snapshot() | changes, NOW_MS)
        for changes in ({"isPartial": True}, {"network": "other"}, {"markets": []}):
            item = snapshot()
            item["data"].update(changes)
            with self.assertRaises(ValueError):
                records(item, NOW_MS)

    def test_rejects_invalid_markets(self):
        for fields in ({"address": "0x0"}, {"symbol": ""}, {"available": False},
                       {"updatedAt": NOW_MS + 30001}, {"updatedAt": NOW_MS - 300001},
                       {"shortInterest": -1}, {"longInterest": "1e10"}, {"longInterest": "9" * 79}):
            with self.assertRaises(ValueError):
                records(snapshot(**fields), NOW_MS)

    def test_duplicate_addresses_fail_before_first_record(self):
        item = snapshot()
        duplicate = snapshot(address="0x" + ETH[2:].upper())
        item["data"]["markets"].extend(duplicate["data"]["markets"])
        stream = TapBitpont(config={}).streams["gmx_open_interest"]
        with patch("tap_bitpont.read_snapshot", return_value=item), \
                patch("tap_bitpont.time.time_ns", return_value=NOW_MS * 1_000_000):
            with self.assertRaisesRegex(ValueError, "Duplicate"):
                next(stream.get_records(None))
