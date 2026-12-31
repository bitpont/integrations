"""Standalone version of the Bitpont reserve reader for Digital Oracle."""

from dataclasses import dataclass
import json
from math import isfinite
from typing import Any
from urllib.request import Request, urlopen
from decimal import Decimal

AAVE_RESERVE_URL = "https://www.bitpont.com/api/v1/read/aave.reserve"
# Chain id, Aave v3 pool and native USDC. A symbol alone also matches bridged assets.
_USDC_RESERVES = {
    "ethereum": (
        1,
        "0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2",
        "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
    ),
    "base": (
        8453,
        "0xa238dd80c259a72e81d7e4664a9801593f98d1c5",
        "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
    ),
}


@dataclass(frozen=True)
class AaveUsdcReserve:
    """One block of reserve data from Bitpont. Amounts are in USDC, APY in percent."""

    network: str
    block: int
    block_timestamp_ms: int
    liquidity_usdc: Decimal
    total_supply_usdc: Decimal
    supply_apy_pct: float
    paused: bool
    frozen: bool


def _parse_reserve(payload: Any, network: str) -> AaveUsdcReserve:
    if not isinstance(payload, dict) or payload.get("resource") != "aave.reserve":
        raise ValueError("Expected a Bitpont Aave reserve response")
    if payload.get("state") != "available" or payload.get("freshness") != "observed":
        raise ValueError("No complete observed reserve snapshot")
    data = payload.get("data")
    chain, pool, asset = _USDC_RESERVES[network]
    if (
        not isinstance(data, dict)
        or data.get("chainId") != chain
        or str(data.get("pool")).lower() != pool
        or str(data.get("asset")).lower() != asset
        or data.get("decimals") != 6
    ):
        raise ValueError("Unexpected Aave pool or USDC contract")

    def amount(key: str) -> Decimal:
        raw = data.get(key)
        if not isinstance(raw, str) or not raw.isascii() or not raw.isdigit():
            raise ValueError(f"Invalid USDC {key}")
        return Decimal(raw + "e-6")

    apy = float(data.get("apy", "nan"))
    timestamp = data.get("blockTimestampMs")
    try:
        block = int(data["block"], 16)
    except (KeyError, ValueError, TypeError) as exc:
        raise ValueError("Invalid Aave block number") from exc
    if (
        block <= 0
        or type(timestamp) is not int
        or timestamp <= 0
        or not isfinite(apy)
        or apy < 0
        or not all(
            isinstance(data.get(k), bool) for k in ("active", "paused", "frozen")
        )
    ):
        raise ValueError("Missing or invalid Aave reserve metadata")
    if not data["active"]:
        raise ValueError("Inactive USDC reserve")
    return AaveUsdcReserve(
        network,
        block,
        timestamp,
        amount("liquidity"),
        amount("totalSupply"),
        apy,
        data["paused"],
        data["frozen"],
    )


class DefiYieldsProvider:
    def get_aave_usdc_reserve(self, *, network: str = "ethereum") -> AaveUsdcReserve:
        if network not in _USDC_RESERVES:
            raise ValueError("Expected ethereum or base")
        req = Request(
            AAVE_RESERVE_URL + "?network=" + network,
            headers={"User-Agent": "Bitpont-Reserve-Example/1.0"},
        )
        with urlopen(req, timeout=12) as res:
            return _parse_reserve(json.load(res), network)
