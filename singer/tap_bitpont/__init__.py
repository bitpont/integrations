"""One read-only Arbitrum GMX market snapshot per tap invocation."""

from __future__ import annotations

import json
import re
import time
from datetime import datetime, timezone
from typing import Any
from urllib.request import HTTPRedirectHandler, Request, build_opener

from singer_sdk import Stream, Tap
from singer_sdk import typing as th

API = "https://www.bitpont.com/api/v1/read/gmx.markets"
MARKETS = "https://www.bitpont.com/perps/arbitrum/"
MAX_BYTES = 1_048_576
MARKET_SLUGS = {
    "0x70d95587d40a2caf56bd97485ab3eec10bee6336": "eth",
    "0x47c031236e19d024b42f8ae6780e44a573170703": "btc",
}


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def read_snapshot() -> dict:
    request = Request(API, headers={"Accept": "application/json", "User-Agent": "tap-bitpont/0.1.0"})
    with build_opener(_NoRedirect()).open(request, timeout=20) as response:
        payload = response.read(MAX_BYTES + 1)
        if response.status != 200 or len(payload) > MAX_BYTES:
            raise ValueError("Invalid GMX response status or size")
        return json.loads(payload)


def utc(value: int, now_ms: int) -> str:
    if type(value) is not int or value <= 0 or not -30_000 <= now_ms - value <= 300_000:
        raise ValueError("Missing or stale GMX timestamp")
    seconds, millis = divmod(value, 1000)
    when = datetime.fromtimestamp(seconds, tz=timezone.utc).replace(microsecond=millis * 1000)
    return when.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def records(snapshot: dict, now_ms: int) -> list[dict]:
    """Validate the entire snapshot before emitting any record."""
    if (not isinstance(snapshot, dict) or snapshot.get("resource") != "gmx.markets"
            or snapshot.get("state") != "available" or snapshot.get("freshness") != "observed"
            or snapshot.get("pagination") is not None):
        raise ValueError("Expected an observed, complete GMX snapshot")
    data = snapshot.get("data")
    if (not isinstance(data, dict) or data.get("network") != "arbitrum"
            or data.get("isPartial", False) is not False
            or not isinstance(data.get("markets"), list) or not data["markets"]):
        raise ValueError("Missing or incomplete Arbitrum markets")
    observed_at = utc(snapshot.get("observedAt"), now_ms)
    addresses = set()
    rows = []
    for market in data["markets"]:
        if not isinstance(market, dict) or market.get("available") is not True:
            raise ValueError("GMX market unavailable")
        address = market.get("address")
        if not isinstance(address, str) or not re.fullmatch(r"0x[0-9a-fA-F]{40}", address):
            raise ValueError("Invalid GMX market address")
        address = address.lower()
        if address in addresses:
            raise ValueError("Duplicate GMX market address")
        addresses.add(address)
        symbol = market.get("symbol")
        if not isinstance(symbol, str) or not symbol.strip() or len(symbol) > 120 or not symbol.isprintable():
            raise ValueError("Invalid GMX market label")
        long_raw, short_raw = market.get("longInterest"), market.get("shortInterest")
        if any(not isinstance(v, str) or not re.fullmatch(r"[0-9]{1,78}", v)
               for v in (long_raw, short_raw)):
            raise ValueError("Expected raw decimal strings for GMX interest")
        long, short = int(long_raw), int(short_raw)
        total = long + short
        # Integer arithmetic avoids rounding the source amounts through a floating-point type.
        long_bps = (long * 10_000 + total // 2) // total if total else None
        slug = MARKET_SLUGS.get(address)
        url = MARKETS + slug + "/" if slug and market.get("id") == slug else MARKETS
        rows.append({
            "network": "arbitrum",
            "market_address": address,
            "symbol": symbol,
            "market_url": url,
            "observed_at": observed_at,
            "updated_at": utc(market.get("updatedAt"), now_ms),
            "long_interest_raw": long_raw,
            "short_interest_raw": short_raw,
            "long_minus_short_raw": str(long - short),
            "long_share_bps": long_bps,
            "short_share_bps": 10_000 - long_bps if total else None,
        })
    return rows


class GMXOpenInterest(Stream):
    name = "gmx_open_interest"
    primary_keys = ["network", "market_address", "updated_at"]
    schema = th.PropertiesList(
        th.Property("network", th.StringType, required=True),
        th.Property("market_address", th.StringType, required=True),
        th.Property("symbol", th.StringType, required=True),
        th.Property("market_url", th.StringType, required=True),
        th.Property("observed_at", th.DateTimeType, required=True),
        th.Property("updated_at", th.DateTimeType, required=True),
        th.Property("long_interest_raw", th.StringType, required=True),
        th.Property("short_interest_raw", th.StringType, required=True),
        th.Property("long_minus_short_raw", th.StringType, required=True),
        th.Property("long_share_bps", th.IntegerType),
        th.Property("short_share_bps", th.IntegerType),
    ).to_dict()

    def get_records(self, context: dict | None):
        snapshot = read_snapshot()
        yield from records(snapshot, time.time_ns() // 1_000_000)


class TapBitpont(Tap):
    name = "tap-bitpont"
    description = "Read GMX open interest on Arbitrum from the Bitpont market API."
    config_jsonschema: dict[str, Any] = th.PropertiesList().to_dict()

    def discover_streams(self):
        return [GMXOpenInterest(self)]
