import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewPayouts, readSafePayouts, mountSafePayoutReview } from '../examples/usdc-funding/safe-payouts.mjs';

const safeAddress = '0x' + '1'.repeat(40);
const usdc = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const word = n => BigInt(n).toString(16).padStart(64, '0');
const batch = () => ({
  version: '1.0', chainId: '8453', createdAt: 1798556400000, meta: { createdFromSafeAddress: safeAddress },
  transactions: [
    { to: usdc, value: '0', data: null, contractMethod: { name: 'transfer', payable: false,
      inputs: [{ type: 'address', name: 'to' }, { type: 'uint256', name: 'value' }] },
      contractInputsValues: { to: '0x' + '2'.repeat(40), value: '12000001' } },
    { to: usdc, value: '0', data: '0xa9059cbb' + '0'.repeat(24) + '3'.repeat(40) + word(12999999),
      contractMethod: null, contractInputsValues: null }
  ]
});
const opts = { safeAddress, balanceUnits: '18000000', reservedUnits: '2000000', source: 'ethereum-usdc' };

test('total the whole batch and return only the selected market, without financial data in the URL', () => {
  for (const [source, path] of [
    ['ethereum-usdc', 'bridge/ethereum/usdc/base/usdc/#bridgeTicket'],
    ['solana-usdc', 'bridge/solana/usdc/base/usdc/#bridgeTicket'],
    ['base-eth', 'swap/base/eth/usdc/#swap-workspace'],
    ['arbitrum-usdc', 'bridge/arbitrum/usdc/base/usdc/#bridgeTicket'],
    ['optimism-usdc', 'bridge/optimism/usdc/base/usdc/#bridgeTicket'],
    ['polygon-usdc', 'bridge/polygon/usdc/base/usdc/#bridgeTicket'],
    ['avalanche-usdc', 'bridge/avalanche/usdc/base/usdc/#bridgeTicket']
  ]) {
    const result = reviewPayouts(batch(), { ...opts, source });
    assert.equal(result.url, 'https://www.bitpont.com/' + path);
    assert.equal(result.count, 2);
    assert.equal(result.totalUnits, '25000000');
    assert.equal(result.missingUnits, '7000000');
    assert.equal(result.state, 'shortfall');
    assert.ok(!JSON.stringify(result).includes(safeAddress));
  }
  for (const source of [undefined, 'https://example.net', 'base-usdc', 'polygon-usdc.e', 'polygon-pol', 'polygon-usdc ', 'avalanche-avax', 'optimism-eth', 'Arbitrum-USDC']) {
    assert.equal(reviewPayouts(batch(), { ...opts, source }).url, undefined);
  }
});

test('Safe Custom data mode can retain matching decoded inputs without adding a second payout', () => {
  const b = batch();
  const tx = b.transactions[0];
  tx.data = '0xa9059cbb' + '0'.repeat(24) + '2'.repeat(40) + word(12000001);
  const review = reviewPayouts(b, opts);
  assert.deepEqual(review, reviewPayouts(batch(), opts));
  assert.equal(review.count, 2);
  assert.equal(review.missingUnits, '7000000');
});

test('reject incomplete or conflicting Custom data before querying the Safe', async () => {
  for (const change of [
    tx => tx.contractInputsValues.to = '0x' + '4'.repeat(40),
    tx => tx.contractInputsValues.value = '12000002',
    tx => delete tx.contractMethod, tx => delete tx.contractInputsValues,
    tx => tx.contractMethod.name = 'approve', tx => tx.data += '00'
  ]) {
    const b = batch();
    const tx = b.transactions[0];
    tx.data = '0xa9059cbb' + '0'.repeat(24) + '2'.repeat(40) + word(12000001);
    change(tx);
    const { sdk, calls } = mock();
    assert.deepEqual(await readSafePayouts(sdk, b, opts), { state: 'unsupported' });
    assert.deepEqual(calls, []);
  }
});

