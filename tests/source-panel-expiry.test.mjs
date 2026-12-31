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
function panel(t, gas = false, isCurrent, read) {
  const clock = { wall: 0, elapsed: 0 };
  t.mock.method(Date, 'now', () => start + clock.wall);
  t.mock.method(performance, 'now', () => clock.elapsed);
  t.mock.method(globalThis, 'setTimeout', (callback, delay) => { clock.delay = delay; clock.fire = callback; });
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
  const view = mount(root, order, read ?? (() => snapshot), { mobileWallet: 'trust', isCurrent });
  t.after(() => view.destroy());
  const [status, button, output, cancel] = root.children;
  function check() {
    button.dispatchEvent(new Event('click'));
    return setImmediate();
  }
  return { clock, check, status, output, snapshot, cancel };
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

for (const gas of [false, true]) {
  const market = gas ? 'gas' : 'USDC';
  for (const [index, type] of [[0, 'click'], [3, 'auxclick'], [3, 'contextmenu']]) {
    test(market + ' rejects ' + type + ' after the checkout changed', async t => {
      let active = true;
      const { check, output, status } = panel(t, gas, () => active);
      await check();
      const link = output.children[index];
      assert.ok(link.href);
      active = false;
      const event = Object.assign(new Event(type, { cancelable: true }), { button: 1 });
      assert.equal(link.dispatchEvent(event), false);
      assert.equal(output.children.length, 0);
      assert.match(status.textContent, /check the payment status/);
      assert.equal(link.dispatchEvent(new Event('click', { cancelable: true })), false);
    });
  }
}

test('show the selected Base swap input separately from the payment gap and keep both out of URLs', async t => {
  const { snapshot, status, output, check } = panel(t);
  snapshot.source = {
    network: base.network, asset: native, amount: '9000000000000000',
    gas: { ...row(base, native, '11000000000000000'), requiredUnits: '2000000000000000' }
  };
  await check();
  assert.match(status.textContent, /^7 USDC needed for this payment\. You checked 0\.009 ETH on Base\./);
  assert.match(status.textContent, /Replace any preset amount on Bitpont/);
  const market = 'https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace';
  assert.equal(output.children[0].href, market);
  assert.equal(output.children[3].href, 'https://link.trustwallet.com/open_url?coin_id=8453&url=' +
    encodeURIComponent(market));
  snapshot.source.amount = '9000000000000001';
  await check();
  assert.equal(output.children.length, 0);
  assert.doesNotMatch(status.textContent, /You checked/);
});

test('bridge inputs use exact USDC and SOL units and disappear on return', async t => {
  const { snapshot, status, output, check } = panel(t);
  snapshot.source.amount = '8000001';
  await check();
  assert.match(status.textContent, /You checked 8\.000001 USDC on Ethereum\./);
  const solana = markets.find(m => m.native === 'SOL');
  const sol = '1'.repeat(32);
  snapshot.source = {
    network: solana.network, asset: sol, amount: '12345678901234567',
    gas: { ...row(solana, sol, '12345678901234577'), requiredUnits: '10' }
  };
  await check();
  assert.match(status.textContent, /You checked 12345678\.901234567 SOL on Solana\./);
  output.children[0].dispatchEvent(new Event('click', { cancelable: true }));
  assert.equal(output.children.length, 0);
  assert.doesNotMatch(status.textContent, /You checked/);
});

test('gas funding keeps the source input distinct from the estimated ETH shortfall', async t => {
  const { snapshot, status, output, check } = panel(t, true);
  await check();
  assert.match(status.textContent, /ETH needed for estimated gas\. You checked 8 USDC on Ethereum\./);
  snapshot.source = {
    network: ethereum.network, asset: native, amount: '10000000000000001',
    gas: { ...row(ethereum, native, '10000000000000021'), requiredWei: '20' }
  };
  await check();
  assert.match(status.textContent, /You checked 0\.010000000000000001 ETH on Ethereum\./);
  assert.equal(output.children[0].href, 'https://www.bitpont.com/bridge/ethereum/eth/base/eth/#bridgeTicket');
});

test('checkout validation must succeed before and after the balance read', async t => {
  let phase = 'ready';
  const review = panel(t, false, () => {
    if (phase === 'error') throw new Error('Checkout unavailable');
    return phase === 'ready';
  });
  const pending = review.check();
  phase = 'replaced';
  await pending;
  assert.equal(review.output.children.length, 0);
  assert.match(review.status.textContent, /check the payment status/);
  phase = 'ready';
  await review.check();
  const link = review.output.children[0];
  phase = 'error';
  assert.equal(link.dispatchEvent(new Event('click', { cancelable: true })), false);
  assert.equal(review.output.children.length, 0);
  await review.check();
  assert.match(review.status.textContent, /check the payment status/);
});

for (const gas of [false, true]) {
  for (const index of [0, 3]) {
    const label = (gas ? 'gas' : 'USDC') + (index ? ' wallet' : ' browser');
    test(label + ' rechecks the order and estimate on drag without consuming a fresh review', async t => {
      let current = true;
      const { check, clock, output } = panel(t, gas, () => current);
      const drag = () => output.children[index].dispatchEvent(new Event('dragstart', { cancelable: true }));
      await check();
      assert.equal(drag(), true);
      current = false;
      assert.equal(drag(), false);
      assert.equal(output.children.length, 0);
      current = true;
      await check();
      clock.elapsed = 5001;
      assert.equal(drag(), false);
      assert.equal(output.children.length, 0);
    });

    test(label + ' rejects altered markets, input captions and hidden fee notices', async t => {
      const { check, status, output } = panel(t, gas);
      for (const change of ['href', 'textContent', 'target', 'rel', 'status', 'fees']) {
        await check();
        const link = output.children[index];
        if (change === 'status') status.textContent = 'Other network';
        else if (change === 'fees') output.children[1].hidden = true;
        else link[change] = 'changed';
        assert.equal(link.dispatchEvent(new Event('click', { cancelable: true })), false, change);
        assert.equal(output.children.length, 0);
      }
    });
  }
}

test('a stalled USDC read clears at 15 seconds and retries only on request', async t => {
  const calls = [];
  const { clock, check, status, output, snapshot } = panel(t, false, undefined,
    signal => new Promise(resolve => calls.push({ signal, resolve })));
  await check();
  assert.equal(clock.delay, 15000);
  assert.match(status.textContent, /Checking/);
  const timeout = clock.fire;
  clock.wall = clock.elapsed = 15000;
  timeout();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].signal.aborted, true);
  assert.match(status.textContent, /timed out/);
  assert.equal(output.children.length, 0);
  await check();
  timeout();
  assert.equal(calls[1].signal.aborted, false);
  snapshot.validUntil = snapshot.source.gas.expiresAt = start + 25000;
  calls[1].resolve(snapshot);
  await setImmediate();
  const link = output.children[0];
  assert.ok(link.href);
  calls[0].resolve({ ...snapshot, usdc: { ...snapshot.usdc, units: '25000000' } });
  await setImmediate();
  assert.equal(output.children[0], link);
});

