import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { setImmediate } from 'node:timers/promises';
import { mountStripeFunding, stripeFundingWindow } from '../examples/usdc-funding/stripe.mjs';

const revision = 'merchant-revision';
function fixture() {
  const invoice = { revision, status: 'open', intentId: 'pi_1234', currency: 'usd',
    amountCents: 1599, expiresAt: Date.now() + 20000 };
  const intent = { object: 'payment_intent', id: invoice.intentId, currency: 'usd', amount: 1599,
    status: 'requires_payment_method', livemode: true, payment_method_types: ['card', 'crypto'],
    payment_method: null, latest_charge: null, next_action: null, last_payment_error: null,
    processing: null, canceled_at: null, amount_received: 0, amount_capturable: 0,
    client_secret: 'private', customer: 'cus_private' };
  const stripe = { paymentIntents: { async retrieve(id) {
    assert.equal(id, 'pi_1234');
    return intent;
  } } };
  return { stripe, invoice, intent };
}

test('return only a short window for the authorized merchant revision', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const { stripe, invoice } = fixture();
  const review = () => stripeFundingWindow(stripe, () => invoice);
  assert.deepEqual(await review(), { revision, validForMs: 20000 });
  invoice.expiresAt = Date.now() + 90000;
  assert.deepEqual(await review(), { revision, validForMs: 30000 });
  for (const patch of [{ status: 'paid' }, { amountCents: 0 }, { amountCents: 1000001 },
    { currency: 'eur' }, { expiresAt: Date.now() }, { revision: ' ' }, { intentId: 'cs_123' }]) {
    assert.equal(await stripeFundingWindow({}, () => ({ ...invoice, ...patch })), null);
  }
  for (const patch of [{ revision: 'new' }, { status: 'closed' }, { intentId: 'pi_new' }, { amountCents: 1 }]) {
    let calls = 0;
    assert.equal(await stripeFundingWindow(stripe, () => calls++ ? { ...invoice, ...patch } : invoice), null);
  }
});

test('reject test mode, mismatched totals, disabled crypto and every in-progress or paid state', async () => {
  for (const patch of [{ livemode: false }, { id: 'pi_9876' }, { amount: 1598 }, { currency: 'eur' },
    { payment_method_types: ['card'] }, { payment_method_types: 'crypto' }, { payment_method: 'pm_1' },
    { latest_charge: 'ch_1' }, { last_payment_error: {} }, { next_action: {} }, { processing: {} },
    { amount_received: 1 }, { amount_capturable: 1 }, { canceled_at: 4 },
    ...['requires_confirmation', 'requires_action', 'processing', 'requires_capture', 'succeeded',
      'canceled', undefined].map(status => ({ status }))]) {
    const { stripe, invoice, intent } = fixture();
    Object.assign(intent, patch);
    assert.equal(await stripeFundingWindow(stripe, () => invoice), null, JSON.stringify(patch));
  }
});

function ui(t, read, form, isCurrent) {
  const doc = new EventTarget();
  doc.defaultView = new EventTarget();
  doc.createElement = tag => Object.assign(new EventTarget(), {
    tag, form: tag === 'select' ? form : null, ownerDocument: doc, children: [],
    setAttribute(name, value) { this[name] = value; },
    hasAttribute(name) { return Object.hasOwn(this, name); },
    removeAttribute(name) { delete this[name]; },
    closest(selector) {
      return tag === 'a' && selector === 'a[data-bitpont-stripe-market]' &&
        this.hasAttribute('data-bitpont-stripe-market') ? this : null;
    },
    contains(node) { return this === node || this.children.some(c => c.contains(node)); },
    append(...items) { this.children.push(...items); },
    replaceChildren(...items) { this.children = items; }
  });
  const root = doc.createElement('div');
  root.querySelectorAll = tag => all(tag);
  const element = new EventEmitter();
  const close = mountStripeFunding(root, element, revision, read, isCurrent);
  t.after(close);
  function all(tag, node = root) {
    return node.tag === tag ? [node] : node.children.flatMap(n => all(tag, n));
  }
  return {
    all, close, element, doc, page: doc.defaultView,
    method(type, patch) {
      element.emit('change', { elementType: 'payment', value: { type }, complete: true, ...patch });
    },
    async choose(name) {
      const [select] = all('select');
      select.value = name;
      select.dispatchEvent(new Event('change'));
      await setImmediate();
    }
  };
}

