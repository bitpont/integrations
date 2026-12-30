import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { markets } from '../examples/usdc-funding/funding.mjs';
import { mountGasReview, mountUsdcReview } from '../examples/usdc-funding/source-panel.mjs';

const [base, , ethereum] = markets;
const accountId = 'local';
const native = '0x' + '0'.repeat(40);
const start = 1700000000000;
const row = (market, asset, units) => ({ accountId, network: market.network, asset, units });

// Control both clocks independently and hold the browser's timer queue.
function panel(t, gas = false) {
  const clock = { wall: 0, elapsed: 0 };
  t.mock.method(Date, 'now', () => start + clock.wall);
  t.mock.method(performance, 'now', () => clock.elapsed);
  t.mock.method(globalThis, 'setTimeout', (callback, delay) => { clock.delay = delay; });
  const doc = new EventTarget();
  doc.defaultView = new EventTarget();
  doc.createElement = () => Object.assign(new EventTarget(), {
    ownerDocument: doc, children: [], setAttribute() {},
    append(...items) { this.children.push(...items); },
    replaceChildren(...items) { this.children = items; },
    contains(node) { return this.children.includes(node); }
  });
  const root = doc.createElement();
  const order = { ...row(base, base.asset), amount: '25000000', expiresAt: start + 30000 };
  const snapshot = {
    validUntil: start + 15000,
    usdc: row(base, base.asset, gas ? order.amount : '18000000'),
    gas: { ...row(base, native, '0'), requiredWei: '100' },
    source: { network: ethereum.network, asset: ethereum.asset, amount: '8000000',
      usdc: row(ethereum, ethereum.asset, '9000000'),
      gas: { ...row(ethereum, native, '120'), requiredUnits: '20', requiredWei: '20',
        expiresAt: start + 5000 } }
  };
  const mount = gas ? mountGasReview : mountUsdcReview;
  const view = mount(root, order, () => snapshot, { mobileWallet: 'trust' });
  t.after(() => view.destroy());
  const [status, button, output] = root.children;
  function check() {
    button.dispatchEvent(new Event('click'));
    return setImmediate();
  }
  return { clock, check, status, output, snapshot };
}

for (const gas of [false, true]) {
  const token = gas ? 'eth' : 'usdc';
  for (const [index, type] of [[0, 'click'], [3, 'auxclick']]) {
    test(token + ' bridge rejects a stale ' + type + ' with a delayed timer', async t => {
      const { clock, check, output, status } = panel(t, gas);
      await check();
      const market = 'https://www.bitpont.com/bridge/ethereum/usdc/base/' + token + '/#bridgeTicket';
      assert.equal(output.children[0].href, market);
      assert.equal(new URL(output.children[3].href).searchParams.get('url'), market);
      clock.wall = 3000;
      clock.elapsed = 5000;
      const event = new Event(type, { cancelable: true });
      assert.equal(output.children[index].dispatchEvent(event), false);
      assert.match(status.textContent, /expired/);
      assert.equal(output.children.length, 0);
    });
  }
}

test('a late gas estimate cannot create a bridge after its own deadline', async t => {
  const { clock, check, output, status } = panel(t);
  const pending = check();
  clock.wall = 4900;
  clock.elapsed = 5001;
  await pending;
  assert.equal(output.children.length, 0);
  assert.match(status.textContent, /expired/);
});

test('the first check cannot restart the lifetime of a mounted order', async t => {
  const { clock, check, output, snapshot, status } = panel(t);
  snapshot.validUntil = snapshot.source.gas.expiresAt = start + 60000;
  clock.wall = 25000;
  clock.elapsed = 30001;
  await check();
  assert.equal(output.children.length, 0);
  assert.match(status.textContent, /expired/);
});

test('use the shorter remaining time and allow a fresh review after source expiry', async t => {
  const { clock, check, output, snapshot } = panel(t);
  clock.wall = 1000;
  clock.elapsed = 4500;
  await check();
  assert.equal(clock.delay, 500);
  clock.wall = clock.elapsed = 5000;
  await check();
  assert.equal(output.children.length, 0);
  snapshot.source.gas.expiresAt = start + 10000;
  await check();
  assert.equal(output.children[0].dispatchEvent(new Event('click', { cancelable: true })), true);
  assert.equal(output.children.length, 0);
});

test('a clock advance observed during review cannot be taken back to extend it', async t => {
  const { clock, check, output } = panel(t);
  clock.wall = 3000;
  clock.elapsed = 1000;
  await check();
  assert.equal(clock.delay, 2000);
  clock.wall = 4500;
  clock.elapsed = 3000;
  const event = new Event('click', { cancelable: true });
  assert.equal(output.children[0].dispatchEvent(event), false);
  assert.equal(output.children.length, 0);
});

for (const gas of [false, true]) {
  const market = gas ? 'gas' : 'USDC';
  for (const [index, target] of [[0, 'browser'], [3, 'wallet']]) {
    test(market + ' ' + target + ' menu checks expiry without consuming a fresh review', async t => {
      const { clock, check, output, status } = panel(t, gas);
      const menu = link => link.dispatchEvent(new Event('contextmenu', { cancelable: true }));
      await check();
      const link = output.children[index];
      assert.ok(menu(link));
      assert.equal(output.children[index], link);
      // The timer is still queued when the shopper long presses.
      clock.elapsed = 5000;
      assert.equal(menu(link), false);
      assert.match(status.textContent, /expired/);
      assert.equal(output.children.length, 0);
    });

    test(market + ' ' + target + ' inspection and cancelled clicks preserve the current choice', async t => {
      const { check, output } = panel(t, gas);
      await check();
      const previous = output.children[index];
      await check();
      const link = output.children[index];
      const cancelled = new Event('click', { cancelable: true });
      cancelled.preventDefault();
      link.dispatchEvent(cancelled);
      assert.equal(output.children[index], link);
      const aux = button => Object.assign(new Event('auxclick', { cancelable: true }), { button });
      assert.ok(link.dispatchEvent(aux(2)));
      assert.equal(output.children[index], link);
      assert.equal(previous.dispatchEvent(new Event('contextmenu', { cancelable: true })), false);
      assert.equal(output.children[index], link);
      assert.ok(link.dispatchEvent(aux(1)));
      assert.equal(output.children.length, 0);
    });
  }
}
