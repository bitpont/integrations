<?php
/**
 * Plugin Name: Bitpont Base USDC help for classic checkout
 * Description: Optional funding links inside CoderPress Coinbase Business Gateway 2.0.0 on USD stores. No payment processing.
 * Version: 1.0.1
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
form.checkout .bitpont-base-help[hidden] { display: none !important; }
form.checkout .bitpont-base-help summary { cursor: pointer; min-height: 44px; padding-block: 10px; box-sizing: border-box; }
form.checkout .bitpont-base-help li a { display: block; min-height: 44px; padding-block: 10px; box-sizing: border-box; overflow-wrap: anywhere; }
CSS;
    wp_add_inline_style( 'woocommerce-general', $style );
    $script = <<<'JS'
jQuery(function ($) {
    const form = document.querySelector('form.checkout');
    if (!form) return;
    let revision = 0;
    let ready = false;
    function render() {
        const panel = form.querySelector('.payment_box.payment_method_coinbase_commerce_gateway .bitpont-base-help');
        if (!panel) return;
        const method = form.querySelector('#payment_method_coinbase_commerce_gateway');
        panel.hidden = !ready || !method?.checked || method.disabled || form.classList.contains('processing');
        if (panel.hidden) panel.open = false;
    }
    function reset() {
        revision++;
        ready = false;
        render();
    }

    $(document.body).on('update_checkout checkout_error', reset).on('payment_method_selected', render);
    $(form).on('checkout_place_order', reset);
    window.addEventListener('pagehide', reset);
    window.addEventListener('pageshow', event => { if (event.persisted) reset(); });

    // A failed HTTP request leaves the previous payment fragment in the DOM.
    // Only the latest successful review can make its matching panel available.
    $(document).on('ajaxSend', function (_, request, settings) {
        const action = /[?&]wc-ajax=(update_order_review|apply_coupon|remove_coupon)(&|$)/.exec(settings.url);
        if (!action) return;
        reset();
        if (action[1] !== 'update_order_review') return;
        const started = revision;
        request.done(function (data) {
            if (started !== revision) return;
            const payment = data?.fragments?.['.woocommerce-checkout-payment'];
            ready = data?.result === 'success' && !data.has_errors && !data.reload &&
                typeof payment === 'string' && payment.includes('class="bitpont-base-help" hidden');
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
        '<details class="bitpont-base-help" hidden><summary>Need USDC on Base?</summary>' .
        '<p>If you plan to use your own Base wallet and need USDC, review a market on Bitpont. Skip this if you already have enough or prefer another payment option.</p>' .
        '<ul><li><a target="_blank" rel="noopener noreferrer" href="https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace">Swap ETH on Base for USDC</a></li>' .
        '<li><a target="_blank" rel="noopener noreferrer" href="https://www.bitpont.com/bridge/ethereum/usdc/base/usdc/#bridgeTicket">Bridge USDC from Ethereum</a></li>' .
        '<li><a target="_blank" rel="noopener noreferrer" href="https://www.bitpont.com/bridge/solana/usdc/base/usdc/#bridgeTicket">Bridge USDC from Solana</a></li>' .
        '<li><a target="_blank" rel="noopener noreferrer" href="https://www.bitpont.com/bridge/evm-56/usdc/base/usdc/#bridgeTicket">Bridge Binance-Peg USDC from BNB Smart Chain</a></li></ul>' .
        '<p>Links open in a new tab. Bitpont may earn a fee on eligible routes. Review <a target="_blank" rel="noopener noreferrer" href="https://www.bitpont.com/fees/">fees</a>, gas, the receiving wallet, minimum received and timing.</p>' .
        '<p>Funding your wallet does not pay this order. Confirm receipt on Base, then return here to review and pay separately.</p></details>';
}

function after_template( $name ) {
    if ( TEMPLATE === $name ) {
        remove_filter( 'woocommerce_gateway_description', __NAMESPACE__ . '\\help_text', 20 );
    }
}

add_action( 'wp_enqueue_scripts', __NAMESPACE__ . '\\checkout_assets', 30 );
add_action( 'woocommerce_before_template_part', __NAMESPACE__ . '\\before_template', 10, 4 );
add_action( 'woocommerce_after_template_part', __NAMESPACE__ . '\\after_template' );