test('one atomic unit makes a difference, including above safe integer precision', () => {
  const b = batch();
  const amount = (1n << 128n) + 1n;
  b.transactions[0].contractInputsValues.value = String(amount - 12999999n);
  const review = n => reviewPayouts(b, { ...opts, balanceUnits: String(n) });
  assert.equal(review(amount - 1n).missingUnits, '1');
  for (const n of [amount, amount + 1n]) {
    assert.equal(review(n).state, 'covered');
    assert.equal(review(n).url, undefined);
  }
});

test('reject the entire batch on a bad row, wrong Safe, ambiguous payload or wrong units', () => {
  for (const mutate of [
    b => b.version = 1, b => b.chainId = '1', b => b.chainId = 8453,
    b => b.meta.createdFromSafeAddress = usdc, b => delete b.meta, b => b.transactions = [],
    b => b.transactions = Array(501).fill(b.transactions[0]), b => b.transactions.push(null),
    (b, a) => a.to = safeAddress, (b, a) => a.value = '1', (b, a) => a.operation = 1,
    (b, a) => a.contractMethod.name = 'approve', (b, a) => a.contractMethod.inputs[1].type = 'uint128',
    (b, a) => a.contractInputsValues.to = safeAddress, (b, a) => a.contractInputsValues.to = usdc,
    (b, a) => a.contractInputsValues.to = '0x' + '0'.repeat(40),
    (b, a) => a.contractInputsValues.value = '0', (b, a) => a.contractInputsValues.value = '0.5',
    (b, a) => a.contractInputsValues.value = 25, (b, a) => a.contractInputsValues.value = String((1n << 256n) - 1n),
    (b, a, r) => a.data = r.data, (b, a, r) => r.data += '00',
    (b, a, r) => r.data = r.data.replace('a9059cbb', '095ea7b3'),
    (b, a, r) => r.data = r.data.replace('bb00', 'bb01'),
    (b, a, r) => r.data = r.data.slice(0, 74) + word(0)
  ]) {
    const b = batch();
    mutate(b, ...b.transactions);
    assert.deepEqual(reviewPayouts(b, opts), { state: 'unsupported' }, String(mutate));
  }
  for (const balanceUnits of [null, 1, '1.5', '-1', '01', String(1n << 256n)]) {
    assert.deepEqual(reviewPayouts(batch(), { ...opts, balanceUnits }), { state: 'unsupported' });
  }
});

function mock() {
  const calls = [];
  const info = { safeAddress, chainId: 8453 };
  const chain = { chainId: '8453' };
  const head = { number: '0x123', timestamp: '0x' + Math.floor(Date.now() / 1000).toString(16) };
  const sdk = {
    safe: { async getInfo() { return info; }, async getChainInfo() { return chain; } },
    eth: {
      async getBlockByNumber(params) { calls.push(params); return head; },
      async call(params) { calls.push(params); return '0x' + word(20000000); }
    }
  };
  return { sdk, info, chain, calls, head };
}

test('Safe SDK reads USDC at one block and deducts reservations before comparison', async () => {
  const { sdk, calls } = mock();
  const result = await readSafePayouts(sdk, batch(), opts);
  assert.equal(result.missingUnits, '7000000');
  assert.equal(result.url, reviewPayouts(batch(), opts).url);
  assert.ok(result.validUntil > Date.now() && result.validUntil <= Date.now() + 15000);
  assert.deepEqual(calls, [['latest', false], [{ to: usdc.toLowerCase(), data: '0x70a08231' + word(safeAddress) }, '0x123']]);
});

test('unknown reserves or unsupported batches stop before balance reads', async () => {
  const { sdk, calls } = mock();
  assert.equal((await readSafePayouts(sdk, batch(), { ...opts, reservedUnits: undefined })).state, 'unsupported');
  assert.equal((await readSafePayouts(sdk, {}, opts)).state, 'unsupported');
  assert.deepEqual(calls, []);
});

