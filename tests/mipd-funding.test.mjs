import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { setImmediate } from 'node:timers/promises';
import { mountMipdFunding } from '../examples/usdc-funding/mipd-funding.mjs';
import { coinbaseFundingOrder, mountCoinbaseWallet } from '../examples/usdc-funding/coinbase-checkout.mjs';

const payer = '0x' + 'ab'.repeat(20);
const base = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
const ethereum = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
const hex = n => '0x' + n.toString(16);
const word = n => '0x' + n.toString(16).padStart(64, '0');

class Element extends EventTarget {
  children = [];
  setAttribute() {}
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  contains(node) { return this.children.includes(node); }
}

function provider(chainId, balance, block) {
  return Object.assign(new EventEmitter(), {
    calls: [], chainId, balance, available: 120n, accounts: [payer],
    timestamp: Math.floor(Date.now() / 1000),
    async request({ method, params }) {
      this.calls.push([method, params]);
      switch (method) {
        case 'eth_chainId': return this.chainId;
        case 'eth_accounts': return this.accounts;
        case 'eth_getBlockByNumber': return { number: block, timestamp: hex(this.timestamp) };
        case 'eth_call': return this.balance;
        case 'eth_getBalance': return hex(this.available);
        default: throw new Error('Unapproved method');
      }
    }
  });
}

function setup(t, bridge = false) {
  const root = new Element();
  root.ownerDocument = Object.assign(new EventTarget(), {
    createElement: () => new Element(), defaultView: new EventTarget()
  });
  const baseRpc = provider('0x2105', word(18000000), '0x11');
  const wallet = bridge ? provider('0x1', word(8000000), '0x22') : baseRpc;
  const other = provider('0x1', word(0), '0x33');
  const selected = { provider: wallet };
  const entries = [{ provider: other }, selected];
  const listeners = new Set();
  const store = {
    getProviders: () => entries,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
  };
  const expiresAt = Date.now() + 60000;
  const options = {
    selected, store, payer, baseRpc,
    order: { amount: '25000000', asset: base, network: 'eip155:8453', accountId: 'private', expiresAt },
    source: { kind: bridge ? 'ethereum-usdc' : 'base-eth', reserveWei: '20',
      amount: bridge ? '8000000' : '100', expiresAt }
  };
  function mount() {
    const panel = mountMipdFunding(root, options);
    t.after(() => {
      panel?.destroy();
      assert.equal(listeners.size, 0);
      assert.deepEqual(wallet.eventNames(), []);
      assert.deepEqual(baseRpc.eventNames(), []);
      assert.deepEqual(other.calls, []);
    });
    return panel;
  }
  async function check() {
    root.children[1].dispatchEvent(new Event('click'));
    await setImmediate();
    return root.children[2]?.children[0];
  }
  return { root, wallet, options, baseRpc, mount, check, listeners };
}

test('only the selected extension is read on demand and a Base swap reserves gas at one block', async t => {
  const { root, wallet, mount, check } = setup(t);
  mount();
  assert.deepEqual(wallet.calls, []);
  const link = await check();
  assert.equal(link.href, 'https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace');
  assert.equal(link.rel, 'noopener noreferrer');
  assert.match(root.children[0].textContent, /7 USDC/);
  assert.deepEqual(wallet.calls, [
    ['eth_accounts', []], ['eth_chainId', []], ['eth_getBlockByNumber', ['latest', false]],
    ['eth_call', [{ to: base, data: '0x70a08231' + '0'.repeat(24) + payer.slice(2) }, '0x11']],
    ['eth_getBalance', [payer, '0x11']], ['eth_accounts', []], ['eth_chainId', []]
  ]);
  wallet.available--;
  assert.equal(await check(), undefined);
});

test('bridge checks Ethereum USDC and gas at one Ethereum block and destination USDC on Base', async t => {
  const { wallet, baseRpc, mount, check } = setup(t, true);
  mount();
  const link = await check();
  assert.equal(link.href, 'https://www.bitpont.com/bridge/ethereum/usdc/base/usdc/#sourceToken');
  assert.deepEqual(baseRpc.calls.map(([method]) => method),
    ['eth_chainId', 'eth_getBlockByNumber', 'eth_call', 'eth_chainId']);
  assert.equal(baseRpc.calls[2][1][0].to, base);
  assert.equal(baseRpc.calls[2][1][1], '0x11');
  assert.deepEqual(wallet.calls[3], ['eth_getBalance', [payer, '0x22']]);
  assert.equal(wallet.calls[4][1][0].to, ethereum);
  assert.equal(wallet.calls[4][1][1], '0x22');
  wallet.available = 19n;
  assert.equal(await check(), undefined);
  wallet.available = 20n;
  wallet.balance = word(7999999);
  assert.equal(await check(), undefined);
});

