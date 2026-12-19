# Check a BTC market snapshot before refreshing a Node-RED dashboard

[Bitpont-BTC-Freshness.json](Bitpont-BTC-Freshness.json) separates a current native Hyperliquid BTC mark from data that needs review. Each click makes one [public market request](https://www.bitpont.com/api/v1/read/hyperliquid.markets?kind=perp). The flow uses built-in nodes only. It has no schedule, startup request, automatic retry, wallet or API key.

## Run once

1. Save the JSON file. In Node-RED, open **Import** and [select the file](https://nodered.org/docs/user-guide/editor/workspace/import-export). If you already have the **Bitpont BTC freshness** tab, use that copy.
2. Review the HTTP Request and Function nodes, then deploy the flow. Open the **Debug** sidebar.
3. Click the button beside **Check BTC** once. Look for **Display snapshot** or **Review warning**.

## Wire the two outputs

| Output of **Check identity and age** | Meaning | Suggested destination |
| --- | --- | --- |
| 1 · `ready` | `msg.payload.markUsd` is a decimal string. `observedAt` is the market time in UTC. | Update a dashboard and show the observation time. |
| 2 · `review` | `msg.payload.reason` explains why the check failed. No mark is included. | Mark the display unavailable and route the reason to a health indicator. |

Both messages use the topic `bitpont/hyperliquid/perp:0`. The fixed `msg.payload.url` opens the [BTC market on Bitpont](https://www.bitpont.com/perps/hyperliquid/btc/). The mark describes a past observation and cannot be used to execute a trade.

The flow requires one listed native BTC/USD perpetual with the key `perp:0`, an empty venue identifier and available metrics. It checks the response, catalog and market clocks against the Node-RED host. `ageMs` uses the oldest of those three timestamps. This example rejects stale flags, ages above two minutes and timestamps over five seconds ahead. Keep the host clock synchronized. These thresholds apply when you click. A dashboard that keeps a value on screen should also expire it locally.

Requests time out after 15 seconds. The flow sends transport failures to output 2. For HTTP 429, wait at least `retryAfterSeconds` before another manual check. The field is null if the server provided no integer delay. Review the [request limits](https://www.bitpont.com/developers/free-access/) before trying again.

## Verify the example

Tested with Node-RED 5.0.12 and Node.js 24. From the repository root, run the offline tests without installing Node-RED.

```sh
node --test tests/node-red-freshness.test.mjs
```

[Hyperliquid API guide](https://www.bitpont.com/developers/hyperliquid/) · [Connect an MCP client](https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/) · [Plan a partner integration](https://www.bitpont.com/business/#partner-start)