test('stale or malformed data, RPC errors, overcommitment and context changes suppress all links', async () => {
  for (const change of [
    m => m.head.timestamp = '0x1', m => m.head.timestamp = '0xffeeeeeeee',
    m => m.head.number = 'latest', m => m.info.chainId = 1, m => m.chain.chainId = '1',
    m => m.sdk.eth.call = async () => '0x01',
    m => m.sdk.eth.call = async () => { throw Error('offline'); },
    m => m.sdk.eth.call = async () => '0x' + word(100),
    m => m.sdk.eth.call = async () => { m.info.safeAddress = usdc; return '0x' + word(20000000); },
    m => m.sdk.eth.call = async () => { m.chain.chainId = '1'; return '0x' + word(20000000); }
  ]) {
    const m = mock();
    change(m);
    assert.deepEqual(await readSafePayouts(m.sdk, batch(), opts), { state: 'unavailable' });
  }
});

test('cancellation releases a stalled read and never offers funding', async () => {
  const { sdk } = mock();
  sdk.safe.getInfo = () => new Promise(() => {});
  const controller = new AbortController();
  const pending = readSafePayouts(sdk, batch(), { ...opts, signal: controller.signal });
  controller.abort();
  assert.deepEqual(await pending, { state: 'unavailable' });
});

test('numeric SDK block fields use a canonical RPC block tag', async () => {
  const { sdk, head, calls } = mock();
  head.number = 291;
  head.timestamp = Math.floor(Date.now() / 1000);
  assert.equal((await readSafePayouts(sdk, batch(), opts)).state, 'shortfall');
  assert.equal(calls[1][1], '0x123');
});

test('removing a payout while the balance is pending requires a fresh review', async () => {
  const { sdk } = mock();
  const b = batch();
  const started = Promise.withResolvers();
  const balance = Promise.withResolvers();
  sdk.eth.call = () => { started.resolve(); return balance.promise; };
  const pending = readSafePayouts(sdk, b, opts);
  await started.promise;
  b.transactions.pop();
  balance.resolve('0x' + word(20000000));
  assert.deepEqual(await pending, { state: 'unavailable' });
  const fresh = await readSafePayouts(sdk, b, opts);
  assert.equal(fresh.state, 'covered');
  assert.equal(fresh.url, undefined);
});

test('reject edits at the final network check even if the payout total is unchanged', async () => {
  for (const edit of [
    b => b.transactions[0].contractInputsValues.to = '0x' + '4'.repeat(40),
    b => b.transactions[1].data = b.transactions[1].data.replace('3'.repeat(40), '4'.repeat(40)),
    b => {
      b.transactions[0].contractInputsValues.value = '12000000';
      b.transactions[1].data = b.transactions[1].data.slice(0, 74) + word(13000000);
    },
    b => b.transactions.reverse(),
    b => b.chainId = '1',
    b => b.meta.createdFromSafeAddress = usdc
  ]) {
    const { sdk, chain } = mock();
    const b = batch();
    let checks = 0;
    sdk.safe.getChainInfo = async () => {
      if (++checks === 2) edit(b);
      return chain;
    };
    assert.deepEqual(await readSafePayouts(sdk, b, opts), { state: 'unavailable' }, String(edit));
  }
});

test('discard stale coverage and funding choices when review inputs change', async () => {
  for (const edit of [
    o => o.reservedUnits = '7000000',
    o => o.safeAddress = '0x' + '4'.repeat(40),
    o => o.source = 'base-eth',
    o => delete o.source,
    o => o.signal = new AbortController().signal
  ]) {
    for (const balance of [20000000, 27000000]) {
      const { sdk } = mock();
      const options = { ...opts };
      sdk.eth.call = async () => { edit(options); return '0x' + word(balance); };
      assert.deepEqual(await readSafePayouts(sdk, batch(), options), { state: 'unavailable' }, String(edit));
    }
  }
});

test('moving the clock backwards cannot extend a pending review', async t => {
  const { sdk } = mock();
  const now = Date.now();
  const clock = t.mock.method(Date, 'now', () => now);
  sdk.eth.call = async () => {
    clock.mock.mockImplementation(() => now - 1000);
    return '0x' + word(20000000);
  };
  assert.deepEqual(await readSafePayouts(sdk, batch(), opts), { state: 'unavailable' });
});

