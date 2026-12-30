import test from 'node:test';
import assert from 'node:assert/strict';
import { destination, sources, reviewBtcpayCheckout } from '../examples/btcpay/funding.mjs';
import { mountInvoiceFunding } from '../examples/btcpay/panel.mjs';

function reply(id, amount = '25', balance = '18000000') {
  const accountId = 'synthetic-payer';
  const expiresAt = Date.now() + 60000;
  const invoice = { ...destination, amount, accountId, expiresAt, currency: 'USDC', status: 'open' };
  const token = sources.find(item => item.id === id);
  const snapshot = {
    destination: { ...destination, units: balance, accountId, expiresAt: expiresAt - 10000 },
    source: token && { ...token, units: id === 'bnb-usdc' ? '8000000000000000000' : '10000000',
      accountId, gasReady: true, expiresAt: expiresAt - 20000 }
  };
  return reviewBtcpayCheckout(invoice, snapshot, id);
}

function fixture(review = id => reply(id)) {
  let wall = 100000, elapsed = 0, serial = 0;
  const timers = new Map();
  const win = Object.assign(new EventTarget(), {
    Date: { now: () => wall }, performance: { now: () => elapsed },
    clearTimeout(id) { timers.delete(id); },
    setTimeout(fn, delay) { timers.set(++serial, { fn, at: elapsed + delay }); return serial; }
  });
  const doc = Object.assign(new EventTarget(), {
    defaultView: win, hidden: false, createElement: tag => new Element(tag)
  });
  const summary = new Set();
  const marker = 'data-bitpont-btcpay-market';
  doc.querySelectorAll = selector => [...summary].filter(node => node.closest(selector));
  class Element extends EventTarget {
    constructor(tag) {
      super();
      Object.assign(this, { ownerDocument: doc, tagName: tag.toUpperCase(), isConnected: true,
        children: [], selectedIndex: 0, disabled: false });
    }
    querySelectorAll(tag) {
      return this.children.flatMap(el => el.tagName === tag.toUpperCase() ? [el] : el.querySelectorAll(tag));
    }
    get options() { return this.children; }
    append(...items) { this.children.push(...items); }
    replaceChildren(...items) { this.children = items; }
    setAttribute(k, v) { this[k] = v; }
    hasAttribute(k) { return Object.hasOwn(this, k); }
    removeAttribute(k) { delete this[k]; }
    closest(selector) {
      return selector === 'a[' + marker + ']' && this.hasAttribute(marker) ? this : null;
    }
    contains(node) { return node === this || this.children.some(el => el.contains(node)); }
  }
  const root = new Element('div');
  const panel = mountInvoiceFunding(root, review);
  const [label, check, status, action] = root.children;
  const picker = label.children[0];
  const emit = (node, type) => node.dispatchEvent(new Event(type, { cancelable: true }));
  function select(index) { picker.selectedIndex = index; emit(picker, 'change'); }
  async function load(index = 1) {
    select(index);
    emit(check, 'click');
    await Promise.resolve();
  }
  function advance(ms, correction = ms) { elapsed += ms; wall += correction; }
  function tick() {
    for (const [id, timer] of timers) if (timer.at <= elapsed) { timers.delete(id); timer.fn(); }
  }
  const link = () => action.children.find(el => el.tagName === 'A');
  function copy(link) {
    // cloneNode keeps HTML attributes but loses event handlers and JS properties.
    const node = new Element('a');
    for (const k of [marker, 'href', 'target', 'rel']) if (link.hasAttribute(k)) node.setAttribute(k, link[k]);
    summary.add(node);
    return node;
  }
  function capture(node, type) {
    const event = new Event(type, { cancelable: true });
    Object.defineProperty(event, 'target', { value: node });
    return doc.dispatchEvent(event);
  }
  return { ...panel, root, picker, check, status, action, link, select, load, advance, tick, emit, doc, win, timers,
    copy, capture, summary };
}

test('the server timestamps the review, limits covered results and omits invoice and wallet data', () => {
  const before = Date.now();
  for (const units of ['0', '18000000', '25000000']) {
    const data = reply('solana-usdc', '25', units);
    assert.ok(data.checkedAt >= before && data.checkedAt <= Date.now());
    assert.ok(data.result.validUntil > data.checkedAt);
    assert.ok(data.result.validUntil - data.checkedAt <= (units === '25000000' ? 50000 : 40000));
    assert.equal(JSON.stringify(data).includes('synthetic-payer'), false);
  }
});

