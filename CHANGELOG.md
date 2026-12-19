# Bitpont Integrations releases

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
