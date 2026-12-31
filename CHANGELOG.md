# Bitpont Integrations releases

## 1.3.0

[Connect an AI client](https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/) · [Try a widget](https://www.bitpont.com/developers/widgets/) · [Choose your download](https://github.com/bitpont/integrations/blob/v1.3.0/DOWNLOADS.md)

- Use the Partner Kit for widgets, the quote relay, Safe payout reviews and Solana Pay wallet examples. Telegram and Discord bots can offer new Base ETH and BNB Smart Chain stablecoin routes. The widget keeps a direct market link if its script fails to load. Quote checks now reject outputs outside the destination token’s range.
- Try the hosted examples or nine agent settings. Use the Postman collection for one network lookup or import an n8n workflow to check a USDC contract or request a SOL quote.
- Review optional funding steps for Stripe, BTCPay, Coinbase Business, Shopify Dawn and Safe using the individual downloads. For WooCommerce staging, choose the matching Classic or Checkout Blocks ZIP.

Bitpont is a LiMiT product and can earn [fees](https://www.bitpont.com/fees/). Use Bitpont.com to check current quotes and review wallet actions. Funding a wallet and paying a merchant are separate steps. These examples do not confirm payment.

**Upgrade** · Replace the widget and relay together, clear cached scripts and copy the embed again from Studio to get the fallback link. Install only the matching plugin ZIP in WordPress. Check the downloaded files against `SHA256SUMS`.

## 1.2.0

- Use the widget and relay together for quotes from Bitpont API 1.36.0 and 1.37.0. The widget keeps the market link available when a quote expires.
- Check 0x input fees, separate provider costs and Velora gross output fees. Reject inconsistent amounts and partial responses. Fee rates and collection addresses are unchanged.
- Start hosted MCP discovery with the full catalogue of 1,253 named tools. The six local tools remain available through the existing adapter.

**Upgrade** · Save your old MCP settings if your client reads `plugins/mcp.example.json` directly. The example now uses the hosted URL. Replace the widget and relay together, restart adapters and refresh cached scripts.

## 1.1.3

- Included the existing Bitpont public integration license in the Partner Kit and linked it from the guides. The standalone widget includes the notice.
- Added a release check for the downloaded ZIP, with a pinned digest and offline Node.js and Python tests.
- The widget and relay interfaces are unchanged. Keep the notice with substantial copies and identify material changes.

## 1.1.2

- Corrected Ethereum bridge amounts for bTSLA, bMSTR and bNVDA. Each contract uses 18 decimals. Earlier bridge data treated them as whole units.
- Blocked quotes with stale precision for either side of these markets. Added tests for fractional inputs, exact output display and missing or inconsistent provider metadata.
- Upgrade the widget and quote relay together, restart any running adapters and clear cached copies. Request a fresh quote before reviewing a transfer.

## 1.1.1

- Widget Studio downloads the browser script directly. The Partner Kit includes the quote relay and bot, trading and AI adapters.
- Added runnable examples for offline pair selection and a fresh quote.
- Included the optional Telegram and Discord framework test in the Partner Kit.
- Both widgets use exact network and token IDs. Full quote terms, provider labels and comparisons appear under Details.
- The client checks returned fee terms, including the 0.40% input fee for eligible LI.FI EVM swaps. Historical zero-fee fixtures remain available for testing.

Run `node relay/server.mjs` from the extracted kit to try the widgets locally.