test('new treasury funding choices require an independent fresh Base USDC shortfall', async () => {
  for (const [source, chain] of [
    ['arbitrum-usdc', 'Arbitrum'], ['optimism-usdc', 'Optimism'],
    ['polygon-usdc', 'Polygon'], ['avalanche-usdc', 'Avalanche']
  ]) {
    const options = { ...opts, source };
    const { sdk } = mock();
    const result = await readSafePayouts(sdk, batch(), options);
    assert.equal(result.state, 'shortfall');
    assert.equal(result.missingUnits, '7000000');
    assert.equal(result.label, 'Bridge USDC from ' + chain + ' to Base');
    assert.equal(result.url, 'https://www.bitpont.com/bridge/' + chain.toLowerCase() + '/usdc/base/usdc/#bridgeTicket');
    assert.ok(!JSON.stringify(result).includes(safeAddress));
    sdk.eth.call = async () => '0x' + word(27000000);
    const covered = await readSafePayouts(sdk, batch(), options);
    assert.equal(covered.state, 'covered');
    assert.equal(covered.url, undefined);
    sdk.eth.call = async () => { throw Error('offline'); };
    assert.deepEqual(await readSafePayouts(sdk, batch(), options), { state: 'unavailable' });
  }
});

test('Binance-Peg USDC is an explicit funding source only for a Base payout gap', () => {
  const options = { ...opts, source: 'bnb-usdc' };
  const draft = batch();
  const result = reviewPayouts(draft, options);
  assert.deepEqual(result, {
    state: 'shortfall', count: 2, totalUnits: '25000000', missingUnits: '7000000',
    label: 'Bridge Binance-Peg USDC from BNB Smart Chain to Base',
    url: 'https://www.bitpont.com/bridge/evm-56/usdc/base/usdc/#bridgeTicket'
  });
  for (const source of [undefined, 'bnb', 'bnb-bnb', 'bnb-usdc ', 'BNB-USDC', 'evm-56-usdc', result.url]) {
    assert.equal(reviewPayouts(draft, { ...options, source }).url, undefined);
  }
  assert.equal(reviewPayouts(draft, { ...options, balanceUnits: '25000000' }).url, undefined);
  assert.equal(reviewPayouts({ ...draft, chainId: '56' }, options).state, 'unsupported');
  draft.transactions[0].to = '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d';
  assert.equal(reviewPayouts(draft, options).state, 'unsupported');
});

test('the BNB choice still reads only Base USDC and deducts treasury reserves', async () => {
  const { sdk, calls, head } = mock();
  const options = { ...opts, source: 'bnb-usdc' };
  const result = await readSafePayouts(sdk, batch(), options);
  assert.equal(result.url, 'https://www.bitpont.com/bridge/evm-56/usdc/base/usdc/#bridgeTicket');
  assert.equal(result.missingUnits, '7000000');
  assert.ok(result.validUntil > Date.now());
  assert.deepEqual(calls, [['latest', false], [{ to: usdc.toLowerCase(), data: '0x70a08231' + word(safeAddress) }, '0x123']]);
  sdk.eth.call = async () => '0x' + word(27000000);
  const covered = await readSafePayouts(sdk, batch(), options);
  assert.equal(covered.state, 'covered');
  assert.equal(covered.url, undefined);
  sdk.eth.call = async () => '0x' + word(26999999);
  assert.equal((await readSafePayouts(sdk, batch(), options)).missingUnits, '1');
  head.timestamp = Math.floor(Date.now() / 1000) - 30;
  assert.deepEqual(await readSafePayouts(sdk, batch(), options), { state: 'unavailable' });
});

