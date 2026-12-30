import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { fundingOptions, markets } from '../examples/usdc-funding/funding.mjs';

const script = readFileSync(new URL('../examples/wordpress/coinbase-blocks/checkout.js', import.meta.url), 'utf8');
const id = 'coinbase_commerce_gateway';
const checkout = 'woocommerce/checkout';

function mount() {
  let plugin, active, reset;
  const form = {
    addEventListener(type, fn) { assert.equal(type, 'reset'); reset = fn; },
    removeEventListener(type, fn) { assert.equal(type, 'reset'); assert.equal(reset, fn); reset = undefined; }
  };
  const paymentStore = {
    getActivePaymentMethod: () => id,
    getAvailablePaymentMethods: () => ({ [id]: { name: id } }),
    isPaymentIdle: () => true,
  };
  const checkoutStore = { isIdle: () => true, isCalculating: () => false, hasError: () => false };
  const cartStore = {
    getCartData: () => ({ needsPayment: true, paymentMethods: [id, 'cod'], errors: [], email: 'private@example.org' }),
    hasFinishedResolution: () => true, hasResolutionFailed: () => false, getCartErrors: () => [],
    getCartTotals: () => ({ currency_code: 'USD', total_price: '1542' }),
    isCartDataStale: () => false, isCustomerDataUpdating: () => false,
    isShippingRatesStale: () => false, isShippingRateBeingSelected: () => false,
    hasPendingItemsOperations: () => false, isApplyingCoupon: () => false, isRemovingCoupon: () => false,
  };
  const wp = {
    data: { useSelect: fn => fn(store => store) },
    element: {
      createElement: (type, props, ...children) => ({ type, props, children: children.flat() }),
      useState(initial) {
        const scope = active;
        scope.value ??= initial;
        return [scope.value, value => { scope.value = value; }];
      },
      useRef: () => ({ current: { form } }),
      useEffect(effect) { active.cleanup ??= effect(); },
    },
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
  // Model a keyed child unmount when the total changes or the cart becomes ineligible.
  function render(context) {
    const node = fill.children[0].type({ context });
    if (active && (!node || node.props?.key !== active.key)) {
      active.cleanup?.();
      active = undefined;
    }
    if (typeof node?.type !== 'function') return node;
    active ??= { key: node.props.key };
    return node.type(node.props);
  }
  return { render, paymentStore, checkoutStore, cartStore, reset: () => reset?.() };
}

function links(node) {
  if (!node || typeof node === 'string') return [];
  return node.type === 'a' ? [node.props] : node.children.flatMap(links);
}

function picker(node) {
  if (!node || typeof node === 'string') return;
  if (node.type === 'select') return node;
  for (const child of node.children) {
    const found = picker(child);
    if (found) return found;
  }
}

const fees = 'https://www.bitpont.com/fees/';
const bnb = 'https://www.bitpont.com/bridge/evm-56/usdc/base/usdc/#bridgeTicket';
const originals = fundingOptions(markets.find(m => m.name === 'Base')).map(route => route.url);

test('checkout displays collapsed help with public Base routes and fees', () => {
  const { render } = mount();
  assert.equal(render('woocommerce/cart'), null);
  assert.equal(render(), null);
  const panel = render(checkout);
  assert.equal(panel.type, 'details');
  assert.equal(panel.props.open, undefined);
  const all = links(panel);
  const select = picker(panel);
  if (select) {
    for (const option of select.children.slice(1)) {
      select.props.onChange({ target: { value: option.props.value } });
      all.push(...links(render(checkout)));
    }
  }
  const expected = [...originals, fees];
  if (select) expected.push(bnb);
  assert.deepEqual([...new Set(all.map(a => a.href))].sort(), expected.sort());
  for (const a of all) {
    assert.equal(a.target, '_blank');
    assert.equal(a.rel, 'noopener noreferrer');
    if (a.href !== fees) assert.equal(a.style.minHeight, 44);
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
    [cart, 'getCartData', { ...cart.getCartData(), needsPayment: false }],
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
  const snapshot = cart.getCartData();
  cart.getCartData = () => ({ ...snapshot, needsPayment: false });
  cart.isShippingRatesStale = () => false;
  assert.equal(render(checkout), null);
});

test('a restored checkout waits for a successful cart read despite a cached total', () => {
  const { render, cartStore: cart } = mount();
  let finished = false, failed = false;
  const resolution = read => (selector, args) => {
    assert.equal(selector, 'getCartData');
    assert.ok(Array.isArray(args) && args.length === 0);
    return read();
  };
  cart.hasFinishedResolution = resolution(() => finished);
  cart.hasResolutionFailed = resolution(() => failed);
  assert.equal(cart.isCartDataStale(), false);
  assert.equal(render(checkout), null, 'invalidated on page restore');
  finished = failed = true;
  assert.equal(render(checkout), null, 'failed reads also finish');
  failed = false;
  assert.ok(links(render(checkout)).some(a => a.href === fees));
  for (const field of ['hasFinishedResolution', 'hasResolutionFailed', 'getCartErrors']) {
    const saved = cart[field];
    delete cart[field];
    assert.equal(render(checkout), null, field + ' missing');
    cart[field] = saved;
  }
});

test('cart and item errors suppress help until the cart is clean', () => {
  const { render, cartStore: cart } = mount();
  const current = cart.getCartData();
  for (const errors of [[{ code: 'unavailable' }], {}, null, undefined]) {
    cart.getCartErrors = () => errors;
    assert.equal(render(checkout), null, 'store errors');
    cart.getCartErrors = () => [];
    cart.getCartData = () => ({ ...current, errors });
    assert.equal(render(checkout), null, 'cart errors');
    cart.getCartData = () => current;
    assert.ok(render(checkout));
  }
});

test('an updated cart can drop the gateway before the payment store catches up', () => {
  const { render, cartStore: cart, paymentStore: payment } = mount();
  const current = cart.getCartData();
  for (const paymentMethods of [[], ['cod'], [id + '_other'], id, null, undefined]) {
    cart.getCartData = () => ({ ...current, paymentMethods });
    assert.equal(render(checkout), null);
  }
  cart.getCartData = () => current;
  payment.getAvailablePaymentMethods = () => ({});
  assert.equal(render(checkout), null);
  payment.getAvailablePaymentMethods = () => ({ [id]: { name: id } });
  assert.ok(links(render(checkout)).some(a => a.href === fees));
});

test('the disclosure and each market have a touch target without styling the inline fee link', () => {
  const panel = mount().render(checkout);
  assert.equal(panel.children[0].props?.style?.minHeight, 44);
  for (const a of links(panel)) {
    if (a.href.endsWith('/fees/')) assert.equal(a.style, undefined);
    else assert.equal(a.style?.minHeight, 44);
  }
});

test('older sites without the Blocks API stay untouched', () => {
  for (const window of [{}, { wc: {} }, { wp: { plugins: { registerPlugin: assert.fail } } }]) {
    runInNewContext(script, { window });
  }
});

test('the WordPress upload contains only the reviewed plugin, script and license', t => {
  const directory = new URL('../examples/wordpress/coinbase-blocks/', import.meta.url);
  const build = mkdtempSync(join(tmpdir(), 'bitpont-blocks-'));
  t.after(() => rmSync(build, { recursive: true, force: true }));
  const output = join(build, 'rebuilt.zip');
  const run = (...args) => execFileSync('python3', ['-I', '-S', '-B', ...args],
    { cwd: directory, stdio: 'pipe' });

  run('package.py', output);
  const published = readFileSync(new URL('bitpont-base-blocks.zip', directory));
  assert.deepEqual(readFileSync(output), published);
  assert.throws(() => run('package.py', output), /already exists/);
  assert.deepEqual(readFileSync(output), published);

  run('-c', `
from pathlib import Path
import zipfile
expected = {
    'bitpont-base-blocks/bitpont-base-blocks.php': Path('bitpont-base-blocks.php'),
    'bitpont-base-blocks/checkout.js': Path('checkout.js'),
    'bitpont-base-blocks/LICENSE': Path('../../../LICENSE'),
}
with zipfile.ZipFile('bitpont-base-blocks.zip') as archive:
    assert sorted(archive.namelist()) == sorted(expected)
    for name, source in expected.items():
        assert archive.read(name) == source.read_bytes(), name
        assert archive.getinfo(name).external_attr >> 16 == 0o100644
`);
});
