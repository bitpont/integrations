"""Validate a previously captured Bitpont GMX hourly BTC response and export completed hours.

This script never sends requests. All freshness checks use the source's capture time.
"""
import csv
from datetime import datetime, timezone
import json
import math
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent
PRICE = ("open", "high", "low", "close")
HOUR = 3600
API = "https://www.bitpont.com/api/v1/read/gmx.chart?market=btc&interval=1h"


def require(condition, detail):
    if not condition:
        raise ValueError(detail)


def positive_time(t):
    return type(t) is int and t > 0


def utc(seconds):
    return datetime.fromtimestamp(seconds, tz=timezone.utc).isoformat()


def completed(response):
    require(isinstance(response, dict) and response.get("resource") == "gmx.chart", "Wrong resource")
    require(response.get("state") == "available" and response.get("freshness") == "observed", "Unavailable or unconfirmed")
    data = response.get("data")
    require(isinstance(data, dict) and data.get("stale") is False and data.get("isPartial", False) is False, "Missing or stale chart")
    require([data.get(k) for k in ("network", "market", "symbol", "interval")] == ["arbitrum", "btc", "BTC", "1h"], "Wrong chart")
    stamps = [response.get("observedAt"), data.get("at"), response.get("servedAt")]
    require(all(positive_time(s) for s in stamps) and max(stamps[:2]) <= stamps[2], "Invalid timestamps")
    limit = min(stamps) // 1000
    boundary = limit - limit % HOUR
    rows = data.get("candles")
    require(isinstance(rows, list) and rows, "Empty series")
    ready = []
    prior = None
    for row in rows:
        require(isinstance(row, dict), "Bad row")
        start = row.get("time")
        require(positive_time(start) and start % HOUR == 0 and start <= boundary, "Invalid opening time")
        require(prior is None or start == prior + HOUR, "Missing, duplicate or reordered hour")
        prior = start
        numbers = [row.get(k) for k in PRICE]
        require(all(type(x) in (float, int) and math.isfinite(x) and x > 0 for x in numbers), "Invalid BTC price")
        op, hi, lo, cl = numbers
        require(lo <= min(op, cl) <= max(op, cl) <= hi, "Invalid OHLC range")
        if start + HOUR <= boundary:
            ready.append((start, *numbers))
    require(ready and ready[-1][0] == boundary - HOUR, "Last completed hour absent")
    return ready


def project(setup, response):
    """Check this setup's specific field bindings. This is not a DegenView runtime."""
    require(setup["version"] == 1 and setup["watch"] is True, "Wrong setup")
    request = setup["request"]
    require(request == dict(url=API, method="get", headers={}, body="", auth={"type": "none"},
                            pagination={"type": "none"}, oldest_first=False,
                            every_secs=3600, allow_http=False), "Unexpected request")
    require(setup["format"] == {"type": "json", "rows": "/data/candles"}, "Unexpected JSON selector")
    rows = response
    for key in setup["format"]["rows"].strip("/").split("/"):
        rows = rows[key]
    mapping = setup["mapping"]
    require(mapping["time_format"] == {"format": "unix_seconds"} and mapping["time_zone"] == "UTC" and mapping["time_is_close"] is False, "Wrong timestamp mapping")
    columns = mapping["values"]
    require(columns == {"kind": "candles", **{k: k for k in PRICE}}, "Wrong price mapping")
    series, = setup["series"]
    require(series["kind"] == "candles" and series["resolution"] == "Hour" and series["has_volume"] is False, "Wrong series")
    return [(row[mapping["time"]], *(row[columns[key]] for key in PRICE)) for row in rows]


def export(capture, output):
    response = json.loads(capture.read_text(encoding="utf-8"))
    ready = completed(response)
    setup = json.loads((ROOT / "bitpont-gmx-btc-web.json").read_text(encoding="utf-8"))
    raw = project(setup, response)
    require(raw[:len(ready)] == ready, "Column mapping mismatch")
    with output.open("x", encoding="utf-8", newline="") as file:
        csv.writer(file, lineterminator="\n").writerows([("time", *PRICE), *ready])
    print(json.dumps({"observedUTC": utc(response["observedAt"]/1000), "rawRows": len(raw), "completedRows": len(ready),
                      "firstOpenUTC": utc(ready[0][0]), "lastClosedOpenUTC": utc(ready[-1][0]),
                      "lastClosedEndUTC": utc(ready[-1][0]+HOUR), "droppedOpenUTC": [utc(v[0]) for v in raw[len(ready):]],
                      "volume": "absent", "pagination": response.get("pagination")}, indent=2))


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit("Usage: python3 offline.py response.json new-file.csv")
    export(Path(sys.argv[1]), Path(sys.argv[2]))