test('elapsed time limits both the SDK read and block freshness when a timer is delayed', async t => {
  const start = 1798624800000;
  let wall, elapsed;
  t.mock.method(Date, 'now', () => start + wall);
  t.mock.method(performance, 'now', () => elapsed);
  for (const [age, budget] of [[0, 15000], [29000, 1000]]) {
    for (const balance of [20000000, 27000000]) {
      wall = elapsed = 0;
      const { sdk, head } = mock();
      head.timestamp = (start - age) / 1000;
      sdk.eth.call = async () => {
        // The wall clock still advanced, but by less than the actual time spent waiting.
        wall = budget - 500;
        elapsed = budget;
        return '0x' + word(balance);
      };
      assert.deepEqual(await readSafePayouts(sdk, batch(), opts), { state: 'unavailable' });
    }
  }
});

test('a clock correction leaves only the remaining elapsed budget for a fresh result', async t => {
  const start = 1798624800000;
  let wall = 0, elapsed = 0;
  t.mock.method(Date, 'now', () => start + wall);
  t.mock.method(performance, 'now', () => elapsed);
  const { sdk, head } = mock();
  head.timestamp = start / 1000 - 29;
  sdk.eth.call = async () => {
    wall = 500;
    elapsed = 999;
    return '0x' + word(20000000);
  };
  const result = await readSafePayouts(sdk, batch(), opts);
  assert.equal(result.state, 'shortfall');
  assert.equal(result.validUntil, Date.now() + 1);
});

function payoutView(t, sdk) {
  const doc = Object.assign(new EventTarget(), {
    defaultView: new EventTarget(), hidden: false,
    createElement: tag => Object.assign(new EventTarget(), {
      tag, setAttribute(key, value) { this[key] = value; }
    })
  });
  const root = Object.assign(new EventTarget(), {
    ownerDocument: doc, children: [], isConnected: true,
    replaceChildren() { this.textContent = ''; this.children = []; },
    append(...children) { this.children.push(...children); },
  });
  Object.defineProperties(root, {
    childNodes: { get() { return [this.firstChild, ...this.children]; } },
    link: { get() { return this.children.find(node => node.tag === 'a'); } },
    textContent: { get() { return this.firstChild?.textContent ?? ''; },
      set(value) { this.firstChild = { textContent: value }; } }
  });
  const view = mountSafePayoutReview(root, sdk);
  t.after(view.destroy);
  return { view, doc, root };
}

function inspect(link, type = 'contextmenu', button = 2) {
  return link.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { button }));
}

test('show one optional market for the net gap and clear it before a new read', async t => {
  const { sdk, calls } = mock();
  const { view, root } = payoutView(t, sdk);
  assert.equal(calls.length, 0);
  await view.check(batch(), opts);
  assert.equal(root.textContent, '7 USDC needed on Base.');
  assert.match(root.children[0].textContent, /Bitpont may earn fees/);
  const old = root.link;
  assert.equal(old.href, 'https://www.bitpont.com/bridge/ethereum/usdc/base/usdc/#sourceToken');
  assert.equal(old.rel, 'noopener noreferrer');
  assert.equal(old.target, '_blank');
  assert.ok(inspect(old) && inspect(old, 'auxclick'));
  assert.equal(root.link, old);
  sdk.eth.call = async () => '0x' + word(26999999);
  const next = view.check(batch(), { ...opts, source: undefined });
  assert.equal(root.link, undefined);
  await next;
  assert.equal(root.textContent, '0.000001 USDC needed on Base.');
  assert.equal(root.link, undefined);
  assert.equal(inspect(old, 'click', 0), false);
  assert.match(root.textContent, /0.000001/);
});

test('hidden, frozen or departed pages discard pending and completed reviews', async t => {
  for (const type of ['pagehide', 'visibilitychange', 'freeze']) {
    const { sdk } = mock();
    const { view, doc, root } = payoutView(t, sdk);
    const hide = () => (type === 'pagehide' ? doc.defaultView : doc).dispatchEvent(new Event(type));
    await view.check(batch(), opts);
    hide();
    assert.equal(root.link, undefined);
    const started = Promise.withResolvers();
    const balance = Promise.withResolvers();
    sdk.eth.call = () => { started.resolve(); return balance.promise; };
    const pending = view.check(batch(), opts);
    await started.promise;
    hide();
    await pending;
    balance.resolve('0x' + word(20000000));
    sdk.eth.call = async () => '0x' + word(27000000);
    await view.check(batch(), opts);
    assert.match(root.textContent, /covers/);
    hide();
    assert.equal(root.textContent, '');
    doc.hidden = true;
    await view.check(batch(), opts);
    assert.equal(root.textContent, '');
  }
});