test('covered destination skips source balances and never offers funding', async t => {
  const { wallet, baseRpc, mount, check } = setup(t, true);
  baseRpc.balance = word(25000000);
  mount();
  assert.equal(await check(), undefined);
  assert.deepEqual(wallet.calls.map(([m]) => m), ['eth_accounts', 'eth_chainId', 'eth_accounts', 'eth_chainId']);
});

test('rejects invalid terms, stale provider entries and absent bridge RPC before any read', t => {
  for (const change of [
    o => { o.selected = { ...o.selected }; }, o => { o.payer = '0x' + '0'.repeat(40); },
    o => { o.order.asset = ethereum; }, o => { o.order.amount = '0'; },
    o => { o.source.kind = 'other'; }, o => { o.source.expiresAt = Date.now(); },
    o => { o.source.reserveWei = '0'; }, o => { o.source.amount = 2; },
    o => { o.baseRpc = undefined; }, o => { o.baseRpc = o.selected.provider; }
  ]) {
    const { mount, options, wallet, baseRpc } = setup(t, true);
    change(options);
    assert.equal(mount(), undefined);
    assert.deepEqual(wallet.calls, []);
    assert.deepEqual(baseRpc.calls, []);
  }
});

test('rejects missing accounts, wrong networks, stale blocks, malformed and changing reads', async t => {
  for (const change of [
    w => { w.accounts = []; }, w => { w.accounts = ['0x' + '1'.repeat(40), payer]; },
    w => { w.chainId = '0x2105'; }, (_, b) => { b.chainId = '0x1'; },
    w => { w.timestamp -= 45; }, (_, b) => { b.timestamp += 20; },
    w => { w.balance = '0x7fffff'; }, (_, b) => { b.balance = '0x'; },
    w => { w.available = 2n ** 256n; },
    w => { Object.defineProperty(w, 'balance', { get() { w.accounts = []; return word(8000000); } }); },
    (w, b) => { Object.defineProperty(w, 'balance', { get() { b.chainId = '0x5'; return word(8000000); } }); }
  ]) {
    const { mount, check, wallet, baseRpc, root } = setup(t, true);
    change(wallet, baseRpc);
    mount();
    assert.equal(await check(), undefined);
    assert.match(root.children[0].textContent, /Could not verify/);
  }
});

test('a provider reset, disconnect or wallet change removes an offer and disables the old link', async t => {
  for (const event of ['clear', 'accountsChanged', 'disconnect', 'chainChanged']) {
    const { root, wallet, listeners, mount, check } = setup(t);
    mount();
    const link = await check();
    if (event === 'clear') listeners.forEach(fn => fn([]));
    else wallet.emit(event);
    assert.equal(root.children.length, 0);
    assert.equal(link.dispatchEvent(new Event('click', { cancelable: true })), false);
  }
});

test('switching wallet during a pending read prevents any further RPC or stale offer', async t => {
  const { wallet, mount, check, root } = setup(t);
  const pending = Promise.withResolvers();
  wallet.balance = pending.promise;
  mount();
  await check();
  assert.equal(wallet.calls.at(-1)[0], 'eth_call');
  wallet.emit('accountsChanged', []);
  pending.resolve(word(18000000));
  await setImmediate();
  assert.equal(wallet.calls.at(-1)[0], 'eth_call');
  assert.equal(root.children.length, 0);
});

test('a provider that cannot subscribe to network changes leaves no usable panel', t => {
  const { root, wallet, mount } = setup(t);
  wallet.on = function (event, fn) {
    if (event === 'chainChanged') throw new Error('Unsupported event');
    return this.addListener(event, fn);
  };
  assert.equal(mount(), undefined);
  assert.equal(root.children.length, 0);
  assert.deepEqual(wallet.calls, []);
});

test('a picker reset during subscribe releases the returned listener before mounting either provider', t => {
  const { root, wallet, baseRpc, options, listeners, mount } = setup(t, true);
  const subscribe = options.store.subscribe;
  options.store.subscribe = fn => {
    const stop = subscribe(fn);
    fn([]);
    return stop;
  };
  assert.equal(mount(), undefined);
  assert.equal(root.children.length, 0);
  assert.equal(listeners.size, 0);
  assert.deepEqual(wallet.eventNames(), []);
  assert.deepEqual(baseRpc.eventNames(), []);
});

