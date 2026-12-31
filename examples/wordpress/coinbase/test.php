<?php
// Run with php test.php in this directory. No WordPress install or secrets.
if ( PHP_SAPI !== 'cli' || defined( 'ABSPATH' ) ) {
    exit;
}
define( 'ABSPATH', __DIR__ );
define( 'CGFWC_VERSION', '2.0.0' );

$hooks = [];
function add_action( $hook, $callback, $priority = 10, $args = 1 ) {
    $GLOBALS['hooks'][ $hook ][ $priority ][ $callback ] = $args;
}
function add_filter( ...$args ) { add_action( ...$args ); }
function remove_filter( $hook, $callback, $priority ) {
    unset( $GLOBALS['hooks'][ $hook ][ $priority ][ $callback ] );
}
function invoke( $name, ...$args ) {
    foreach ( $GLOBALS['hooks'][ $name ] ?? [] as $handlers ) {
        foreach ( $handlers as $fn => $arity ) {
            $args[0] = $fn( ...array_slice( $args, 0, $arity ) );
        }
    }
    return $args[0];
}
function is_checkout() { return $GLOBALS['checkout']; }
function is_wc_endpoint_url() { return $GLOBALS['endpoint']; }
function get_woocommerce_currency() { return $GLOBALS['currency']; }
function wp_script_is( $name, $status ) {
    check( 'wc-checkout' === $name && 'enqueued' === $status, 'Unexpected script' );
    return $GLOBALS['classic'];
}
function wp_add_inline_script( $name, $code, $position ) {
    check( 'wc-checkout' === $name && 'before' === $position && str_contains( $code, 'update_order_review' ), 'review hook' );
    $GLOBALS['assets'][] = 'script';
}
function wp_add_inline_style( $name, $code ) {
    check( 'woocommerce-general' === $name && str_contains( $code, '.bitpont-base-help' ), 'scoped styles' );
    $GLOBALS['assets'][] = 'style';
}
function WC() { return $GLOBALS['shop']; }
function wcs_cart_contains_renewal() { return 'renewal only' === $GLOBALS['case']; }
class WC_Subscriptions_Cart {
    public static function cart_contains_subscription() { return $GLOBALS['recurring']; }
}
class CoinbaseCommerceWC {
    public $enabled = 'yes', $sandbox = 'no', $id = 'coinbase_commerce_gateway';
    public function get_option( $key ) {
        if ( $key !== 'sandbox_mode' ) { throw new Exception( 'Unexpected setting' ); }
        return $this->sandbox;
    }
}
function check( $ok, $case ) {
    if ( ! $ok ) { throw new Exception( $case ); }
}
require __DIR__ . '/bitpont-base-help.php';

$pages = [ 'classic', 'no checkout script', 'order endpoint', 'other page' ];
foreach ( $pages as $page ) {
    $assets   = [];
    $checkout = 'other page' !== $page;
    $endpoint = 'order endpoint' === $page;
    $classic  = 'no checkout script' !== $page;
    invoke( 'wp_enqueue_scripts', '' );
    check( $assets === ( 'classic' === $page ? [ 'style', 'script' ] : [] ), $page );
}

$cases = [ 'live', 'refresh', 'empty description', 'matching constants', 'other method', 'similar ID', 'other class', 'disabled',
    'sandbox', 'unknown mode', 'other template', 'other page', 'order endpoint', 'existing order',
    'subscription', 'renewal only', 'non-USD', 'missing cart', 'free cart', 'missing session', 'existing links', 'REST' ];
