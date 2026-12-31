<?php
/**
 * Plugin Name: Bitpont Base USDC help for classic checkout
 * Description: Optional funding links inside CoderPress Coinbase Business Gateway 2.0.0 on USD stores. No payment processing.
 * Version: 1.0.6
 * Requires PHP: 8.2
 * Requires Plugins: woocommerce, commerce-coinbase-for-woocommerce
 */

namespace Bitpont\BaseHelp;

defined( 'ABSPATH' ) || exit;

const TEMPLATE = 'checkout/payment-method.php';
const GATEWAY  = 'coinbase_commerce_gateway';

// Use the classic checkout's existing review. Never initiate or modify a request.
function checkout_assets() {
    if ( ! defined( 'CGFWC_VERSION' ) || '2.0.0' !== CGFWC_VERSION || ! is_checkout()
        || is_wc_endpoint_url() || ! wp_script_is( 'wc-checkout', 'enqueued' ) ) {
        return;
    }
    $style = <<<'CSS'
form.checkout .bitpont-base-help[hidden],
form.checkout .bitpont-base-help [hidden] { display: none !important; }
form.checkout .bitpont-base-help summary { cursor: pointer; min-height: 44px; padding-block: 10px; box-sizing: border-box; }
form.checkout .bitpont-base-help select { display: block; width: 100%; max-width: 100%; min-height: 44px; margin-block: 4px; box-sizing: border-box; font-size: 16px; }
form.checkout .bitpont-base-help ul.bitpont-sources { margin: 0; padding: 0; list-style: none; }
form.checkout .bitpont-base-help li a { display: block; min-height: 44px; padding-block: 10px; box-sizing: border-box; overflow-wrap: anywhere; }
CSS;
    wp_add_inline_style( 'woocommerce-general', $style );
    $script = <<<'JS'
jQuery(function ($) {
    const form = document.querySelector('form.checkout');
    if (!form) return;
    let revision = 0;
    let pendingCoupons = 0;
    let ready = false;
    const clearChoice = new WeakMap();
    const actions = ['click', 'auxclick', 'contextmenu', 'mouseup', 'dragstart'];

    // A responsive theme can copy the entire picker into a second order summary.
    // Copies keep the marker and URLs but do not own a live checkout selection.
    const mounted = '.bitpont-base-help[data-bitpont-mounted]';
    function isCopy(panel) {
        return panel?.dataset.bitpontMounted && !clearChoice.has(panel);
    }
    function retire(panel) {
        panel.open = false;
        panel.hidden = true;
        for (const link of panel.querySelectorAll('.bitpont-sources a')) link.removeAttribute('href');
    }
    function clearCopies() {
        for (const panel of document.querySelectorAll?.(mounted) ?? []) {
            if (isCopy(panel)) retire(panel);
        }
    }
    function rejectCopy(event) {
        const link = event.target.closest?.('.bitpont-sources a');
        const panel = link?.closest(mounted);
        if (!isCopy(panel)) return;
        event.preventDefault();
        retire(panel);
    }
    for (const type of actions) document.addEventListener?.(type, rejectCopy, true);


    // Keep the source out of form data and WooCommerce's saved payment fields.
    // A choice reveals one fixed link. It never navigates or submits the form.
    function prepare(panel) {
        if (panel.dataset.picker !== 'source-v3') return false;
        if (clearChoice.has(panel)) return true;
        const list = panel.querySelector('ul.bitpont-sources');
        const items = Array.from(list?.children || []);
        if (items.length !== 8 || items.some(item => !item.dataset.source)) return false;

        const label = document.createElement('label');
        const select = document.createElement('select');
        select.autocomplete = 'off';
        const blank = new Option('Choose a source', '');
        select.add(blank);
        // A theme can reorder options or add a placeholder. Never route by position.
        const sources = new Map();
        for (const item of items) {
            const option = new Option(item.dataset.source);
            const link = item.querySelector('a');
            if (!link?.href) return false;
            sources.set(option, { item, link, href: link.href });
            select.add(option);
        }
        label.append('Funds you have (optional)', select);
        list.before(label);

        function currentChoice() {
            const option = select.options[select.selectedIndex];
            const choice = sources.get(option);
            // A theme can replace the select or disable a surrounding fieldset.
            if (!choice || panel.hidden || panel.querySelector('select') !== select ||
                select.matches(':disabled') || option.disabled) return;
            const { item, link, href } = choice;
            if (option.text === item.dataset.source && option.value === item.dataset.source &&
                link.href === href && link.target === '_blank' && link.rel === 'noopener noreferrer') return choice;
        }
        function showChoice() {
            clearCopies();
            const choice = currentChoice();
            for (const item of items) item.hidden = item !== choice?.item;
        }

        // A theme can change the source or gateway without firing a general change event.
        function checkChoice(event) {
            if (event.type === 'mouseup' && event.button !== 2) return;
            const link = event.target.closest('a');
            if (!link) return;
            const choice = currentChoice();
            if (choice?.link === link && choice.item === link.closest('li') && !choice.item.hidden &&
                eligible() && checkoutPanel() === panel && panel.open) return;
            event.preventDefault();
            clearChoice.get(panel)();
            render();
        }
        for (const type of actions) {
            list.addEventListener(type, checkChoice);
        }
        // The visible option can change before the theme commits a change event.
        $(select).on('input change', showChoice);
        panel.dataset.bitpontMounted = 'true';
        clearChoice.set(panel, () => {
            select.selectedIndex = Array.from(select.options).indexOf(blank);
            showChoice();
        });
        showChoice();
        return true;
    }

    const panelSelector = '.payment_box.payment_method_coinbase_commerce_gateway .bitpont-base-help';
    function eligible() {
        const method = form.querySelector('#payment_method_coinbase_commerce_gateway');
        return ready && method?.checked && !method.matches(':disabled') && !form.classList.contains('processing');
    }
    function checkoutPanel() {
        const first = form.querySelector(panelSelector);
        if (!isCopy(first)) return first;
        return Array.from(form.querySelectorAll(panelSelector)).find(panel => !isCopy(panel));
    }
    function render() {
        clearCopies();
        const panel = checkoutPanel();
        if (!panel) return;
        panel.hidden = !eligible() || !prepare(panel);
        if (panel.hidden) {
            panel.open = false;
            clearChoice.get(panel)?.();
        }
    }
    function reset() {
        revision++;
        ready = false;
        render();
    }

    $(document.body).on('update_checkout checkout_error', reset).on('payment_method_selected', render);
    $(form).on('checkout_place_order submit reset', reset);
    window.addEventListener('pagehide', reset);
    window.addEventListener('pageshow', event => { if (event.persisted) reset(); });

    // A failed HTTP request leaves the previous payment fragment in the DOM.
    // Only the latest successful review can make its matching panel available.
    $(document).on('ajaxSend', function (_, request, settings) {
        const action = /[?&]wc-ajax=(update_order_review|apply_coupon|remove_coupon)(&|$)/.exec(settings.url);
        if (!action) return;
        reset();
        if (action[1] !== 'update_order_review') {
            pendingCoupons++;
            request.always(() => { pendingCoupons--; });
            return;
        }
        // A review started during a coupon change can finish after it and
        // still describe the old cart. Wait for WooCommerce's next review.
        if (pendingCoupons) return;
        const started = revision;
        request.done(function (data) {
            if (started !== revision) return;
            const payment = data?.fragments?.['.woocommerce-checkout-payment'];
            // WooCommerce also returns the legacy 'failure' result for informational notices.
            const noticeOnly = data?.result === 'failure' && data.has_errors === false &&
                typeof data.messages === 'string' && data.messages.trim() !== '';
            ready = (data?.result === 'success' || noticeOnly) && !data.has_errors && !data.reload &&
                typeof payment === 'string' && payment.includes('class="bitpont-base-help" data-picker="source-v3" hidden') &&
                payment.includes('class="bitpont-sources"');
            render();
        });
    });
});
JS;
    wp_add_inline_script( 'wc-checkout', $script, 'before' );
}