test('a wallet change during provider registration leaves no dead panel or listeners', t => {
  for (const timing of ['before', 'after']) {
    const { root, wallet, baseRpc, mount, listeners } = setup(t, true);
    // Simulate an account update before or after a Base listener is installed.
    baseRpc.on = function (event, fn) {
      if (timing === 'before') wallet.emit('accountsChanged', []);
      this.addListener(event, fn);
      if (timing === 'after') wallet.emit('accountsChanged', []);
      return this;
    };
    assert.equal(mount(), undefined);
    assert.equal(root.children.length, 0);
    assert.equal(listeners.size, 0);
    assert.deepEqual(wallet.eventNames(), []);
    assert.deepEqual(baseRpc.eventNames(), []);
    assert.deepEqual(wallet.calls, []);
    assert.deepEqual(baseRpc.calls, []);
  }
});

test('a failed picker unsubscribe does not prevent wallet and Base cleanup', t => {
  const { wallet, baseRpc, mount, options } = setup(t, true);
  options.store.subscribe = () => () => { throw new Error('Already removed'); };
  const panel = mount();
  assert.ok(panel);
  panel.destroy();
  assert.deepEqual(wallet.eventNames(), []);
  assert.deepEqual(baseRpc.eventNames(), []);
});

test('a picker without a cleanup handle cannot guard an offer', t => {
  const { root, options, mount } = setup(t, true);
  options.store.subscribe = () => undefined;
  assert.equal(mount(), undefined);
  assert.equal(root.children.length, 0);
});

test('a Base RPC network change or disconnect immediately withdraws the bridge link', async t => {
  for (const event of ['chainChanged', 'disconnect']) {
    const { root, baseRpc, mount, check } = setup(t, true);
    mount();
    const link = await check();
    assert.ok(link);
    baseRpc.emit(event);
    assert.equal(root.children.length, 0);
    assert.equal(link.dispatchEvent(new Event('click', { cancelable: true })), false);
  }
});

test('a Base RPC change during the read stops the source balance check', async t => {
  const { root, wallet, baseRpc, mount, check } = setup(t, true);
  const pending = Promise.withResolvers();
  baseRpc.balance = pending.promise;
  mount();
  await check();
  assert.equal(baseRpc.calls.at(-1)[0], 'eth_call');
  baseRpc.emit('chainChanged', '0x1');
  pending.resolve(word(18000000));
  await setImmediate();
  assert.equal(root.children.length, 0);
  assert.deepEqual(wallet.calls.map(([method]) => method), ['eth_accounts', 'eth_chainId']);
});

test('a fixed request-only Base reader still supports bridge checks', async t => {
  const { options, baseRpc, mount, check } = setup(t, true);
  options.baseRpc = { request: baseRpc.request.bind(baseRpc) };
  mount();
  assert.equal((await check()).href, 'https://www.bitpont.com/bridge/ethereum/usdc/base/usdc/#sourceToken');
});

function merchant(t, bridge, source, fields) {
  const { root, wallet, options, check, listeners, baseRpc } = setup(t, bridge);
  if (source) {
    options.source.kind = source.slug + '-usdc';
    wallet.chainId = source.chain;
  }
  if (fields) Object.assign(options.source, fields);
  const invoice = { ...options.order, status: 'open', reviewId: 'version-1',
    checkoutId: 'a'.repeat(24), recipient: '0x' + '1'.repeat(40) };
  const checkout = { id: invoice.checkoutId, status: 'ACTIVE', address: invoice.recipient,
    network: 'base', tokenAddress: base, currency: 'USDC', amount: '25.00',
    expiresAt: new Date(invoice.expiresAt).toISOString() };
  options.accountId = 'private';
  const session = { accountId: invoice.accountId, reviewId: invoice.reviewId,
    environment: 'production', paymentMethod: 'base-usdc' };
  const read = () => coinbaseFundingOrder(checkout, invoice, { ...session, requestedAt: Date.now() });
  const initial = read();
  // A stale local target must not replace the independently verified amount.
  options.order.amount = '1';
  const panel = mountCoinbaseWallet(root, initial, read, options);
  t.after(() => {
    panel?.destroy();
    assert.equal(listeners.size, 0);
    assert.deepEqual(wallet.eventNames(), []);
    assert.deepEqual(baseRpc.eventNames(), []);
  });
  return { root, wallet, check, checkout, listeners, panel };
}

