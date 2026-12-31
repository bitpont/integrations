"""Read-only AgentOS-compatible watcher. Python 3.10+.
Example: python watch_bitpont.py base 25000000 --state-dir ./watch-state --first-run-reports
Run one instance per market and floor. Only the network name is sent to Bitpont.
Exit 0 with no output when unchanged. Errors go to stderr with exit 1.
"""
import argparse
import json
import os
import re
import sys
import tempfile
import time
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path
from urllib.request import HTTPRedirectHandler, Request, build_opener

MARKETS = {
    "base": (8453, "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913", "0xa238dd80c259a72e81d7e4664a9801593f98d1c5"),
    "ethereum": (1, "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", "0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2"),
}


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def read(network):
    url = "https://www.bitpont.com/api/v1/read/aave.reserve?network=" + network
    with build_opener(NoRedirect).open(Request(url, headers={"User-Agent": "Bitpont-Reserve-Watcher/1.0"}), timeout=12) as res:
        return json.loads(res.read(65536), parse_float=Decimal)


def evaluate(payload, network, floor, now_ms):
    if (payload.get("resource"), payload.get("state"), payload.get("freshness")) != (
        "aave.reserve", "available", "observed"
    ):
        raise ValueError("unavailable reserve")
    row = payload["data"]
    if (type(row["chainId"]) is not int or row["decimals"] != 6 or
            (row["chainId"], row["asset"].lower(), row["pool"].lower()) != MARKETS[network]):
        raise ValueError("market mismatch")
    stamp = row["blockTimestampMs"]
    if type(stamp) is not int or not -30000 <= now_ms - stamp <= 300000:
        raise ValueError("stale or future block")
    if not re.fullmatch(r"[0-9]{1,78}", row["liquidity"]):
        raise ValueError("invalid liquidity")
    amount = int(row["liquidity"])
    flags = [row[key] for key in ("active", "paused", "frozen")]
    if not all(type(flag) is bool for flag in flags):
        raise ValueError("invalid flags")
    status = ["below floor" if amount < floor else "at or above floor"]
    status.extend(label for label, on in zip(("inactive", "paused", "frozen"),
                  (not flags[0], flags[1], flags[2])) if on)
    return {"stamp": stamp, "status": status, "raw": amount}


def update(path, current, first=False):
    previous = json.loads(path.read_text()) if path.exists() else None
    if previous is not None:
        if current["stamp"] < previous["stamp"]:
            raise ValueError("out-of-order observation")
        if current["stamp"] == previous["stamp"] and current != previous:
            raise ValueError("conflicting observation")
    changed = previous["status"] != current["status"] if previous is not None else first
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", dir=path.parent, delete=False) as out:
        json.dump(current, out)
    os.replace(out.name, path)
    return changed


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("network", choices=MARKETS)
    parser.add_argument("floor", help="USDC threshold, up to 6 decimal places")
    parser.add_argument("--state-dir", type=Path)
    parser.add_argument("--first-run-reports", action="store_true")
    args = parser.parse_args()
    root = args.state_dir
    if root is None and os.getenv("AGENTOS_STATE_DIR"):
        root = Path(os.environ["AGENTOS_STATE_DIR"]) / "state" / "cron-watchers"
    if root is None:
        parser.error("Provide --state-dir or set AGENTOS_STATE_DIR")
    if not re.fullmatch(r"[0-9]{1,20}(?:[.][0-9]{1,6})?", args.floor) or Decimal(args.floor) <= 0:
        parser.error("Use a positive decimal USDC floor")
    floor = int(Decimal(args.floor) * 1000000)
    current = evaluate(read(args.network), args.network, floor, int(time.time() * 1000))
    path = root / f"bitpont-usdc-{args.network}-{floor}.json"
    if update(path, current, args.first_run_reports):
        whole, frac = divmod(current["raw"], 1000000)
        observed = datetime.fromtimestamp(current["stamp"] / 1000, timezone.utc).isoformat()
        print(f"Aave V3 {args.network} via Bitpont | {whole:,}.{frac:06d} USDC available | "
              f"floor {args.floor} USDC | {', '.join(current['status'])} | {observed}")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"Reserve check failed ({type(exc).__name__}): {exc}", file=sys.stderr)
        sys.exit(1)
