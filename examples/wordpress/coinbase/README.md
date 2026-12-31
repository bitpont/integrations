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
| Native USDC on Polygon PoS | Bridge to Base | POL |
| Native USDC on Avalanche C-Chain | Bridge to Base | AVAX |

All eight markets lead to native USDC on Base. For Arbitrum One, OP Mainnet, Polygon PoS and Avalanche C-Chain, use [Circle’s native USDC](https://developers.circle.com/stablecoins/usdc-contract-addresses). The legacy USDC.e token is unsupported. Keep the source gas token for network fees, approvals and any extra bridge charge. Check the ETH needed for your separate payment on Base. A small transfer can be expensive. Always check the recipient and minimum received on a fresh quote.

For Polygon PoS (137) and Avalanche C-Chain (43114), confirm the exact source network and native USDC in the wallet before requesting a quote. Use your own address on Base (8453) as the destination. The add-on does not inspect your wallet or check token contracts.

The bridge opens at the source token so the shopper can check both networks and the receiving address on a small screen. Scroll to compare routes if needed. The Base swap uses the connected wallet as the recipient.

The selector has no name or ID. Its value stays out of checkout form data and WooCommerce’s saved payment fields. Choosing an option does not open a tab or trigger a quote. Only the shopper can open a market.

## Install on a staging store

### Download a tested build for review

For version 1.3.0, [download bitpont-base-help.zip](https://github.com/bitpont/integrations/releases/download/v1.3.0/bitpont-base-help.zip) and verify its SHA-256 against [SHA256SUMS](https://github.com/bitpont/integrations/releases/download/v1.3.0/SHA256SUMS) before uploading it on staging. Use only one add-on per checkout type.

For a Bitpont pull request that changes the Classic add-on or packager, sign in to GitHub and open the successful **Check integrations** pull request run for that revision. Under **Artifacts**, download **bitpont-base-help.zip** within seven days. The file is ready for WordPress. Compare its SHA-256 with the value in **Identify Classic checkout changes for merchant review** in the same run.

Confirm merchant approval, a working gateway and a classic shortcode checkout with PHP 8.2 or newer. On an isolated store, choose **Plugins → Add New Plugin → Upload Plugin** and select that ZIP. Activate **Bitpont Base USDC help for classic checkout**. Keep the existing payment settings and use the [offline checks](#offline-check) for sandbox setups. Deactivate the add-on to remove it.

### Build from source instead

Use this path when the staging download has expired, for a fork, or to check the files locally. The package contains only the plugin and license. Set `TZ=UTC` in the build environment for consistent ZIP timestamps. Local time zones can change the archive checksum without changing either file.

1. Confirm that your merchant has approved the links, the gateway works as configured, and the checkout uses the classic shortcode. Use PHP 8.2 or newer.
2. From this folder in the extracted Partner Kit or repository, run `php package.php bitpont-base-help.zip` with the PHP zip extension enabled. The command runs the offline checks and verifies that the new archive contains only [the add-on](bitpont-base-help.php) and the [license](../../../LICENSE). It refuses to overwrite an existing ZIP. Choose **Plugins → Add New Plugin → Upload Plugin** in WordPress and select that ZIP. Alternatively, copy those two files into `wp-content/plugins/bitpont-base-help/`. Activate **Bitpont Base USDC help for classic checkout** under Plugins. No API credentials or payment settings are needed by the add-on.
3. Preview a normal paid cart. With the gateway in sandbox mode, the help stays hidden. Use the offline test below to exercise live-mode rendering without switching a real store to production. Verify your theme, mobile layout and updated checkout fragments before enabling the add-on for customers. Deactivate the add-on to remove the links.

The panel uses the [classic payment template](https://github.com/woocommerce/woocommerce/blob/trunk/plugins/woocommerce/templates/checkout/payment-method.php) and does not support Checkout Blocks. A different gateway version, sandbox mode, a non-USD cart, an order awaiting payment or a WooCommerce endpoint hides the panel. The panel also stays hidden when WooCommerce Subscriptions reports a subscription or a renewal cart. Recheck the gateway's currency, network and sandbox behavior before extending support to other versions.

## Check refresh and recovery

Version 1.0.6 waits for WooCommerce to confirm the current payment options. The panel starts hidden. It appears only after a successful classic order review includes the eligible gateway and the shopper selects it. A payment method switch, coupon change, form reset, failed review, page restore or order submission clears the source and hides the old links. A new successful review can restore the collapsed panel. The add-on uses WooCommerce’s own request and never submits the checkout.

WooCommerce can label an informational notice as a failed review. The add-on accepts that response only when WooCommerce explicitly reports no errors, supplies a nonempty notice and returns the current eligible payment panel without requesting a reload. The picker starts empty after each refresh.

Use the original picker in the payment area. Some responsive themes copy the panel into a sticky order summary. Version 1.0.6 blocks clicks, middle clicks, context menus and drags on those copies in the same page. Changing the source or refreshing checkout removes their links. After upgrading, clear cached checkout scripts and reload the page. Test your theme by switching sources with the sticky summary open. Only the original picker should open the new market. Returning to checkout still requires a separate payment and confirmation.

If a review starts while a coupon is being applied or removed, the previous total can still be in that response. Funding stays hidden until WooCommerce starts and completes a fresh review after the coupon requests settle. If your theme replaces the selector or disables payment controls, refresh the checkout before choosing a source again.

Try these checks on a staging store before enabling the add-on.

1. Expand the panel on a phone. Choose USDC on Arbitrum One, then OP Mainnet. Repeat with Polygon PoS and Avalanche C-Chain. Check that the selected link shows POL or AVAX respectively and excludes USDC.e. Only the matching link should appear. Check that the link follows the visible source immediately, even before leaving the field. Clear the source using your theme’s picker. All markets should disappear. Adding a placeholder or reordering the menu should keep each original option tied to its market.
2. Switch payment methods and back. The picker should close and clear. Apply a full discount, remove it and reselect the gateway. Confirm that an informational notice on a valid paid cart leaves a fresh picker available. A checkout error should hide it until a new review succeeds.
3. Return from the market and recheck the total. If the panel remains hidden, refresh the checkout. The picker checks the source, payment method and link when opening a market. It cannot revoke a copied link or an already opened tab.

Keep the standard classic checkout scripts and payment template active. Custom checkout AJAX endpoints, blocked inline scripts or a missing payment fragment can keep the panel hidden. Clear cached checkout HTML and scripts together after upgrading. The add-on hides the picker if a cached six-source payment fragment or an older script is still in use.

## Payment stays with the merchant

Each link opens a fixed market in a new tab without referrer, order data, customer identifiers or amount. The add-on makes no API requests, reads no credentials and never connects a wallet or changes an order. It cannot determine a shopper's balance. Bitpont may earn a fee on eligible routes. Review minimum received, destination, [fees](https://www.bitpont.com/fees/), gas and timing. Fund only your own wallet. Confirm the USDC arrived, return to the store, recheck the total and pay separately. Keep the gateway's [server-side payment confirmation](https://docs.cdp.coinbase.com/coinbase-business/checkout-apis/overview) in place.

## Offline check

Run `php test.php` in this folder. It exercises 26 simulated script, gateway and checkout cases, including empty descriptions and repeated renders. It checks the eight fixed markets and token labels, the fee disclosure and the removal of the temporary filter. It does not process a payment.

From a repository checkout, run `node --test tests/woocommerce-classic.test.mjs` with Node.js 24 to simulate delayed replies, notices, errors, input and change events, rewritten links, replaced selectors, form resets, submission, overlapping coupon requests, cached responses and page restoration.
