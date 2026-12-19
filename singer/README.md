# tap-bitpont

Read one [Arbitrum GMX open interest snapshot](https://www.bitpont.com/api/v1/read/gmx.markets) into a Singer pipeline. Each manual run makes one public HTTPS GET. No Bitpont account, API key, wallet or schedule is needed.

## Run once

From this repository’s root with Python 3.11 or newer in a virtual environment, install the tap. Discovery is offline. Only the last command retrieves data.

```sh
python -m pip install ./singer
tap-bitpont --discover > catalog.json
tap-bitpont > snapshot.jsonl
```

The output is a Singer message stream. Read the `record` object on lines with type `RECORD`, or send the stream to your chosen Singer target. To inspect the rows without a destination, use `jq`.

```sh
jq -r 'select(.type == "RECORD") | .record | [.symbol, .long_minus_short_raw, .market_url] | @tsv' snapshot.jsonl
```

## Use in Meltano

In an existing project, add this extractor under `plugins.extractors` in `meltano.yml`. Replace the local path with the absolute path to this checkout’s `singer` directory. Skip this step if the project already defines `tap-bitpont`.

```yaml
plugins:
  extractors:
    - name: tap-bitpont
      namespace: tap_bitpont
      pip_url: /absolute/path/to/integrations/singer
      executable: tap-bitpont
      capabilities: [catalog, discover, state, about]
```

```sh
meltano install extractor tap-bitpont
meltano invoke tap-bitpont --discover
meltano invoke tap-bitpont > snapshot.jsonl
```

## Use the snapshot

The single `gmx_open_interest` stream uses full-table replication. Each row represents one market at its reported update time. Repeated reads can return the same update. To keep a historical series, use a destination that retains snapshots and deduplicate on `network`, `market_address` and `updated_at`. A full refresh can replace earlier data on some targets. This tap cannot backfill missed observations.

| Field | Interpretation |
| --- | --- |
| `symbol`, `market_url` | Display label and a direct Bitpont market page. Unknown contracts link to the network overview. |
| `observed_at`, `updated_at` | UTC timestamps of the Bitpont observation and underlying market update. |
| `long_interest_raw`, `short_interest_raw` | Exact API integer strings. Keep them as text to avoid rounding large amounts. The tap does not assume a USD scale or apply token decimals. |
| `long_minus_short_raw` | Signed difference in the same raw units. A positive value means more long interest. |
| `long_share_bps`, `short_share_bps` | Shares of combined interest in basis points. A total of 10,000 represents 100%. Both values are null when combined interest is zero. |

The tap rejects stale, partial, missing or duplicate market data before emitting any record. It rejects timestamps more than five minutes old or over 30 seconds ahead of the local clock. It does not retry automatically. Use [ETH](https://www.bitpont.com/perps/arbitrum/eth/) and [BTC](https://www.bitpont.com/perps/arbitrum/btc/) for manual comparison. Snapshot times may differ.

For an independent lookup, [connect an MCP client](https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/) to `https://www.bitpont.com/api/v1/mcp`. Inspect `bitpont_read_gmx_markets` with `bitpont_getTool`. If it is public and read-only, call `bitpont_callTool` with `{"name":"bitpont_read_gmx_markets","arguments":{}}`. The tap itself uses the [market data API](https://www.bitpont.com/developers/markets/).

## Test offline

```sh
python -m unittest discover -s singer/tests
```
