# Store quote and response times separately in Python

Tested with QuestDB 10.4.0 and the `questdb==6.1.0` Python package. Use a disposable local database. Running the script creates or appends to the `quote_snapshots` table. Each run reads a single public quote and requires no wallet or API key.

Use the Python client to preserve the time of a market observation even when
the API returns it later.

## Problem

A snapshot API can serve the same quote more than once. If each poll uses the
current time as the designated timestamp, an old quote looks like a new market
update.

## Solution

[Bitpont's HYPE/USD snapshot](https://www.bitpont.com/api/v1/read/hyperliquid.depth?kind=perp&market=perp%3A159)
reports both times in Unix milliseconds. Use `data.observedAt` for the
designated timestamp and store the response's `servedAt` in a separate
column. The Python client takes nanoseconds for `at` and accepts microseconds
for a `TimestampMicros` column.

With the [Python client](https://questdb.com/docs/connect/clients/python/) installed and a local
QuestDB instance running, run this script to write one snapshot.

```python
import json
from urllib.request import Request, urlopen

import questdb
from questdb import TimestampMicros, TimestampNanos

url = (
    "https://www.bitpont.com/api/v1/read/hyperliquid.depth"
    "?kind=perp&market=perp%3A159"
)
request = Request(url, headers={"User-Agent": "quote-snapshot-example/1.0"})
with urlopen(request, timeout=10) as response:
    payload = json.load(response)

quote = payload.get("data") or {}
if any(quote.get(key) is None for key in ("observedAt", "bestBid", "bestAsk")):
    raise ValueError("Missing quote time or price")

with questdb.connect("ws::addr=localhost:9000;") as db:
    with db.sender() as sender:
        sender.row(
            "quote_snapshots",
            symbols={"market": quote["market"]},
            columns={
                "bid": float(quote["bestBid"]),
                "ask": float(quote["bestAsk"]),
                "served_at": TimestampMicros(payload["servedAt"] * 1_000),
            },
            at=TimestampNanos(quote["observedAt"] * 1_000_000),
        )
        sender.flush(wait=True)
```

Once the row is visible, check the most recently served snapshot.

```sql
SELECT market, timestamp, served_at,
       datediff('T', timestamp, served_at) AS age_ms, bid, ask
FROM quote_snapshots
ORDER BY served_at DESC
LIMIT 1;
```

For example, a quote observed at `02:10:14.402` UTC and served at
`02:10:15.184` UTC has an `age_ms` of `782`. This measures the age of the
quote when the API served it. It excludes the time the response spent
traveling to the client.

## Related documentation

- [Designated timestamp](https://questdb.com/docs/concepts/designated-timestamp/)
- [Date and time functions](https://questdb.com/docs/query/functions/date-time/#datediff)
