# Bitpont market widgets for Glance

Choose [Morpho liquidity on Base](#morpho-liquidity-on-base) or [GMX open interest on Arbitrum](#gmx-open-interest-in-glance). Both are [Glance custom API widgets](https://github.com/glanceapp/glance/blob/v0.8.8/docs/custom-api.md). Add each widget at most once. The two widgets fetch separate public snapshots.

## Morpho liquidity on Base

Track how much USDC is available in one [Morpho market for wstETH collateral](https://www.bitpont.com/earn/base/morpho/0x13c42741a359ac4a8aa8287d2be109dcf28344484f91185f9a79bd5a805a55ae/). The bar shows the share of supplied USDC that borrowers are using. The preview below is a recorded observation from 19 December 2026.

![Glance view of available USDC, utilization and observation time](preview-morpho.png)

Save [bitpont-morpho.yml](https://raw.githubusercontent.com/bitpont/integrations/main/examples/glance/bitpont-morpho.yml) beside your Glance configuration and include it once under an existing column.

```yaml
widgets:
  - $include: bitpont-morpho.yml
```

With Glance v0.8.8, validate the configuration using `glance -config glance.yml config:validate`. For a temporary preview, run `python3 preview.py morpho` from this directory. The preview makes one [public read](https://www.bitpont.com/api/v1/read/morpho.market?network=base&marketId=0x13c42741a359ac4a8aa8287d2be109dcf28344484f91185f9a79bd5a805a55ae). It needs no account or wallet.

- Available USDC is supply minus borrowing, rounded down to whole USDC. A positive balance below one unit displays as `<1`. Utilization is borrowing divided by supply.
- The widget checks the market and token addresses, decimals, balances and timestamps. It rejects incomplete data, zero supply, unexpected amounts above 15 raw digits and observations older than two minutes at fetch time.
- The five-minute cache can outlive that check. Use the UTC timestamp and any Glance error to judge age. Open the market for current conditions. Reported liquidity alone cannot establish what a wallet can borrow.

## GMX open interest in Glance

Compare the long and short shares of open interest on [GMX Arbitrum](https://www.bitpont.com/perps/arbitrum/). Choose [ETH](https://www.bitpont.com/perps/arbitrum/eth/) or [BTC](https://www.bitpont.com/perps/arbitrum/btc/) to open that market on Bitpont. Both rows come from [one public snapshot](https://www.bitpont.com/api/v1/read/gmx.markets). No key, account or wallet is needed.

![Example Glance widget with separate ETH and BTC open interest bars and their UTC update times](preview.png)

### Preview one snapshot

With Glance v0.8.8 on your path and Python 3.12, run the following command in this directory.

```sh
python3 preview.py
```

Open the printed local URL. This fetches one response first, then starts Glance on your computer with a temporary configuration. The preview closes after five minutes or when you press Ctrl+C. It leaves your dashboard unchanged. Set the `GLANCE` environment variable to the executable path if needed.

### Add the widget

Copy [bitpont-gmx.yml](bitpont-gmx.yml) beside your main Glance configuration. Add its include to the widgets list in an existing column. Keep the same indentation as your other widgets.

```yaml
widgets:
  - $include: bitpont-gmx.yml
```

Validate your configuration with `glance -config glance.yml config:validate`. Glance requests both markets together on demand and caches the result for five minutes. It has a five-second request timeout in v0.8.8. On a slow connection, use the preview above, which allows up to 30 seconds for the initial read. Respect [Bitpont’s shared access limits](https://www.bitpont.com/developers/free-access/) and any server retry delay.

### Read the bars

Long share is long open interest divided by the combined long and short open interest in that market. Each bar uses the same units on both sides. Percentages are approximate and rounded to one decimal place. A zero total shows “No open interest”. Use the raw integer strings in the [market API](https://www.bitpont.com/developers/markets/) for exact calculations.

The widget expects the two reviewed Arbitrum market addresses. At render time it checks the observation and market times, rejects updates older than five minutes or more than 30 seconds in the future, and suppresses percentages for incomplete or unexpected responses. A cached view can age. Check the UTC times and any Glance error before using it.

For a separate [Bitpont MCP](https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/) comparison, ask your client to inspect `bitpont_read_gmx_markets` with `bitpont_getToolSchema` and use `bitpont_callTool` only if the market tool is public and read-only. Compare records with matching market addresses and update times.

## Check the renderer offline

Run `python3 check.py` with Glance installed. It exercises both widgets against local test responses, including duplicate markets, missing data, zero totals, stale times and rate limiting. No external API requests are made.
