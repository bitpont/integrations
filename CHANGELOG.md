# Bitpont Integrations releases

## 1.1.1

- Widget Studio downloads the browser script directly. The Partner Kit includes the quote relay and bot, trading and AI adapters.
- Added runnable examples for offline pair selection and a fresh quote.
- Included the optional Telegram and Discord framework test in the Partner Kit.
- Both widgets use exact network and token IDs. Full quote terms, provider labels and comparisons appear under Details.
- The client checks returned fee terms, including the 0.40% input fee for eligible LI.FI EVM swaps. Historical zero-fee fixtures remain available for testing.

Run `node relay/server.mjs` from the extracted kit to try the widgets locally.
