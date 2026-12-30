# Optional Base USDC help for a Shopify cart

This [theme section](bitpont-usdc.liquid) adds a collapsed help panel to the cart. It starts disabled. Use it only in a shop that already accepts USDC through Shopify Payments.

**Prefer direct payment.** [Shopify lists Base, Ethereum L1, Optimism, Polygon and Arbitrum](https://help.shopify.com/en/manual/payments/shopify-payments/local-payment-methods/usdc-payments#supported-cryptocurrency-networks). If the shopper already has enough USDC on a network offered at checkout, skip funding. The panel cannot check wallet balances, payment eligibility or available quotes.

## Try it on an unpublished theme

For [Dawn 16.2.0 with Page or Popup notification](#dawn-1620-with-page-or-popup-notification), use the paired files below. The plain section is for full-page cart refreshes or themes that already replace it on every edit.

1. Confirm USDC is enabled in Shopify Payments and Base is available for the markets you serve. Leave the section disabled if availability is uncertain.
2. In a copy of an Online Store 2.0 theme with a JSON cart template, copy the file to `sections/bitpont-usdc.liquid`. In the theme editor, open **Cart**, add **Base USDC help** once below the cart items and turn on **Show optional Bitpont links**.
3. Preview a nonempty USD cart of one-time items. Expand **Need USDC on Base?** Confirm that each link opens the expected market in a separate tab and carries no cart data, amount or address. Stop before connecting a wallet.
4. Repeat with an empty cart, a subscription and a cart with a line error. Help should disappear. Verify the toggle and market links are easy to tap and can wrap on small screens. Remove the section or turn off the setting to disable it.

Use the full cart page. The example skips free carts, non-USD presentment, selling plans, gift cards and carts over 50 units to stay within the [Liquid loop limit](https://shopify.dev/docs/api/liquid/tags/for). It also hides for incomplete quantities, unknown gift card status and [line errors reported by Liquid](https://shopify.dev/docs/api/liquid/objects/line_item#error_message). If your theme edits the cart with Ajax, refresh this section with the cart or reload after edits. Leave it disabled for drawers or themes that keep a stale section.

## Dawn 16.2.0 with Page or Popup notification

[Dawn’s quantity handler](https://github.com/Shopify/dawn/blob/5b0862a30e0f4dd4663d685815b02192263d2efe/assets/cart.js#L210-L333) replaces four parts of the page. A separate cart section can keep showing the previous links after the last item is removed or an edit fails. For this version use the following files **instead of the plain section**. In **Theme settings → Cart → Type**, keep **Page** or the [default Popup notification](https://github.com/Shopify/dawn/blob/5b0862a30e0f4dd4663d685815b02192263d2efe/config/settings_schema.json#L1407-L1423). In both modes help appears only on the full cart page. Customers can use **View cart** from the popup. Its checkout button still goes straight to checkout.

Leave help off for Drawer, bulk ordering, customized carts and other theme versions.

1. Get the two matching files. Choose one method.

   - **Download without Node.js.** In this pull request, open the **Dawn cart preview**
     check and its workflow summary. Sign in to GitHub and download
     **Bitpont-Dawn-Cart.zip** within seven days. Extract it and open
     `bitpont-dawn/README.md`. The ZIP contains the paired files, license,
     instructions and checksums. Copy only the two theme files in step 2.
     Do not upload the ZIP as a complete theme.
   - **From source.** With Node.js 24, run the [preparation script](prepare-dawn.mjs)
     from the repository root. It creates a new local folder and stops if that
     folder already exists. No credentials or package installation are needed.

     ```sh
     node examples/shopify/prepare-dawn.mjs
     ```

2. In an unpublished copy of the theme, add `bitpont-dawn/assets/bitpont-dawn.js` as `assets/bitpont-dawn.js`. Use `bitpont-dawn/sections/bitpont-usdc.liquid` as `sections/bitpont-usdc.liquid`. Update both files together. The template still uses the v3 marker. A cached v3 script can display the panel without the latest protections. Refresh the preview with caching disabled and verify that the loaded asset contains `data-bitpont-dawn-market`. Older template markers leave help hidden. Leave Dawn’s own cart files alone.
3. Add **Base USDC help** once below the cart items and enable it only after confirming the payment method. Reload the full preview. In an eligible USD cart, open the panel, change quantity and confirm the links disappear immediately. After a successful save, eligible help should return collapsed. Remove the last item and check that help stays absent. Try a rejected edit and a correction. Verify normal checkout controls in a test shop without paying.
4. With **Popup notification**, add a product. Check that the popup offers its usual cart and checkout actions without Bitpont links. Choose **View cart** and verify the four markets on an eligible full cart. If the full cart includes a product form, submit it and confirm the links disappear while the addition is pending. Test both a successful add and a rejected add using test products.
5. To disable, turn off **Show optional Bitpont links** or remove the section. Remove the asset only after removing references to it.

The [optional script](bitpont-dawn.js) displays only the original local links. It listens for quantity edits, removals and [Shopify cart events](https://shopify.dev/docs/api/storefront-events-and-actions/events). After a successful quantity save with items remaining, it can read the help section through the [Section Rendering API](https://shopify.dev/docs/api/ajax/section-rendering#request-a-single-section). The request stays on the store’s localized cart path with only the section ID. It sends no order or wallet fields to Bitpont. The shopper must choose a market to visit Bitpont.

[Product additions](https://github.com/Shopify/dawn/blob/5b0862a30e0f4dd4663d685815b02192263d2efe/assets/product-form.js#L20-L105) use a different save path from quantity edits. Submitting a product form on the cart hides help until a fresh page load, even if the add fails or a quantity response arrives later. Dawn can [update the item list](https://github.com/Shopify/dawn/blob/5b0862a30e0f4dd4663d685815b02192263d2efe/assets/cart.js#L201-L209) while the footer still shows the previous total. Choose **View cart** or reload after the add, then check both quantities and the estimated total before choosing a market. Cart updates from other Dawn components also require a fresh page.

On the full cart, starting checkout hides the links and cancels any pending help refresh. Dawn still handles the submission, including waiting for a quantity save. If you stay on the cart after a failed or canceled checkout, let saves finish and reload before using the panel again.

Before opening a market, the script rechecks the local cart quantities, pending saves, errors and original link destination. A silent change can therefore clear the panel when you tap, middle-click, drag or open a link menu. Check the latest quantities and total before continuing.

Keep the original panel in one place. A sticky summary that copies a link loses its cart checks. The current script blocks activation of marked copies and strips their destinations when the cart changes. A copy inserted later is blocked when used.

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

## Rebuild the Dawn download

From the same source revision, use Node.js 24 and Python 3 to generate a new
ZIP without installing dependencies. The [builder](package_dawn.py) runs the
preparation script in a temporary directory. It leaves local theme edits alone
and refuses to overwrite an existing ZIP.

```sh
python3 -I -B examples/shopify/package_dawn.py Bitpont-Dawn-Cart.zip
node --test tests/shopify/package.test.mjs
```

After extraction check `SHA256SUMS` from inside `bitpont-dawn` with
`shasum -a 256 -c SHA256SUMS` or `sha256sum -c SHA256SUMS`. For an upgrade,
check the served script separately against the digest in the extracted guide.

## Run the offline fixtures

From the repository root with Node.js 24, install the isolated test dependencies once and render the synthetic carts.

```sh
npm ci --prefix tests/shopify --ignore-scripts --no-audit --no-fund
node --test tests/shopify/cart.test.mjs
```

LiquidJS renders the cart logic. The tests parse the [section schema](https://shopify.dev/docs/storefronts/themes/architecture/sections/section-schema) separately and check all four fixed market links. Dawn tests generate a temporary copy, check both cart settings and simulate product additions, independent checkout submissions and delayed, mismatched or canceled section responses. Verify the layout and payment method in your own Shopify preview before use.