test('only an explicit network choice after a crypto change requests public market links', async t => {
  const { stripe, invoice } = fixture();
  let reads = 0;
  const panel = ui(t, () => { reads++; return stripeFundingWindow(stripe, () => invoice); });
  panel.method('card');
  panel.method('crypto', { complete: false });
  assert.equal(panel.all('select').length, 0);
  panel.method('crypto');
  await panel.choose('unknown');
  assert.equal(reads, 0);
  assert.deepEqual(panel.all('option').map(o => o.value), ['', 'Base', 'Solana']);
  for (const [market, swap, sources] of [
    ['Base', 'base/eth', ['solana', 'ethereum', 'arbitrum', 'avalanche', 'polygon', 'optimism']],
    ['Solana', 'sol', ['base']]
  ]) {
    await panel.choose(market);
    const links = panel.all('a');
    assert.deepEqual(links.map(a => a.href), [
      'https://www.bitpont.com/swap/' + swap + '/usdc/#swap-workspace',
      ...sources.map(source =>
        'https://www.bitpont.com/bridge/' + source + '/usdc/' + market.toLowerCase() + '/usdc/#sourceToken')
    ]);
    assert.ok(links.every(a => a.target === '_blank' && a.rel === 'noopener noreferrer'));
  }
  assert.equal(reads, 2);
  panel.method('card');
  assert.equal(panel.all('a').length, 0);
});

test('extra Base bridge sources stay optional and cannot become payment destinations', async t => {
  let reads = 0;
  const panel = ui(t, () => {
    reads++;
    return { revision, validForMs: 20000 };
  });
  panel.method('crypto');
  const extra = ['Ethereum', 'Arbitrum', 'Avalanche', 'Polygon', 'Optimism'];
  for (const source of extra) await panel.choose(source);
  assert.equal(reads, 0);
  await panel.choose('Base');
  const [more] = panel.all('details');
  assert.ok(more);
  assert.ok(!more.open);
  const links = panel.all('a', more);
  assert.deepEqual(links.map(a => a.textContent), extra.map(name => 'Bridge USDC from ' + name + ' to Base'));
  await panel.choose('Solana');
  assert.equal(panel.all('details').length, 0);
  assert.equal(panel.all('a').length, 2);
  assert.equal(reads, 2);
  for (const link of links) {
    assert.equal(link.dispatchEvent(new Event('click', { cancelable: true })), false);
    assert.equal(link.dispatchEvent(new Event('auxclick', { cancelable: true })), false);
  }
  assert.equal(panel.all('a').length, 2);
});

test('ignore late responses on network changes, checkout submission and page exit', async t => {
  const requests = [];
  const panel = ui(t, signal => new Promise(resolve => requests.push({ signal, resolve })));
  panel.method('crypto');
  await panel.choose('Base');
  await panel.choose('Solana');
  assert.ok(requests[0].signal.aborted);
  const window = { revision, validForMs: 10000 };
  requests[0].resolve(window);
  await setImmediate();
  assert.equal(panel.all('a').length, 0);
  panel.page.dispatchEvent(new Event('pagehide'));
  panel.close();
  assert.ok(requests[1].signal.aborted);
  requests[1].resolve(window);
  await setImmediate();
  assert.equal(panel.element.listenerCount('change'), 0);
  assert.equal(panel.all('a').length, 0);
});

test('fail closed on unavailability, mismatched revision, expiry and delayed timers', async t => {
  const now = Date.now();
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now });
  const snapshots = [null, { revision: 'other', validForMs: 500 }, { revision, expiresAt: now + 500 },
    ...[0, -1, 0.5, '500', 30001, 500].map(validForMs => ({ revision, validForMs }))];
  const panel = ui(t, async () => {
    const snapshot = snapshots.shift();
    if (!snapshot) throw new Error('offline');
    return snapshot;
  });
  panel.method('crypto');
  while (snapshots.length > 1) {
    await panel.choose('Base');
    assert.equal(panel.all('a').length, 0);
  }
  await panel.choose('Base');
  const [link] = panel.all('a');
  t.mock.timers.setTime(now + 600);
  assert.equal(link.dispatchEvent(new Event('click', { cancelable: true })), false);
  assert.equal(panel.all('a').length, 0);
});

