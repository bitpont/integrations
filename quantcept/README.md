# Connect Quantcept to Bitpont’s hosted MCP

Use [Bitpont’s hosted server](https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/) to check which inputs a market data tool accepts before using it. This repository provides a one-plugin catalog for the [Quantcept terminal](https://quantcept.io/docs/cli/plugins). No Fincept marketplace approval or listing is implied.

## Before installing

Quantcept 0.6.0 enables a plugin on installation. Check your existing MCP connections and installed plugins for `https://www.bitpont.com/api/v1/mcp` first. Use one connection method only. If you already have the URL, reuse it. If a catalog named `bitpont` is already registered, check its origin and skip the add command when it points here.

Review the [catalog](../quantcept-marketplace.json) and [plugin manifest](bitpont-mcp-remote/quantcept-plugin.json). The plugin declares one Streamable HTTP server with no local process, hooks or headers. Fincept sign-in is required for chat. Model and plan charges may apply. Bitpont public discovery needs no API key or wallet.

Keep approvals enabled. The general dispatcher can invoke operations beyond public reads. Bitpont receives the arguments of calls you make. Never include API secrets, private notebook contents, wallet keys or seed phrases. If your client cannot ask before dispatch, stop after discovery.

## Install from Bitpont’s catalog

With the Quantcept CLI installed, run these two commands in a terminal.

```sh
quantcept plugin marketplace add github:bitpont/integrations
quantcept plugin install bitpont-mcp-remote@bitpont
```

Check `quantcept plugin list` for one entry named `bitpont-mcp-remote` from `bitpont`. If the terminal warns that it skipped the server, stop and check the URL and plugin version, even if it reports valid configuration.

For a manual connection instead, use `/mcp` inside a Quantcept chat. On the home screen that command only lists servers. Choose remote HTTP, the name `bitpont`, the URL `https://www.bitpont.com/api/v1/mcp` and no authentication for public discovery.

## Inspect a market lookup

In a fresh session check for `bitpont_searchTools`, `bitpont_getTool` and `bitpont_callTool`. Start with this request.

> Use bitpont_getTool to inspect bitpont_read_gmx_chart. Show its method, public access, read-only flag and accepted time intervals. Stop before calling bitpont_callTool.

Compare the result with [Bitpont’s market data guide](https://www.bitpont.com/developers/markets/). Tool discovery alone does not fetch prices. For a separate direct API example, inspect the [hourly BTC candles on GMX Arbitrum](https://www.bitpont.com/api/v1/read/gmx.chart?market=btc&interval=1h). The most recent candle can be incomplete.

## Remove the plugin

```sh
quantcept plugin disable bitpont-mcp-remote
quantcept plugin uninstall bitpont-mcp-remote
```

If you added the catalog solely for this plugin, remove it with `quantcept plugin marketplace remove bitpont`. For a manual connection, remove the entry through the client instead.

## Checks

From the repository root, run `node --test tests/quantcept.test.mjs`. The catalog and plugin were also tested with Quantcept 0.6.0 in an isolated CLI using a local Git mirror. Installation, listing, disabling and removal passed. A signed-in chat and in-app MCP discovery remain unverified.
