# GMX hourly BTC prices in DegenView

Chart BTC/USD on GMX Arbitrum using [Bitpont market data](https://www.bitpont.com/developers/markets/). Choose the web setup for a rolling chart or the file setup for a fixed set of completed hours. Both map the opening time in UTC and the open, high, low and close prices. This feed has no volume.

## Web chart

1. Save [bitpont-gmx-btc-web.json](https://raw.githubusercontent.com/bitpont/integrations/main/examples/degenview/bitpont-gmx-btc-web.json).
2. In DegenView, open **Settings → Data Sources → Add a source → Add a web API → Use a saved setup**. Choose the saved JSON.
3. Review the [public GET request](https://www.bitpont.com/api/v1/read/gmx.chart?market=btc&interval=1h). Choose **Test request** and confirm the preview shows hourly prices. No API key, account details or wallet are needed.
4. Save the source if you want ongoing updates. Open the series `GMX_BTC_USD_1H`. Reuse an existing source if you already imported it.

The test sends the market and interval to Bitpont. While enabled, DegenView can fetch the feed on startup and once per hour. Disable the source to stop updates. The chart maps `/data/candles` directly. It includes a potentially unfinished hour and cannot check the response’s outer freshness flags. Check timestamps before comparing prices.

## Completed hours from a file

Save the [JSON response](https://www.bitpont.com/api/v1/read/gmx.chart?market=btc&interval=1h) as `response.json` in this directory. With Python 3.10 or later, run the following command here.

```sh
python3 offline.py response.json closed.csv
```

The helper checks the recorded status, market, time sequence and price ranges. It drops a candle still forming at the time of observation and refuses to overwrite an existing CSV. Review the printed observation time. An old capture can pass the checks and still be out of date today.

Use [bitpont-gmx-btc-file.json](https://raw.githubusercontent.com/bitpont/integrations/main/examples/degenview/bitpont-gmx-btc-file.json) as the saved setup when importing `closed.csv`. The file series is `GMX_BTC_USD_CLOSED`. Neither the helper nor the file setup sends requests.

## Verification

Run `python3 -B test_offline.py` in this directory for six offline tests using generated values.

DegenView v0.6.0-rc.56’s [saved setup parser](https://github.com/degenview/degenview/blob/v0.6.0-rc.56/crates/data/src/source.rs#L202-L270), import code and chart renderer were tested headlessly with a recorded response. The web mapping produced 300 candles. The file import kept 299 closed candles. Repeating each import preserved the same row counts. The desktop app was not tested against a live feed. The number of rows can change.

For a separate agent workflow, [connect to Bitpont’s hosted MCP](https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/). Keep tool approvals on. The DegenView setups only read public market data.
