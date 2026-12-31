# Choose a Bitpont integration

**Safe Wallet** · [Download the Base payout reviewer](https://raw.githubusercontent.com/bitpont/integrations/main/examples/safe-wallet/Bitpont-Safe-Wallet.zip) and [add it as a custom app](examples/safe-wallet/README.md). Requires Node.js. The app reads your approved CSV or Transaction Builder file locally.

[Connect an AI agent](https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/) · [Open the API explorer](https://www.bitpont.com/developers/api-reference/) · [Preview a widget](https://www.bitpont.com/developers/widgets/)

**New on main** · [Read 16 Bitpont sources with Node-RED, Postman or DuckDB](examples/hosted/protocols/README.md). Start with [Hyperliquid markets](https://www.bitpont.com/perps/hyperliquid/) or [Phoenix on Solana](https://www.bitpont.com/perps/markets/phoenix/). Use the [latest examples ZIP](https://raw.githubusercontent.com/bitpont/integrations/main/examples/Bitpont-Hosted-Examples.zip) for these additions. The versioned downloads below retain their original contents.

**n8n** · [Download the market and USDC workflow](https://raw.githubusercontent.com/bitpont/n8n-nodes-bitpont/68e9348c4fa9c344f9573a19b0e28fd3ab9cfe84/examples/bitpont-directories.json). Import it from file and select **Execute workflow**, then open **Review Bitpont results**. This separate download covers GMX, Hyperliquid, Phoenix and four USDC networks. [Setup and source](https://github.com/bitpont/n8n-nodes-bitpont#run-with-built-in-n8n-nodes).

**Try the service first.** Open [GMX markets on Arbitrum](https://www.bitpont.com/api/v1/read/gmx.markets) and find a market in `data.markets`. The [Node-RED example](examples/hosted/data/Bitpont-Node-RED-GMX.json) reads this data. The [LlamaIndex notebook](examples/hosted/clients/Bitpont-LlamaIndex.ipynb) shows how to discover the operation through MCP.

[Version 1.3.0](https://github.com/bitpont/integrations/releases/tag/v1.3.0) includes the following downloads. Choose just the file you need. Check the file against [SHA256SUMS](https://github.com/bitpont/integrations/releases/download/v1.3.0/SHA256SUMS) before importing it. On Windows run `Get-FileHash .\filename.zip`. On Linux run `sha256sum filename.zip`.

## AI and data

| Download | First step |
| --- | --- |
| [Nine agent settings](https://github.com/bitpont/integrations/releases/download/v1.3.0/Bitpont-Agent-Connections.zip) | [Pick your client](examples/agent-connections/README.md). Use Streamable HTTP at `https://www.bitpont.com/api/v1/mcp`. Enable only `bitpont_discoverTools` and `bitpont_getToolSchema` for discovery. |
| [Hosted examples](https://github.com/bitpont/integrations/releases/download/v1.3.0/Bitpont-Hosted-Examples.zip) | [Choose a notebook or connector](examples/hosted/README.md), including Airbyte, Appsmith, LangChain and Node-RED. Check one public market before adding credentials. |
| [Postman collection](https://github.com/bitpont/integrations/releases/download/v1.3.0/Bitpont.postman_collection.json) | Import the JSON, pick one network and send a single GET. Running the whole collection can hit [request limits](https://www.bitpont.com/developers/free-access/). |
| [n8n USDC check](https://github.com/bitpont/integrations/releases/download/v1.3.0/Bitpont-n8n-USDC.json) | Check the token contract and network before using a symbol. |
| [n8n swap estimate](https://github.com/bitpont/integrations/releases/download/v1.3.0/Bitpont-n8n-Swap-Quote.json) | Import the workflow, review its manual trigger and compare a fresh estimate with [SOL to USDC on Bitpont](https://www.bitpont.com/swap/sol/usdc/). |

For custom clients, see [JavaScript](https://github.com/bitpont/sdk-js), [Python](https://github.com/bitpont/sdk-python), [n8n nodes](https://github.com/bitpont/n8n-nodes-bitpont) and [agent skills](https://github.com/bitpont/agent-skills). For dashboards, try [Grafana](examples/grafana/), [Google Sheets](examples/google-sheets/) or [DuckDB](examples/duckdb/).

## Checkout and wallets

If an order needs 25 USDC on Base and a verified balance covers 18 USDC, the gap is 7 USDC. A customer who has ETH on Base can [review a swap](https://www.bitpont.com/swap/base/eth/usdc/). A customer with USDC on Solana can [compare a bridge](https://www.bitpont.com/bridge/solana/usdc/base/usdc/). Never put the order, amount or customer address in those links. Let customers skip funding, verify the destination credit and pay the original invoice separately.

| Download | What to try |
| --- | --- |
| [Partner Kit](https://github.com/bitpont/integrations/releases/download/v1.3.0/Bitpont-Partner-Kit-1.3.0.zip) | Follow the [partner guide](PARTNERS.md) to add a widget, [connect Telegram or Discord](bot/README.md), use Bitpont quotes through a relay or check a Solana Pay shortfall. |
| [Stripe Payment Element](https://github.com/bitpont/integrations/releases/download/v1.3.0/Bitpont-Stripe-Payment-Element.zip) | [Review the payment flow](examples/usdc-funding/STRIPE.md) with a simulated order. |
| [BTCPay invoice](https://github.com/bitpont/integrations/releases/download/v1.3.0/Bitpont-BTCPay-Review.zip) | [Check an invoice](examples/btcpay/README.md) and see what happens when it expires. |
| [Wallet checkout](https://github.com/bitpont/integrations/releases/download/v1.3.0/Bitpont-Wallet-Checkout-Example.zip) | Open `checkout.html` with synthetic balances. [Review wallet selection](examples/usdc-funding/MIPD.md) before integrating. |
| [Safe payout review](https://github.com/bitpont/integrations/releases/download/v1.3.0/Bitpont-Safe-Review.zip) | Open `Bitpont-Safe-Simulator.html` with the [example batch](examples/usdc-funding/safe-demo/README.md). Check the Safe’s own balance before any payout. |
| [Shopify Dawn cart](https://github.com/bitpont/integrations/releases/download/v1.3.0/Bitpont-Dawn-Cart.zip) | [Copy the two cart files](examples/shopify/README.md) into a duplicate, unpublished Dawn theme. |
| [WooCommerce Classic](https://github.com/bitpont/integrations/releases/download/v1.3.0/bitpont-base-help.zip) | Follow the [shortcode checkout guide](examples/wordpress/coinbase/README.md) on staging. |
| [WooCommerce Checkout Blocks](https://github.com/bitpont/integrations/releases/download/v1.3.0/bitpont-base-blocks.zip) | Follow the [Checkout Block guide](examples/wordpress/coinbase-blocks/README.md) on staging. |

Both WooCommerce examples target the CoderPress Coinbase Business gateway. Use only the one matching your checkout. The other downloads are developer materials. Third-party names identify compatible interfaces or example workflows. They do not imply endorsement.

Bitpont is a LiMiT product. Bitpont can earn [fees](https://www.bitpont.com/fees/). Review the receiving network, gas, minimum received and expiry on Bitpont.com. A quote does not authorize a transfer or prove payment. [Integration license](LICENSE)
