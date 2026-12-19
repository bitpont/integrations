# GMX open interest in Glance

Compare the long and short shares of open interest on [GMX Arbitrum](https://www.bitpont.com/perps/arbitrum/). Choose [ETH](https://www.bitpont.com/perps/arbitrum/eth/) or [BTC](https://www.bitpont.com/perps/arbitrum/btc/) to open that market on Bitpont. Both rows come from [one public snapshot](https://www.bitpont.com/api/v1/read/gmx.markets). No key, account or wallet is needed.

![Example Glance widget with separate ETH and BTC open interest bars and their UTC update times](preview.png)

## Preview one snapshot

With Glance v0.8.8 on your path and Python 3.12, run the following command in this directory.

```sh
python3 preview.py
```

Open the printed local URL. This fetches one response first, then starts Glance on your computer with a temporary configuration. The preview closes after five minutes or when you press Ctrl+C. It leaves your dashboard unchanged. Set the `GLANCE` environment variable to the executable path if needed.

## Add the widget

Copy [bitpont-gmx.yml](bitpont-gmx.yml) beside your main Glance configuration. Add its include to the widgets list in an existing column. Keep the same indentation as your other widgets.

```yaml
widgets:
  - $include: bitpont-gmx.yml
```

Validate your configuration with `glance -config glance.yml config:validate`. Glance requests both markets together on demand and caches the result for five minutes. It has a five-second request timeout in v0.8.8. On a slow connection, use the preview above, which allows up to 30 seconds for the initial read. Respect [Bitpont’s shared access limits](https://www.bitpont.com/developers/free-access/) and any server retry delay.

## Read the bars

Long share is long open interest divided by the combined long and short open interest in that market. Each bar uses the same units on both sides. Percentages are approximate and rounded to one decimal place. A zero total shows “No open interest”. Use the raw integer strings in the [market API](https://www.bitpont.com/developers/markets/) for exact calculations.

The widget expects the two reviewed Arbitrum market addresses. At render time it checks the observation and market times, rejects updates older than five minutes or more than 30 seconds in the future, and suppresses percentages for incomplete or unexpected responses. A cached view can age. Check the UTC times and any Glance error before using it.

For a separate [Bitpont MCP](https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/) comparison, ask your client to inspect `bitpont_read_gmx_markets` with `bitpont_getTool` and use `bitpont_callTool` only if the market tool is public and read-only. Compare records with matching market addresses and update times.

## Check the renderer offline

Run `python3 check.py` with Glance installed. It exercises the real widget against local test responses, including duplicate markets, missing data, zero totals, stale times and rate limiting. No external API requests are made.
