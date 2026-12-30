import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import { runInNewContext } from 'node:vm';
import { base, invoiceCheckout, sampleRequest } from '../examples/usdc-funding/checkout.mjs';
import { reviewGas } from '../examples/usdc-funding/funding.mjs';

const html = readFileSync(new URL('../examples/usdc-funding/checkout.html', import.meta.url), 'utf8');
const script = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1].replace(/^  import .*;$/gm, '');
const bridge = 'https://www.bitpont.com/bridge/solana/usdc/base/usdc/#bridgeTicket';

// Run the actual page script with local controls. Hold browser timers so a
// background tab can resume after the deadline, before its timer has fired.
async function page() {
  const values = { invoice: 'open', funds: '18000000', gas: '100000000000000' };
  const controls = {};
  const get = id => controls[id] ??= {
    value: values[id], options: [],
    removeAttribute(key) { delete this[key]; },
    getAttribute(key) { return this[key] ?? null; },
    add(option) { if (!this.options.length) this.value = option.value; this.options.push(option); },
    replaceChildren() { this.value = ''; this.options = []; }
  };
  const window = new EventTarget();
  const document = Object.assign(new EventTarget(), { getElementById: get });
  let elapsed = 0, wall = 0;
  runInNewContext(script, {
    base, invoiceCheckout, sampleRequest, reviewGas, window, document,
    Option: class { constructor(label, value) { Object.assign(this, { label, value }); } },
    Date: { now: () => Date.now() + wall },
    performance: { now: () => elapsed },
    setTimeout: () => ({}), clearTimeout() {}
  });
  await setImmediate();
  function change(id, value) {
    get(id).value = value;
    get(id).onchange();
  }
  return { get, change, window, document, stall(ms = 60001) { elapsed = 60001; wall = ms; } };
}

test('rechecking the same shortfall keeps a chosen bridge and removes the link while reading', async () => {
  const { get, change } = await page();
  change('route', bridge);
  const review = get('check').onclick();
  assert.equal(get('open').href, undefined);
  await review;
  assert.equal(get('route').value, bridge);
  assert.equal(get('open').href, bridge);
  change('invoice', 'pending');
  await get('check').onclick();
  change('route', '');
  assert.equal(get('open').href, undefined);
  change('invoice', 'open');
  await get('check').onclick();
  assert.notEqual(get('open').href, bridge);
});

test('gas funding keeps its own choice and never restores a USDC route for ETH', async () => {
  const { get, change } = await page();
  change('route', bridge);
  change('gas', '0');
  await get('check').onclick();
  const eth = 'https://www.bitpont.com/bridge/ethereum/eth/base/eth/#bridgeTicket';
  assert.ok(get('route').options.some(o => o.value === eth));
  change('route', eth);
  await get('check').onclick();
  assert.equal(get('open').href, eth);
  change('gas', '100000000000000');
  await get('check').onclick();
  assert.match(get('open').href, /\/usdc\/#/);
});

test('a suspended tab cannot open an expired link with the middle button', async () => {
  const { get, stall } = await page();
  stall();
  const event = new Event('auxclick', { cancelable: true });
  get('open').onauxclick?.(event);
  assert.ok(event.defaultPrevented);
  assert.equal(get('open').href, undefined);
});

test('a clock correction cannot extend a review beyond one elapsed minute', async () => {
  const { get, stall } = await page();
  stall(39000);
  const event = new Event('click', { cancelable: true });
  get('open').onclick(event);
  assert.ok(event.defaultPrevented);
  assert.equal(get('open').href, undefined);
});

test('leaving the page removes links and invalidates pending checks until a fresh review', async () => {
  const { get, change, window, document } = await page();
  change('route', bridge);
  window.dispatchEvent(new Event('pagehide'));
  assert.equal(get('open').href, undefined);
  await get('check').onclick();
  assert.equal(get('open').href, bridge);
  const pending = get('check').onclick();
  document.hidden = true;
  document.dispatchEvent(new Event('visibilitychange'));
  await pending;
  assert.equal(get('open').href, undefined);
  assert.equal(get('options').hidden, true);
});

test('late selection events cannot turn a cleared link into a navigation', async () => {
  const { get, change } = await page();
  get('cancel').onclick();
  change('route', '');
  assert.equal(get('open').href, undefined);
  assert.equal(get('options').hidden, true);
});