test('remove expired links automatically and suppress them immediately before payment', async t => {
  const now = Date.now();
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now });
  const panel = ui(t, () => ({ revision, validForMs: 2000 }));
  panel.method('crypto');
  await panel.choose('Solana');
  assert.equal(panel.all('a').length, 2);
  t.mock.timers.tick(2000);
  assert.equal(panel.all('a').length, 0);
  await panel.choose('Base');
  const [link] = panel.all('a');
  panel.close();
  panel.method('crypto');
  assert.equal(panel.all('select').length, 0);
  assert.equal(link.dispatchEvent(new Event('auxclick', { cancelable: true })), false);
});

test('cancel a stalled merchant review and never display its eventual response', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() });
  let pending;
  const panel = ui(t, signal => new Promise(resolve => { pending = { signal, resolve }; }));
  panel.method('crypto');
  await panel.choose('Base');
  t.mock.timers.tick(30000);
  assert.ok(pending.signal.aborted);
  pending.resolve({ revision, validForMs: 1000 });
  await setImmediate();
  assert.equal(panel.all('a').length, 0);
});

test('a slow shopper clock must not extend an invoice deadline', async t => {
  const now = Date.now();
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now });
  const { stripe, invoice } = fixture();
  invoice.expiresAt = now + 5000;
  const snapshot = await stripeFundingWindow(stripe, () => invoice);
  t.mock.timers.setTime(now - 10000);
  const panel = ui(t, () => snapshot);
  panel.method('crypto');
  await panel.choose('Base');
  assert.equal(panel.all('a').length, 7);
  const [link] = panel.all('a');
  t.mock.timers.tick(6000);
  assert.equal(link.dispatchEvent(new Event('click', { cancelable: true })), false);
  assert.equal(panel.all('a').length, 0);
});

test('one second of clock skew must not hide a fresh 30-second funding window', async t => {
  const now = Date.now();
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now });
  const { stripe, invoice } = fixture();
  invoice.expiresAt = now + 60000;
  const snapshot = await stripeFundingWindow(stripe, () => invoice);
  t.mock.timers.setTime(now - 1000);
  const panel = ui(t, () => snapshot);
  panel.method('crypto');
  await panel.choose('Solana');
  assert.equal(panel.all('a').length, 2);
  t.mock.timers.tick(30000);
  assert.equal(panel.all('a').length, 0);
});

test('time spent waiting for the merchant response consumes the funding window', async t => {
  const now = Date.now();
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now });
  const { stripe, invoice } = fixture();
  invoice.expiresAt = now + 5000;
  const snapshot = await stripeFundingWindow(stripe, () => invoice);
  t.mock.timers.setTime(now - 10000);
  let deliver;
  const panel = ui(t, () => new Promise(resolve => { deliver = resolve; }));
  panel.method('crypto');
  await panel.choose('Base');
  t.mock.timers.tick(4000);
  deliver(snapshot);
  await setImmediate();
  assert.equal(panel.all('a').length, 7);
  t.mock.timers.tick(1000);
  assert.equal(panel.all('a').length, 0);
  await panel.choose('Solana');
  t.mock.timers.tick(5000);
  deliver(snapshot);
  await setImmediate();
  assert.equal(panel.all('a').length, 0);
});

test('use the earlier invoice deadline after the merchant rechecks the order', async t => {
  const now = Date.now();
  t.mock.timers.enable({ apis: ['Date'], now });
  for (const [first, second] of [[5000, 9000], [9000, 5000], [1000, 9000]]) {
    t.mock.timers.setTime(now);
    const { stripe, invoice } = fixture();
    let reads = 0;
    const window = await stripeFundingWindow(stripe, () => {
      if (++reads === 2) t.mock.timers.setTime(now + 1000);
      return { ...invoice, expiresAt: now + (reads === 1 ? first : second) };
    });
    assert.deepEqual(window, first === 1000 ? null : { revision, validForMs: 4000 });
  }
});