foreach ( $cases as $case ) {
    if ( 'matching constants' === $case ) {
        class Coinbase_Constants {
            const PAYMENT_NETWORK = 'base', PAYMENT_CURRENCY = 'USDC';
        }
    }
    if ( 'REST' === $case ) { define( 'REST_REQUEST', true ); }
    $checkout  = 'other page' !== $case;
    $endpoint  = 'order endpoint' === $case;
    $recurring = 'subscription' === $case;
    $currency  = 'non-USD' === $case ? 'EUR' : 'USD';
    $shop = (object) [
        'session' => 'missing session' === $case ? null : new class {
            public function get( $key ) {
                check( 'order_awaiting_payment' === $key, 'Unexpected session key' );
                return 'existing order' === $GLOBALS['case'] ? 321 : null;
            }
        },
        'cart' => 'missing cart' === $case ? null : new class {
            public function needs_payment() { return 'free cart' !== $GLOBALS['case']; }
        },
    ];
    $gateway = new CoinbaseCommerceWC();
    if ( 'sandbox' === $case ) { $gateway->sandbox = 'yes'; }
    if ( 'unknown mode' === $case ) { $gateway->sandbox = ''; }
    if ( 'disabled' === $case ) { $gateway->enabled = 'no'; }
    if ( 'similar ID' === $case ) { $gateway->id = 'coinbase'; }
    if ( 'other class' === $case ) { $gateway = (object) (array) $gateway; }
    $name = 'other template' === $case ? 'checkout/payment.php' : 'checkout/payment-method.php';
    $id = 'other method' === $case ? 'stripe' : $gateway->id;
    $text = 'existing links' === $case ? 'https://www.bitpont.com/' : 'Keep this description';
    if ( 'empty description' === $case ) { $text = ''; }
    invoke( 'woocommerce_before_template_part', $name, '', '', [ 'gateway' => $gateway ] );
    $result = invoke( 'woocommerce_gateway_description', $text, $id );
    if ( in_array( $case, [ 'live', 'refresh', 'empty description', 'matching constants' ], true ) ) {
        check( str_starts_with( $result, $text ) && substr_count( $result, '<details class="bitpont-base-help" data-picker="source-v3" hidden>' ) === 1, $case );
        check( str_contains( $result, 'Bitpont may earn a fee' ) && str_contains( $result, 'does not pay this order' ), 'disclosure' );
        check( ! str_contains( $result, 'referrer=' ) && substr_count( $result, '<a ' ) === 9, 'fixed links' );
        check( invoke( 'woocommerce_gateway_description', $text, $id ) === $result, 'repeat render' );
        preg_match_all( '#<a target="_blank" rel="noopener noreferrer" href="([^"]+)">#', $result, $urls );
        check( $urls[1] === [
            'https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace',
            'https://www.bitpont.com/bridge/ethereum/usdc/base/usdc/#sourceToken',
            'https://www.bitpont.com/bridge/arbitrum/usdc/base/usdc/#sourceToken',
            'https://www.bitpont.com/bridge/optimism/usdc/base/usdc/#sourceToken',
            'https://www.bitpont.com/bridge/solana/usdc/base/usdc/#sourceToken',
            'https://www.bitpont.com/bridge/evm-56/usdc/base/usdc/#sourceToken',
            'https://www.bitpont.com/bridge/polygon/usdc/base/usdc/#sourceToken',
            'https://www.bitpont.com/bridge/avalanche/usdc/base/usdc/#sourceToken',
            'https://www.bitpont.com/fees/',
        ], $case );
        preg_match_all( '#<li hidden data-source="([^"]+)">#', $result, $sources );
        check( $sources[1] === [
            'ETH on Base', 'USDC on Ethereum', 'USDC on Arbitrum One',
            'USDC on OP Mainnet', 'USDC on Solana', 'BNB Binance-Peg USDC',
            'USDC on Polygon PoS', 'USDC on Avalanche',
        ], 'source order' );
        check( str_contains( $result, 'class="bitpont-sources"' ) && str_contains( $result, 'USDC.e' )
            && str_contains( $result, 'extra bridge charge' ), 'native USDC and fees' );
        foreach ( [ 'Polygon PoS' => 'POL', 'Avalanche C-Chain' => 'AVAX' ] as $chain => $gas ) {
            check( str_contains( $result, "Bridge USDC from $chain</a>Use native USDC. USDC.e is unsupported. Keep $gas for gas" ), "$chain gas and native token" );
        }
        check( invoke( 'woocommerce_gateway_description', $result, $id ) === $result, 'duplicate' );
    } else {
        check( $result === $text, $case );
    }
    invoke( 'woocommerce_after_template_part', $name );
    check( invoke( 'woocommerce_gateway_description', $text, $id ) === $text, 'leaking filter' );
}
echo ( count( $cases ) + count( $pages ) ) . " offline gateway cases passed.\n";
