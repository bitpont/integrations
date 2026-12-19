# Check the last completed BTC hour in Redash

Build a one-row monitor for [BTC on GMX Arbitrum](https://www.bitpont.com/perps/arbitrum/btc/). It gives the last completed hourly close and the percentage change from the close exactly 24 hours earlier. The row also shows when Bitpont observed the data. A current candle can move until the hour ends, so it never sets either price.

## Set up the two queries

Use an existing [JSON data source](https://redash.io/help/data-sources/querying/json-api/) and [Query Results data source](https://redash.io/help/user-guide/querying/query-results-data-source/) with SQLite JSON support. You need permission to run both. Your Redash worker must be allowed to connect to `www.bitpont.com` over HTTPS. Check for an existing query with the same URL and fields before creating one.

1. In the JSON source, paste [bitpont-gmx.yaml](bitpont-gmx.yaml). Run it once and save the query. Expect one row with the response metadata and a list of candles. Leave `path` unset so the query retains the timestamps and data quality flags.
2. Copy the saved query’s numeric ID from its Redash URL. In Query Results, paste [bitpont-gmx.sql](bitpont-gmx.sql). For a source with ID 456, change `FROM query_123 AS q` to `FROM query_456 AS q`. Keep the table name on the same line as `FROM`.
3. Run the second query. Use a table with `status`, `observed_utc`, `closed_through_utc`, `btc_usd_close`, `change_24h_pct` and `market_url`. Set the last column to a link if your Redash version supports it. A value of 2.5 in the change column means 2.5%. Do not apply a second percentage conversion.

## Read the result

- **ready** means all 25 hourly candles from the earlier close through the latest close are present. For a check at 15:08 UTC, the latest candle starts at 14:00 UTC and closes at 15:00 UTC. Each candle time is in seconds. Observation times are in milliseconds.
- **stale or unavailable** means the source, market or time checks failed. The observation must be from this UTC hour, at most ten minutes old, with at most 30 seconds of clock skew into the future. Check the worker clock and the [Bitpont market data guide](https://www.bitpont.com/developers/markets/).
- Other warnings indicate a response count, candle or price problem. The query leaves the price, change and completed hour blank on any warning. Keep them blank. A failed HTTP request can also make Redash report a query error.

Redash can keep showing an old result after an error or between runs. Check its last successful run and both UTC columns before using a value. The age check runs only when SQL executes. Use `query_` to rerun the source. Avoid `cached_query_`. Start manually. If needed, schedule only the second query once per hour a few minutes after the hour. Reuse its results across dashboard widgets.

The JSON source sends one public GET for [hourly BTC candles](https://www.bitpont.com/api/v1/read/gmx.chart?market=btc&interval=1h) per fresh execution. No key, wallet or user data is needed. The worker sends the public query to Bitpont and Redash can store results. Respect access controls, rate limits and any hosting costs. The close is historical market data. It cannot be used as an executable quote, and the change excludes trading fees, funding and slippage.

## Check the calculation offline

From the repository root, run `node --test tests/redash.test.mjs`. The tests use synthetic candles in an in-memory SQLite database. They do not contact Redash or Bitpont.