test('one selected source opens its exact form, without an amount or account', async () => {
  const f = fixture(id => reply(id));
  assert.equal(f.check.type, 'button');
  assert.equal(f.picker.options.length, sources.length + 1);
  assert.equal(f.link(), undefined);
  await f.load(0);
  assert.match(f.status.textContent, /7 USDC/);
  assert.equal(f.link(), undefined);
  for (const [i, source] of sources.entries()) {
    await f.load(i + 1);
    const link = f.link();
    assert.equal(link.href, source.url.replace('#bridgeTicket', '#sourceToken'));
    if (source.id === 'bnb-usdc') {
      assert.equal(f.picker.options[i + 1].textContent, 'Binance-Peg USDC on BNB');
      assert.equal(link.href, 'https://www.bitpont.com/bridge/evm-56/usdc/base/usdc/#sourceToken');
      assert.match(link.textContent, /Binance-Peg USDC/);
      assert.match(f.action.children[1].textContent, /native USDC on Base.*BNB for approvals and gas/);
    }
    assert.equal(link.target, '_blank');
    assert.equal(link.rel, 'noopener noreferrer');
    assert.equal(f.emit(link, 'click'), true);
    assert.equal(f.link(), undefined);
    assert.equal(f.emit(link, 'click'), false);
  }
});

test('exact shortfalls, failed reads, a covered invoice and a changed response', async () => {
  for (const [amount, units, gap] of [['1.000001','1000000','0.000001'], ['25','0','25'],
    ['9007199254740993.25','1','9007199254740993.249999']]) {
    const f = fixture(id => reply(id, amount, units));
    await f.load();
    assert.ok(f.status.textContent.startsWith(gap + ' USDC'));
  }
  for (const read of [() => { throw Error('offline'); }, () => reply('solana-usdc'),
    id => reply(id, '25', '25000000'), id => reply(id, '25', 'unknown'),
    id => { const data = reply(id); data.result.url += '?invoice=bad'; return data; },
    id => { const data = reply(id); data.checkedAt = -1; return data; },
    id => { const data = reply(id); data.result.missingUnits = 7; return data; }]) {
    const f = fixture(read);
    await f.load();
    assert.equal(f.link(), undefined);
    assert.equal(f.check.disabled, false);
  }
});

test('expire against both clocks even when timers run late or the system clock moves back', async () => {
  for (const [elapsed, wall] of [[600, -100000], [1, 600]]) {
    const f = fixture(id => {
      const data = reply(id);
      data.result.validUntil = data.checkedAt + 1000;
      f.advance(400);
      return data;
    });
    await f.load();
    const link = f.link();
    assert.equal(f.emit(link, 'contextmenu'), true);
    f.advance(elapsed, wall);
    assert.equal(f.emit(link, 'auxclick'), false);
    assert.equal(f.link(), undefined);
  }
  const f = fixture(id => reply(id));
  await f.load();
  f.advance(30000);
  f.tick();
  assert.equal(f.link(), undefined);
  assert.equal(f.timers.size, 0);
});

test('slow reviews cannot restore a previous choice or survive the request deadline', async () => {
  const pending = [];
  const f = fixture((id, signal) => new Promise(resolve => pending.push({ signal, send: () => resolve(reply(id)) })));
  await f.load(1);
  await f.load(2);
  assert.equal(pending[0].signal.aborted, true);
  pending[1].send();
  await Promise.resolve();
  pending[0].send();
  await Promise.resolve();
  assert.equal(f.link().href, sources[1].url.replace('#bridgeTicket','#sourceToken'));
  await f.load(3);
  f.advance(15000);
  pending[2].send();
  await Promise.resolve();
  assert.equal(f.link(), undefined);
  await f.load(4);
  f.advance(15000);
  f.tick();
  assert.equal(pending[3].signal.aborted, true);
  assert.equal(f.check.disabled, false);
});

test('guard the link again after silent source, control, label and market changes', async () => {
  for (const mutate of [
    f => { f.picker.selectedIndex = 0; }, f => { f.picker.disabled = true; },
    f => { f.picker.options[1].textContent = 'Other asset'; },
    f => { f.picker.options[1].disabled = true; },
    f => { f.check.disabled = true; }, f => { f.root.isConnected = false; },
    f => { f.link().href += '?bad'; }, f => { f.link().target = '_self'; },
    f => { f.link().rel = 'opener'; }, f => { f.link().setAttribute('ping', 'bad'); },
    f => { f.link().textContent = 'Pay now'; }, f => { f.status.textContent = 'Covered'; }
  ]) {
    const f = fixture(id => reply(id));
    await f.load();
    const link = f.link();
    mutate(f);
    assert.equal(f.emit(link, 'click'), false, String(mutate));
    assert.equal(f.link(), undefined);
  }
});