test('returning after expiry keeps only the destination reminder, never a payment result', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() });
  let reads = 0;
  const panel = ui(t, () => {
    reads++;
    return { revision, validForMs: 20000 };
  });
  const text = () => panel.all('p').map(p => p.textContent).join(' ');
  panel.method('crypto');
  for (const [market, index, type] of [['Base', 2, 'click'], ['Solana', 0, 'auxclick']]) {
    await panel.choose(market);
    assert.doesNotMatch(text(), /Check your wallet/);
    const link = panel.all('a')[index];
    const event = Object.assign(new Event(type, { cancelable: true }), { button: type === 'click' ? 0 : 1 });
    assert.ok(link.dispatchEvent(event));
    t.mock.timers.tick(20000);
    assert.equal(panel.all('a').length, 0);
    assert.equal(panel.all('select')[0].value, '');
    assert.match(text(), new RegExp('Check your wallet for USDC on ' + market));
    assert.match(text(), /separately/);
    assert.equal(link.dispatchEvent(new Event('click', { cancelable: true })), false);
  }
  assert.equal(reads, 2);
  panel.method('card');
  assert.equal(text(), '');
});

test('expiry without activation, right clicks and cancelled clicks leave no reminder', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() });
  const panel = ui(t, () => ({ revision, validForMs: 10000 }));
  panel.method('crypto');
  for (const action of ['none', 'context', 'cancelled', 'late']) {
    await panel.choose('Base');
    const [link] = panel.all('a');
    if (action === 'context') link.dispatchEvent(Object.assign(new Event('auxclick'), { button: 2 }));
    if (action === 'cancelled') {
      const event = new Event('click', { cancelable: true });
      event.preventDefault();
      link.dispatchEvent(event);
    }
    if (action === 'late') {
      t.mock.timers.setTime(Date.now() + 12000);
      assert.equal(link.dispatchEvent(new Event('click', { cancelable: true })), false);
    }
    t.mock.timers.tick(10000);
    assert.equal(panel.all('p').length, 0);
  }
});

test('a new review or disposal clears the previous network reminder immediately', async t => {
  const panel = ui(t, () => ({ revision, validForMs: 10000 }));
  panel.method('crypto');
  const reminders = () => panel.all('p').filter(p => p.textContent.includes('Check your wallet'));
  await panel.choose('Base');
  const [old] = panel.all('a');
  old.dispatchEvent(new Event('click'));
  old.dispatchEvent(new Event('click'));
  assert.equal(reminders().length, 1);
  await panel.choose('Solana');
  assert.equal(reminders().length, 0);
  assert.equal(old.dispatchEvent(new Event('click', { cancelable: true })), false);
  panel.all('a')[1].dispatchEvent(new Event('click'));
  assert.match(reminders()[0].textContent, /Solana/);
  panel.close();
  assert.equal(reminders().length, 0);
});

test('a checkout form reset clears the chosen network, links and return reminder', async t => {
  const form = new EventTarget();
  const signals = [];
  const panel = ui(t, signal => {
    signals.push(signal);
    return { revision, validForMs: 20000 };
  }, form);
  panel.method('crypto');
  for (const [network, count] of [['Base', 7], ['Solana', 2]]) {
    await panel.choose(network);
    const links = panel.all('a');
    assert.equal(links.length, count);
    links[1].dispatchEvent(new Event('click'));
    assert.ok(panel.all('p').some(p => p.textContent.includes('Check your wallet')));
    // Native reset fires on the form, without a change event on the select.
    assert.ok(form.dispatchEvent(new Event('reset', { cancelable: true })));
    assert.ok(signals.at(-1).aborted);
    assert.equal(panel.all('select')[0].value, '');
    assert.equal(panel.all('a').length, 0);
    assert.equal(panel.all('p').length, 0);
    for (const link of links) for (const type of ['click', 'auxclick']) {
      assert.equal(link.dispatchEvent(new Event(type, { cancelable: true })), false);
    }
  }
  assert.equal(signals.length, 2);
});