test('a late timer, clock correction or edited payout cannot expose a stale menu', async t => {
  const start = 1798624800000;
  let wall = 0, elapsed = 0;
  t.mock.method(Date, 'now', () => start + wall);
  t.mock.method(performance, 'now', () => elapsed);
  const { sdk } = mock();
  const { view, root } = payoutView(t, sdk);
  for (const change of [
    () => { wall = 14000; elapsed = 15000; },
    () => { wall = 15000; },
    () => { wall = -1; },
    b => b.transactions.reverse(),
    (_, o) => o.source = 'solana-usdc',
    (_, o) => o.reservedUnits = '0'
  ]) {
    wall = elapsed = 0;
    const b = batch(), o = { ...opts };
    await view.check(b, o);
    change(b, o);
    assert.equal(inspect(root.link), false);
    assert.equal(root.link, undefined);
  }
});

test('only the current request can invalidate a result and teardown stops new reads', async t => {
  const { sdk, calls } = mock();
  const { view, root } = payoutView(t, sdk);
  const old = new AbortController(), current = new AbortController();
  await view.check(batch(), { ...opts, signal: old.signal });
  await view.check(batch(), { ...opts, signal: current.signal });
  old.abort();
  assert.ok(root.link);
  current.abort();
  assert.equal(root.link, undefined);
  await view.check(batch(), opts);
  view.destroy();
  await view.check(batch(), opts);
  assert.equal(root.textContent, '');
  assert.equal(calls.length, 6);
});

test('the browser distinguishes a wallet swap from a bridge to the Safe and checks the link again', async t => {
  const { sdk } = mock();
  const { view, root } = payoutView(t, sdk);
  for (const chain of ['base', 'arbitrum', 'ethereum', 'optimism', 'polygon', 'avalanche', 'solana']) {
    const swap = chain === 'base';
    const source = swap ? 'base-eth' : chain + '-usdc';
    const route = swap ? 'swap/base/eth/usdc/#swap-workspace' : 'bridge/' + chain + '/usdc/base/usdc/#sourceToken';
    await view.check(batch(), { ...opts, source });
    assert.equal(root.link.href, 'https://www.bitpont.com/' + route);
    assert.match(root.children[0].textContent, swap ? /connected wallet/ : /receiving address on Base/);
    root.link.href += '?unexpected';
    assert.equal(inspect(root.link), false);
    assert.equal(root.link, undefined);
  }
  for (const [field, value] of [['target', '_self'], ['rel', '']]) {
    await view.check(batch(), opts);
    root.link[field] = value;
    assert.equal(inspect(root.link, 'click', 0), false);
    assert.equal(root.link, undefined);
  }
});

test('the BNB bridge requires the Safe contract warning and an unchanged source choice', async t => {
  const { root, view } = payoutView(t, mock().sdk);
  const options = { ...opts, source: 'bnb-usdc' };
  await view.check(batch(), options);
  assert.equal(root.textContent, '7 USDC needed on Base.');
  assert.equal(root.link?.href, 'https://www.bitpont.com/bridge/evm-56/usdc/base/usdc/#sourceToken');
  assert.equal(root.link.target, '_blank');
  assert.equal(root.link.rel, 'noopener noreferrer');
  const notice = root.children[0];
  for (const warning of ['receiving address on Base', 'Safe contract', 'Binance-Peg USDC', 'chain 56',
    '18 decimals', 'native Circle USDC', 'BNB for approvals and gas', 'fresh quote', 'minimum received', 'Base credit', 'separately']) {
    assert.ok(notice.textContent.includes(warning), warning);
  }
  assert.ok(inspect(root.link));
  notice.textContent = notice.textContent.replace('Safe contract', 'wallet');
  assert.equal(inspect(root.link, 'click', 0), false);
  assert.equal(root.link, undefined);
  await view.check(batch(), options);
  options.source = 'polygon-usdc';
  assert.equal(inspect(root.link, 'dragstart', 0), false);
  assert.equal(root.link, undefined);
  await view.check(batch(), options);
  assert.equal(root.link.href, 'https://www.bitpont.com/bridge/polygon/usdc/base/usdc/#sourceToken');
});

