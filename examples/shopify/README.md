# Optional Base USDC help for a Shopify cart

This [theme section](bitpont-usdc.liquid) adds a collapsed help panel to the cart. It starts disabled. Use it only in a shop that already accepts USDC through Shopify Payments.

**Prefer direct payment.** [Shopify lists Base, Ethereum L1, Optimism, Polygon and Arbitrum](https://help.shopify.com/en/manual/payments/shopify-payments/local-payment-methods/usdc-payments#supported-cryptocurrency-networks). If the shopper already has enough USDC on a network offered at checkout, skip funding. The panel cannot check wallet balances, payment eligibility or available quotes.

## Try it on an unpublished theme

1. Confirm USDC is enabled in Shopify Payments and Base is available for the markets you serve. Leave the section disabled if availability is uncertain.
2. In a copy of an Online Store 2.0 theme with a JSON cart template, copy the file to `sections/bitpont-usdc.liquid`. In the theme editor, open **Cart**, add **Base USDC help** once below the cart items and turn on **Show optional Bitpont links**.
3. Preview a nonempty USD cart of one-time items. Expand **Need USDC on Base?** Confirm that each link opens the expected market in a separate tab and carries no cart data, amount or address. Stop before connecting a wallet.
4. Repeat with an empty cart, a subscription and a cart with a line error. Help should disappear. Verify the toggle and market links are easy to tap and can wrap on small screens. Remove the section or turn off the setting to disable it.

Use the full cart page. The example skips free carts, non-USD presentment, selling plans, gift cards and carts over 50 units to stay within the [Liquid loop limit](https://shopify.dev/docs/api/liquid/tags/for). It also hides for incomplete quantities, unknown gift card status and [line errors reported by Liquid](https://shopify.dev/docs/api/liquid/objects/line_item#error_message). If your theme edits the cart with Ajax, refresh this section with the cart or reload after edits. Leave it disabled for drawers or themes that keep a stale section.

## Check the selected market

Only use a route if the shopper chooses Base and needs more USDC. The three bridge links start at the source token to keep the receiving field visible on more screens. At 320 × 640 the route comparison may need scrolling.

| Available funds | Optional Bitpont market | Check first |
| --- | --- | --- |
| ETH on Base | [Swap to USDC](https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace) | Verify the connected wallet. Reserve ETH for gas. |
| USDC on Solana | [Bridge to Base](https://www.bitpont.com/bridge/solana/usdc/base/usdc/#sourceToken) | Verify the native mint and SOL for fees. |
| Native USDC on Avalanche C-Chain | [Bridge to Base](https://www.bitpont.com/bridge/avalanche/usdc/base/usdc/#sourceToken) | USDC.e is a different asset. Reserve AVAX for gas. |
| Binance-Peg USDC on BNB Smart Chain | [Bridge to Base](https://www.bitpont.com/bridge/evm-56/usdc/base/usdc/#sourceToken) | Verify the [18-decimal source token](https://bscscan.com/token/0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d) and BNB for gas. |

Check [Circle’s native USDC identifiers](https://developers.circle.com/stablecoins/usdc-contract-addresses) on Solana, Avalanche and Base. For bridges, verify the shopper’s own receiving address on Base. Replace any preset amount. Bitpont can earn [fees](https://www.bitpont.com/fees/). Review quote expiry, approvals, gas and the minimum received after costs. Links do not guarantee availability. Confirm the USDC credit to the wallet and review the current order total before paying separately. Shopify handles payment approval and order status.

## Run the offline fixtures

From the repository root with Node.js 24, install the isolated test dependencies once and render the synthetic carts.

```sh
npm ci --prefix tests/shopify --ignore-scripts --no-audit --no-fund
node --test tests/shopify/cart.test.mjs
```

LiquidJS renders the cart logic. The tests parse the [section schema](https://shopify.dev/docs/storefronts/themes/architecture/sections/section-schema) separately and check all four fixed market links. Verify the layout and payment method in your own Shopify preview before use.