test('reset cancels the pending check and a late reply cannot replace a fresh choice', async t => {
  const form = new EventTarget();
  const requests = [];
  const panel = ui(t, signal => new Promise(resolve => requests.push({ signal, resolve })), form);
  panel.method('crypto');
  await panel.choose('Base');
  form.dispatchEvent(new Event('reset'));
  assert.ok(requests[0].signal.aborted);
  assert.equal(panel.all('p').length, 0);
  await panel.choose('Solana');
  requests[1].resolve({ revision, validForMs: 15000 });
  await setImmediate();
  requests[0].resolve({ revision, validForMs: 20000 });
  await setImmediate();
  assert.equal(panel.all('select')[0].value, 'Solana');
  assert.equal(panel.all('a').length, 2);
  assert.ok(!requests[1].signal.aborted);
});

test('a silent network change cannot display or activate an old market', async t => {
  for (const phase of ['pending', 'click', 'auxclick']) {
    let finish;
    const panel = ui(t, () => new Promise(resolve => { finish = resolve; }));
    panel.method('crypto');
    await panel.choose('Base');
    const [choice] = panel.all('select');
    if (phase === 'pending') choice.value = '';
    finish({ revision, validForMs: 20000 });
    await setImmediate();
    if (phase !== 'pending') {
      choice.value = 'Solana';
      const [old] = panel.all('a');
      assert.equal(old.dispatchEvent(new Event(phase, { cancelable: true })), false);
    }
    assert.equal(panel.all('a').length, 0);
    assert.equal(panel.all('p').length, 0);
  }
});

test('reset and silent network changes clear the previous destination reminder', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() });
  const form = new EventTarget();
  const panel = ui(t, () => ({ revision, validForMs: 20000 }), form);
  panel.method('crypto');
  for (const action of ['reset', 'silent', 'input']) {
    await panel.choose('Base');
    panel.all('a')[0].dispatchEvent(new Event('click'));
    const [choice] = panel.all('select');
    if (action !== 'reset') choice.value = 'Solana';
    if (action === 'input') {
      choice.dispatchEvent(new Event('input'));
      assert.equal(panel.all('a').length, 0);
    }
    t.mock.timers.tick(20000);
    if (action === 'reset') {
      assert.match(panel.all('p')[0].textContent, /USDC on Base/);
      form.dispatchEvent(new Event('reset'));
    }
    assert.equal(panel.all('p').length, 0);
  }
});

test('returning to checkout removes expired markets before a suspended timer fires', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() });
  let reads = 0;
  const panel = ui(t, () => {
    reads++;
    return { revision, validForMs: 12000 };
  });
  const resume = () => panel.doc.dispatchEvent(new Event('visibilitychange'));
  panel.method('crypto');
  for (const [market, count] of [['Base', 7], ['Solana', 2]]) {
    await panel.choose(market);
    const bridge = panel.all('a')[1];
    resume();
    assert.equal(panel.all('a').length, count);
    bridge.dispatchEvent(new Event('click'));
    // Move the wall clock only. The timeout remains queued in the background.
    t.mock.timers.setTime(Date.now() + 12000);
    resume();
    assert.equal(panel.all('a').length, 0);
    assert.equal(panel.all('select')[0].value, '');
    assert.match(panel.all('p')[0].textContent, new RegExp('USDC on ' + market));
    assert.match(panel.all('p')[0].textContent, /separately/);
    resume();
    assert.equal(panel.all('p').length, 1);
  }
  assert.equal(reads, 2);
});

test('long pressing a fresh link is allowed but expired or replaced links are blocked', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() });
  const panel = ui(t, () => ({ revision, validForMs: 5000 }));
  const inspect = a => a.dispatchEvent(new Event('contextmenu', { cancelable: true }));
  panel.method('crypto');
  await panel.choose('Base');
  const bridge = panel.all('a').at(-1);
  assert.ok(inspect(bridge));
  assert.ok(!panel.all('p').some(p => p.textContent.includes('Check your wallet')));
  await panel.choose('Solana');
  assert.equal(inspect(bridge), false);
  assert.equal(panel.all('a').length, 2);
  t.mock.timers.setTime(Date.now() + 5001);
  assert.equal(inspect(panel.all('a')[0]), false);
  assert.equal(panel.all('a').length, 0);
  assert.equal(panel.all('p').length, 0);
});