test('a Safe handoff requires the reviewed shortfall, market and visible recipient guidance', async t => {
  const { root, view } = payoutView(t, mock().sdk);
  for (const change of [
    () => root.children.shift(),
    () => root.children.push({ textContent: 'Unexpected shortfall' }),
    () => { root.children[0].hidden = true; },
    () => { root.children[0].textContent = 'Other recipient'; },
    () => { root.firstChild.textContent = '0 USDC needed on Base.'; },
    () => { root.link.textContent = 'Bridge from another chain'; },
    () => { root.link.checkVisibility = () => false; }
  ]) {
    await view.check(batch(), opts);
    const link = root.link;
    change();
    assert.equal(inspect(link, 'click', 0), false);
    assert.equal(root.link, undefined);
  }
});

test('dragging a stale Safe link cannot bypass review', async t => {
  const { root, view } = payoutView(t, mock().sdk);
  const options = { ...opts };
  await view.check(batch(), options);
  assert.ok(inspect(root.link, 'dragstart', 0));
  options.source = 'solana-usdc';
  assert.equal(inspect(root.link, 'dragstart', 0), false);
  assert.equal(root.link, undefined);
});

test('a cloned market link cannot reuse a Safe review', async t => {
  const { root, view } = payoutView(t, mock().sdk);
  for (const type of ['click', 'auxclick', 'contextmenu', 'dragstart']) {
    await view.check(batch(), opts);
    const clone = { href: root.link.href };
    root.closest = () => clone;
    assert.equal(inspect(root, type, 0), false);
    assert.equal(root.link, undefined);
  }
});

test('retiring a Safe review clears its responsive copies without changing other markets', async t => {
  const { root, view, doc } = payoutView(t, mock().sdk);
  const copies = [];
  doc.querySelectorAll = selector => copies.filter(copy => copy.selector === selector);
  function copy(link) {
    const id = link['data-bitpont-safe-review'];
    return { selector: 'a[data-bitpont-safe-review="' + id + '"]', href: link.href,
      removeAttribute(key) { delete this[key]; } };
  }
  for (const end of ['invalidate', 'recheck', 'destroy']) {
    await view.check(batch(), opts);
    const duplicate = copy(root.link);
    const other = { ...duplicate, selector: 'a[data-bitpont-safe-review="other"]' };
    copies.push(duplicate, other);
    const href = root.link.href;
    if (end === 'recheck') await view.check(batch(), { ...opts, source: 'base-eth' });
    else view[end]();
    assert.equal(duplicate.href, undefined);
    assert.equal(other.href, href);
    if (end === 'recheck') assert.match(root.link.href, /swap-workspace$/);
  }
});

test('a responsive copy outside the Safe root cannot act on the original review', async t => {
  const { root, view, doc } = payoutView(t, mock().sdk);
  await view.check(batch(), opts);
  const link = root.link;
  const selector = 'a[data-bitpont-safe-review="' + link['data-bitpont-safe-review'] + '"]';
  for (const type of ['click', 'auxclick', 'contextmenu', 'dragstart']) {
    const duplicate = { href: link.href, removeAttribute(key) { delete this[key]; } };
    const event = new Event(type, { cancelable: true });
    Object.defineProperty(event, 'target', { value: { closest: s => s === selector ? duplicate : null } });
    assert.equal(doc.dispatchEvent(event), false);
    assert.equal(duplicate.href, undefined);
    assert.equal(root.link, link);
    assert.equal(inspect(link), true);
  }
});
