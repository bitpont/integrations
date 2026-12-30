(() => {
  'use strict';
  const { plugins, data, element } = window.wp || {};
  const { blocksCheckout, wcBlocksData } = window.wc || {};
  const slot = blocksCheckout?.ExperimentalOrderMeta;
  const { paymentStore, checkoutStore, cartStore } = wcBlocksData || {};
  if (!slot || !paymentStore || !checkoutStore || !cartStore ||
      !plugins?.registerPlugin || !data?.useSelect || !data.select || !element?.createElement ||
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
    try {
      return readTotal(select);
    } catch {
      // A store may disappear during checkout teardown. Keep payment independent.
      return false;
    }
  }

  function readTotal(select) {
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

  // Responsive themes can clone a whole order summary outside the React root.
  // A copy keeps the URL but loses React's checkout and source checks.
  const marker = 'data-bitpont-blocks-market';
  const originals = new WeakSet();
  const watched = new WeakSet();
  let nextMarket = 0;

  function rejectCopy(event) {
    const copy = event.target.closest?.('a[' + marker + ']');
    if (copy && !originals.has(copy)) {
      event.preventDefault();
      copy.removeAttribute('href');
    }
  }

  function marketRef() {
    let anchor, scope, id;
    return node => {
      if (node) {
        anchor = node;
        scope = node.getRootNode();
        id = String(++nextMarket);
        node.setAttribute(marker, id);
        originals.add(node);
        // Keep one listener per action and root, including for cached fragments
        // inserted after a payment method change has unmounted the picker.
        if (!watched.has(scope)) {
          watched.add(scope);
          for (const type of ['click', 'auxclick', 'contextmenu', 'dragstart']) {
            scope.addEventListener(type, rejectCopy, true);
          }
        }
      } else if (anchor) {
        originals.delete(anchor);
        // React may reuse the original anchor for the next source.
        for (const copy of scope.querySelectorAll('a[' + marker + '="' + id + '"]')) {
          if (copy !== anchor) copy.removeAttribute('href');
        }
        anchor = null;
      }
    };
  }

  function link(label, path, style, guard) {
    return h('a', {
      href: 'https://www.bitpont.com' + path, target: '_blank', rel: 'noopener noreferrer', style,
      ref: guard ? marketRef() : undefined,
      onClick: guard, onAuxClick: guard, onContextMenu: guard, onDragStart: guard,
    }, label);
  }

  function FundingHelp({ context }) {
    const total = data.useSelect(eligibleTotal, []);
    if (context !== 'woocommerce/checkout' || !total) return null;
    // Keep the total local. A changed total or ineligible review discards the entire choice.
    return h(SourcePicker, { key: total, total });
  }

  const unavailable = '[disabled], [hidden], [inert], [aria-disabled="true"], [aria-hidden="true"]';

  function hiddenByStyle(node) {
    const style = node.ownerDocument?.defaultView?.getComputedStyle(node) ?? node.style;
    return style?.display === 'none' || style?.visibility === 'hidden' || style?.opacity === '0';
  }

  function visible(node) {
    if (!node?.isConnected || node.closest(unavailable)) return false;
    if (node.checkVisibility) return node.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
    // Older browsers can hide the original control behind a theme replacement.
    for (let el = node; el; el = el.parentElement) {
      if (hiddenByStyle(el)) return false;
    }
    return true;
  }

  function SourcePicker({ total }) {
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

    // A restore can change the DOM without notifying React. A store update may also
    // arrive before React has committed the next checkout view.
    function guard(event) {
      const current = picker.current;
      const anchor = event.currentTarget;
      const panel = anchor.closest('details');
      const controls = panel?.querySelectorAll('select');
      const selected = current?.selectedOptions?.[0];
      if (panel?.open && controls.length === 1 && controls[0] === current &&
          visible(current) && !current.multiple && current.value === route.id &&
          selected?.label === route.source && selected.text === route.source &&
          !selected.closest(unavailable) && !hiddenByStyle(selected) &&
          [...current.options].filter(o => o.value === route.id || o.label === route.source).length === 1 &&
          visible(anchor) && anchor.textContent === route.label &&
          anchor.getAttribute('target') === '_blank' && anchor.getAttribute('rel') === 'noopener noreferrer' &&
          anchor.getAttribute('href') === 'https://www.bitpont.com' + route.path &&
          eligibleTotal(data.select) === total) return;
      event.preventDefault();
      anchor.removeAttribute('href');
      setRoute(null);
    }

    return h('details', { className: 'bitpont-base-help' },
      h('summary', { style: { minHeight: 44, paddingBlock: 12, boxSizing: 'border-box', cursor: 'pointer' } }, 'Need USDC on Base?'),
      h('p', null, 'Fund only your own wallet. Bitpont may earn a fee.'),
      h('label', null, 'Funds you have (optional)',
        h('select', {
          ref: picker, autoComplete: 'off', value: route?.id ?? '', onInput: choose, onChange: choose,
          style: { display: 'block', width: '100%', maxWidth: '100%', minHeight: 44, boxSizing: 'border-box', fontSize: 16 },
        }, h('option', { value: '' }, 'Choose token and network'),
        markets.map(({ id, source }) => h('option', { key: id, value: id }, source)))),
      h('div', { 'aria-live': 'polite' }, route && link(route.label, route.path,
        { display: 'inline-flex', alignItems: 'center', minHeight: 44 }, guard), route?.note && h('p', null, route.note)),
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