test('returning with a different network clears the old reminder without another read', async t => {
  let reads = 0;
  const panel = ui(t, () => {
    reads++;
    return { revision, validForMs: 15000 };
  });
  panel.method('crypto');
  await panel.choose('Base');
  panel.all('a')[1].dispatchEvent(new Event('click'));
  panel.all('select')[0].value = 'Solana';
  panel.doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(panel.all('a').length, 0);
  assert.equal(panel.all('p').length, 0);
  assert.equal(reads, 1);
});

test('reject a detached, disabled or moved network picker', async t => {
  for (const change of ['replace', 'disabled', 'other-form']) {
    const panel = ui(t, () => ({ revision, validForMs: 20000 }), new EventTarget());
    panel.method('crypto');
    await panel.choose('Base');
    const [link] = panel.all('a');
    const [choice] = panel.all('select');
    if (change === 'replace') panel.all('label')[0].replaceChildren({ ...choice, value: 'Solana' });
    else if (change === 'disabled') choice.disabled = true;
    else choice.form = new EventTarget();
    assert.equal(link.dispatchEvent(new Event('click', { cancelable: true })), false, change);
    assert.equal(panel.all('a').length, 0);
  }
});

test('native form submission retires the review without canceling payment', async t => {
  for (const pending of [false, true]) {
    const form = new EventTarget();
    const gate = Promise.withResolvers();
    let signal;
    const panel = ui(t, s => { signal = s; return gate.promise; }, form);
    const snapshot = { revision, validForMs: 20000 };
    panel.method('crypto');
    if (!pending) gate.resolve(snapshot);
    await panel.choose('Solana');
    const prior = panel.all('a');
    assert.equal(prior.length, pending ? 0 : 2);
    assert.equal(form.dispatchEvent(new Event('submit', { cancelable: true })), true);
    assert.equal(signal.aborted, true);
    gate.resolve(snapshot);
    await setImmediate();
    assert.equal(panel.all('a').length, 0);
    assert.equal(panel.element.listenerCount('change'), 0);
    for (const link of prior) {
      assert.equal(link.dispatchEvent(new Event('contextmenu', { cancelable: true })), false);
    }
  }
});

test('ignore a response to a checkout that closed during the merchant check', async t => {
  const gate = Promise.withResolvers();
  let open = true;
  const panel = ui(t, () => gate.promise, null, () => open);
  panel.method('crypto');
  await panel.choose('Base');
  open = false;
  gate.resolve({ revision, validForMs: 20000 });
  await setImmediate();
  assert.equal(panel.all('a').length, 0);
  assert.equal(panel.element.listenerCount('change'), 0);
});

test('a local checkout update blocks stale links and reminders without a second request', async t => {
  for (const event of ['click', 'auxclick', 'contextmenu', 'visibilitychange']) {
    for (const updated of [() => false, () => { throw Error('Unavailable'); }, async () => true]) {
      let current = () => true, reads = 0;
      const panel = ui(t, () => { reads++; return { revision, validForMs: 20000 }; },
        null, () => current());
      panel.method('crypto');
      await panel.choose('Solana');
      const [link] = panel.all('a');
      link.dispatchEvent(new Event('click'));
      assert.ok(panel.all('p').some(p => p.textContent.includes('Check your wallet')));
      current = updated;
      if (event === 'visibilitychange') panel.doc.dispatchEvent(new Event(event));
      else assert.equal(link.dispatchEvent(new Event(event, { cancelable: true })), false);
      assert.equal(panel.all('a').length, 0);
      assert.equal(panel.all('p').length, 0);
      assert.equal(reads, 1);
    }
  }
});

test('an order that is no longer current cannot start a merchant read', async t => {
  let open = true, reads = 0;
  const panel = ui(t, () => { reads++; return null; }, null, () => open);
  panel.method('crypto');
  open = false;
  await panel.choose('Base');
  assert.equal(reads, 0);
  assert.equal(panel.all('select').length, 0);
});