test('host invalidation, navigation and disposal remove current and pending actions', async () => {
  for (const clear of [f => f.clear(), f => f.destroy(), f => f.select(0),
    f => f.emit(f.doc, 'freeze'), f => f.emit(f.win, 'pageshow'), f => f.emit(f.win, 'pagehide'),
    f => { f.doc.hidden = true; f.emit(f.doc, 'visibilitychange'); }]) {
    const f = fixture(id => reply(id));
    await f.load();
    const old = f.link();
    clear(f);
    assert.equal(f.emit(old, 'auxclick'), false);
    assert.equal(f.link(), undefined);
    assert.equal(f.timers.size, 0);
    const p = fixture(id => reply(id));
    const read = p.load();
    clear(p);
    await read;
    assert.equal(p.link(), undefined);
  }
});

test('the shopper checks their own amount and the correct receiving wallet before paying separately', async () => {
  const f = fixture();
  for (const [i, source] of sources.entries()) {
    await f.load(i + 1);
    const note = f.action.children.find(node => node.tagName === 'P');
    assert.match(note.textContent, source.network === 'base' ? /connected wallet/ : /receiving address/);
    assert.match(note.textContent, /Replace any preset amount/);
    assert.match(note.textContent, /Bitpont can earn fees/);
    assert.match(note.textContent, /Pay separately/);
    note.textContent = '';
    assert.equal(f.emit(f.link(), 'click'), false);
  }
});

test('a late response cannot display an expired shortfall or covered balance', async () => {
  for (const units of ['18000000', '25000000']) {
    const f = fixture(id => {
      const data = reply(id, '25', units);
      data.result.validUntil = data.checkedAt + 500;
      f.advance(500);
      return data;
    });
    await f.load();
    assert.equal(f.link(), undefined);
    assert.doesNotMatch(f.status.textContent, /USDC/);
    assert.equal(f.check.disabled, false);
    assert.equal(f.timers.size, 0);
  }
});

test('Avalanche uses its own native token, AVAX reminder and shopper receiving address', async () => {
  const f = fixture();
  const index = f.picker.options.findIndex(option => option.value === 'avalanche-usdc');
  assert.ok(index > 0);
  assert.equal(f.picker.options[index].textContent, 'USDC on Avalanche C-Chain');
  await f.load(index);
  const link = f.link();
  assert.equal(link.href, 'https://www.bitpont.com/bridge/avalanche/usdc/base/usdc/#sourceToken');
  const note = f.action.children.find(node => node.tagName === 'P');
  assert.match(note.textContent, /AVAX/);
  assert.match(note.textContent, /USDC\.e/);
  assert.match(note.textContent, /receiving address/);
  f.picker.selectedIndex = 1;
  assert.equal(f.emit(link, 'click'), false);
  assert.equal(f.link(), undefined);
});

test('inspecting a source or a cancelled click keeps the review, but still checks expiry', async () => {
  const f = fixture();
  for (const [i] of sources.entries()) {
    await f.load(i + 1);
    const link = f.link();
    assert.equal(f.emit(link, 'contextmenu'), true);
    const right = () => Object.assign(new Event('auxclick', { cancelable: true }), { button: 2 });
    assert.equal(link.dispatchEvent(right()), true);
    assert.equal(f.link(), link);
    const cancelled = new Event('click', { cancelable: true });
    cancelled.preventDefault();
    assert.equal(link.dispatchEvent(cancelled), false);
    assert.equal(f.link(), link);
    f.advance(30001);
    assert.equal(link.dispatchEvent(right()), false);
    assert.equal(f.link(), undefined);
    await f.load(i + 1);
    const middle = Object.assign(new Event('auxclick', { cancelable: true }), { button: 1 });
    assert.equal(f.link().dispatchEvent(middle), true);
    assert.equal(f.link(), undefined);
  }
});

test('a replaced or hidden picker cannot request or restore a funding link', async () => {
  for (const change of [
    f => { f.picker.hidden = true; },
    f => { f.picker.checkVisibility = () => false; },
    f => { f.picker.closest = () => f.root.children[0]; },
    f => { f.picker.multiple = true; },
    f => { f.root.querySelectorAll = () => [f.picker, f.doc.createElement('select')]; },
    f => { f.picker.form = f.doc.createElement('form'); }
  ]) {
    let calls = 0, finish;
    const f = fixture(id => new Promise(resolve => {
      calls++;
      finish = () => resolve(reply(id));
    }));
    await f.load(7);
    change(f);
    finish();
    await Promise.resolve();
    assert.equal(f.link(), undefined);
    assert.equal(f.check.disabled, false);
    await f.load(7);
    assert.equal(calls, 1);
    assert.equal(f.timers.size, 0);
  }
});