test('a delayed USDC timeout cannot admit late balances or extend checkout', async t => {
  const { clock, check, status, output, snapshot } = panel(t);
  snapshot.validUntil = snapshot.source.gas.expiresAt = start + 60000;
  const pending = check();
  clock.wall = clock.elapsed = 15000;
  await pending;
  assert.match(status.textContent, /timed out/);
  assert.equal(output.children.length, 0);
  clock.wall = clock.elapsed = 29000;
  const again = check();
  assert.equal(clock.delay, 1000);
  clock.wall = clock.elapsed = 30000;
  clock.fire();
  await again;
  assert.match(status.textContent, /expired/);
  assert.equal(output.children.length, 0);
});

test('a suspended tab cannot use a late USDC read when only the wall clock advanced', async t => {
  const { clock, check, status, output, snapshot } = panel(t);
  snapshot.validUntil = snapshot.source.gas.expiresAt = start + 60000;
  const pending = check();
  clock.wall = 16000;
  await pending;
  assert.match(status.textContent, /timed out/);
  assert.equal(output.children.length, 0);
});

test('the USDC retry window does not shorten a gas check', async t => {
  const { clock, check, snapshot, output } = panel(t, true);
  snapshot.validUntil = snapshot.source.gas.expiresAt = start + 25000;
  const pending = check();
  assert.equal(clock.delay, 30000);
  clock.wall = clock.elapsed = 16000;
  await pending;
  assert.match(output.children[0].href, /\/eth\/#bridgeTicket$/);
});

for (const gas of [false, true]) {
  test((gas ? 'Gas' : 'USDC') + ' keeps keyboard Cancel in reach as a pending check expands', async t => {
    const { check, cancel, output } = panel(t, gas);
    const doc = cancel.ownerDocument;
    const moves = [];
    let focused = true, inView = true, top = 350;
    cancel.matches = selector => selector === ':focus-visible' && focused;
    cancel.getBoundingClientRect = () => ({ left: 10, top, width: 300, height: 46 });
    doc.elementFromPoint = (x, y) => inView && x === 160 && y === top + 23 ? cancel : null;
    cancel.scrollIntoView = options => {
      assert.ok(output.children.length > 0);
      moves.push(options);
    };
    function tabDuringRead() {
      const result = check();
      cancel.dispatchEvent(new Event('focus'));
      return result;
    }

    await tabDuringRead();
    assert.deepEqual(moves, [{ block: 'nearest', inline: 'nearest', behavior: 'instant' }]);
    // Respect scrolling, occlusion, a change of focus and cancellation.
    const scrolled = tabDuringRead();
    top -= 48;
    await scrolled;
    const covered = tabDuringRead();
    inView = false;
    await covered;
    inView = true;
    const left = tabDuringRead();
    focused = false;
    await left;
    focused = true;
    const cancelled = tabDuringRead();
    cancel.dispatchEvent(new Event('click'));
    await cancelled;
    assert.equal(moves.length, 1);
    assert.equal(output.children.length, 0);
  });
}

for (const gas of [false, true]) {
  const mode = gas ? 'gas' : 'USDC';
  test(mode + ' failure only offers a retry for a current checkout', async t => {
    let current = true;
    let calls = 0;
    const { clock, check, status, output } = panel(t, gas, () => current, async () => {
      calls++;
      throw new Error('RPC unavailable');
    });
    await check();
    assert.match(status.textContent, /Try again/);
    const pending = check();
    current = false;
    await pending;
    assert.match(status.textContent, /check the payment status/);
    assert.doesNotMatch(status.textContent, /expired|try again/i);
    await check();
    assert.equal(calls, 2);
    current = true;
    const late = check();
    clock.wall = clock.elapsed = 30000;
    await late;
    assert.match(status.textContent, /expired/);
    assert.equal(output.children.length, 0);
  });

  test(mode + ' return checks the payment state before suggesting new balances', async t => {
    let current = true;
    const { check, status, output } = panel(t, gas, () => current);
    const doc = status.ownerDocument;
    await check();
    doc.defaultView.dispatchEvent(new Event('focus'));
    assert.match(status.textContent, /Recheck balances/);
    assert.equal(output.children.length, 0);
    for (const [target, event] of [[doc, 'visibilitychange'], [doc.defaultView, 'pagehide'],
      [doc.defaultView, 'focus']]) {
      current = true;
      await check();
      assert.ok(output.children[0].href);
      current = false;
      target.dispatchEvent(new Event(event));
      assert.equal(output.children.length, 0);
      assert.match(status.textContent, /check the payment status/);
    }
  });
}

test('a checkout change during a stalled read takes precedence over a retry', async t => {
  let current = true;
  let signal;
  const { clock, check, status, output } = panel(t, false, () => current, abort => {
    signal = abort;
    return new Promise(() => {});
  });
  await check();
  current = false;
  clock.wall = clock.elapsed = 15000;
  clock.fire();
  assert.equal(signal.aborted, true);
  assert.match(status.textContent, /check the payment status/);
  assert.equal(output.children.length, 0);
});

test('a checkout callback cannot carry a market past the source deadline', async t => {
  let advance = false;
  const { clock, check, status, output } = panel(t, false, () => {
    if (advance) clock.elapsed = 5000;
    return true;
  });
  await check();
  advance = true;
  const event = new Event('click', { cancelable: true });
  assert.equal(output.children[0].dispatchEvent(event), false);
  assert.match(status.textContent, /expired/);
  assert.equal(output.children.length, 0);
});

for (const gas of [false, true]) {
  test((gas ? 'gas' : 'USDC') + ' fee inspection clears a withdrawn or expired offer', async t => {
    let current = true;
    const { clock, check, status, output } = panel(t, gas, () => current);
    const fees = () => output.children[1].children[0];
    const inspect = (link, type) => link.dispatchEvent(new Event(type, { cancelable: true }));
    for (const type of ['click', 'auxclick', 'contextmenu', 'dragstart']) {
      current = true;
      await check();
      const link = fees();
      assert.equal(inspect(link, type), true);
      assert.equal(fees(), link);
      current = false;
      assert.equal(inspect(link, type), true);
      assert.equal(output.children.length, 0);
      assert.match(status.textContent, /check the payment status/);
    }
    current = true;
    await check();
    fees().href = 'https://other.invalid/';
    assert.equal(inspect(fees(), 'click'), false);
    assert.equal(output.children.length, 0);
    await check();
    clock.elapsed = 5000;
    assert.equal(inspect(fees(), 'click'), true);
    assert.equal(output.children.length, 0);
    assert.match(status.textContent, /expired/);
  });
}
