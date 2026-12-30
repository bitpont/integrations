# Bitpont Integrations releases

## 1.3.0

- Review a Safe batch offline against available USDC on Base. Choose a funding source only when there is a shortfall. Check the destination credit before approving the batch separately.
- Offer optional Base USDC links at classic WooCommerce checkout for USD stores using the CoderPress Coinbase Business gateway 2.0.0. Payment stays with the merchant. Checkout Blocks are unsupported.
- Check a Solana Pay shortfall using the Wallet Standard example. For a bridge from BNB Smart Chain, verify the 18-decimal Binance-Peg USDC input and the minimum received in 6-decimal native USDC on Solana.
- Keep a direct link to the selected swap or bridge form if an embedded widget fails to load. Market links omit wallet addresses, amounts and order details. Bitpont may earn fees on eligible routes.

**Upgrade** · Replace the widget and relay together, clear cached scripts and recopy each embed from the bundled Studio to add the fallback link. For WooCommerce, build the plugin separately from the extracted kit and test it on staging. Only the plugin ZIP belongs in WordPress. Neither financial example activates on download.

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