test('withhold delayed replies after a theme hides, duplicates or relabels the picker', async t => {
  for (const edit of ['hidden', 'duplicate', 'multiple', 'label', 'disabled option']) {
    const gate = Promise.withResolvers();
    let signal;
    const panel = ui(t, s => { signal = s; return gate.promise; });
    panel.method('crypto');
    await panel.choose('Base');
    const [picker] = panel.all('select');
    const base = panel.all('option')[1];
    if (edit === 'hidden') picker.hidden = true;
    if (edit === 'duplicate') panel.all('label')[0].append(panel.doc.createElement('select'));
    if (edit === 'multiple') picker.multiple = true;
    if (edit === 'label') base.label = 'Solana';
    if (edit === 'disabled option') base.disabled = true;
    gate.resolve({ revision, validForMs: 20000 });
    await setImmediate();
    assert.equal(panel.all('a').length, 0, edit);
    assert.ok(signal.aborted, edit);
  }
});

test('reject altered disclosures and markets on every kind of activation', async t => {
  for (const type of ['click', 'auxclick', 'dragstart', 'contextmenu']) {
    for (const edit of ['hidden', 'wrapped', 'fee', 'recipient', 'href', 'text', 'target', 'rel', 'ping', 'download']) {
      const panel = ui(t, () => ({ revision, validForMs: 20000 }));
      panel.method('crypto');
      await panel.choose('Solana');
      const [notice] = panel.all('p');
      const bridge = panel.all('a')[1];
      if (edit === 'hidden') notice.hidden = true;
      if (edit === 'wrapped') notice.childElementCount = 1;
      if (edit === 'fee') notice.textContent = notice.textContent.replace('Bitpont may earn a fee.', '');
      if (edit === 'recipient') notice.textContent = notice.textContent.replace('your receiving wallet', '');
      if (edit === 'href') bridge.href = panel.all('a')[0].href;
      if (edit === 'text') bridge.textContent = 'Swap';
      if (edit === 'target') bridge.target = '_self';
      if (edit === 'rel') bridge.rel = '';
      if (edit === 'ping' || edit === 'download') bridge.hasAttribute = name => name === edit;
      const event = Object.assign(new Event(type, { cancelable: true }), { button: type === 'auxclick' ? 1 : 0 });
      assert.equal(bridge.dispatchEvent(event), false, type + ' ' + edit);
      assert.equal(panel.all('a').length, 0);
    }
  }
});

test('fresh drags create no reminder and queued drags cannot reuse earlier markets', async t => {
  const panel = ui(t, () => ({ revision, validForMs: 20000 }));
  panel.method('crypto');
  await panel.choose('Base');
  const bridge = panel.all('a')[1];
  const drag = () => bridge.dispatchEvent(new Event('dragstart', { cancelable: true }));
  assert.ok(drag());
  assert.ok(!panel.all('p').some(p => p.textContent.includes('Check your wallet')));
  await panel.choose('Solana');
  assert.equal(drag(), false);
  assert.equal(panel.all('a').length, 2);
});

test('a fresh mount on the same container retires the old review and keeps its own links', async t => {
  const panel = ui(t, () => ({ revision, validForMs: 20000 }));
  panel.method('crypto');
  await panel.choose('Base');
  const [old] = panel.all('a');
  const second = new EventEmitter();
  const close = mountStripeFunding(panel.all('div')[0], second, revision, () => ({ revision, validForMs: 20000 }));
  t.after(close);
  assert.equal(panel.element.listenerCount('change'), 0);
  second.emit('change', { elementType: 'payment', value: { type: 'crypto' }, complete: true });
  await panel.choose('Solana');
  panel.close();
  assert.equal(old.dispatchEvent(new Event('click', { cancelable: true })), false);
  assert.equal(panel.all('a').length, 2);
});

