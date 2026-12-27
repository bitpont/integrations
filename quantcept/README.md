# Connect Quantcept to Bitpont’s hosted MCP

Use [Bitpont’s hosted server](https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/) to check which inputs a market data tool accepts before using it. This repository provides a one-plugin catalog for the [Quantcept terminal](https://quantcept.io/docs/cli/plugins). No Fincept marketplace approval or listing is implied.

## Before installing

Quantcept 0.6.0 enables a plugin on installation. Check your existing MCP connections and installed plugins for `https://www.bitpont.com/api/v1/mcp?catalog=full` first. Use one connection method only. If you already use Bitpont, review its URL and permissions before changing it. Keep any existing compact integration that depends on the discovery helpers separate from this setup. If a catalog named `bitpont` is already registered, check its origin and skip the add command when it points here.

Review the [catalog](../quantcept-marketplace.json) and [plugin manifest](bitpont-mcp-remote/quantcept-plugin.json). The plugin declares one Streamable HTTP server with no local process, hooks or headers. Fincept sign-in is required for chat. Model and plan charges may apply. Bitpont public discovery needs no API key or wallet.

Keep approvals enabled. The full catalogue includes tools that can change state. Bitpont receives the arguments of calls you make. Never include API secrets, private notebook contents, wallet keys or seed phrases. If your client cannot ask before each call, stop after discovery.

## Install from Bitpont’s catalog

With the Quantcept CLI installed, run these two commands in a terminal.

```sh
quantcept plugin marketplace add github:bitpont/integrations
quantcept plugin install bitpont-mcp-remote@bitpont
```

Check `quantcept plugin list` for one entry named `bitpont-mcp-remote` from `bitpont`. If the terminal warns that it skipped the server, stop and check the URL and plugin version, even if it reports valid configuration.

For a manual connection instead, use `/mcp` inside a Quantcept chat. On the home screen that command only lists servers. Choose remote HTTP, the name `bitpont`, the URL `https://www.bitpont.com/api/v1/mcp?catalog=full` and no authentication for public discovery.

## Inspect a market lookup

Open the list of tools in a fresh session. Follow the catalogue pages to `bitpont_read_gmx_chart`. Try this request before granting any calls.

> Inspect the schema for bitpont_read_gmx_chart. Show its required field, read-only hint and allowed intervals. Do not invoke any tools.

Expect `market` as the required field, a true read-only hint and five intervals of `5m`, `15m`, `1h`, `4h` and `1d`.

Compare the result with [Bitpont’s market data guide](https://www.bitpont.com/developers/markets/). Tool discovery alone does not fetch prices. For a separate direct API example, inspect the [hourly BTC candles on GMX Arbitrum](https://www.bitpont.com/api/v1/read/gmx.chart?market=btc&interval=1h). The most recent candle can be incomplete.

## Remove the plugin

```sh
quantcept plugin disable bitpont-mcp-remote
quantcept plugin uninstall bitpont-mcp-remote
```

If you added the catalog solely for this plugin, remove it with `quantcept plugin marketplace remove bitpont`. For a manual connection, remove the entry through the client instead.

## Checks

From the repository root, run `node --test tests/quantcept.test.mjs`. The catalog and plugin were also tested with Quantcept 0.6.0 in an isolated CLI using a local Git mirror. Installation, listing, disabling and removal passed. A signed-in chat and in-app MCP discovery remain unverified.