test('Coinbase Business uses the selected provider for either funding source and cleans up on disconnect', async t => {
  for (const bridge of [false, true]) {
    const { root, wallet, check, listeners } = merchant(t, bridge);
    assert.deepEqual(wallet.calls, []);
    const link = await check();
    assert.match(root.children[0].textContent, /7 USDC/);
    assert.equal(link.href, bridge ? 'https://www.bitpont.com/bridge/ethereum/usdc/base/usdc/#sourceToken'
      : 'https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace');
    wallet.emit('disconnect');
    assert.equal(listeners.size, 0);
    assert.equal(link.dispatchEvent(new Event('click', { cancelable: true })), false);
  }
});

test('Coinbase Business suppresses wallet reads after settlement and links if payment starts during a read', async t => {
  const paid = merchant(t, false);
  paid.checkout.status = 'COMPLETED';
  assert.equal(await paid.check(), undefined);
  assert.deepEqual(paid.wallet.calls, []);
  const current = merchant(t, true);
  const pending = Promise.withResolvers();
  current.wallet.balance = pending.promise;
  assert.equal(await current.check(), undefined);
  assert.equal(current.wallet.calls.at(-1)[0], 'eth_call');
  current.checkout.status = 'PROCESSING';
  pending.resolve(word(8000000));
  await setImmediate();
  assert.equal(current.root.children[2].children.length, 0);
  assert.match(current.root.children[0].textContent, /Could not verify/);
});

test('missing review or mismatched connected account leaves no wallet listeners or funding button', t => {
  const { root, options, wallet, listeners } = setup(t);
  for (const [reviewId, accountId] of [[undefined, 'private'], ['a', 'other'], ['a', undefined]]) {
    const initial = { ...options.order, reviewId };
    assert.equal(mountCoinbaseWallet(root, initial, () => initial, { ...options, accountId }), undefined);
    assert.equal(root.children.length, 0);
    assert.equal(listeners.size, 0);
    assert.deepEqual(wallet.eventNames(), []);
    assert.deepEqual(wallet.calls, []);
  }
});

test('a new checkout on the same wallet rejects estimates from a previous payer or review', async t => {
  const identity = { accountId: 'private', reviewId: 'version-1', payer: '0x' + 'AB'.repeat(20) };
  for (const bridge of [false, true]) {
    for (const fields of [
      { accountId: 'previous' }, { accountId: null }, { reviewId: 'version-0' },
      { payer: '0x' + '1'.repeat(40) }, { payer: null }
    ]) {
      const current = setup(t, bridge);
      current.options.order.reviewId = identity.reviewId;
      Object.assign(current.options.source, identity, fields);
      assert.equal(current.mount(), undefined);
      assert.equal(current.root.children.length, 0);
      assert.equal(current.listeners.size, 0);
      assert.deepEqual(current.wallet.calls, []);
      assert.deepEqual(current.baseRpc.calls, []);

      const checkout = merchant(t, bridge, undefined, { ...identity, ...fields });
      assert.equal(checkout.panel, undefined);
      assert.equal(checkout.root.children.length, 0);
      assert.equal(checkout.listeners.size, 0);
      assert.deepEqual(checkout.wallet.calls, []);
    }

    const current = setup(t, bridge);
    current.options.order.reviewId = identity.reviewId;
    Object.assign(current.options.source, identity);
    assert.ok(current.mount());
    const checkout = merchant(t, bridge, undefined, identity);
    const expected = bridge ? 'https://www.bitpont.com/bridge/ethereum/usdc/base/usdc/#sourceToken'
      : 'https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace';
    assert.equal((await current.check()).href, expected);
    assert.equal((await checkout.check()).href, expected);
  }
});

test('direct wallet review checks the connected session and cannot assume a missing review ID', t => {
  const { options, mount, listeners, wallet } = setup(t);
  options.accountId = 'previous';
  assert.equal(mount(), undefined);
  options.accountId = options.order.accountId;
  options.source.reviewId = 'previous';
  assert.equal(mount(), undefined);
  assert.equal(listeners.size, 0);
  assert.deepEqual(wallet.calls, []);
});

