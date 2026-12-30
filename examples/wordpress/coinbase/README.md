# Optional USDC help at WooCommerce checkout

For merchants already using [CoderPress Coinbase Business Gateway for WooCommerce 2.0.0](https://wordpress.org/plugins/commerce-coinbase-for-woocommerce/) with USD prices and the classic checkout. That community gateway requests USDC on Base. This independent Bitpont example has no endorsement from CoderPress, Coinbase or WooCommerce. Review your gateway separately.

Shoppers can expand **Need USDC on Base?** after selecting the gateway. **Funds you have (optional)** starts with no selection. Choosing a source reveals one link to a Bitpont market. The shopper can skip funding and continue to the usual hosted payment screen.

| Source in the shopper’s wallet | Action | Gas token |
| --- | --- | --- |
| ETH on Base | Swap to USDC on Base | ETH |
| USDC on Ethereum | Bridge to Base | ETH |
| USDC on Arbitrum One | Bridge to Base | ETH |
| USDC on OP Mainnet (Optimism) | Bridge to Base | ETH |
| USDC on Solana | Bridge to Base | SOL |
| Binance-Peg USDC on BNB Smart Chain | Bridge to Base | BNB |

All six markets lead to native USDC on Base. For Arbitrum One and OP Mainnet, use [Circle’s native USDC](https://developers.circle.com/stablecoins/usdc-contract-addresses). The legacy USDC.e token is unsupported. Check any extra bridge charge in ETH as well as gas and approval costs. A small transfer can be expensive. Always check the recipient and minimum received on a fresh quote.

The selector has no name or ID. Its value stays out of checkout form data and WooCommerce’s saved payment fields. Choosing an option does not open a tab or trigger a quote. Only the shopper can open a market.

## Install on a staging store

1. Confirm that your merchant has approved the links, the gateway works as configured, and the checkout uses the classic shortcode. Use PHP 8.2 or newer.
2. From this folder in the extracted Partner Kit or repository, run `php package.php bitpont-base-help.zip` with the PHP zip extension enabled. The command runs the offline checks and verifies that the new archive contains only [the add-on](bitpont-base-help.php) and the [license](../../../LICENSE). It refuses to overwrite an existing ZIP. Choose **Plugins → Add New Plugin → Upload Plugin** in WordPress and select that ZIP. Alternatively, copy those two files into `wp-content/plugins/bitpont-base-help/`. Activate **Bitpont Base USDC help for classic checkout** under Plugins. No API credentials or payment settings are needed by the add-on.
3. Preview a normal paid cart. With the gateway in sandbox mode, the help stays hidden. Use the offline test below to exercise live-mode rendering without switching a real store to production. Verify your theme, mobile layout and updated checkout fragments before enabling the add-on for customers. Deactivate the add-on to remove the links.

The panel uses the [classic payment template](https://github.com/woocommerce/woocommerce/blob/trunk/plugins/woocommerce/templates/checkout/payment-method.php) and does not support Checkout Blocks. A different gateway version, sandbox mode, a non-USD cart, an order awaiting payment or a WooCommerce endpoint hides the panel. The panel also stays hidden when WooCommerce Subscriptions reports a subscription or a renewal cart. Recheck the gateway's currency, network and sandbox behavior before extending support to other versions.

## Check refresh and recovery

Version 1.0.2 waits for WooCommerce to confirm the current payment options. The panel starts hidden. It appears only after a successful classic order review includes the eligible gateway and the shopper selects it. A payment method switch, coupon change, form reset, failed review, page restore or order submission clears the source and hides the old links. A new successful review can restore the collapsed panel. The add-on uses WooCommerce’s own request and never submits the checkout.

On a staging site, expand the panel on a phone. Choose USDC on Arbitrum One and then OP Mainnet. Only the corresponding link should appear. Switch payment methods and confirm the panel closes. Switch back and verify the source is blank. Apply a full discount to remove the payment requirement, then remove the discount and reselect the gateway. Simulate a failed order review and confirm the links stay hidden until the review succeeds. If the panel remains hidden after returning from another tab, refresh the checkout and recheck the total before paying.

Keep the standard classic checkout scripts and payment template active. Custom checkout AJAX endpoints, blocked inline scripts or a missing payment fragment can keep the panel hidden. Clear cached checkout HTML and scripts together after upgrading. Mixing the old and new payment fragments can leave help unavailable.

## Payment stays with the merchant

Each link opens a fixed market in a new tab without referrer, order data, customer identifiers or amount. The add-on makes no API requests, reads no credentials and never connects a wallet or changes an order. It cannot determine a shopper's balance. Bitpont may earn a fee on eligible routes. Review minimum received, destination, [fees](https://www.bitpont.com/fees/), gas and timing. Fund only your own wallet. Confirm the USDC arrived, return to the store, recheck the total and pay separately. Keep the gateway's [server-side payment confirmation](https://docs.cdp.coinbase.com/coinbase-business/checkout-apis/overview) in place.

## Offline check

Run `php test.php` in this folder. It exercises 26 simulated script, gateway and checkout cases, including empty descriptions and repeated renders. It checks the six fixed markets and token labels, the fee disclosure and the removal of the temporary filter. It does not process a payment.

From a repository checkout, run `node --test tests/woocommerce-classic.test.mjs` with Node.js 24 to simulate delayed replies, failed updates, source and method changes, form resets, coupons, cached responses and page restoration.
