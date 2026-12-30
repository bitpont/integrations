# Optional Base USDC help for a Shopify cart

This [theme section](bitpont-usdc.liquid) adds a collapsed help panel to the cart. It starts disabled. Use it only in a shop that already accepts USDC through Shopify Payments.

**Prefer direct payment.** [Shopify lists Base, Ethereum L1, Optimism, Polygon and Arbitrum](https://help.shopify.com/en/manual/payments/shopify-payments/local-payment-methods/usdc-payments#supported-cryptocurrency-networks). If the shopper already has enough USDC on a network offered at checkout, skip funding. The panel cannot check wallet balances, payment eligibility or available quotes.

## Try it on an unpublished theme

For [Dawn 16.2.0 with the Page cart](#dawn-1620-with-the-page-cart), use the paired files below. The plain section is for full-page cart refreshes or themes that already replace it on every edit.

1. Confirm USDC is enabled in Shopify Payments and Base is available for the markets you serve. Leave the section disabled if availability is uncertain.
2. In a copy of an Online Store 2.0 theme with a JSON cart template, copy the file to `sections/bitpont-usdc.liquid`. In the theme editor, open **Cart**, add **Base USDC help** once below the cart items and turn on **Show optional Bitpont links**.
3. Preview a nonempty USD cart of one-time items. Expand **Need USDC on Base?** Confirm that each link opens the expected market in a separate tab and carries no cart data, amount or address. Stop before connecting a wallet.
4. Repeat with an empty cart, a subscription and a cart with a line error. Help should disappear. Verify the toggle and market links are easy to tap and can wrap on small screens. Remove the section or turn off the setting to disable it.

Use the full cart page. The example skips free carts, non-USD presentment, selling plans, gift cards and carts over 50 units to stay within the [Liquid loop limit](https://shopify.dev/docs/api/liquid/tags/for). It also hides for incomplete quantities, unknown gift card status and [line errors reported by Liquid](https://shopify.dev/docs/api/liquid/objects/line_item#error_message). If your theme edits the cart with Ajax, refresh this section with the cart or reload after edits. Leave it disabled for drawers or themes that keep a stale section.

## Dawn 16.2.0 with the Page cart

[Dawn’s quantity handler](https://github.com/Shopify/dawn/blob/5b0862a30e0f4dd4663d685815b02192263d2efe/assets/cart.js#L210-L333) replaces four parts of the page. A separate cart section can keep showing the previous links after the last item is removed or an edit fails. For this version use the following files **instead of the plain section**. This option is for stores already using **Cart type → Page**. Leave it off for a drawer, popup notification, customized cart or untested theme version.

1. With Node.js 24, run the [preparation script](prepare-dawn.mjs) from the repository root. It creates a new local folder and stops if that folder already exists. No Shopify credentials or package installation are needed.

   ```sh
   node examples/shopify/prepare-dawn.mjs
   ```

2. In an unpublished copy of the theme, add `bitpont-dawn/assets/bitpont-dawn.js` as `assets/bitpont-dawn.js`. Use `bitpont-dawn/sections/bitpont-usdc.liquid` as `sections/bitpont-usdc.liquid`. Keep the pair together when updating. Leave Dawn’s own cart files alone.
3. Add **Base USDC help** once below the cart items and enable it only after confirming the payment method. Reload the full preview. In an eligible USD cart, open the panel, change quantity and confirm the links disappear immediately. After a successful save, eligible help should return collapsed. Remove the last item and check that help stays absent. Try a rejected edit and a correction. Verify normal checkout controls in a test shop without paying.
4. To disable, turn off **Show optional Bitpont links** or remove the section. Remove the asset only after removing references to it.

The [optional script](bitpont-dawn.js) displays only the original local links. It listens for quantity edits, removals and [Shopify cart events](https://shopify.dev/docs/api/storefront-events-and-actions/events). After a successful quantity save with items remaining, it can read the help section through the [Section Rendering API](https://shopify.dev/docs/api/ajax/section-rendering#request-a-single-section). The request stays on the store’s localized cart path with only the section ID. It sends no order or wallet fields to Bitpont. The shopper must choose a market to visit Bitpont.

Missing scripts, errors, overlapping saves or a missing or changed response can leave the panel empty. Reload the cart when saves finish, especially after returning with Back or when a previously ineligible cart becomes eligible. The script does not check other tabs, third-party cart edits or a shopper’s balance. It never submits the form, modifies the payment button or changes Dawn’s save request. Test again after theme updates.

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

LiquidJS renders the cart logic. The tests parse the [section schema](https://shopify.dev/docs/storefronts/themes/architecture/sections/section-schema) separately and check all four fixed market links. Dawn tests generate a temporary copy, check page-cart eligibility and simulate delayed, mismatched and canceled section responses. Verify the layout and payment method in your own Shopify preview before use.