for (const source of [
  { slug: 'arbitrum', chain: '0xa4b1', network: 'eip155:42161', asset: '0xaf88d065e77c8cc2239327c5edb3a432268e5831' },
  { slug: 'optimism', chain: '0xa', network: 'eip155:10', asset: '0x0b2c639c533813f4aa9d7837caf62653d097ff85' },
  { slug: 'avalanche', chain: '0xa86a', network: 'eip155:43114', symbol: 'AVAX',
    asset: '0xb97ef9ef8734c71904d8002f8b6bc66dd9c48a6e', bridged: '0xa7d7079b0fead91f3e65f86e8915cb59c1a4c664' },
  { slug: 'polygon', chain: '0x89', network: 'eip155:137', symbol: 'POL',
    asset: '0x3c499c542cef5e3811e1192ce70d8cc03d5c3359', bridged: '0x2791bca1f2de4661ed88a30c99a7a9449aa84174' }
]) {
  const kind = source.slug + '-usdc';
  const url = 'https://www.bitpont.com/bridge/' + source.slug + '/usdc/base/usdc/#sourceToken';

  function estimate() {
    const { network, asset, symbol } = source;
    const token = { kind, network, asset, decimals: 6 };
    if (!symbol) return token;
    const gas = { network, symbol, payer, units: '20', expiresAt: Date.now() + 10000 };
    return { ...token, reserveWei: undefined, gas };
  }

  test(kind + ' reads native USDC and gas for the selected payer only after a Base shortfall', async t => {
    const { wallet, baseRpc, options, mount, check } = setup(t, true);
    Object.assign(options.source, estimate());
    wallet.chainId = source.chain;
    wallet.available = 20n;
    assert.ok(mount());
    assert.deepEqual(wallet.calls, []);
    assert.deepEqual(baseRpc.calls, []);
    baseRpc.balance = word(25000000);
    assert.equal(await check(), undefined);
    assert.deepEqual(wallet.calls.map(([method]) => method),
      ['eth_accounts', 'eth_chainId', 'eth_accounts', 'eth_chainId']);

    baseRpc.balance = word(18000000);
    const link = await check();
    assert.equal(link.href, url);
    const data = '0x70a08231' + '0'.repeat(24) + payer.slice(2);
    assert.deepEqual(baseRpc.calls.at(-2), ['eth_call', [{ to: base, data }, '0x11']]);
    assert.deepEqual(wallet.calls.slice(-4), [
      ['eth_getBalance', [payer, '0x22']], ['eth_call', [{ to: source.asset, data }, '0x22']],
      ['eth_accounts', []], ['eth_chainId', []]
    ]);
    wallet.available--;
    assert.equal(await check(), undefined);
    wallet.available++;
    wallet.balance = word(7999999);
    assert.equal(await check(), undefined);
    assert.equal(link.dispatchEvent(new Event('click', { cancelable: true })), false);
  });

  test(kind + ' refuses conflicting terms and a wrong or changing chain', async t => {
    for (const fields of [{ network: 'eip155:1' }, { asset: ethereum }, { decimals: 18 }]) {
      const { options, mount, wallet } = setup(t, true);
      Object.assign(options.source, estimate(), fields);
      assert.equal(mount(), undefined);
      assert.deepEqual(wallet.calls, []);
    }
    const { wallet, baseRpc, options, mount, check } = setup(t, true);
    Object.assign(options.source, estimate());
    assert.ok(mount());
    assert.equal(await check(), undefined);
    assert.deepEqual(baseRpc.calls, []);
    wallet.chainId = source.chain;
    Object.defineProperty(wallet, 'balance', { get() { wallet.chainId = '0x1'; return word(8000000); } });
    assert.equal(await check(), undefined);
  });

  test(kind + ' clears the Coinbase bridge on disconnect and withholds it during payment', async t => {
    const current = merchant(t, true, source, estimate());
    assert.ok(current.panel);
    const link = await current.check();
    assert.equal(link.href, url);
    current.wallet.emit('disconnect');
    assert.equal(current.root.children.length, 0);
    assert.equal(link.dispatchEvent(new Event('auxclick', { cancelable: true })), false);

    const other = merchant(t, true, source, estimate());
    const pending = Promise.withResolvers();
    other.wallet.balance = pending.promise;
    await other.check();
    assert.equal(other.wallet.calls.at(-1)[0], 'eth_call');
    other.checkout.status = 'PROCESSING';
    pending.resolve(word(8000000));
    await setImmediate();
    assert.equal(other.root.children[2].children.length, 0);
  });

  if (!source.symbol) continue;

  test(kind + ' requires native USDC and a separate, matching gas estimate before either provider is read', t => {
    const { gas } = estimate();
    const wrongGas = [
      { symbol: 'ETH' }, { symbol: 'W' + source.symbol }, { network: 'eip155:1' },
      { accountId: 'previous' }, { reviewId: 'version-0' },
      { payer: '0x' + '1'.repeat(40) }, { payer: undefined }, { units: '0' }, { units: 20 },
      { units: String(2n ** 256n) }, { expiresAt: Date.now() }, { expiresAt: undefined }
    ];
    for (const change of [
      { network: undefined }, { asset: undefined }, { asset: source.bridged }, { decimals: undefined },
      { gas: undefined }, { reserveWei: '20' }, { gas: undefined, reserveWei: '20' },
      ...wrongGas.map(fields => ({ gas: { ...gas, ...fields } }))
    ]) {
      const fields = { ...estimate(), ...change };
      const { options, mount, wallet, baseRpc } = setup(t, true);
      Object.assign(options.source, fields);
      assert.equal(mount(), undefined);
      assert.deepEqual(wallet.calls, []);
      assert.deepEqual(baseRpc.calls, []);
      const checkout = merchant(t, true, source, fields);
      assert.equal(checkout.panel, undefined);
      assert.deepEqual(checkout.wallet.calls, []);
    }
  });

  test(kind + ' drops an offer at gas expiry even when the order and input are still valid', async t => {
    let now = Date.now();
    t.mock.method(Date, 'now', () => now);
    const fields = estimate();
    const { check, wallet } = merchant(t, true, source, fields);
    const link = await check();
    assert.equal(link.href, url);
    now = fields.gas.expiresAt;
    assert.equal(link.dispatchEvent(new Event('click', { cancelable: true })), false);
    const count = wallet.calls.length;
    assert.equal(await check(), undefined);
    assert.equal(wallet.calls.length, count);
  });

  test(kind + ' stops a pending source read at the gas deadline', async t => {
    let now = Date.now();
    t.mock.method(Date, 'now', () => now);
    const { options, mount, wallet, root, check } = setup(t, true);
    const fields = estimate();
    Object.assign(options.source, fields);
    wallet.chainId = source.chain;
    const pending = Promise.withResolvers();
    wallet.balance = pending.promise;
    assert.ok(mount());
    await check();
    assert.equal(wallet.calls.at(-1)[0], 'eth_call');
    now = fields.gas.expiresAt;
    pending.resolve(word(8000000));
    await setImmediate();
    assert.equal(root.children[2].children.length, 0);
    assert.equal(wallet.calls.at(-1)[0], 'eth_call');
  });
}