// Scope the filter to the gateway WooCommerce actually renders, including an AJAX refresh.
function before_template( $name, $path, $file, $args ) {
    if ( TEMPLATE !== $name || ! defined( 'CGFWC_VERSION' ) || '2.0.0' !== CGFWC_VERSION ) {
        return;
    }
    $gateway = $args['gateway'] ?? null;
    if ( ! is_object( $gateway ) || 'CoinbaseCommerceWC' !== get_class( $gateway )
        || GATEWAY !== $gateway->id || 'yes' !== $gateway->enabled
        || 'no' !== $gateway->get_option( 'sandbox_mode' ) ) {
        return;
    }

    // The gateway loads its API constants lazily. Never initialize its API for this panel.
    if ( class_exists( 'Coinbase_Constants', false )
        && ( ! defined( 'Coinbase_Constants::PAYMENT_NETWORK' ) || 'base' !== \Coinbase_Constants::PAYMENT_NETWORK
            || ! defined( 'Coinbase_Constants::PAYMENT_CURRENCY' ) || 'USDC' !== \Coinbase_Constants::PAYMENT_CURRENCY ) ) {
        return;
    }
    if ( ! is_checkout() || is_wc_endpoint_url() || ( defined( 'REST_REQUEST' ) && REST_REQUEST )
        || 'USD' !== get_woocommerce_currency() || ! WC()->session || ! WC()->cart
        || WC()->session->get( 'order_awaiting_payment' ) || ! WC()->cart->needs_payment()
        || ( function_exists( 'wcs_cart_contains_renewal' ) && wcs_cart_contains_renewal() )
        || ( is_callable( 'WC_Subscriptions_Cart::cart_contains_subscription' ) && \WC_Subscriptions_Cart::cart_contains_subscription() ) ) {
        return;
    }
    add_filter( 'woocommerce_gateway_description', __NAMESPACE__ . '\\help_text', 20, 2 );
}

