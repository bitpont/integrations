# Build with Bitpont.com

[Connect an AI client](https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/) · [Open the API explorer](https://www.bitpont.com/developers/api-reference/) · [Download these examples](https://raw.githubusercontent.com/bitpont/integrations/main/examples/Bitpont-Hosted-Examples.zip)

Start with [Hyperliquid markets](https://www.bitpont.com/perps/hyperliquid/) and the [Phoenix contract directory](https://www.bitpont.com/perps/markets/phoenix/). [Import 16 public reads in Node-RED or Postman](protocols/README.md) or compare the SOL identifiers in DuckDB. The same examples cover Jupiter Lend, Aave, Morpho, Pendle, Ostium, Boros and other markets.

For a single API request, open [GMX markets on Arbitrum](https://www.bitpont.com/api/v1/read/gmx.markets). The response contains an array in `data.markets`. Use the address to identify a market and the symbol to label it. You can try the same lookup in [Node-RED](data/Bitpont-Node-RED-GMX.json) or [LlamaIndex](clients/Bitpont-LlamaIndex.ipynb).

For a terminal example, run the following command from this directory with Python 3.10 or later. It compares USDC addresses on four networks using public data. It requires no additional packages, wallet or API key.

```sh
python markets/Bitpont-token-identity.py
```

Bitpont is a LiMiT product. These examples connect to Bitpont.com. Each third-party host has its own setup requirements. The examples describe integration patterns and make no claim of endorsement or availability in a particular app.

## AI clients and gateways

Use **Streamable HTTP** with `https://www.bitpont.com/api/v1/mcp`. Review a configuration before merging it into your existing settings. Keep approval prompts enabled. For discovery, allow only `bitpont_discoverTools` and `bitpont_getToolSchema`. A connection without a tool filter can expose a dispatcher capable of changing state.

> Find the GMX markets operation with bitpont_discoverTools. Use bitpont_getToolSchema to show the HTTP method, path and required inputs. Stop after inspecting the schema.

| Client | How to try it |
| --- | --- |
| [Continue](clients/Bitpont-Continue-MCP.yaml) | Add the server entry to your YAML settings. Inspect the resource list. |
| [RAGFlow](clients/Bitpont-RAGFlow.json) and [Paperclip](clients/Paperclip.json) | Import the JSON in your MCP settings. Check the configuration before enabling tools. |
| [Warp](clients/Warp.json) | Use the MCP JSON editor. Look for `bitpont_discoverTools` after saving. |
| [LibreChat](clients/LibreChat.yaml) | Merge the tool filter into `librechat.yaml`. Only discovery and schema inspection are included. |
| [LiteLLM](clients/LiteLLM.yaml) | Add the `markets` server to your proxy config. Select `bitpont_discoverTools` with `{"q":"GMX markets","limit":1}`. |
| [OpenCode](clients/OpenCode.permissions.json) | Name the remote server `markets`. Merge the resource rules in order to restrict reads to `bitpont://products/bridge`. Configure tool access separately. |
| [OpenLegion](clients/OpenLegion-connector.example.json) | Replace `researcher` with the intended agent. Inspect its capabilities before enabling calls. |
| [LangAlpha](clients/langalpha/) | Load the plugin folder or run `python clients/langalpha/skills/usdc-reserves/scripts/reserves.py` to compare Aave USDC reserves. |
| [Deno](clients/Bitpont-Deno-MCP.ts) | Run `deno run --no-config --allow-net=www.bitpont.com clients/Bitpont-Deno-MCP.ts`. The bridge resource prints `Bridge`. |
| [LangChain](clients/Bitpont-LangChain-Boros.py) | Inspect Boros market inputs. The file lists its Python dependencies. |
| [Ollama](clients/Bitpont-Ollama-options.py) | Map an MCP schema to a Python tool and inspect the options contract fields without starting a model. |
| [LlamaIndex](clients/Bitpont-LlamaIndex.ipynb) | Run the notebook to inspect a structured discovery result. |
| [Mistral](clients/mistral-pool-coverage.ipynb) | Compare token counts while retaining unavailable pools. The fixture runs offline with `mistral-common`. Live data is optional. |
| [npcpy](clients/npcpy_boros.py) | Use `MCPClientNPC` to retrieve the Boros maturity filter without a model. |
| [Rust agent SDK](clients/permissions.rs) | With the Bipa SDK's `mcp` feature, Tokio, serde_json and anyhow, check public order book permissions. |

[More client and gateway settings](clients/gateways.md) cover Laravel, Scalar, Gravitee, ngrok, Portkey and DeepEval. For Codex, Claude Code, Copilot, Cursor, Gemini CLI and Grok, see the [client settings on GitHub](https://github.com/bitpont/integrations/tree/main/examples/agent-connections).

## Dashboards and data pipelines

| Integration | First run |
| --- | --- |
| [Airbyte](data/Bitpont-Airbyte.yaml) | Import the declarative manifest. Preview bridge networks, GMX markets and Hyperliquid markets before configuring a destination. |
| [n8n](https://raw.githubusercontent.com/bitpont/n8n-nodes-bitpont/68e9348c4fa9c344f9573a19b0e28fd3ab9cfe84/examples/bitpont-directories.json) | Import the JSON file and run the manual workflow. [Seven results](https://github.com/bitpont/n8n-nodes-bitpont#run-with-built-in-n8n-nodes) cover GMX, Hyperliquid, Phoenix and USDC products on four networks. |
| [Node-RED](data/Bitpont-Node-RED-GMX.json) | Import the flow, deploy it and press **Find GMX markets** once. Check Debug for the market list. |
| [Appsmith](data/Bitpont-API-and-MCP-examples.html) | Download and open the HTML file locally. Choose one of five GET queries and copy its table binding. |
| [Nushell](data/Bitpont-market-pages.nu) | Run `nu data/Bitpont-market-pages.nu` to load up to two pages of Ostium pairs. |
| [QuestDB](data/Bitpont-QuestDB-HYPE.md) | Store quote time separately from response time. The walkthrough writes to a disposable local database. |
| [Strapi 5](data/Bitpont-Strapi-reserve-cards.mjs) | Run with Node.js 22+ and replace the sample entries with published collection records. Missing or ambiguous matches show as unknown. |
| [PHP](data/Bitpont-Morpho-market-labels.php) | Use PHP 8.1+ with cURL to label Ethereum Morpho markets by loan and collateral. Escape labels when rendering HTML. |
| [C#](data/BitpontNetworkPicker.cs) | Pass the JSON from [bridge networks](https://www.bitpont.com/api/v1/read/bridge.networks) to `BitpontNetworkPicker.Options`. Store IDs separately from display names. |
| [Plotly.js](data/plotly-networks.js) and [Highcharts](data/highcharts-candles.js) | Load your chart library and the container specified in the file. Plot listed token counts or Ostium closes. |
| [OpenRefine](data/OpenRefine.grel) | In **Add column by fetching URLs**, encode the search term, including any ampersands. Check the result with `value.parseJson().data.query`. |
| [ESPHome](data/ESPHome.yaml) | Merge the button into a configuration with `http_request` and JSON support. Check the buffer size on your device before deploying. |

## Market research

| Task | Example |
| --- | --- |
| Check token identity | [Compare chain and address](markets/Bitpont-token-identity.py) before using a symbol. |
| Compare REST and MCP | [Read ETH expiries and verify the direction of an Etherlink pair](markets/Bitpont-API-MCP-examples.py). |
| Inspect a derivatives market | [Resolve Hyperliquid book keys](markets/Bitpont-Hyperliquid-market-keys.py) or [check an Ostium spread and distinguish LlamaLend vaults](markets/Bitpont-Ostium-LlamaLend.py). |
| Match mSOL as collateral | [Follow the walkthrough](markets/Bitpont-mSOL-guide.md), [run the Python example](markets/Bitpont-mSOL-vaults.py) or import the [Solana OpenAPI subset](markets/Bitpont-Solana-reads.openapi.json). |
| Explore maturity and lending data | Open the [Pendle calendar](markets/Bitpont-Pendle-maturities.ipynb) or [Jupiter Lend threshold chart](markets/jupiter_lending_thresholds.ipynb) in Jupyter. Refresh snapshots before interpreting them. |
| Read data in a bot | [pybotters](markets/pybotters_ostium.py) checks the BTC/USD quote. [Freqtrade](markets/freqtrade_usdc.py) uses `requests` for a USDC reference price. The callback skips backtests. |
| Check Solana quotes | Run `node markets/SoFinance-quote-check.mjs` with Node.js 24. The [fixture](markets/SoFinance-quote-check.mjs) checks the fee side, mint and minimum. Add `--live` for two unsigned requests. |

## Treasury and wallet funding

- **Aave** · Run `python treasury/reserve_watch.py 100000` to compare a local amount against two reserves using the [monitor](treasury/reserve_watch.py) and [Digital Oracle reader](treasury/aave_provider.py). Review the [World Intel adapter](treasury/world_intel.py) for an async fetcher or use the [AgentOS watcher](treasury/watch_bitpont.py) with a private state directory.
- **Yearn and Euler** · Run `python treasury/vault_watch.py yearn --pages 2`. The [scanner](treasury/vault_watch.py) exits with code 2 for incomplete coverage. Keep the warnings with the results.
- **CSV and x402** · The [CSV checker](treasury/payroll_review.py) expects `address,amount` and keeps the file local. Check recipients independently. Run `node treasury/zynd.mjs --test` for [Zynd preflight fixtures](treasury/zynd.mjs). A real balance check shares the public address with your selected RPC service.
- **Wallets and checkout** · [Choose a wallet example](wallets/README.md) or [integrate checkout funding](https://github.com/bitpont/integrations/tree/main/examples/usdc-funding). Review live [swap](https://www.bitpont.com/swap/) and [bridge](https://www.bitpont.com/bridge/) terms on Bitpont.com.

Quotes expire. Check the receiving network, token address, fees, gas and minimum received before approving any action in a wallet. Bitpont can earn [fees](https://www.bitpont.com/fees/). The examples do not sign transactions.

[API access and limits](https://www.bitpont.com/developers/free-access/) · [Integration license](https://github.com/bitpont/integrations/blob/main/LICENSE)