for (const checkout of [false, true]) {
  const name = checkout ? 'Coinbase Business' : 'Wallet';
  function baseSwap(t, fields) {
    if (checkout) return merchant(t, false, undefined, fields);
    const state = setup(t);
    Object.assign(state.options.source, fields);
    return { ...state, panel: state.mount() };
  }

  test(name + ' rejects stale source metadata before mounting a Base ETH swap', t => {
    const arbitrum = '0xaf88d065e77c8cc2239327c5edb3a432268e5831';
    for (const fields of [
      { amount: '8000000', network: 'eip155:42161', asset: arbitrum, decimals: 6 },
      { network: 'eip155:1' }, { asset: base }, { asset: null },
      { gas: { network: 'eip155:137', symbol: 'POL', payer, units: '20', expiresAt: Date.now() + 10000 } },
      { decimals: 6 }, { decimals: '18' }
    ]) {
      const { panel, root, wallet, listeners } = baseSwap(t, fields);
      assert.equal(panel, undefined);
      assert.equal(root.children.length, 0);
      assert.equal(listeners.size, 0);
      assert.deepEqual(wallet.calls, []);
    }
  });

  test(name + ' accepts matching native ETH metadata on Base', async t => {
    const { wallet, check } = baseSwap(t, {
      network: 'eip155:8453', asset: '0x' + '0'.repeat(40), decimals: 18
    });
    assert.deepEqual(wallet.calls, []);
    assert.equal((await check()).href, 'https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace');
  });
}

test('changing checkout identity during a pending balance check stops further requests', async t => {
  for (const replace of [
    o => { o.accountId = 'another'; },
    o => { o.source.accountId = 'another'; },
    o => { o.order.accountId = 'another'; },
    o => { o.order = { ...o.order, accountId: 'another' }; },
    o => { o.selected = { ...o.selected }; },
    o => { o.store = { ...o.store }; },
    o => { o.baseRpc = provider('0x2105', word(25000000), '0x33'); }
  ]) {
    const { options, wallet, mount, check } = setup(t, true);
    options.accountId = options.source.accountId = options.order.accountId;
    const request = wallet.request.bind(wallet);
    wallet.request = args => {
      const result = request(args);
      replace(options);
      return result;
    };
    mount();
    assert.equal(await check(), undefined);
    assert.equal(wallet.calls.length, 1);
  }
});

