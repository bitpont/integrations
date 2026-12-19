"""Inspect a SparkLend snapshot or compare reserve flags between blocks."""
import argparse
import json
import re
import time
from decimal import Decimal, localcontext
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, Request, build_opener

import duckdb

API = "https://www.bitpont.com/api/v1/read/sparklend.markets"
FLAGS = ("active", "paused", "frozen", "borrowing")
SQL = Path(__file__).with_suffix(".sql").read_text(encoding="utf-8")


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def fetch():
    try:
        req = Request(API, headers={"Accept": "application/json", "User-Agent": "Bitpont-DuckDB-Example/1.0"})
        with build_opener(NoRedirect).open(req, timeout=30) as response:
            if response.status != 200:
                raise ValueError(f"Unexpected HTTP {response.status}")
            return json.load(response)
    except HTTPError as exc:
        wait = exc.headers.get("Retry-After", "not specified")
        raise ValueError(f"HTTP {exc.code}, Retry-After {wait}") from exc


def validate(doc, now_ms=None):
    data = doc.get("data") or {}
    observed, served = doc.get("observedAt"), doc.get("servedAt")
    if (doc.get("resource") != "sparklend.markets" or doc.get("state") != "available"
            or doc.get("freshness") != "observed" or doc.get("partial") or doc.get("pagination")
            or data.get("network") != "ethereum" or data.get("partial") or data.get("nextCursor")
            or data.get("unavailable") != [] or data.get("at") != observed
            or not re.fullmatch(r"0x[0-9a-fA-F]+", data.get("block", ""))
            or not isinstance(data.get("rows"), list) or not data["rows"]):
        raise ValueError("Expected an observed, unpaginated Ethereum SparkLend snapshot")
    if (type(observed) is not int or type(served) is not int or observed <= 0
            or not 0 <= served - observed <= 120_000
            or (now_ms is not None and not -5_000 <= now_ms - observed <= 120_000)):
        raise ValueError("Invalid or stale observation time")

    rows = {}
    for reserve in data["rows"]:
        asset = reserve["asset"].lower()
        symbol = reserve["symbol"]
        decimals, raw = reserve["decimals"], reserve["liquidity"]
        if (not re.fullmatch(r"0x[0-9a-f]{40}", asset) or asset in rows
                or not isinstance(symbol, str) or not symbol.strip()
                or type(decimals) is not int or not 0 <= decimals <= 255
                or not isinstance(raw, str) or not re.fullmatch(r"0|[1-9][0-9]{0,77}", raw)
                or int(raw) >= 2**256 or any(type(reserve[k]) is not bool for k in FLAGS)):
            raise ValueError("Duplicate contract or invalid reserve fields")
        # Insert a decimal point without passing token amounts through a float.
        digits = raw.zfill(decimals + 1)
        rows[asset] = dict(asset=asset, symbol=symbol, decimals=decimals,
                           flags={k: reserve[k] for k in FLAGS},
                           liquidity=digits[:-decimals] + "." + digits[-decimals:] if decimals else raw)
    timestamp = datetime.fromtimestamp(observed / 1000, timezone.utc).isoformat()
    return {"block": int(data["block"], 16), "observed_utc": timestamp}, list(rows.values())


def report(latest, baseline=None, now_ms=None):
    meta, rows = validate(latest, now_ms)
    prior_meta, prior = validate(baseline) if baseline is not None else (None, rows)
    if prior_meta and prior_meta["block"] >= meta["block"]:
        raise ValueError("Choose a baseline from an earlier Ethereum block")
    with duckdb.connect(":memory:") as db:
        cursor = db.execute(SQL, {"latest": rows, "baseline": prior, "compare": baseline is not None})
        columns = [c[0] for c in cursor.description]
        records = [dict(zip(columns, row)) for row in cursor.fetchall()]
    # Up to 78 significant digits, with both inputs at the same token precision.
    with localcontext() as context:
        context.prec = 78
        for row in records:
            row["liquidity_change"] = None
            if row["comparison"] in ("flags_changed", "same_flags"):
                diff = Decimal(row["liquidity"]) - Decimal(row["prior_liquidity"])
                row["liquidity_change"] = format(diff, "f")
    return {"latest": meta, "baseline": prior_meta, "reserves": records}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--live", action="store_true", help="Make one public GET")
    source.add_argument("--file", type=Path, help="Read a saved API response offline")
    parser.add_argument("--baseline", type=Path, help="Compare to an earlier saved response")
    parser.add_argument("--save", type=Path, help="Save the live response to a new file")
    args = parser.parse_args()
    if args.save and (not args.live or args.save.exists()):
        parser.error("--save needs --live and a new filename")
    try:
        old = json.loads(args.baseline.read_bytes()) if args.baseline else None
        current = fetch() if args.live else json.loads(args.file.read_bytes())
        result = report(current, old, time.time_ns() // 1_000_000 if args.live else None)
        if args.save:
            with args.save.open("x", encoding="utf-8") as file:
                json.dump(current, file)
        print(json.dumps(result, indent=2))
    except (OSError, ValueError, TypeError, KeyError, AttributeError, duckdb.Error) as exc:
        parser.exit(1, f"Could not inspect reserves: {exc}\n")


if __name__ == "__main__":
    main()
