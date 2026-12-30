(() => {
  'use strict';
  const { plugins, data, element } = window.wp || {};
  const { blocksCheckout, wcBlocksData } = window.wc || {};
  const slot = blocksCheckout?.ExperimentalOrderMeta;
  const { paymentStore, checkoutStore, cartStore } = wcBlocksData || {};
  if (!slot || !paymentStore || !checkoutStore || !cartStore ||
      !plugins?.registerPlugin || !data?.useSelect || !element?.createElement) return;

  const h = element.createElement;
  const gateway = 'coinbase_commerce_gateway';
  const markets = [
    ['Swap ETH on Base for USDC', '/swap/base/eth/usdc/#swap-workspace'],
    ['Bridge USDC from Ethereum', '/bridge/ethereum/usdc/base/usdc/#bridgeTicket'],
    ['Bridge USDC from Solana', '/bridge/solana/usdc/base/usdc/#bridgeTicket'],
    ['Bridge USDC from Arbitrum', '/bridge/arbitrum/usdc/base/usdc/#bridgeTicket'],
    ['Bridge USDC from Optimism', '/bridge/optimism/usdc/base/usdc/#bridgeTicket'],
    ['Bridge USDC from Polygon', '/bridge/polygon/usdc/base/usdc/#bridgeTicket'],
    ['Bridge USDC from Avalanche', '/bridge/avalanche/usdc/base/usdc/#bridgeTicket'],
  ];

  function eligible(select) {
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
      typeof totals.total_price === 'string' && /^[1-9][0-9]*$/.test(totals.total_price);
  }

  function link(label, path, style) {
    return h('a', { href: 'https://www.bitpont.com' + path, target: '_blank', rel: 'noopener noreferrer', style }, label);
  }

  function FundingHelp({ context }) {
    const show = data.useSelect(eligible, []);
    if (context !== 'woocommerce/checkout' || !show) return null;
    return h('details', { className: 'bitpont-base-help' },
      h('summary', { style: { minHeight: 44, paddingBlock: 12, boxSizing: 'border-box', cursor: 'pointer' } }, 'Need USDC on Base?'),
      h('p', null, 'If you plan to pay from your own Base wallet, choose what you have. Skip this step if you already have enough USDC.'),
      h('p', null, 'Bitpont may earn a fee. Check ', link('fees', '/fees/'),
        ', gas, timing, your receiving wallet and the minimum you’ll receive. Links open in a new tab.'),
      h('ul', null, markets.map(([label, path]) => h('li', { key: path },
        link(label, path, { display: 'inline-flex', alignItems: 'center', minHeight: 44 })))),
      h('p', null, 'Funding your wallet does not pay this order. Confirm receipt on Base, then return here to review and pay separately.')
    );
  }

  plugins.registerPlugin('bitpont-base-blocks', {
    scope: 'woocommerce-checkout',
    render: () => h(slot, null, h(FundingHelp)),
  });
})();
