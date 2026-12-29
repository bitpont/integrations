<?php
/**
 * Plugin Name: Bitpont Base USDC help for classic checkout
 * Description: Optional funding links inside CoderPress Coinbase Business Gateway 2.0.0 on USD stores. No payment processing.
 * Version: 1.0.0
 * Requires PHP: 8.2
 * Requires Plugins: woocommerce, commerce-coinbase-for-woocommerce
 */

namespace Bitpont\BaseHelp;

defined( 'ABSPATH' ) || exit;

const TEMPLATE = 'checkout/payment-method.php';
const GATEWAY  = 'coinbase_commerce_gateway';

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
        '<details class="bitpont-base-help"><summary>Need USDC on Base?</summary>' .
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

add_action( 'woocommerce_before_template_part', __NAMESPACE__ . '\\before_template', 10, 4 );
add_action( 'woocommerce_after_template_part', __NAMESPACE__ . '\\after_template' );
