import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { fundingOptions, markets } from '../examples/usdc-funding/funding.mjs';

const script = readFileSync(new URL('../examples/wordpress/coinbase-blocks/checkout.js', import.meta.url), 'utf8');
const id = 'coinbase_commerce_gateway';
const checkout = 'woocommerce/checkout';

function mount() {
  let plugin;
  const paymentStore = {
    getActivePaymentMethod: () => id,
    getAvailablePaymentMethods: () => ({ [id]: { name: id } }),
    isPaymentIdle: () => true,
  };
  const checkoutStore = { isIdle: () => true, isCalculating: () => false, hasError: () => false };
  const cartStore = {
    getCartData: () => ({ needsPayment: true, email: 'private@example.org' }),
    getCartTotals: () => ({ currency_code: 'USD', total_price: '1542' }),
    isCartDataStale: () => false, isCustomerDataUpdating: () => false,
    isShippingRatesStale: () => false, isShippingRateBeingSelected: () => false,
    hasPendingItemsOperations: () => false, isApplyingCoupon: () => false, isRemovingCoupon: () => false,
  };
  const wp = {
    data: { useSelect: fn => fn(store => store) },
    element: { createElement: (type, props, ...children) => ({ type, props, children: children.flat() }) },
    plugins: { registerPlugin(name, options) {
      assert.equal(name, 'bitpont-base-blocks');
      assert.equal(options.scope, 'woocommerce-checkout');
      plugin = options;
    } },
  };
  const wc = {
    wcBlocksData: { paymentStore, checkoutStore, cartStore },
    blocksCheckout: { ExperimentalOrderMeta: Symbol('order meta') },
  };
  runInNewContext(script, { window: { wp, wc } });
  const fill = plugin.render();
  assert.equal(fill.type, wc.blocksCheckout.ExperimentalOrderMeta);
  const render = context => fill.children[0].type({ context });
  return { render, paymentStore, checkoutStore, cartStore };
}

function links(node) {
  if (typeof node === 'string') return [];
  return node.type === 'a' ? [node.props] : node.children.flatMap(links);
}

test('checkout displays collapsed help with only the seven public Base routes and fees', () => {
  const { render } = mount();
  assert.equal(render('woocommerce/cart'), null);
  assert.equal(render(), null);
  const panel = render(checkout);
  assert.equal(panel.type, 'details');
  assert.equal(panel.props.open, undefined);
  const all = links(panel);
  const base = markets.find(m => m.name === 'Base');
  const expected = [...fundingOptions(base).map(route => route.url), 'https://www.bitpont.com/fees/'];
  assert.deepEqual(all.map(a => a.href).sort(), expected.sort());
  for (const a of all) {
    assert.equal(a.target, '_blank');
    assert.equal(a.rel, 'noopener noreferrer');
  }
  assert.match(JSON.stringify(panel), /does not pay this order/);
  assert.match(JSON.stringify(panel), /may earn a fee/);
  assert.doesNotMatch(JSON.stringify(panel), /private@|1542/);
});

test('removes help on method, checkout and cart changes and restores it when eligible', () => {
  const { render, paymentStore: p, checkoutStore: c, cartStore: cart } = mount();
  const cases = [
    [p, 'getActivePaymentMethod', 'cod'], [p, 'getAvailablePaymentMethods', {}],
    [p, 'getAvailablePaymentMethods', { [id]: { name: 'other' } }], [p, 'isPaymentIdle', false],
    [c, 'isIdle', false], [c, 'isCalculating', true], [c, 'hasError', true],
    [cart, 'isCartDataStale', true], [cart, 'isCustomerDataUpdating', true],
    [cart, 'getCartData', { needsPayment: false }],
    [cart, 'getCartTotals', { currency_code: 'EUR', total_price: '1542' }],
    ...['0', '-1', '00', '1.2', 42, null].map(total_price =>
      [cart, 'getCartTotals', { currency_code: 'USD', total_price }]),
  ];
  for (const [store, field, value] of cases) {
    const original = store[field];
    store[field] = () => value;
    assert.equal(render(checkout), null, field);
    delete store[field];
    assert.equal(render(checkout), null, field + ' missing');
    store[field] = original;
    assert.ok(render(checkout));
  }
});

test('waits for shipping, items and coupons even when checkout reports idle', () => {
  const { render, cartStore: cart } = mount();
  for (const field of ['isShippingRatesStale', 'isShippingRateBeingSelected',
    'hasPendingItemsOperations', 'isApplyingCoupon', 'isRemovingCoupon']) {
    cart[field] = () => true;
    assert.equal(render(checkout), null, field);
    delete cart[field];
    assert.equal(render(checkout), null, field + ' missing');
    cart[field] = () => false;
    assert.ok(render(checkout));
  }

  cart.isApplyingCoupon = () => true;
  cart.isShippingRatesStale = () => true;
  assert.equal(render(checkout), null);
  cart.isApplyingCoupon = () => false;
  assert.equal(render(checkout), null);
  cart.getCartData = () => ({ needsPayment: false });
  cart.isShippingRatesStale = () => false;
  assert.equal(render(checkout), null);
});

test('older sites without the Blocks API stay untouched', () => {
  for (const window of [{}, { wc: {} }, { wp: { plugins: { registerPlugin: assert.fail } } }]) {
    runInNewContext(script, { window });
  }
});
