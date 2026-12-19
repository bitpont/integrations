# /// script
# requires-python = ">=3.12"
# dependencies = ["dlt==1.33.0"]
# ///
"""Classify Orca SOL–USDC pool fee labels using one Bitpont snapshot."""
import argparse
import gzip
import json
import math
import os
import re
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from urllib.request import HTTPRedirectHandler, build_opener

os.environ["RUNTIME__DLTHUB_TELEMETRY"] = "false"
import dlt
from dlt.destinations import filesystem

SOL = "So11111111111111111111111111111111111111112"
USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
QUERY = ("https://www.bitpont.com/api/v1/read/solana-liquidity.pools"
         f"?provider=orca&token0={SOL}&token1={USDC}")
PAIR = f"https://www.bitpont.com/liquidity/pairs/solana/orca/{USDC}-{SOL}/"
KINDS = {"Pool trade fee": "pool", "Base trade fee; adaptive fees apply": "adaptive_base"}


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def request_once():
    with build_opener(NoRedirect).open(QUERY, timeout=20) as response:
        if response.status != 200:
            raise ValueError("Unexpected HTTP status")
        return json.load(response)


def rows(snapshot):
    data = snapshot["data"]
    pools = data["pools"]
    observed = snapshot["observedAt"]
    if not (snapshot["resource"] == "solana-liquidity.pools"
            and snapshot["state"] in ("partial", "available")
            and snapshot["freshness"] == "observed"
            and type(observed) is int and observed > 0 and observed == data["at"]
            and observed <= snapshot["servedAt"]
            and data["provider"] == "orca" and isinstance(pools, list) and pools):
        raise ValueError("Unexpected catalog or missing observation")
    timestamp = datetime.fromtimestamp(observed / 1000, timezone.utc).isoformat()
    result = {}
    incomplete = (snapshot["state"] != "available" or snapshot["pagination"] is not None
                  or data.get("limited") is not False or data.get("total") != len(pools)
                  or bool(data.get("failures")))
    for pool in pools:
        key = pool["address"]
        if not (re.fullmatch(r"[1-9A-HJ-NP-Za-km-z]{32,44}", key)
                and key not in result and pool["provider"] == "orca"
                and pool["token0"]["address"] == SOL and pool["token0"]["decimals"] == 9
                and pool["token1"]["address"] == USDC and pool["token1"]["decimals"] == 6):
            raise ValueError("Duplicate pool address or unexpected token identity")
        kind = KINDS.get(pool.get("feeKind"), "unrecognized")
        if pool.get("unavailable") is not False:
            kind = "unavailable"
        rate = pool.get("feePercent")
        if kind in ("pool", "adaptive_base"):
            if not (type(rate) in (int, float) and math.isfinite(rate) and 0 <= rate <= 100):
                raise ValueError("Invalid percentage")
        else:
            incomplete = True
        result[key] = {
            "pool_address": key, "observed_utc": timestamp, "fee_type": kind,
            "pool_fee_pct": float(rate) if kind == "pool" else None,
            "adaptive_base_pct": float(rate) if kind == "adaptive_base" else None,
            "pair_url": PAIR,
        }
    return [{**result[key], "partial": incomplete} for key in sorted(result)]


def load_snapshot(snapshot):
    """Run dlt in a fresh local workspace and return normalized rows."""
    records = rows(snapshot)
    resource = dlt.resource(records, name="orca_pools", write_disposition="replace")
    with tempfile.TemporaryDirectory() as folder:
        root = Path(folder)
        bucket = root / "files"
        pipeline = dlt.pipeline(
            pipeline_name="bitpont_orca", pipelines_dir=str(root / "state"),
            destination=filesystem(bucket_url=bucket.as_uri()), dataset_name="bitpont",
        )
        pipeline.run(resource, loader_file_format="jsonl")
        normalized = []
        for path in (bucket / "bitpont" / "orca_pools").glob("*.jsonl*"):
            reader = gzip.open if path.suffix == ".gz" else open
            with reader(path, "rt", encoding="utf-8") as stream:
                for line in stream:
                    row = json.loads(line)
                    normalized.append({k: row.get(k) for k in records[0]})
        normalized.sort(key=lambda row: row["pool_address"])
        if normalized != records:
            raise ValueError("Unexpected normalization output")
        return normalized


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live", action="store_true", required=True, help="Read one public catalog")
    parser.parse_args()
    try:
        for record in load_snapshot(request_once()):
            print(json.dumps(record, allow_nan=False))
    except Exception as exc:
        sys.exit(f"No verified export ({type(exc).__name__}). Check coverage, connectivity and limits.")
