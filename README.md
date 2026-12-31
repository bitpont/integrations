# Bitpont Integrations

[Swap SOL to USDC on Solana](https://www.bitpont.com/swap/sol/usdc/?utm_source=github&utm_medium=repository&utm_campaign=swap&utm_content=integrations#swap-workspace) · [Bridge SOL to USDC on Base](https://www.bitpont.com/bridge/solana/sol/base/usdc/?utm_source=github&utm_medium=repository&utm_campaign=sol_to_base&utm_content=integrations#bridgeTicket) · [Bridge USDC from Ethereum to Base](https://www.bitpont.com/bridge/ethereum/usdc/base/usdc/?utm_source=github&utm_medium=repository&utm_campaign=usdc_to_base&utm_content=integrations#bridgeTicket)

Use a market link to send the customer to Bitpont.com for a fresh quote and wallet review. No installation or quote relay is required for these links. Check the destination, minimum received and [route fees](https://www.bitpont.com/fees/).

**Pay multiple recipients on Solana** · [Open the wallet and CSV form](https://www.bitpont.com/treasury/solana-workspace/?utm_source=github&utm_medium=repository&utm_campaign=solana_payouts&utm_content=integrations) or [prepare a local draft](https://www.bitpont.com/treasury/solana-bulk-payments/). Use one asset per file and review each batch before signing.

**On a phone?** [Choose a swap or bridge across six networks](https://bitpont.github.io/bitpont/#routes) and turn on **Use a phone wallet or QR code**. The [downloadable wallet tool](examples/wallet-actions/README.md) also supports USDT swaps on Solana and payment drafts on Base and BNB Chain.

**Using a Base Safe?** [Review USDC payments in Safe Wallet](examples/safe-wallet/README.md). Check a batch against the Safe balance and your reserve before opening a swap or mass send.

**Building a wallet or an x402 checkout?** When a customer needs USDC on Base, offer a [swap from ETH on Base](https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace) or a [USDC bridge from Solana](https://www.bitpont.com/bridge/solana/usdc/base/usdc/#bridgeTicket). [Choose a route for a confirmed shortfall](examples/usdc-funding/README.md#review-funding-on-bitpont) or [explore partner checkout options](https://www.bitpont.com/business/wallets/).

**Compare protocols** · [Hyperliquid](https://www.bitpont.com/perps/hyperliquid/) · [Phoenix](https://www.bitpont.com/perps/markets/phoenix/) · [Solana Earn](https://www.bitpont.com/earn/solana/) · [16 reads for Node-RED, Postman and DuckDB](examples/hosted/protocols/README.md)

**Looking for a connector?** [Find an example by tool](examples/hosted/README.md) or [run a public market lookup](https://www.bitpont.com/api/v1/read/gmx.markets). The examples include configuration files, notebooks and data connectors. Start without a wallet.

**Use a ready-made integration** · [Choose a download](DOWNLOADS.md) · [Try Widget Studio](https://www.bitpont.com/developers/widgets/) · [Open the API explorer](https://www.bitpont.com/developers/api-reference/)

## Connect an AI agent to Bitpont

**Only need a Solana quote?** [Install the DeerFlow skill or Open WebUI tool](examples/quote-tools/README.md) to estimate SOL to USDC or the reverse. It returns the minimum, fee and market link without requesting a wallet.

[Connect to hosted Bitpont MCP](https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/) · [Download agent settings](https://raw.githubusercontent.com/bitpont/integrations/main/examples/agent-connections/Bitpont-Agent-Connections.zip) · [Choose an AI client](examples/agent-connections/README.md) · [Explore all 13 API products](examples/agent-connections/README.md#product-guides) · [Get the Bitpont SDK](https://www.bitpont.com/developers/sdk/)

Choose **Streamable HTTP**, name the connection `bitpont` and enter the server URL.

```text
https://www.bitpont.com/api/v1/mcp
```

Check for an existing Bitpont entry before adding one. Keep individual tool approvals enabled. Public discovery needs no wallet, API key, local server or widget relay. For clients that accept `mcpServers` with a `url`, see [the hosted configuration](plugins/mcp.example.json).

**Test the connection** with a schema lookup. Call `bitpont_getToolSchema` with `{"name":"bitpont_bridgeQuote"}` and inspect the source and destination fields. Stop before requesting a quote.

**For discovery only**, allow `bitpont_discoverTools` and `bitpont_getToolSchema`. Keep `bitpont_callTool` disabled. Use [client settings](examples/agent-connections/README.md) or [try a lookup in your browser](https://www.bitpont.com/help/ai-agents/#agent-try).

Already using the six local tools? [Review the local setup before switching](plugins/README.md#local-adapter). If your client reads the example file directly, save a separate copy of your current settings before updating the checkout.

## Preview a website integration

[Open Widget Studio](https://www.bitpont.com/developers/widgets/) · [Try a public API request](https://www.bitpont.com/help/ai-agents/#agent-try) · [Review partner options](https://www.bitpont.com/business/#partner-start) · [API quickstart](https://www.bitpont.com/developers/quickstart/)

**Check the customer experience first.** Open [USDC → EURC on Arc](https://www.bitpont.com/swap/arc/usdc/eurc/) or [bridge ETH from Ethereum to BOB](https://www.bitpont.com/bridge/ethereum/eth/evm-60808/eth/). Enter the amount on Bitpont.com. Compare the minimum output, [fees](https://www.bitpont.com/fees/) and network before approving anything in your wallet. Market links carry the selected pair, so users can review fresh terms themselves.

**Add a direct link to your site.** Choose the pair in the preview and verify its direction. In [Studio built from this checkout](PARTNERS.md#preview-widget-studio), select **Copy Bitpont link** and paste the HTML into your page. Visitors open the pair on Bitpont.com. Your page needs no scripts or relay.

**Show Earn opportunities on your site.** [Configure the yield widget](https://www.bitpont.com/business/websites/) by choosing a network, theme and number of results. Select **Load live preview** to check the list, then **Copy embed code**. The widget shows public data. It cannot connect a wallet, accept a deposit or execute a trade.

## Choose an integration

| Use case | Guide |
| --- | --- |
| AI clients and gateways | [Continue, RAGFlow, LibreChat, LiteLLM, Deno, LangChain, LlamaIndex and more](examples/hosted/README.md#ai-clients-and-gateways) |
| Dashboards and data pipelines | [Airbyte, Node-RED, Appsmith, QuestDB and chart examples](examples/hosted/README.md#dashboards-and-data-pipelines) |
| Market research | [Solana, Pendle, Hyperliquid, token identity and USDC checks](examples/hosted/README.md#market-research) |
| Stripe Payment Element | [Show optional market links for an eligible checkout](examples/usdc-funding/STRIPE.md) |
| Swap and bridge widgets | [Embedding and market IDs](PARTNERS.md) |
| Sui wallet preview | [Decode a synthetic SUI to USDC example and catch recipient and minimum changes](examples/sui-preview/README.md) |
| Sui route catalogue | [Swap SUI for USDC](https://www.bitpont.com/swap/sui/sui/usdc/) or [USDC for SUI](https://www.bitpont.com/swap/sui/usdc/sui/) on Bitpont. Preview either direction with the [bot commands](bot/README.md). |
| Wallet funding and x402 | [Offer a USDC swap or bridge before payment](examples/usdc-funding/README.md) |
| thirdweb wallets and EIP-681 | [Check a USDC payment request and selected source balances](examples/usdc-funding/THIRDWEB.md) |
| Solana Pay | [Check a mainnet USDC shortfall before payment](examples/usdc-funding/README.md#fund-a-solana-pay-transfer) |
| WordPress | [Help visitors get USDC on Solana or Base](examples/wordpress/README.md) |
| WooCommerce classic checkout | [Optional Base USDC links for the CoderPress Coinbase Business gateway](examples/wordpress/coinbase/README.md) |
| WooCommerce Checkout Blocks | [Base USDC swaps and bridges for shoppers using CoderPress Coinbase Business](examples/wordpress/coinbase-blocks/README.md) |
| Shopify Payments | [Add optional Base USDC help to a Shopify cart](examples/shopify/README.md) |
| BTCPay invoices | [Offer optional Base USDC funding after a trusted invoice shortfall](examples/btcpay/README.md) |
| Telegram and Discord | [Add a USDC destination menu to Telegram or swap and bridge choices to Discord](bot/README.md) |
| Trading integrations | [Check minimum output in Python](trading/README.md) |
| OpenBB / FINOS Workspace | [Compare GMX open interest and Pendle yields on Arbitrum](openbb/README.md) |
| Excel and Power BI | [Check Ethereum USDC reserve liquidity and status in Power Query](examples/power-query/README.md) |
| DegenView | [Chart GMX hourly BTC prices or import completed hours](examples/degenview/README.md) |
| dlt | [Separate Orca pool fees from adaptive base fees on Solana](examples/dlt/README.md) |
| Hurl | [Check Base and Solana network selectors against the public API and hosted MCP](examples/hurl/README.md) |
| Redash | [Monitor the last completed BTC hour and 24-hour change on GMX](examples/redash/README.md) |
| Homarr | [View BTC and ETH open interest on GMX Arbitrum](examples/homarr/README.md) |
| Earn dashboard | [Explore Earn markets](https://www.bitpont.com/earn/explore/) · [Inspect five Base results](https://www.bitpont.com/api/v1/read/earn.opportunities?network=base&limit=5) · [Compare yield after costs](https://www.bitpont.com/help/ai-agents/compare-earn-yield-and-costs/) |
| Market data analysis | [SparkLend reserve changes in DuckDB](examples/duckdb/README.md) or [Pendle rates in Grafana](examples/grafana/README.md) |
| Quantcept terminal | [Install the hosted MCP plugin or connect manually](quantcept/README.md) |
| Hosted MCP | [Connect to Bitpont.com](https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/) over Streamable HTTP at `https://www.bitpont.com/api/v1/mcp` |
| Market discovery | [Check current networks](https://www.bitpont.com/swap/networks/) · [Snapshot sources](DATA.md) |

Route availability depends on liquidity, amount and network support. Confirm the full contract address or mint on the selected network before trading.

For a yield dashboard, match the network, protocol and token addresses in `data.rows`. Use the [market data API](https://www.bitpont.com/developers/markets/) or inspect `bitpont_read_earn_opportunities` in the full MCP tool list. Show when the data was observed and leave out stale or incomplete results.

## Quotes, fees and privacy

Use the fees returned with each quote. The 0.40% Bitpont fee on eligible LI.FI EVM swaps is already reflected in the output. Other markets may use different terms. Network costs and provider fees can apply. Review [the fee policy](https://www.bitpont.com/fees/) and the final wallet request.

The integrations do not receive private keys, sign transactions or execute trades. Ask for consent before passing a public address to an estimate service. A review click records interest. Confirm completed transactions and any fee transfers separately.

## Add a widget to your site

[Preview a swap or bridge on Bitpont.com](https://www.bitpont.com/developers/widgets/) before adding the widget. A plain market link works without a relay. Live quotes inside the widget require a relay on your site.

[Get the latest Partner Kit](https://github.com/bitpont/integrations/releases/latest) · [Upgrade notes](CHANGELOG.md)

Version 1.3.0 includes [Safe payout reviews](PARTNERS.md#safe-treasury) and [classic WooCommerce checkout help](examples/wordpress/coinbase/README.md) for USDC on Base. For a Solana USDC payment, see the [Wallet Standard example](examples/usdc-funding/SOLANA-WALLET.md). The Partner Kit is a source archive. For a staging store, choose the [classic or Checkout Blocks plugin](DOWNLOADS.md#checkout-and-wallets) that matches your checkout.

Verify the ZIP against the [release checksum](#verify-a-release), upgrade the widget and relay together and clear cached scripts. Copy the full embed again from the bundled Studio to keep a direct market link visible if the widget script cannot load.

**Moving from v1.1.3** · The example in `plugins/mcp.example.json` connects to hosted discovery. If a client loads that file directly, save its existing settings before upgrading. The [local adapter](plugins/README.md#local-adapter) remains available for workflows that use the six local tool names.

If an embed still references 1.1.1, update both components and clear caches before requesting Ethereum bridge estimates. See the [precision correction](DATA.md) for bTSLA, bMSTR and bNVDA.

![Widget Studio with a USDC to WETH swap on Base and its embed code](docs/studio.png)

## Start with a wallet-free example

With Node.js 24, run the first command from the repository root to resolve two markets offline. The second requests a live 100 USDC to WETH estimate on Base. It sends a request to Bitpont only when you run it.

```sh
node examples/markets.mjs
node examples/quote.mjs
```

The example displays output, minimum received, fee rate and fee amount. An estimate can expire or be unavailable. To price a different pair, pass the market ID copied from Widget Studio and the amount as a decimal string.

<details>
<summary>Workflow integrations for n8n, AgentKit, Dify, Cline and Langflow</summary>

## Read perpetual markets and USDC products in n8n

[Download the built-in workflow](https://raw.githubusercontent.com/bitpont/n8n-nodes-bitpont/68e9348c4fa9c344f9573a19b0e28fd3ab9cfe84/examples/bitpont-directories.json) and import the JSON file in n8n. Review the HTTP Request and Code nodes, then select **Execute workflow**. No custom package, credentials or wallet are needed.

Open **Review Bitpont results**. The first three items identify GMX BTC, Hyperliquid SOL and Phoenix SOL. Phoenix provides a directory link only. The other four contain the first ten USDC products per network on Ethereum, Base, Arbitrum and Solana. Use **Split Out** on the rows field to handle each product separately. To change the network or page, see the [Bitpont node examples](https://github.com/bitpont/n8n-nodes-bitpont#run-with-built-in-n8n-nodes).

## Get a quote in n8n

[Download the n8n workflow JSON](https://raw.githubusercontent.com/bitpont/integrations/main/examples/Bitpont-n8n-Swap-Quote.json) and import the saved file into a new workflow. Select **Execute workflow** to request one [SOL to USDC](https://www.bitpont.com/swap/sol/usdc/) estimate. It uses only built-in nodes and needs no API key or wallet.

Open **Review SOL to USDC**. The example requests 0.1 SOL at 0.50% slippage tolerance. To change the size, edit only the `amount` string in the HTTP request. The final node shows the input SOL, estimated and minimum USDC, quoted Bitpont fee in its own token and a UTC review deadline. It hides amounts if the quote is stale at run time or fails validation.

Saved results do not refresh. Open [SOL to USDC on Bitpont](https://www.bitpont.com/swap/sol/usdc/) and enter your amount again to review fresh terms, including [fees](https://www.bitpont.com/fees/) and gas. No fee is collected for this estimate. The workflow never signs or submits a trade.

[Read the network quote guide](https://www.bitpont.com/developers/swap-networks/) · [Plan an integration with Bitpont](https://www.bitpont.com/business/#partner-start)

## Check a USDC contract in n8n

[Download the USDC workflow](https://raw.githubusercontent.com/bitpont/integrations/main/examples/Bitpont-n8n-USDC.json). In a new n8n workflow, choose **Import from File**, then **Execute workflow**. The built-in nodes make one public request to [Bitpont’s bridge token API](https://www.bitpont.com/api/v1/read/bridge.tokens?chainId=evm%3A5042&q=USDC). No credentials, wallet or schedule are needed.

Open **Check USDC**. On [Arc](https://www.bitpont.com/bridge/networks/evm-5042/), the native balance uses 18 decimals and the [ERC-20 interface](https://docs.arc.io/arc/references/contract-addresses) uses six. The workflow looks for exactly one row matching [Circle’s contract](https://developers.circle.com/stablecoins/usdc-contract-addresses) on the selected network and checks the symbol, decimals and native flag. It stops on missing, conflicting or duplicate matches.

To check Arbitrum, Codex, HyperEVM, Plasma, World Chain or X Layer, copy an ID from the workflow note into **Choose chain**. Inspect `partial` and `freshness` before using the result. A match identifies a token in the response. It cannot confirm liquidity or a bridge route.

[Look up tokens with Bitpont MCP](https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/) · [Discuss a workflow integration](https://www.bitpont.com/business/#partner-start)

## Audit duplicate token symbols with jq or Langflow

Run `sh examples/langflow/inspect.sh 5042 USDC` with curl and jq. The [symbol audit](examples/langflow/README.md) lists distinct identities, flags conflicting decimal counts and reports incomplete coverage. Change the chain and ticker for another lookup. A Langflow preview uses the same query.

## Check a USDC destination in Coinbase AgentKit

[Run the Python action](examples/agentkit/README.md) to check USDC on X Layer, World Chain or Arc before opening the corresponding bridge page from Arbitrum. The action uses [Bitpont’s hosted MCP server](https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/). It verifies the destination contract and reports any deBridge warning separately. A token match alone cannot confirm a quote. No wallet, key or model is required.

## Check a USDC route in Dify

A support workflow can answer “Which page shows USDC from Arbitrum to World Chain?” with [the matching Bitpont page](https://www.bitpont.com/bridge/arbitrum/usdc/evm-480/usdc/). The tool checks both chain IDs and both token contracts. Show the returned link only when `status` is `listed`. A catalog entry cannot establish current fees or liquidity.

The Dify plugin in `dify/` uses one public API request. It accepts two network selections and needs no wallet or API key. To build from this checkout, use the Dify CLI and a fresh Python 3.12 virtual environment.

```sh
python -m pip install -r dify/requirements.txt
python -B dify-tests/test_dify.py
dify plugin package ./dify -o bitpont-0.1.0.difypkg
```

See the plugin README in `dify/` for the network choices and response fields. The package is separate from the Partner Kit.

## Connect Cline to Bitpont MCP

First check that the name `bitpont` is unused in your Cline MCP settings. The command below saves the hosted connection without a Bitpont key. It skips the setup wizard. Run model sessions with approvals enabled and inspect each call before accepting it.

```sh
cline mcp install bitpont --transport http --yes "https://www.bitpont.com/api/v1/mcp"
cline --auto-approve false
```

Try this request in a configured Cline session.

> Use bitpont_getToolSchema to inspect bitpont_read_bridge_tokens. Show the method and required fields. Stop after the schema lookup.

Compare the result with [World Chain tokens on Bitpont](https://www.bitpont.com/api/v1/read/bridge.tokens?chainId=evm%3A480&q=USDC). The [MCP guide](https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/) covers client setup and approvals. To remove the connection, run `cline mcp uninstall bitpont`. Check the configured URL and approval settings before opening a session.

</details>

<details>
<summary>Market data examples for notebooks, spreadsheets and dashboards</summary>

## Compare BTC and ETH hourly closes in Colab or Jupyter

[Run in Google Colab](https://colab.research.google.com/github/bitpont/integrations/blob/main/examples/bitpont-gmx-history.ipynb) · [View the notebook on GitHub](examples/bitpont-gmx-history.ipynb)

Choose 24 hours, three days or a week and run all cells. Two public [Bitpont chart requests](https://www.bitpont.com/developers/markets/) compare BTC and ETH on GMX Arbitrum. Turn on `check_mcp` to verify every completed close against the [hosted MCP server](https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/). Missing hours, stale data or a mismatch stop the comparison. No Bitpont key or wallet is needed.

## Record perpetual funding in Google Sheets

[Install the Sheets menu](examples/google-sheets/README.md) to compare BTC, ETH and SOL funding rates and see differences from BTC in basis points. One manual [public request](https://www.bitpont.com/api/v1/read/hyperliquid.markets?kind=perp) adds three timestamped rows with mark prices and links to the markets on Bitpont. No API key, wallet or schedule is needed.

## Compare SparkLend reserves in DuckDB

[Run the DuckDB comparison](examples/duckdb/README.md) to spot changes in borrowing flags and liquidity across Ethereum blocks. Each live run makes one public request to [Bitpont’s SparkLend API](https://www.bitpont.com/api/v1/read/sparklend.markets). Replay saved snapshots offline and open the matching reserve by contract on Bitpont.

## Compare Pendle rates in Grafana

[Import the Grafana dashboard](examples/grafana/README.md) to compare implied and underlying APY, liquidity and maturities on the first page of [Bitpont’s Ethereum Pendle markets](https://www.bitpont.com/earn/pendle/markets/ethereum/). Select a contract to open its market on Bitpont. The Infinity data source makes one public request when the dashboard opens. Automatic refresh starts disabled.

## View GMX open interest in Glance

[Preview one snapshot or add the widget](examples/glance/README.md) to see long and short shares for [BTC](https://www.bitpont.com/perps/arbitrum/btc/) and [ETH](https://www.bitpont.com/perps/arbitrum/eth/) on Arbitrum. One [Bitpont API request](https://www.bitpont.com/api/v1/read/gmx.markets) supplies both markets and their UTC update times.

For a lending dashboard, [add the Morpho view](examples/glance/README.md#morpho-liquidity-on-base) to check USDC liquidity and utilization in the [wstETH collateral market on Base](https://www.bitpont.com/earn/base/morpho/0x13c42741a359ac4a8aa8287d2be109dcf28344484f91185f9a79bd5a805a55ae/). Each widget can run on its own.

## Review swaps and payouts in Sim

Import the [SOL and USDC quote](examples/sim/Bitpont-Solana-Quote.json) to check a swap in either direction, or use the [Solana USDC payout review](examples/sim/Bitpont-Solana-Payouts.json) to reconcile a CSV against Bitpont’s payment batches. Both workflows use built-in Sim blocks and leave signing in your wallet. [Preview the workflows and check the input format](examples/sim/README.md).

### Compare GMX open interest in Sim

[Download the Sim workflow](https://raw.githubusercontent.com/bitpont/integrations/main/examples/sim/Bitpont-GMX-Interest.json) and follow the [preview and import steps](examples/sim/README.md). Each manual run makes one public request to [Bitpont’s GMX API](https://www.bitpont.com/api/v1/read/gmx.markets). The **Compare** block returns the observation time and the exact difference between long and short open interest for each available Arbitrum market.

The output uses raw integer strings to preserve precision. No wallet, Bitpont key, model or schedule is needed.

## Load Arbitrum open interest into a warehouse

[Install the Singer tap for Meltano](singer/README.md) to collect one [GMX market snapshot](https://www.bitpont.com/api/v1/read/gmx.markets) per run. It preserves exact long and short amounts as strings, checks the age of each update and includes direct market links for [ETH](https://www.bitpont.com/perps/arbitrum/eth/) and [BTC](https://www.bitpont.com/perps/arbitrum/btc/). The extractor needs no wallet or API key.

## Check BTC dashboard data in Node-RED

[Download the flow](https://raw.githubusercontent.com/bitpont/integrations/main/examples/node-red/Bitpont-BTC-Freshness.json) and [import it into Node-RED](examples/node-red/README.md). One click checks the identity and age of a [BTC perpetual market snapshot](https://www.bitpont.com/perps/hyperliquid/btc/). A current mark goes to the first output. Stale data, rate limits and connection errors go to the second output without a price. The flow uses only built-in nodes and has no automatic requests.

## Build a Pendle maturity calendar in Kestra

[Download the ready-to-run Kestra flow](https://raw.githubusercontent.com/bitpont/integrations/main/examples/kestra/pendle-maturity-calendar.yaml) to turn [Ethereum market data](https://www.bitpont.com/api/v1/read/pendle.markets?network=ethereum) into a UTC calendar. The flow checks every page, distinguishes contracts that share a name and produces an `.ics` file when maturities fall inside your chosen window. The default window is 30 days and the schedule starts disabled.

[Setup, outputs and offline checks](examples/kestra/README.md) · [Plan a data integration with Bitpont](https://www.bitpont.com/business/#partner-start)

## Check an Arbitrum USDC import in OpenConnector

[Run the OpenConnector provider](examples/openconnector/README.md) to compare a contract and its expected decimals with [Bitpont’s Arbitrum catalog](https://www.bitpont.com/bridge/networks/arbitrum/). A single public lookup flags missing or partial results. The address and expected precision stay in your runtime. Use the same action through OpenConnector’s local MCP tools.

</details>

## Run Widget Studio

**Prebuilt Partner Kit.** Extract the kit, enter the `Bitpont-Partner-Kit` folder, and run `node relay/server.mjs`. Its scripts use the included assets.

**Source checkout.** Use Node.js 24, npm and Python 3.9 or later.

```sh
npm ci --ignore-scripts
npm run build
npm start
```

Open [the local Studio](http://127.0.0.1:8787/) and choose **Swap** or **Bridge**. Select a network and look up a token by address. Copy the embed code for a website or copy the market ID for an adapter. The preview server binds to loopback.

## Look up a token with OpenCLI

[Install the Bitpont plugin for OpenCLI](opencli/README.md) to compare native balances and contracts by network, symbol and decimals. The following command makes one public request to [Bitpont’s bridge token API](https://www.bitpont.com/api/v1/read/bridge.tokens?chainId=evm:5042&q=USDC). It reports incomplete coverage and requires no wallet or API key.

```sh
opencli bitpont tokens USDC --chain evm:5042 -f json
```

## Check token identity across networks

The [network reference](docs/network-reference.md) lists all 60 chain identifiers and the matching swap and bridge slugs. In a checkout of `main`, compare an exact token across both products offline. For example, inspect the six-decimal USDC interface on Arc.

```sh
node examples/asset-identity.mjs evm:5042 --address 0x3600000000000000000000000000000000000000
```

Run `node examples/asset-identity.mjs --audit` to find conflicting decimals or native asset flags. The corrected snapshot has no precision or native asset conflicts. Two flagged Solana assets still cause the audit to exit with code `2` for review. Check current onchain metadata before calculating amounts.

Before using external chain metadata, [compare native gas symbols and decimals offline](docs/network-reference.md#compare-native-currencies-with-a-local-chain-registry). The example covers Stable’s two USDT0 interfaces and the conflicting entries for chain ID 999.

## Inspect a network in Postman or Bruno

[Download the collection](https://raw.githubusercontent.com/bitpont/integrations/main/examples/Bitpont.postman_collection.json) or [review the JSON](examples/Bitpont.postman_collection.json) before importing. In Postman or Bruno, choose **Import** and select the downloaded file. No API key, wallet or environment is required.

1. Open **Arc** and send **Swap settings (arc)**. Check the example token identifiers against the [swap network guide](https://www.bitpont.com/developers/swap-networks/).
2. In the same folder, send **Bridge tokens (evm:5042)**. The bridge endpoint uses a chain ID. A token can appear in the swap catalogue without appearing in the bridge response.
3. Before embedding a pair, check the exact contract or mint and request a fresh estimate. Token lists can be partial and do not establish a live route.

The file groups 26 swap lookups and 52 bridge lookups into 58 network folders. The collection excludes Abstract and Zircuit. For native ETH on Abstract, use the [withdrawal estimate link](#estimate-gas-for-an-abstract-eth-withdrawal). Each request is a public GET to Bitpont. Send one request at a time to stay within the [shared request budget](https://www.bitpont.com/developers/free-access/). If the service returns HTTP 429, follow `Retry-After`.

To export one network offline, pass a chain ID such as `evm:5042` or `solana:mainnet` to the generator in a checkout of `main`. For example, the first command exports Arc and the second rebuilds the full collection.

```sh
node examples/network-collection.mjs evm:5042 > arc.postman_collection.json
node examples/network-collection.mjs > examples/Bitpont.postman_collection.json
```

## Embed a market

Host `dist/bitpont.js` at `/bitpont.js` on your HTTPS website. Load the script once. The following elements open the selected market for review.

```html
<script defer src="/bitpont.js"></script>
<bitpont-swap theme="dark"></bitpont-swap>
<bitpont-bridge theme="light"></bitpont-bridge>
```

For estimates inside the widget, mount the [quote relay](relay/README.md) at `/bitpont/quote` on your origin and add `quotes="relay"` to the element. The [Partner Kit guide](PARTNERS.md) includes complete examples and event handling.

### Generate a swap widget for one network

Use the [swap example](examples/swap.mjs) from a checkout of `main` with Node.js 24. If your website has no quote relay, this gives you the same **Market links** mode you can select in Widget Studio.

```sh
node examples/swap.mjs --networks
node examples/swap.mjs --find base USDC
node examples/swap.mjs base native 0x833589fcd6edb6e08f4c7c32d4f71b54bda02913 > swap.html
```

The last command writes an HTML fragment for [ETH to USDC on Base](https://www.bitpont.com/swap/base/eth/usdc/?utm_source=github&utm_medium=repository&utm_campaign=eth_to_usdc&utm_content=integration_example#swap-workspace). Check the market ID and review URL printed in your terminal, then paste the fragment into the page that serves `/bitpont.js`. Include the script tag just once per page.

Use `--find` to see every matching identifier and its review status. For example, `node examples/swap.mjs --find ethereum USDC` shows two contracts. Verify the full identifier with the issuer before using it. The example refuses flagged tokens and unsupported directions. It warns when a selected token is unreviewed.

Use `native` only where `--networks` offers it. Arc and Solana require both identifiers in this swap catalogue. For [USDC to EURC on Arc](https://www.bitpont.com/swap/arc/usdc/eurc/), run the following command.

```sh
node examples/swap.mjs arc 0x3600000000000000000000000000000000000000 0xbef5f6d51cb62b58e6a8f77868681825c6fe21c1
```

Both examples use the offline [catalogue](DATA.md). Check the pair on Bitpont for current availability and pricing.

### Help visitors get USDC on Base

Choose the command that matches the source asset. Both examples open the same Base USDC contract. The source networks use different token identifiers.

```sh
node examples/bridge.mjs solana native base 0x833589fcd6edb6e08f4c7c32d4f71b54bda02913 > sol-to-base.html
node examples/bridge.mjs ethereum 0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48 base 0x833589fcd6edb6e08f4c7c32d4f71b54bda02913 > usdc-to-base.html
```

Check the printed market against [SOL from Solana](https://www.bitpont.com/bridge/solana/sol/base/usdc/#bridgeTicket) or [USDC from Ethereum](https://www.bitpont.com/bridge/ethereum/usdc/base/usdc/#bridgeTicket). For a plain link, use the market URL directly. Keep amounts, addresses and referral settings out of the link. Bitpont shows the current routes and fees when the customer requests a quote.

### Select a bridge asset when symbols collide

Elysium has two assets named HYPE in the [catalogue](DATA.md). To select native HYPE for a bridge from Ethereum, run the [bridge example](examples/bridge.mjs) from a checkout of `main` with Node.js 24.

```sh
node examples/bridge.mjs --networks
node examples/bridge.mjs --find evm-99901 HYPE
node examples/bridge.mjs ethereum native evm-99901 native > bridge.html
```

The first command lists network IDs and whether each accepts `native`. The second lists both HYPE identifiers. The third writes an HTML fragment and prints the market ID and review URL in your terminal. You can also supply a full contract address or mint in either token position. Keep the case of Solana mints.

Serve `/bitpont.js` on your site and load it once. The example works offline, so check the current route on Bitpont before publishing. Abstract and Zircuit have no widget presets.

**When to use a market link.** The example opens the [Ethereum to Elysium pair](https://www.bitpont.com/bridge/ethereum/eth/evm-99901/hype/) for review. The [bridge quote adapter](core/market-quote.mjs) accepts deBridge estimates. The full bridge page can also return routes from other providers, including Relay. The `quotes="relay"` setting refers to your own HTTP relay. It does not select a bridge provider. Keep the default market link when the route depends on another provider.

### Estimate gas for an Abstract ETH withdrawal

For a wallet showing native ETH on Abstract, generate a link to [estimate withdrawal gas on Bitpont](https://www.bitpont.com/bridge/evm-2741/eth/ethereum/eth/). This command writes a plain link and an explanation. It needs no script, quote relay, address or amount.

```sh
node examples/bridge.mjs evm-2741 native ethereum native > abstract-withdrawal.html
```

The user enters the amount on Bitpont, reviews the gas estimate and opens Abstract’s native bridge to request the withdrawal. Keep the transaction hash to check when the claim is available. Finalization on Ethereum requires a separate wallet approval and ETH for gas. The example accepts only this outbound native ETH pair. Inbound transfers to Abstract are disabled.

## Using the Partner Kit

The [Bitpont public integration license](LICENSE) covers the widget SDK, example quote relay, integration examples and API documentation in this kit. You can adapt them for commercial integrations with the Bitpont API. Keep the notice with substantial copies and identify material modifications. The license excludes the proprietary backend and white-label copies of Bitpont. API access terms and third-party rights still apply.

## Check the build

From a fresh source checkout, use Node.js 24, npm and Python 3.9 or later. Install the locked build tools once, then run both suites from the repository root.

```sh
npm ci --ignore-scripts
npm test
python3 -B -m unittest trading.test_trading
```

On subsequent runs, start with `npm test`. It builds the four browser assets under `dist/` before checking the local swap and bridge previews. The build also writes `PUBLIC.sha256` and a versioned Partner Kit ZIP. The tests use fixtures and loopback HTTP. The optional [browser checks](tests/browser.py) use Python Playwright and Chromium.

**Testing a downloaded Partner Kit?** The assets are already built. Use the [offline verification commands](PARTNERS.md#offline-verification) in the extracted kit’s README. They run directly with Node.js and Python, without an npm install.

## Verify a release

Download the ZIP from [GitHub Releases](https://github.com/bitpont/integrations/releases). Compare its SHA-256 with the value in the [verification workflow](.github/workflows/verify-release.yml) for that tag before extracting it. On Linux, run `sha256sum Bitpont-Partner-Kit-1.3.0.zip`. On macOS, use `shasum -a 256 Bitpont-Partner-Kit-1.3.0.zip`.

For maintainers, build and test the ZIP twice from clean checkouts. Add the matching digest to the verification workflow and the upgrade notes to the changelog. When a version change reaches `main`, CI checks the digest and tests the archive before attaching it to a new GitHub release. The release job includes the checksum in the notes and triggers a second check of the published download. To repeat a check, run **Verify published Partner Kit** from the main branch and select the tag.

[Connect an AI agent to Bitpont](https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/) using Streamable HTTP at `https://www.bitpont.com/api/v1/mcp`. For API integrations, start with the [developer documentation](https://www.bitpont.com/developers/) or see the [JavaScript SDK](https://github.com/bitpont/sdk-js) and [Python SDK](https://github.com/bitpont/sdk-python).
