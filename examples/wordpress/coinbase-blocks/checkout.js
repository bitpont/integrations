(() => {
  'use strict';
  const { plugins, data, element } = window.wp || {};
  const { blocksCheckout, wcBlocksData } = window.wc || {};
  const slot = blocksCheckout?.ExperimentalOrderMeta;
  const { paymentStore, checkoutStore, cartStore } = wcBlocksData || {};
  if (!slot || !paymentStore || !checkoutStore || !cartStore ||
      !plugins?.registerPlugin || !data?.useSelect || !element?.createElement ||
      !element.useState || !element.useRef || !element.useEffect) return;

  const h = element.createElement;
  const gateway = 'coinbase_commerce_gateway';
  const native = 'Use native USDC. USDC.e is unsupported. Keep ETH for gas and any extra bridge charge.';
  // Start at the source token to keep the recipient and Compare routes in view on phones.
  const markets = [
    ['base', 'ETH on Base', 'Swap ETH on Base for USDC', '/swap/base/eth/usdc/#swap-workspace'],
    ['ethereum', 'USDC on Ethereum', 'Bridge USDC from Ethereum', '/bridge/ethereum/usdc/base/usdc/#sourceToken', native],
    ['arbitrum', 'USDC on Arbitrum One', 'Bridge USDC from Arbitrum', '/bridge/arbitrum/usdc/base/usdc/#sourceToken', native],
    ['optimism', 'USDC on OP Mainnet', 'Bridge USDC from Optimism', '/bridge/optimism/usdc/base/usdc/#sourceToken', native],
    ['solana', 'USDC on Solana', 'Bridge USDC from Solana', '/bridge/solana/usdc/base/usdc/#sourceToken'],
    ['polygon', 'USDC on Polygon', 'Bridge USDC from Polygon', '/bridge/polygon/usdc/base/usdc/#sourceToken',
      'Use native USDC. USDC.e is unsupported. Keep POL for gas.'],
    ['avalanche', 'USDC on Avalanche', 'Bridge USDC from Avalanche', '/bridge/avalanche/usdc/base/usdc/#sourceToken',
      'Use native USDC on the C-Chain. USDC.e is unsupported. Keep AVAX for gas.'],
    ['bnb', 'Binance-Peg USDC on BNB', 'Bridge Binance-Peg USDC to Base', '/bridge/evm-56/usdc/base/usdc/#sourceToken',
      'Use the 18-decimal Binance-Peg token on BNB Smart Chain. Keep BNB for gas.'],
  ].map(([id, source, label, path, note]) => ({ id, source, label, path, note }));

  function eligibleTotal(select) {
    const payment = select(paymentStore);
    const checkout = select(checkoutStore);
    const cart = select(cartStore);
    const snapshot = cart?.getCartData?.();
    const errors = cart?.getCartErrors?.();
    // On history restore, Blocks invalidates the resolver but can retain a
    // positive total and a false stale flag. Even failed reads can finish.
    if (cart?.hasFinishedResolution?.('getCartData', []) !== true ||
        cart.hasResolutionFailed?.('getCartData', []) !== false ||
        !Array.isArray(errors) || errors.length ||
        !Array.isArray(snapshot?.errors) || snapshot.errors.length) return false;

    // Available payment methods can lag the latest cart response.
    if (!Array.isArray(snapshot.paymentMethods) || !snapshot.paymentMethods.includes(gateway)) return false;
    const totals = cart?.getCartTotals?.();
    return payment?.getActivePaymentMethod?.() === gateway &&
      payment.getAvailablePaymentMethods?.()?.[gateway]?.name === gateway &&
      payment.isPaymentIdle?.() === true && checkout?.isIdle?.() === true &&
      checkout.isCalculating?.() === false && checkout.hasError?.() === false &&
      cart?.isCartDataStale?.() === false && cart.isCustomerDataUpdating?.() === false &&
      // Cart operations can change the total before checkout starts recalculating.
      cart.isShippingRatesStale?.() === false && cart.isShippingRateBeingSelected?.() === false &&
      cart.hasPendingItemsOperations?.() === false &&
      cart.isApplyingCoupon?.() === false && cart.isRemovingCoupon?.() === false &&
      snapshot.needsPayment === true && totals?.currency_code === 'USD' &&
      typeof totals.total_price === 'string' && /^[1-9][0-9]*$/.test(totals.total_price) && totals.total_price;
  }

  function link(label, path, style) {
    return h('a', { href: 'https://www.bitpont.com' + path, target: '_blank', rel: 'noopener noreferrer', style }, label);
  }

  function FundingHelp({ context }) {
    const total = data.useSelect(eligibleTotal, []);
    if (context !== 'woocommerce/checkout' || !total) return null;
    // Keep the total local. A changed total or ineligible review discards the entire choice.
    return h(SourcePicker, { key: total });
  }

  function SourcePicker() {
    const [route, setRoute] = element.useState(null);
    const picker = element.useRef(null);
    // Resetting the form can restore a blank select without firing its change event.
    element.useEffect(() => {
      const form = picker.current?.form;
      if (!form) return;
      const clear = () => setRoute(null);
      form.addEventListener('reset', clear);
      return () => form.removeEventListener('reset', clear);
    }, []);

    // Only use paths from the fixed list. The select is unnamed and optional.
    function choose(event) {
      const value = event.target.value;
      setRoute(markets.find(market => market.id === value) ?? null);
    }
    return h('details', { className: 'bitpont-base-help' },
      h('summary', { style: { minHeight: 44, paddingBlock: 12, boxSizing: 'border-box', cursor: 'pointer' } }, 'Need USDC on Base?'),
      h('p', null, 'Fund only your own wallet. Bitpont may earn a fee.'),
      h('label', null, 'Funds you have (optional)',
        h('select', {
          ref: picker, autoComplete: 'off', value: route?.id ?? '', onChange: choose,
          style: { display: 'block', width: '100%', maxWidth: '100%', minHeight: 44, boxSizing: 'border-box', fontSize: 16 },
        }, h('option', { value: '' }, 'Choose token and network'),
        markets.map(({ id, source }) => h('option', { key: id, value: id }, source)))),
      h('div', { 'aria-live': 'polite' }, route && link(route.label, route.path,
        { display: 'inline-flex', alignItems: 'center', minHeight: 44 }), route?.note && h('p', null, route.note)),
      h('p', null, 'Links open in a new tab. Check ', link('fees', '/fees/'),
        ', gas, timing, recipient and minimum received on a fresh quote.'),
      h('p', null, 'Funding does not pay this order. Confirm receipt on Base, then return to pay separately.')
    );
  }

  plugins.registerPlugin('bitpont-base-blocks', {
    scope: 'woocommerce-checkout',
    render: () => h(slot, null, h(FundingHelp)),
  });
})();