function help_text( $description, $id ) {
    if ( GATEWAY !== $id || false !== stripos( (string) $description, 'bitpont.com/' ) ) {
        return $description;
    }
    return ( '' === (string) $description ? '' : $description . "\n\n" ) .
        '<details class="bitpont-base-help" data-picker="source-v3" hidden><summary>Need USDC on Base?</summary>' .
        '<p>Fund only your own wallet. Bitpont may earn a fee.</p>' .
        '<ul class="bitpont-sources" aria-live="polite">' .
        '<li hidden data-source="ETH on Base"><a target="_blank" rel="noopener noreferrer" href="https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace">Swap ETH on Base for USDC</a></li>' .
        '<li hidden data-source="USDC on Ethereum"><a target="_blank" rel="noopener noreferrer" href="https://www.bitpont.com/bridge/ethereum/usdc/base/usdc/#sourceToken">Bridge USDC from Ethereum</a></li>' .
        '<li hidden data-source="USDC on Arbitrum One"><a target="_blank" rel="noopener noreferrer" href="https://www.bitpont.com/bridge/arbitrum/usdc/base/usdc/#sourceToken">Bridge USDC from Arbitrum</a>Use native USDC. USDC.e is unsupported. Keep ETH for gas and any extra bridge charge.</li>' .
        '<li hidden data-source="USDC on OP Mainnet"><a target="_blank" rel="noopener noreferrer" href="https://www.bitpont.com/bridge/optimism/usdc/base/usdc/#sourceToken">Bridge USDC from Optimism</a>Use native USDC. USDC.e is unsupported. Keep ETH for gas and any extra bridge charge.</li>' .
        '<li hidden data-source="USDC on Solana"><a target="_blank" rel="noopener noreferrer" href="https://www.bitpont.com/bridge/solana/usdc/base/usdc/#sourceToken">Bridge USDC from Solana</a></li>' .
        '<li hidden data-source="BNB Binance-Peg USDC"><a target="_blank" rel="noopener noreferrer" href="https://www.bitpont.com/bridge/evm-56/usdc/base/usdc/#sourceToken">Bridge Binance-Peg USDC from BNB Smart Chain</a></li>' .
        '<li hidden data-source="USDC on Polygon PoS"><a target="_blank" rel="noopener noreferrer" href="https://www.bitpont.com/bridge/polygon/usdc/base/usdc/#sourceToken">Bridge USDC from Polygon PoS</a>Use native USDC. USDC.e is unsupported. Keep POL for gas and any extra bridge charge.</li>' .
        '<li hidden data-source="USDC on Avalanche"><a target="_blank" rel="noopener noreferrer" href="https://www.bitpont.com/bridge/avalanche/usdc/base/usdc/#sourceToken">Bridge USDC from Avalanche C-Chain</a>Use native USDC. USDC.e is unsupported. Keep AVAX for gas and any extra bridge charge.</li></ul>' .
        '<p>Bitpont opens in a new tab. Check <a target="_blank" rel="noopener noreferrer" href="https://www.bitpont.com/fees/">fees</a>, gas, recipient, minimum received and timing on a fresh quote.</p>' .
        '<p>Funding does not pay this order. Confirm receipt on Base, then return to pay separately.</p></details>';
}

function after_template( $name ) {
    if ( TEMPLATE === $name ) {
        remove_filter( 'woocommerce_gateway_description', __NAMESPACE__ . '\\help_text', 20 );
    }
}

add_action( 'wp_enqueue_scripts', __NAMESPACE__ . '\\checkout_assets', 30 );
add_action( 'woocommerce_before_template_part', __NAMESPACE__ . '\\before_template', 10, 4 );
add_action( 'woocommerce_after_template_part', __NAMESPACE__ . '\\after_template' );
