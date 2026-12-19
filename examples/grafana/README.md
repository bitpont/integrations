# Ethereum Pendle rates in Grafana

[Download the dashboard JSON](https://raw.githubusercontent.com/bitpont/integrations/main/examples/grafana/Bitpont-Pendle.json) to compare implied APY, underlying APY and liquidity on the **first page** of [Bitpont’s Ethereum Pendle catalog](https://www.bitpont.com/earn/pendle/markets/ethereum/). Select a contract in the table to open its market on Bitpont. Identical asset names may have different contracts and maturities.

## Import once

1. Install the [Infinity data source](https://grafana.com/grafana/plugins/yesoreyeram-infinity-datasource/) on a compatible Grafana instance. The query was tested with Infinity 4.1.9. Its backend needs HTTPS access to `www.bitpont.com`.
2. Select or create an Infinity source with **No authentication**, no credentials or custom headers, and no base URL. Restrict its allowed hosts to `https://www.bitpont.com`. Keep the Grafana server clock synchronized.
3. In Grafana, open **Dashboards → New → Import** and upload [Bitpont-Pendle.json](Bitpont-Pendle.json). Choose that source for **Bitpont public data**. Check for an existing dashboard with the same title before importing.
4. Opening the dashboard runs one [public GET](https://www.bitpont.com/api/v1/read/pendle.markets?network=ethereum). Automatic refresh is off. Refresh manually for another snapshot. Reloading the page or changing the time picker can also trigger a new request. The API returns a current observation regardless of the selected time range.

## Read the table

- **Gap (pp)** is implied APY minus underlying APY in percentage points. For example, 6% minus 8% gives −2 pp. This is a comparison of annualized rates, with no promise of future returns.
- **Liquidity** is the reported USD amount. Sorting is limited to this page. Open **All Ethereum Pendle markets** to explore the wider catalog.
- **Observed** shows the UTC source time. At query time the dashboard rejects incomplete or stale responses, observations older than two minutes or more than five seconds ahead, duplicate contracts and missing rates. An open dashboard can age between refreshes. Check the timestamp before using a displayed value.

On a query error, check the source, server clock and [API access limits](https://www.bitpont.com/developers/free-access/). Respect any retry delay. Do not treat a failed query as zero liquidity or a current rate.

## Verify the query offline

With Node.js 24 and jq 1.7 or later on your PATH, run `node examples/grafana/check.mjs` from the repository root. This checks the dashboard and runs its JQ selector on synthetic data without contacting Bitpont.

[Market data API](https://www.bitpont.com/developers/markets/) · [Hosted MCP setup](https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/) · [Discuss a data integration](https://www.bitpont.com/business/#partner-start)
