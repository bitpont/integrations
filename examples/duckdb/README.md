# Compare SparkLend reserves with DuckDB

Which Ethereum reserves changed their borrowing flags or liquidity between two blocks? Use [Bitpont’s SparkLend API](https://www.bitpont.com/api/v1/read/sparklend.markets) to inspect a single snapshot or compare it with a previous one. Each current contract links to its reserve on Bitpont, including [USDC](https://www.bitpont.com/earn/ethereum/sparklend/markets/ethereum/0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48/).

## Run locally

Use the `examples/duckdb` directory in this checkout, or save [reserves.py](https://raw.githubusercontent.com/bitpont/integrations/main/examples/duckdb/reserves.py) and [reserves.sql](https://raw.githubusercontent.com/bitpont/integrations/main/examples/duckdb/reserves.sql) together in an empty directory. Include [test_reserves.py](https://raw.githubusercontent.com/bitpont/integrations/main/examples/duckdb/test_reserves.py) for the offline tests.

In that directory, with a fresh Python 3.12 virtual environment, install the tested [DuckDB Python package](https://duckdb.org/docs/stable/clients/python/overview). Run the first lookup to print JSON and save the public API response to a new file.

```sh
python -m pip install duckdb==1.5.6
python reserves.py --live --save first.json
```

Later, once Ethereum has advanced, take a second snapshot. An equal or earlier block stops the comparison. A cached response can refer to the same block.

```sh
python reserves.py --live --baseline first.json --save second.json
```

Each `--live` run makes one public GET. There is no API key, wallet, automatic refresh or retry. On a rate limit, respect the returned wait time. New snapshots must be observed within two minutes of the local clock with up to five seconds of forward skew. Use a synchronized clock. The comparison stops if the API reports unavailable reserves, a partial page or inconsistent timestamps.

To repeat the comparison offline or run the synthetic tests, use the commands below. Saved responses are historical observations. Offline mode checks their freshness at serving time, without applying the current clock.

```sh
python reserves.py --file second.json --baseline first.json
python -B test_reserves.py
```

## Read the result

- [The SQL query](reserves.sql) joins reserve contracts by address in memory. Individual symbols can repeat. `only_in_latest` and `only_in_baseline` describe the two responses and cannot establish a listing or delisting.
- `flags_changed` compares active, paused, frozen and borrowing flags. A change to the symbol or decimals takes precedence as `metadata_changed`. Both sets of flags are returned when available. `same_flags` can still accompany a liquidity change.
- `liquidity` and `liquidity_change` are exact decimal strings in each asset’s own units. The change is latest minus baseline. It is null for a single snapshot, a missing side or a metadata change. Avoid summing different assets or treating liquidity as a borrowing quote.
- Check the block and UTC observation time before opening a reserve page. The response alone does not establish eligibility, remaining cap or executable terms.

[Explore SparkLend markets](https://www.bitpont.com/earn/ethereum/sparklend/markets/ethereum/) · [API limits](https://www.bitpont.com/developers/free-access/) · [Connect an MCP client](https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/)
