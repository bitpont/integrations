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
async function page(navigation = 'navigate', mobile = false) {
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
  const positions = [];
  get('review').scrollIntoView = ({ block }) => positions.push(block);
  window.matchMedia = () => ({ matches: mobile });
  const document = Object.assign(new EventTarget(), { getElementById: get });
  const ready = [];
  let elapsed = 0, wall = 0;
  runInNewContext(script, {
    base, invoiceCheckout, sampleRequest, reviewGas, window, document,
    Option: class { constructor(label, value) { Object.assign(this, { label, value }); } },
    Date: { now: () => Date.now() + wall },
    performance: { now: () => elapsed, getEntriesByType: () => [{ type: navigation }] },
    setTimeout(fn, delay) {
      if (delay === 0) ready.push(fn);
      return {};
    },
    clearTimeout() {}
  });
  await setImmediate();
  function change(id, value) {
    get(id).value = value;
    get(id).onchange();
  }
  function activate(type, button, cancelled = false) {
    const event = Object.assign(new Event(type, { cancelable: true }), { button });
    if (cancelled) event.preventDefault();
    get('open')['on' + type]?.(event);
    return event.defaultPrevented;
  }
  return {
    get, change, window, document, activate, positions,
    flush() { for (const fn of ready.splice(0)) fn(); },
    stall(ms = 60001) { elapsed = 60001; wall = ms; }
  };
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

test('inspecting a valid bridge keeps it selected through the right-button release', async () => {
  const { get, change, activate, flush } = await page();
  change('route', bridge);
  assert.equal(activate('contextmenu', 2), false);
  assert.equal(activate('auxclick', 2), false);
  flush();
  assert.equal(get('open').href, bridge);
});

test('host-cancelled activation does not consume a valid review', async () => {
  const { get, change, activate, flush } = await page();
  change('route', bridge);
  for (const [type, button] of [['click', 0], ['auxclick', 1]]) {
    assert.equal(activate(type, button, true), true);
    flush();
    assert.equal(get('open').href, bridge);
  }
});

test('the menu checks expiry even before the delayed timer or auxiliary click', async () => {
  const { get, stall, activate } = await page();
  stall(39000);
  assert.equal(activate('contextmenu', 2), true);
  assert.equal(get('open').href, undefined);
});

test('a silent invoice or balance change blocks the menu on a gas bridge', async () => {
  for (const [field, value] of [['invoice', 'pending'], ['funds', 'unknown'], ['gas', '100000000000000']]) {
    const { get, change, activate } = await page();
    change('gas', '0');
    await get('check').onclick();
    assert.match(get('open').href, /\/base\/eth\/#/);
    get(field).value = value;
    assert.equal(activate('contextmenu', 0), true);
    assert.equal(get('open').href, undefined);
  }
});

test('a changed destination is cleared even if the host already cancelled the menu', async () => {
  const { get, activate } = await page();
  get('open').href = 'https://example.invalid/';
  assert.equal(activate('contextmenu', 2, true), true);
  assert.equal(get('open').href, undefined);
});

test('primary and middle activations reset only the review they opened', async () => {
  for (const [type, button] of [['click', 0], ['auxclick', 1]]) {
    const { get, change, activate, flush } = await page();
    change('route', bridge);
    assert.equal(activate(type, button), false);
    assert.equal(get('open').href, bridge);
    flush();
    assert.equal(get('open').href, undefined);
    await get('check').onclick();
    assert.equal(activate(type, button), false);
    await get('check').onclick();
    flush();
    assert.equal(get('open').href, bridge);
  }
});

for (const navigation of ['back_forward', 'reload']) {
  test(navigation + ' waits for a new check after the browser restores the form', async () => {
    const { get, window } = await page(navigation);
    assert.equal(get('open').href, undefined);
    assert.equal(get('options').hidden, true);
    // Browsers can silently restore form controls after the page script ran.
    get('invoice').value = 'settled';
    window.dispatchEvent(new Event('pageshow'));
    assert.equal(get('amount').textContent, 'Already paid');
    assert.equal(get('open').href, undefined);
    get('invoice').value = 'open';
    get('funds').value = '25000000';
    await get('check').onclick();
    assert.equal(get('amount').textContent, 'Balance sufficient');
    assert.equal(get('open').href, undefined);
    get('gas').value = '0';
    await get('check').onclick();
    assert.match(get('open').href, /\/base\/eth\/#/);
  });
}

test('a later listener can cancel an activation before the reset runs', async () => {
  const { get, change, flush } = await page();
  change('route', bridge);
  const event = Object.assign(new Event('click', { cancelable: true }), { button: 0 });
  get('open').onclick(event);
  event.preventDefault();
  flush();
  assert.equal(get('open').href, bridge);
});

test('a manual phone check brings the result into view without jumping on initial load', async () => {
  const desktop = await page();
  await desktop.get('check').onclick();
  assert.deepEqual(desktop.positions, []);
  const { get, positions } = await page('navigate', true);
  assert.deepEqual(positions, []);
  await get('check').onclick();
  assert.deepEqual(positions, ['nearest']);
});

test('each source has a short distinct label while the link retains the full market', async () => {
  const { get, change } = await page();
  for (const [gas, target, count] of [['100000000000000', 'USDC', 13], ['0', 'ETH', 6]]) {
    change('gas', gas);
    await get('check').onclick();
    assert.equal(get('source').textContent, 'Optional source for ' + target + ' on Base');
    const options = get('route').options;
    assert.equal(new Set(options.map(o => o.label)).size, count);
    for (const option of options) {
      change('route', option.value);
      const [symbol, network] = option.label.split(' on ');
      assert.equal(option.label, symbol + ' on ' + network);
      assert.ok(option.label.length <= 18);
      assert.ok(get('open').textContent.includes(symbol));
      assert.ok(get('open').textContent.includes(network));
      assert.ok(get('open').textContent.includes('Base'));
      assert.equal(get('open').href, option.value);
    }
  }
});

test('input updates the market before change for every USDC and gas source', async () => {
  const { get, change } = await page();
  for (const gas of ['100000000000000', '0']) {
    change('gas', gas);
    await get('check').onclick();
    for (const { value, label } of get('route').options) {
      get('route').value = value;
      get('route').oninput?.();
      assert.equal(get('open').href, value);
      assert.ok(get('open').textContent.includes(label.split(' on ')[1]));
    }
  }
});

test('a silently restored source survives a new check without following an old link', async () => {
  const ethereum = bridge.replace('solana', 'ethereum');
  for (const [type, button] of [['click', 0], ['auxclick', 1], ['contextmenu', 2], ['pagehide'], ['check']]) {
    const { get, change, window, activate } = await page();
    change('route', bridge);
    get('route').value = ethereum;
    if (type === 'pagehide') window.dispatchEvent(new Event(type));
    else if (type !== 'check') assert.equal(activate(type, button), true);
    const review = get('check').onclick();
    assert.equal(get('open').href, undefined);
    await review;
    assert.equal(get('open').href, ethereum);
    assert.match(get('open').textContent, /USDC from Ethereum to Base/);
  }
});

test('changing and reverting a sample during a check discards the old result and scroll', async () => {
  for (const [id, value] of [['invoice', 'settled'], ['funds', '25000000'], ['gas', '0']]) {
    const { get, positions } = await page('navigate', true);
    const check = get('check').onclick();
    const previous = get(id).value;
    for (const next of [value, previous]) {
      get(id).value = next;
      get(id).oninput?.();
    }
    await check;
    assert.equal(get('open').href, undefined);
    assert.deepEqual(positions, []);
    await Promise.all([get('check').onclick(), get('check').onclick()]);
    assert.deepEqual(positions, ['nearest']);
    assert.ok(get('open').href);
    get('cancel').onclick();
    get(id).oninput?.();
    assert.equal(get('amount').textContent, 'Checkout cancelled');
  }
});

test('a discount removes the USDC gap but leaves gas as a separate review', async () => {
  const { get, activate, change } = await page();
  get('invoice').value = 'discount';
  assert.equal(activate('click', 0), true);
  await get('check').onclick();
  assert.equal(get('amount').textContent, 'Balance sufficient');
  assert.equal(get('open').href, undefined);
  change('gas', '0');
  await get('check').onclick();
  assert.equal(get('route').options.length, 6);
  assert.match(get('open').href, /\/base\/eth\/#/);
  change('invoice', 'open');
  change('gas', '100000000000000');
  await get('check').onclick();
  assert.equal(get('amount').textContent, '7 USDC short');
});
