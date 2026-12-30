# Help Coinbase shoppers fund a Base wallet in WooCommerce Checkout Blocks

A shopper who selects the CoderPress Coinbase Business gateway can expand **Need USDC on Base?** in the order summary. They can review a [Base ETH swap](https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace) or bring USDC from Ethereum, Solana, Arbitrum, Optimism, Polygon or Avalanche. Bitpont may earn a fee. The shopper must confirm receipt in their own wallet and pay separately through checkout.

This independent Bitpont example targets the [CoderPress gateway 2.0.0](https://wordpress.org/plugins/commerce-coinbase-for-woocommerce/) in live Base USDC mode, PHP 8.2+ and the [WooCommerce Checkout Block](https://developer.woocommerce.com/docs/block-development/extensible-blocks/cart-and-checkout-blocks/available-slot-fills/) APIs in WooCommerce 11.4.2. The order metadata slot is experimental. Recheck it after updates. For shortcode checkout use the [classic plugin](../coinbase/README.md).

## Install on staging

[Download the Checkout Blocks plugin ZIP](bitpont-base-blocks.zip?raw=1) · [Review the PHP](bitpont-base-blocks.php) · [Review the browser script](checkout.js)

1. In WordPress, choose **Plugins → Add New Plugin → Upload Plugin**. Upload `bitpont-base-blocks.zip` intact. The ZIP contains one folder with the plugin, browser script and [license](../../../LICENSE). Use the plugin ZIP instead of GitHub’s repository download.
2. Activate the plugin alongside WooCommerce and the gateway. Use a USD checkout page containing the Checkout Block. Exclude checkout from page caches and disable external link prefetching there.
3. Confirm sandbox, classic checkout, endpoints, free carts, pending payment sessions and subscription or renewal carts show no links. Keep sandbox enabled for test payments. Never enable live payments solely to test this panel.
4. On an already configured eligible checkout, inspect the panel without placing an order. Switch payment methods and change shipping. Help should disappear on another method, recalculation or payment processing. Confirm no request to Bitpont occurs before opening a link. Deactivate this plugin to remove it.
5. On a phone, expand **Need USDC on Base?** and check that each route is easy to tap. Navigate away and use Back. During a cart refresh or after a failed read, the previous funding choices should disappear. They return only when the cart is valid, payment is still needed and both the cart and payment method list offer the selected gateway.

The page request checks the gateway, session and cart. The browser rechecks method availability, checkout state and USD totals through WooCommerce stores. The links are fixed public pages opened without a referrer. The plugin sends no order, amount, wallet or customer data to Bitpont. It never requests quotes, signs, confirms payment or modifies order status. A market page cannot guarantee liquidity, cost or timing.

Run `node --test tests/woocommerce-blocks.test.mjs` from the kit root for offline selector and link checks. These fixtures do not place orders or establish compatibility with a particular store theme.

## Check an upgrade or build from source

Version 1.0.2 waits for WooCommerce to finish refreshing a restored cart, checks for cart errors and enlarges the touch targets. If the cart selectors are unavailable, checkout continues without the panel.

The WordPress script version is the first 12 hex digits of the SHA-256 digest of `checkout.js`. After an upgrade, verify the browser requests the new version. Clear any cache that ignores query parameters. If the file is absent, unreadable or empty, the plugin skips the panel.

From a clean checkout of this repository, rebuild the ZIP and compare it with the download. The builder uses Python 3’s standard library and refuses to replace an existing file.

```sh
cd examples/wordpress/coinbase-blocks
python3 package.py rebuilt.zip
cmp rebuilt.zip bitpont-base-blocks.zip
```

The checkout tests also compare every file in the ZIP with its source and reject extra entries.