// A responsive order summary can copy the HTML outside the checkout panel.
// A DOM clone preserves attributes but loses the original link's listeners.
function summaries(t) {
  const form = new EventTarget();
  const read = () => ({ revision, validForMs: 20000 });
  const panel = ui(t, read, form);
  const tree = new EventTarget();
  const doc = panel.doc;
  panel.all('div')[0].getRootNode = () => tree;
  for (const scope of [doc, tree]) {
    scope.summary = new Set();
    scope.querySelectorAll = selector => [...scope.summary].filter(link => link.closest(selector));
  }
  function copy(link, scope) {
    const node = doc.createElement('a');
    for (const key of ['data-bitpont-stripe-market', 'href', 'target', 'rel']) {
      if (link.hasAttribute(key)) node.setAttribute(key, link[key]);
    }
    scope?.summary.add(node);
    return node;
  }
  function activate(scope, link, type) {
    const event = new Event(type, { cancelable: true });
    Object.defineProperty(event, 'target', { value: link });
    return scope.dispatchEvent(event);
  }
  panel.method('crypto');
  return { ...panel, tree, form, read, copy, activate };
}

test('retire original and copied Stripe markets on checkout changes without blocking payment', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() });
  for (const end of ['card', 'reset', 'submit', 'expiry', 'dispose', 'pagehide', 'network']) {
    const p = summaries(t);
    await p.choose('Base');
    const original = p.all('a');
    assert.equal(original.length, 7);
    const copies = original.flatMap(a => [p.copy(a, p.doc), p.copy(a, p.tree)]);
    assert.ok(copies.every(a => a.hasAttribute('href')));
    if (end === 'card') p.method('card');
    if (end === 'reset' || end === 'submit') {
      assert.equal(p.form.dispatchEvent(new Event(end, { cancelable: true })), true);
    }
    if (end === 'expiry') t.mock.timers.tick(20000);
    if (end === 'dispose') p.close();
    if (end === 'pagehide') p.page.dispatchEvent(new Event('pagehide'));
    if (end === 'network') await p.choose('Solana');
    assert.equal(p.all('a').length, end === 'network' ? 2 : 0, end);
    for (const link of [...original, ...copies]) assert.equal(link.hasAttribute('href'), false, end);
    p.close();
  }
});

test('reject copied actions in the document and panel tree, even when restored after teardown', async t => {
  for (const type of ['click', 'auxclick', 'contextmenu', 'dragstart']) {
    const p = summaries(t);
    await p.choose('Solana');
    const bridge = p.all('a')[1];
    const cached = p.copy(bridge);
    for (const scope of [p.doc, p.tree]) {
      const copy = p.copy(bridge, scope);
      assert.equal(p.activate(scope, copy, type), false, type);
      assert.equal(copy.hasAttribute('href'), false);
      assert.equal(p.activate(scope, bridge, type), true);
    }
    assert.equal(bridge.dispatchEvent(new Event('contextmenu', { cancelable: true })), true);
    p.close();
    assert.ok(cached.hasAttribute('href'));
    for (const scope of [p.doc, p.tree]) {
      const restored = p.copy(cached, scope);
      assert.equal(p.activate(scope, restored, type), false, type);
      assert.equal(restored.hasAttribute('href'), false);
    }
  }
});

test('retiring one Stripe review preserves another checkout and ordinary links to the same market', async t => {
  const p = summaries(t);
  await p.choose('Base');
  const first = p.all('a')[0];
  const duplicate = p.copy(first, p.doc);
  const ordinary = p.doc.createElement('a');
  const url = first.href;
  ordinary.href = url;
  const root = p.doc.createElement('div');
  const element = new EventEmitter();
  const close = mountStripeFunding(root, element, revision, p.read);
  t.after(close);
  element.emit('change', { elementType: 'payment', value: { type: 'crypto' }, complete: true });
  const [picker] = p.all('select', root);
  picker.value = 'Base';
  picker.dispatchEvent(new Event('change'));
  await setImmediate();
  const [peer] = p.all('a', root);
  p.doc.summary.add(peer);
  p.doc.summary.add(ordinary);
  p.close();
  assert.equal(duplicate.hasAttribute('href'), false);
  for (const link of [peer, ordinary]) {
    assert.equal(link.href, url);
    assert.equal(p.activate(p.doc, link, 'click'), true);
    assert.equal(link.dispatchEvent(new Event('click', { cancelable: true })), true);
  }
});