test('both merchant refreshes must still belong to the selected wallet session', async t => {
  for (const stage of [1, 2]) {
    const { root, options, check, wallet } = setup(t);
    const initial = { ...options.order, reviewId: 'original' };
    options.accountId = initial.accountId;
    options.source.reviewId = initial.reviewId;
    let reads = 0;
    const panel = mountCoinbaseWallet(root, initial, async () => {
      if (++reads === stage) options.source.reviewId = 'replacement';
      return initial;
    }, options);
    t.after(() => panel.destroy());
    assert.equal(await check(), undefined);
    assert.equal(reads, stage);
    if (stage === 1) assert.deepEqual(wallet.calls, []);
  }
});

test('a same-payer invoice or estimate change stops before reading any source balance', async t => {
  for (const bridge of [false, true]) {
    for (const change of [
      o => { o.order.amount = '18000000'; },
      o => { o.order.status = 'approved'; },
      o => { o.order.expiresAt = Date.now(); },
      o => { o.order.recipient = '0x' + '1'.repeat(40); },
      o => { o.source.amount = '1'; },
      o => { o.source.reserveWei = '500'; },
      o => { o.source.kind = 'polygon-usdc'; }
    ]) {
      const { options, baseRpc, wallet, mount, check } = setup(t, bridge);
      const request = baseRpc.request.bind(baseRpc);
      baseRpc.request = args => {
        const result = request(args);
        if (args.method === 'eth_call') change(options);
        return result;
      };
      assert.ok(mount());
      assert.equal(await check(), undefined);
      assert.equal(baseRpc.calls.at(-1)[0], 'eth_call');
      assert.ok(!wallet.calls.some(([method]) => method === 'eth_getBalance'));
    }
  }
});

test('a Coinbase refresh cannot restore a changed local checkout with the same account', async t => {
  for (const stage of [1, 2]) {
    const { root, options, check, wallet } = setup(t, true);
    const initial = { ...options.order, reviewId: 'original' };
    const previous = { ...initial };
    options.accountId = initial.accountId;
    let reads = 0;
    const panel = mountCoinbaseWallet(root, initial, async () => {
      if (++reads === stage) initial.amount = '18000000';
      return previous;
    }, options);
    t.after(() => panel.destroy());
    assert.equal(await check(), undefined);
    assert.equal(reads, stage);
    if (stage === 1) assert.deepEqual(wallet.calls, []);
  }
});

test('a changed checkout blocks the market before click, middle-click or context menu', async t => {
  for (const type of ['click', 'auxclick', 'contextmenu']) {
    const { options, root, mount, check, listeners } = setup(t);
    mount();
    const link = await check();
    assert.ok(link);
    options.order.amount = '18000000';
    // Model a click on the link reaching the host's capture listener first.
    root.closest = selector => selector === 'a' ? link : null;
    assert.equal(root.dispatchEvent(new Event(type, { cancelable: true })), false);
    assert.equal(root.children.length, 0);
    assert.equal(listeners.size, 0);
  }
});

test('a replaced host selection blocks a copied Coinbase review even for the same payer', async t => {
  for (const change of ['invoice', 'source', 'throw', 'async']) {
    const { options, root, check, wallet } = setup(t, true);
    const invoice = { ...options.order, reviewId: 'original' };
    const source = options.source;
    const host = { invoice, source };
    const initial = { ...invoice };
    options.accountId = invoice.accountId;
    options.isCurrent = () => {
      if (host.failed) throw Error('Checkout unavailable');
      if (host.pending) return Promise.resolve(true);
      return host.invoice === invoice && host.source === source;
    };
    const panel = mountCoinbaseWallet(root, initial, async () => {
      if (change === 'throw') host.failed = true;
      else if (change === 'async') host.pending = true;
      else host[change] = { ...host[change] };
      return initial;
    }, options);
    t.after(() => panel.destroy());
    assert.equal(await check(), undefined);
    assert.deepEqual(wallet.calls, []);
  }
});

const peg = '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d';
const bnbUrl = 'https://www.bitpont.com/bridge/evm-56/usdc/base/usdc/#sourceToken';
const input = 8000000000000000001n;
function bnb() {
  const network = 'eip155:56';
  return { kind: 'bnb-usdc', network, asset: peg, decimals: 18, amount: String(input),
    reserveWei: undefined, expiresAt: Date.now() + 30000,
    gas: { network, symbol: 'BNB', payer, units: '20', expiresAt: Date.now() + 15000 } };
}

function bnbWallet(wallet) {
  const request = wallet.request;
  Object.assign(wallet, { chainId: '0x38', balance: word(input), precision: word(18), available: 20n });
  wallet.request = async function (args) {
    if (args.method === 'eth_call' && args.params[0].data === '0x313ce567') {
      this.calls.push([args.method, args.params]);
      return this.precision;
    }
    return request.call(this, args);
  };
}

