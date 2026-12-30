# Help Coinbase shoppers fund a Base wallet in WooCommerce Checkout Blocks

A shopper who selects the CoderPress Coinbase Business gateway can expand **Need USDC on Base?** in the order summary. They can review a [Base ETH swap](https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace) or bring USDC from Ethereum, Solana, Arbitrum, Optimism, Polygon or Avalanche. Bitpont may earn a fee. The shopper must confirm receipt in their own wallet and pay separately through checkout.

This independent Bitpont example targets the [CoderPress gateway 2.0.0](https://wordpress.org/plugins/commerce-coinbase-for-woocommerce/) in live Base USDC mode, PHP 8.2+ and the [WooCommerce Checkout Block](https://developer.woocommerce.com/docs/block-development/extensible-blocks/cart-and-checkout-blocks/available-slot-fills/) APIs in WooCommerce 11.4.2. The order metadata slot is experimental. Recheck it after updates. For shortcode checkout use the [classic plugin](../coinbase/README.md).

## Install on staging

1. Copy `bitpont-base-blocks.php` and `checkout.js` into `wp-content/plugins/bitpont-base-blocks/`. Keep the [kit license](../../../LICENSE) with your copy. Alternatively zip the directory and use Plugins → Add New Plugin → Upload Plugin.
2. Activate the plugin alongside WooCommerce and the gateway. Use a USD checkout page containing the Checkout Block. Exclude checkout from page caches and disable external link prefetching there.
3. Confirm sandbox, classic checkout, endpoints, free carts, pending payment sessions and subscription or renewal carts show no links. Keep sandbox enabled for test payments. Never enable live payments solely to test this panel.
4. On an already configured eligible checkout, inspect the panel without placing an order. Switch payment methods and change shipping. Help should disappear on another method, recalculation or payment processing. Confirm no request to Bitpont occurs before opening a link. Deactivate this plugin to remove it.

The page request checks the gateway, session and cart. The browser rechecks method availability, checkout state and USD totals through WooCommerce stores. The links are fixed public pages opened without a referrer. The plugin sends no order, amount, wallet or customer data to Bitpont. It never requests quotes, signs, confirms payment or modifies order status. A market page cannot guarantee liquidity, cost or timing.

Run `node --test tests/woocommerce-blocks.test.mjs` from the kit root for offline selector and link checks. These fixtures do not place orders or establish compatibility with a particular store theme.
