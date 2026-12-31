"""Read-only public Aave V3 snapshots. No credentials or account inputs."""
import json
import math
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from http.client import HTTPSConnection, HTTPException

MARKETS = {
    "ethereum": (1, "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", "0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2"),
    "base": (8453, "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913", "0xa238dd80c259a72e81d7e4664a9801593f98d1c5"),
}


def read(network):
    conn = HTTPSConnection("www.bitpont.com", timeout=10)
    try:
        conn.request("GET", "/api/v1/read/aave.reserve?network=" + network)
        response = conn.getresponse()
        if response.status != 200:
            raise ValueError("unexpected status")
        return json.loads(response.read(65536))
    finally:
        conn.close()


def snapshot(network, fetch=read):
    row = {"network": network, "source": f"https://www.bitpont.com/earn/{network}/aave/usdc/", "status": "unavailable"}
    try:
        data = fetch(network)
        if (data["resource"], data["state"], data["freshness"]) != ("aave.reserve", "available", "observed"):
            return row
        d = data["data"]
        if (d["chainId"], d["asset"], d["pool"]) != MARKETS[network] or d["decimals"] != 6:
            return row
        flags = {k: d[k] for k in ("active", "paused", "frozen", "borrowEnabled")}
        if not all(type(v) is bool for v in flags.values()):
            return row
        if not all(type(n) in (float, int) and math.isfinite(n) and n >= 0 for n in (d["apy"], d["variableBorrowApr"])):
            return row
        raw = d["liquidity"]
        if not isinstance(raw, str) or not raw.isascii() or not raw.isdigit() or len(raw) > 78:
            return row
        ms = d["blockTimestampMs"]
        if type(ms) is not int:
            return row
        if not -30000 <= time.time() * 1000 - ms <= 300000:
            return {**row, "status": "stale"}
        whole, fraction = divmod(int(raw), 1000000)
        return {**row, **flags, "status": "observed",
                "blockUTC": datetime.fromtimestamp(ms / 1000, timezone.utc).isoformat(),
                "availableUSDC": f"{whole}.{fraction:06d}",
                "supplyAPYPct": d["apy"], "variableBorrowAPRPct": d["variableBorrowApr"]}
    except (HTTPException, OSError, KeyError, TypeError, ValueError, OverflowError):
        return row


if __name__ == "__main__":
    with ThreadPoolExecutor(max_workers=2) as pool:
        print(json.dumps(list(pool.map(snapshot, MARKETS)), allow_nan=False))