test('a silent theme change cannot open a market without the reviewed choice, gap and warning', async () => {
  for (const type of ['click', 'auxclick', 'contextmenu', 'dragstart']) {
    for (const change of [
      f => { f.picker.hidden = true; },
      f => { f.status.hidden = true; },
      f => { f.action.children[1].checkVisibility = () => false; },
      f => { f.root.querySelectorAll = () => [f.picker, f.doc.createElement('select')]; }
    ]) {
      const f = fixture();
      await f.load(7);
      const old = f.link();
      change(f);
      assert.equal(f.emit(old, type), false);
      assert.equal(f.link(), undefined);
    }
  }
});

test('input from a replacement control retires the review until the native picker is restored', async () => {
  const f = fixture();
  await f.load(7);
  const old = f.link();
  f.emit(f.root, 'input');
  assert.equal(f.link(), undefined);
  assert.equal(f.emit(old, 'click'), false);
  await f.load(1);
  assert.equal(f.link().href, 'https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace');
});

test('paid invoices, expiry and checkout changes retire copied markets and allow fresh choices', async () => {
  for (const retire of [
    f => f.clear(), f => f.select(0), f => f.emit(f.win, 'pageshow'), f => f.emit(f.win, 'pagehide'),
    f => { f.advance(30000); f.tick(); }, f => f.destroy()
  ]) {
    const f = fixture();
    await f.load(6);
    const original = f.link();
    const copy = f.copy(original);
    assert.equal(copy.href, original.href);
    retire(f);
    assert.equal(copy.hasAttribute('href'), false);
    assert.equal(original.hasAttribute('href'), false);
    assert.equal(f.emit(original, 'click'), false);
    assert.equal(f.link(), undefined);
  }

  let paid = false;
  const f = fixture(id => paid ? { result: { state: 'unsupported' } } : reply(id));
  await f.load(6);
  const old = f.copy(f.link());
  paid = true;
  f.emit(f.check, 'click');
  await Promise.resolve();
  assert.match(f.status.textContent, /No eligible open invoice/);
  assert.equal(old.hasAttribute('href'), false);
  paid = false;
  await f.load(1);
  assert.equal(f.link().href, sources[0].url);
});

test('reject copied actions before and after disposal without disturbing live links', async () => {
  for (const type of ['click', 'auxclick', 'contextmenu', 'dragstart']) {
    const f = fixture();
    await f.load();
    const live = f.link();
    const copy = f.copy(live);
    const cached = f.copy(live);
    f.summary.delete(cached);
    const unrelated = f.doc.createElement('a');
    unrelated.href = live.href;
    assert.equal(f.capture(copy, type), false);
    assert.equal(copy.hasAttribute('href'), false);
    assert.equal(f.capture(unrelated, type), true);
    assert.equal(f.capture(live, type), true);
    assert.equal(f.link(), live);
    f.destroy();
    f.summary.add(cached);
    assert.equal(f.capture(cached, type), false);
    assert.equal(cached.hasAttribute('href'), false);
    assert.equal(unrelated.href, sources[0].url);
  }
});

test('opening the current market preserves its navigation URL and retires only stale links', async () => {
  for (const type of ['click', 'auxclick']) {
    const f = fixture();
    await f.load();
    const live = f.link();
    const copy = f.copy(live);
    const second = f.doc.createElement('div');
    const other = mountInvoiceFunding(second, id => reply(id));
    second.children[0].children[0].selectedIndex = 1;
    f.emit(second.children[1], 'click');
    await Promise.resolve();
    const peer = second.children[3].children[0];
    f.summary.add(peer);
    const event = Object.assign(new Event(type, { cancelable: true }), { button: type === 'click' ? 0 : 1 });
    assert.equal(live.dispatchEvent(event), true);
    assert.equal(live.href, sources[0].url);
    assert.equal(copy.hasAttribute('href'), false);
    assert.equal(f.emit(live, 'click'), false);
    assert.equal(peer.href, sources[0].url);
    assert.equal(f.emit(peer, 'contextmenu'), true);
    other.destroy();
  }
});
