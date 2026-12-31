# Help Coinbase shoppers fund a Base wallet in WooCommerce Checkout Blocks

After selecting CoderPress Coinbase Business, expand **Need USDC on Base?** in the order summary. Pick the token and network under **Funds you have (optional)** to reveal one matching market. No source is selected by default. Customers can skip this step entirely. Bitpont may earn fees. Fund only your own wallet, confirm receipt on Base and pay the store separately.

### Check the source token

- Swap ETH on Base or bridge native USDC from Ethereum, Arbitrum One, OP Mainnet, Solana, Polygon or Avalanche C-Chain. Check [Circle’s contract list](https://developers.circle.com/stablecoins/usdc-contract-addresses). A USDC.e balance cannot fund these native routes.
- For [BNB Smart Chain to Base](https://www.bitpont.com/bridge/evm-56/usdc/base/usdc/#sourceToken), use [Binance-Peg USDC](https://bscscan.com/token/0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d), also labeled Binance Bridged USDC. This source uses 18 decimals on chain 56. The destination is native USDC on Base, chain 8453, with six decimals.
- Check the recipient, gas, approvals, any additional source charge and the minimum received after fees on a fresh quote. The panel cannot check balances, cost or delivery. Keep the merchant’s payment confirmation in place.

This independent Bitpont example targets the [CoderPress gateway 2.0.0](https://wordpress.org/plugins/commerce-coinbase-for-woocommerce/) in live Base USDC mode, PHP 8.2+ and the [WooCommerce Checkout Block](https://developer.woocommerce.com/docs/block-development/extensible-blocks/cart-and-checkout-blocks/available-slot-fills/) APIs in WooCommerce 11.4.2. The order metadata slot is experimental. Recheck it after updates. For shortcode checkout use the [classic plugin](../coinbase/README.md).

## Install on staging

For version 1.3.0, [download bitpont-base-blocks.zip](https://github.com/bitpont/integrations/releases/download/v1.3.0/bitpont-base-blocks.zip) and verify its SHA-256 against [SHA256SUMS](https://github.com/bitpont/integrations/releases/download/v1.3.0/SHA256SUMS) before uploading it on staging. Use only one add-on per checkout type.

For a Bitpont pull request that changes [the plugin](bitpont-base-blocks.php), [browser script](checkout.js) or [packager](package.py), sign in to GitHub. Open the successful **Check integrations** pull request run for the revision you reviewed. Download **bitpont-base-blocks.zip** from **Artifacts** within seven days. Compare its SHA-256 with the value in **Build and verify Checkout Blocks for staging** in that same run.

For a fork, an expired download or a local review, [build the matching installer](#check-an-upgrade-or-build-from-source) from the same revision.

1. In WordPress, choose **Plugins → Add New Plugin → Upload Plugin**. Upload `bitpont-base-blocks.zip` intact. The ZIP contains one folder with the plugin, browser script and [license](../../../LICENSE). Use the plugin ZIP instead of GitHub’s repository download.
2. Activate the plugin alongside WooCommerce and the gateway. Use a USD checkout page containing the Checkout Block. Exclude checkout from page caches and disable external link prefetching there.
3. Confirm sandbox, classic checkout, endpoints, free carts, pending payment sessions and subscription or renewal carts show no links. Keep sandbox enabled for test payments. Never enable live payments solely to test this panel.
4. On an already configured eligible checkout, inspect the panel without placing an order. Switch payment methods and change shipping. Help should disappear on another method, recalculation or payment processing. Confirm no request to Bitpont occurs before opening a link. Deactivate this plugin to remove it.
5. On a phone, expand **Need USDC on Base?** and check that the source starts blank. Choose Binance-Peg USDC, then USDC on Solana. Confirm that only the matching market appears. Switching methods, changing the cart total or resetting the form should clear the choice. Navigate away and use Back. During a cart refresh or after a failed read, the previous funding choices should disappear. They return only when the cart is valid, payment is still needed and both the cart and payment method list offer the selected gateway.

The page request checks the gateway, session and cart. The browser rechecks method availability, checkout state and USD totals through WooCommerce stores. The links are fixed public pages opened without a referrer. The plugin sends no order, amount, wallet or customer data to Bitpont. It never requests quotes, signs, confirms payment or modifies order status. A market page cannot guarantee liquidity, cost or timing.

Run `node --test tests/woocommerce-blocks.test.mjs` from the kit root for offline selector and link checks. These fixtures do not place orders or establish compatibility with a particular store theme.

## Check an upgrade or build from source

Version 1.0.6 prevents a copied mobile order summary from opening a stale market. Use a single live funding panel. If your theme duplicates the summary, choose a source, switch to another payment method and check that the copy no longer offers the previous market. Return to Coinbase Business and choose a source again. Only the original checkout control should open that market.

Version 1.0.5 rechecks the visible source, market URL, checkout status and cart total before opening a market. If the selection has changed without an input or change event, the previous link is canceled. Choose the source again after the cart settles. The same checks apply to middle clicks, context menus and dragging. A theme that hides or duplicates the picker, disables the selected option, changes either label or removes the new tab or referrer protection also cancels the link. The fee link remains available independently of the source choice.

Version 1.0.4 opens each bridge at the source token. On a phone, open the [Polygon example](https://www.bitpont.com/bridge/polygon/usdc/base/usdc/#sourceToken) and look for the amount, receiving address and **Compare routes**. Check the source network and Base destination. Smaller screens may require scrolling. The [ETH swap](https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace) still opens at the swap form.

Version 1.0.3 added the source picker and the Binance-Peg USDC bridge. The unnamed selector stays out of checkout form data. Choosing a source never opens a link, changes the payment method or requests a quote. A restored cart must finish refreshing successfully before help returns. If the cart selectors are unavailable, checkout continues without the panel.

The WordPress script version is the first 12 hex digits of the SHA-256 digest of `checkout.js`. After an upgrade, verify the browser requests the new version. Clear any cache that ignores query parameters. If the file is absent, unreadable or empty, the plugin skips the panel.

From a clean checkout of this repository, build the plugin with Python 3’s standard library. The builder prints the SHA-256 and refuses to replace an existing file.

```sh
cd examples/wordpress/coinbase-blocks
python3 package.py bitpont-base-blocks.zip
```

To compare with an existing download in this directory, choose a fresh output name and run `python3 package.py rebuilt.zip`, then `cmp rebuilt.zip bitpont-base-blocks.zip`. The checkout tests compare two builds, verify every archived file against its source and reject extra entries.
