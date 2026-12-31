"""On-demand Aave V3 native USDC market snapshots via Bitpont."""

import asyncio
from datetime import datetime, timezone

from typing import Protocol


class Fetcher(Protocol):
    async def get_json(self, url: str, **kwargs) -> dict: ...

_URL = "https://www.bitpont.com/api/v1/read/aave.reserve"
_MARKETS = {
    "ethereum": (1, "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", "0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2"),
    "base": (8453, "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913", "0xa238dd80c259a72e81d7e4664a9801593f98d1c5"),
}


def _snapshot(network: str, payload: dict) -> dict | None:
    chain, asset, pool = _MARKETS[network]
    if payload.get("_stale") or payload.get("resource") != "aave.reserve":
        return None
    if payload.get("state") != "available" or payload.get("freshness") != "observed":
        return None
    row = payload.get("data")
    if not isinstance(row, dict) or row.get("chainId") != chain or row.get("decimals") != 6:
        return None
    if str(row.get("asset")).lower() != asset or str(row.get("pool")).lower() != pool:
        return None
    stamp = row.get("blockTimestampMs")
    now = int(datetime.now(timezone.utc).timestamp() * 1000)
    if type(stamp) is not int or not -30000 <= now - stamp <= 300000:
        return None
    units = row.get("liquidity")
    if not isinstance(units, str) or len(units) > 78 or not units.isascii() or not units.isdigit():
        return None
    apy = row.get("apy")
    if type(apy) not in (int, float) or not 0 <= apy < float("inf"):
        return None
    if not all(isinstance(row.get(k), bool) for k in ("active", "paused", "frozen")):
        return None
    whole, fraction = divmod(int(units), 1_000_000)
    return {
        "network": network,
        "block_time": datetime.fromtimestamp(stamp / 1000, timezone.utc).isoformat(),
        "supply_apy_pct": apy,
        "available_usdc": f"{whole}.{fraction:06d}",
        "active": row["active"],
        "paused": row["paused"],
        "frozen": row["frozen"],
        "url": f"https://www.bitpont.com/earn/{network}/aave/usdc/",
    }


async def fetch_usdc_reserves(fetcher: Fetcher) -> dict:
    """Keep availability independent of peg health and report each missing chain."""
    async def read(network: str) -> dict | None:
        async with asyncio.timeout(10):
            data = await fetcher.get_json(
                _URL, params={"network": network}, source="bitpont",
                cache_key=f"bitpont:aave:usdc:{network}", cache_ttl=90, timeout=5,
            )
        return _snapshot(network, data) if isinstance(data, dict) else None

    results = await asyncio.gather(*(read(n) for n in _MARKETS), return_exceptions=True)
    return {
        "source": "bitpont",
        "protocol": "Aave V3",
        "reserves": [r for r in results if isinstance(r, dict)],
        "unavailable": [n for n, r in zip(_MARKETS, results) if not isinstance(r, dict)],
    }
