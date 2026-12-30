<?php
/**
 * Plugin Name: Bitpont Base USDC help for Checkout Blocks
 * Description: Optional wallet funding links for USD checkout with CoderPress Coinbase Business Gateway 2.0.0.
 * Version: 1.0.2
 * Requires PHP: 8.2
 * Requires Plugins: woocommerce, commerce-coinbase-for-woocommerce
 */

namespace Bitpont\BaseBlocks;

defined( 'ABSPATH' ) || exit;

const GATEWAY = 'coinbase_commerce_gateway';

function enqueue_help() {
    if ( is_admin() || wp_doing_ajax() || ( defined( 'REST_REQUEST' ) && REST_REQUEST )
        || ! defined( 'CGFWC_VERSION' ) || '2.0.0' !== CGFWC_VERSION
        || ! function_exists( 'WC' ) || ! function_exists( 'is_checkout' ) || ! is_checkout()
        || is_wc_endpoint_url() || ! has_block( 'woocommerce/checkout', get_post() )
        || 'USD' !== get_woocommerce_currency() ) {
        return;
    }

    $store = WC();
    if ( ! $store->session || ! $store->cart || $store->session->get( 'order_awaiting_payment' )
        || ! $store->cart->needs_payment()
        || ( function_exists( 'wcs_cart_contains_renewal' ) && wcs_cart_contains_renewal() )
        || ( is_callable( 'WC_Subscriptions_Cart::cart_contains_subscription' ) && \WC_Subscriptions_Cart::cart_contains_subscription() ) ) {
        return;
    }

    $gateway = $store->payment_gateways()->payment_gateways()[ GATEWAY ] ?? null;
    if ( ! is_object( $gateway ) || 'CoinbaseCommerceWC' !== get_class( $gateway )
        || GATEWAY !== $gateway->id || 'yes' !== $gateway->enabled
        || 'no' !== $gateway->get_option( 'sandbox_mode' ) ) {
        return;
    }

    // Never initialize the provider API to discover its network.
    if ( class_exists( 'Coinbase_Constants', false )
        && ( ! defined( 'Coinbase_Constants::PAYMENT_NETWORK' ) || 'base' !== \Coinbase_Constants::PAYMENT_NETWORK
            || ! defined( 'Coinbase_Constants::PAYMENT_CURRENCY' ) || 'USDC' !== \Coinbase_Constants::PAYMENT_CURRENCY ) ) {
        return;
    }

    // ZIP installs can preserve timestamps even when the checkout script changes.
    $script = __DIR__ . '/checkout.js';
    if ( ! is_file( $script ) || ! is_readable( $script ) || ! filesize( $script ) ) {
        return;
    }
    $digest = hash_file( 'sha256', $script );
    if ( false === $digest ) {
        return;
    }

    wp_enqueue_script(
        'bitpont-base-blocks',
        plugins_url( 'checkout.js', __FILE__ ),
        array( 'wp-plugins', 'wp-element', 'wp-data', 'wc-blocks-data-store', 'wc-blocks-checkout' ),
        substr( $digest, 0, 12 ),
        true
    );
}

add_action( 'wp_enqueue_scripts', __NAMESPACE__ . '\\enqueue_help', 100 );