test('BNB pins gas, Binance-Peg decimals and full-precision input to one block after a Base gap', async t => {
  const { wallet, baseRpc, options, mount, check } = setup(t, true);
  options.source = bnb();
  bnbWallet(wallet);
  assert.ok(mount());
  assert.deepEqual(wallet.calls, []);
  baseRpc.balance = word(25000000);
  assert.equal(await check(), undefined);
  assert.ok(wallet.calls.every(([method]) => ['eth_accounts', 'eth_chainId'].includes(method)));
  baseRpc.balance = word(24999999);
  const link = await check();
  assert.equal(link.href, bnbUrl);
  assert.deepEqual(wallet.calls.slice(-5, -2), [
    ['eth_getBalance', [payer, '0x22']],
    ['eth_call', [{ to: peg, data: '0x313ce567' }, '0x22']],
    ['eth_call', [{ to: peg, data: '0x70a08231' + payer.slice(2).padStart(64, '0') }, '0x22']]
  ]);
  wallet.balance = word(input - 1n);
  assert.equal(await check(), undefined);
  wallet.balance = word(input);
  wallet.available--;
  assert.equal(await check(), undefined);
  wallet.available++;
  for (const precision of [word(6), '0x12', null, word(18) + '00']) {
    wallet.precision = precision;
    assert.equal(await check(), undefined);
    assert.equal(wallet.calls.at(-1)[1][0].data, '0x313ce567');
  }
  wallet.precision = word(18);
  assert.equal((await check()).href, bnbUrl);
});

test('BNB requires explicit source metadata and independently priced native gas', t => {
  for (const fields of [{ network: undefined }, { network: 'eip155:1' }, { asset: base },
    { asset: undefined }, { decimals: undefined }, { decimals: 6 }, { reserveWei: '1' },
    ...[{ decimals: 6 }, { asset: peg }, { symbol: 'WBNB' }, { payer: base },
      { expiresAt: Date.now() }, { network: 'eip155:8453' }].map(bad => ({ gas: { ...bnb().gas, ...bad } }))]) {
    const { wallet, baseRpc, options, mount } = setup(t, true);
    options.source = { ...bnb(), ...fields };
    assert.equal(mount(), undefined);
    assert.deepEqual([wallet.calls, baseRpc.calls], [[], []]);
  }
  const { options, mount } = setup(t, true);
  options.source = bnb();
  options.order.decimals = 18;
  assert.equal(mount(), undefined);
});

test('Coinbase rechecks the active invoice after reading Binance-Peg USDC', async t => {
  const { panel, wallet, checkout, check, root } = merchant(t, true, undefined, bnb());
  assert.ok(panel);
  bnbWallet(wallet);
  assert.equal((await check()).href, bnbUrl);
  assert.match(root.children[0].textContent, /7 USDC/);
  const pending = Promise.withResolvers();
  wallet.precision = pending.promise;
  assert.equal(await check(), undefined);
  checkout.status = 'PROCESSING';
  pending.resolve(word(18));
  await setImmediate();
  assert.equal(root.children[2].children.length, 0);
});

test('a replaced BNB estimate or Base precision stops pending balance reads', async t => {
  for (const change of [o => { o.source.gas.decimals = 6; }, o => { o.order.decimals = 18; },
    o => { o.source = bnb(); }]) {
    const { options, wallet, mount, check } = setup(t, true);
    options.source = bnb();
    bnbWallet(wallet);
    assert.ok(mount());
    const pending = Promise.withResolvers();
    wallet.precision = pending.promise;
    await check();
    const count = wallet.calls.length;
    change(options);
    pending.resolve(word(18));
    await setImmediate();
    assert.equal(wallet.calls.length, count);
  }
});

test('the selected wallet can focus only a verified Base USDC bridge, even with stale link hints', async t => {
  for (const bridge of [true, false]) {
    const { options, mount, check } = setup(t, bridge);
    Object.assign(options.source, { url: 'https://example.invalid/', hash: '#old', recipient: 'private' });
    assert.ok(mount());
    const href = new URL((await check()).href);
    assert.equal(href.origin, 'https://www.bitpont.com');
    assert.equal(href.pathname, bridge ? '/bridge/ethereum/usdc/base/usdc/' : '/swap/base/eth/usdc/');
    assert.equal(href.search, '');
    assert.equal(href.hash, bridge ? '#sourceToken' : '#swap-workspace');
  }
});
