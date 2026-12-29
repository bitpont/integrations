# Optional Base USDC help for a Shopify cart

For shops that already accept [USDC through Shopify Payments](https://help.shopify.com/en/manual/payments/shopify-payments/local-payment-methods/usdc-payments), a shopper may have ETH on Base or USDC on Solana and want to pay with Base USDC. This [theme section](bitpont-usdc.liquid) adds a collapsed help panel to the cart. People with enough USDC on another network accepted at checkout can skip the conversion.

## Try it on an unpublished theme

1. Confirm USDC is enabled in Shopify Payments and Base is available for the markets you serve. Liquid cannot confirm eligibility for a particular buyer. Leave the section disabled if availability is uncertain.
2. In a copy of an Online Store 2.0 theme with a JSON cart template, copy the file to `sections/bitpont-usdc.liquid`. In the theme editor, open **Cart**, add **Base USDC help** once below the cart items and turn on **Show optional Bitpont links**.
3. Preview a nonempty USD cart of one-time items. Expand **Need USDC on Base?** and check the [ETH swap](https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace) and [Solana bridge](https://www.bitpont.com/bridge/solana/usdc/base/usdc/#bridgeTicket) destinations. Neither link carries a cart ID, amount or wallet address. Stop before connecting a wallet.
4. Repeat with an empty cart and a subscription item. The panel should disappear. Remove the section or turn off the setting to disable it.

Use the full cart page. The example skips free carts, non-USD presentment, selling plans, gift cards and carts over 50 units to stay within the [Liquid loop limit](https://shopify.dev/docs/api/liquid/tags/for). If a theme updates the cart through Ajax, refresh this section with the cart or reload the page after edits. Leave it disabled for drawers or themes that keep a stale section.

The section reads no wallet balance and makes no payment request. A shopper should confirm USDC availability in checkout before funding, check the destination account and minimum after [fees](https://www.bitpont.com/fees/), then verify the credit and final order total. Bitpont may earn fees on eligible routes. Payment approval and order status stay with Shopify.

## Run the offline fixtures

From the repository root with Node.js 24, install the isolated test dependencies once and render the synthetic carts.

```sh
npm ci --prefix tests/shopify --ignore-scripts --no-audit --no-fund
node --test tests/shopify/cart.test.mjs
```

LiquidJS renders the cart logic. The tests parse the [section schema](https://shopify.dev/docs/storefronts/themes/architecture/sections/section-schema) separately and compare both URLs with the shared funding markets. Check theme layout and payment availability in Shopify before use.
