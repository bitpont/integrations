import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { markets, reviewUsdcSource } from '../examples/usdc-funding/funding.mjs';
import { erc20PaymentOrder } from '../examples/usdc-funding/erc20-request.mjs';
import { thirdwebFundingReader, mountThirdwebFunding } from '../examples/usdc-funding/thirdweb.mjs';

const base = markets.find(m => m.name === 'Base');
const arb = markets.find(m => m.name === 'Arbitrum');
const payer = '0x' + '1'.repeat(40);
const recipient = '0x' + 'a'.repeat(40);
const native = '0x' + 'e'.repeat(40);
const uri = (market = base, amount = '25000000') =>
  'ethereum:' + market.asset + '@' + market.network.split(':')[1] +
  '/transfer?address=' + recipient + '&uint256=' + amount;
const invoice = () => ({ network: base.network, asset: base.asset, amount: '25000000',
  accountId: 'session', expiresAt: Date.now() + 60000, recipient });

test('matches explicit chain USDC requests using atomic units and drops the payee', () => {
  for (const { network, asset } of markets.filter(m => m.network.startsWith('eip155:'))) {
    const amount = '9007199254740993';
    const checkout = { ...invoice(), amount, network, asset };
    const raw = uri(checkout, amount);
    for (const link of [raw, raw.replace('ethereum:', 'ethereum:pay-'),
      raw.split('?')[0] + '?uint256=' + amount + '&address=' + recipient]) {
      assert.deepEqual(erc20PaymentOrder(link, checkout),
        { accountId: 'session', asset, amount, network, expiresAt: checkout.expiresAt });
    }
  }
});

test('rejects native requests, duplicate fields and mismatched or expired orders', () => {
  const request = uri();
  for (const link of [null, {}, request.replace('@8453', ''), request.replace('8453/', '1/'),
    request.replace(recipient, payer), request.replace(base.asset, arb.asset),
    request.replace('/transfer', '/approve'), request.replace('address=', 'address=%20'),
    request + '&value=1', request + '&uint256=25000000', request + '#x',
    request.replace('transfer?', 'transfer?address=' + recipient + '&'),
    'ethereum:' + recipient + '@8453?value=25000000', uri(base, '25e6'), uri(base, '025000000')]) {
    assert.equal(erc20PaymentOrder(link, invoice()), undefined);
  }
  for (const change of [{ expiresAt: Date.now() }, { amount: '24999999' }, { amount: 25000000 },
    { network: arb.network }, { accountId: '' }, { recipient: undefined }]) {
    assert.equal(erc20PaymentOrder(request, { ...invoice(), ...change }), undefined);
  }
});

function setup() {
  const calls = [];
  const order = erc20PaymentOrder(uri(), invoice());
  const state = { address: payer, chainId: 8453, balance: 18000000n, gas: 200n, tokens: 10000000n };
  const options = {
    order, payer, destination: { id: 8453 }, client: {},
    source: { chain: { id: 42161 }, token: 'USDC', amount: '10000000',
      gasReserve: '100', expiresAt: Date.now() + 30000 },
    wallet: { getAccount: () => ({ address: state.address }), getChain: () => ({ id: state.chainId }) },
    async getWalletBalance(request) {
      calls.push(request);
      const { tokenAddress, chain } = request;
      const value = !tokenAddress ? state.gas : chain.id === 8453 ? state.balance : state.tokens;
      return { chainId: chain.id, tokenAddress: tokenAddress ?? native,
        value, decimals: tokenAddress ? 6 : 18, displayValue: 'untrusted' };
    }
  };
  return { calls, state, options, review: async () => reviewUsdcSource(order, await thirdwebFundingReader(options)()) };
}

test('reads only the target for a covered payment, then verifies a selected swap or bridge', async () => {
  const { calls, state, options, review } = setup();
  state.balance = 25000000n;
  assert.equal((await review()).state, 'covered');
  assert.equal(calls.length, 1);
  state.balance -= 1n;
  const bridge = await review();
  assert.equal(bridge.missingUnits, '1');
  assert.equal(bridge.url, 'https://www.bitpont.com/bridge/arbitrum/usdc/base/usdc/#bridgeTicket');
  assert.deepEqual(calls.slice(1).map(r => [r.chain.id, r.tokenAddress]),
    [[8453, base.asset], [42161, undefined], [42161, arb.asset]]);
  assert.ok(calls.every(r => r.address === payer && !('recipient' in r) && !('amount' in r)));
  state.tokens -= 1n;
  assert.equal((await review()).url, undefined);
  options.source = { ...options.source, chain: options.destination, token: 'native', amount: '100' };
  const swap = await review();
  assert.equal(swap.url, 'https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace');
  state.gas -= 1n;
  assert.equal((await review()).url, undefined);
});

test('fails closed on incorrect balance identity, units and RPC failures', async () => {
  for (const bad of [{ chainId: 1 }, { decimals: 18 }, { tokenAddress: arb.asset },
    { value: '1' }, { value: 1 }, { value: -1n }, { value: 1n << 256n }, null]) {
    const { options, calls } = setup();
    const get = options.getWalletBalance;
    options.getWalletBalance = async request => {
      const row = await get(request);
      if (!bad) throw new Error('RPC unavailable');
      return { ...row, ...bad };
    };
    await assert.rejects(thirdwebFundingReader(options)());
    assert.equal(calls.length, 1);
  }
  const { options } = setup();
  const get = options.getWalletBalance;
  options.getWalletBalance = async request => request.tokenAddress ? get(request) :
    { ...await get(request), tokenAddress: '0x' + '0'.repeat(40) };
  await assert.rejects(thirdwebFundingReader(options)());
});

test('discards late or cancelled reads and wallet changes before requesting another balance', async () => {
  for (const change of ['account', 'chain', 'abort', 'timeout']) {
    const { options, calls, state } = setup();
    const controller = new AbortController();
    const get = options.getWalletBalance;
    if (change === 'timeout') options.source.expiresAt = Date.now();
    options.getWalletBalance = async request => {
      if (change === 'account') state.address = recipient;
      if (change === 'chain') state.chainId = 1;
      if (change === 'abort') controller.abort();
      return get(request);
    };
    await assert.rejects(thirdwebFundingReader(options)(controller.signal));
    assert.equal(calls.length, change === 'timeout' ? 0 : 1);
  }
});

test('rejects unsupported or incomplete source settings before any reads', () => {
  const { options, calls } = setup();
  for (const change of [{ chain: { id: 8453 } }, { chain: { id: 31337 } }, { amount: '0' },
    { gasReserve: '0' }, { token: 'USDC.e' }, { expiresAt: undefined }]) {
    assert.equal(thirdwebFundingReader({ ...options, source: { ...options.source, ...change } }), undefined);
  }
  assert.equal(thirdwebFundingReader({ ...options, destination: { id: 1 } }), undefined);
  assert.equal(calls.length, 0);
});

function sourceCheckout(t) {
  const fixture = setup();
  const { state, options } = fixture;
  state.chainId = 42161;
  options.allowSourceChain = true;
  Object.assign(options.source, { asset: arb.asset, decimals: 6, amount: '8000000' });
  const listeners = new Map();
  options.wallet.subscribe = (event, fn) => {
    listeners.set(event, fn);
    return () => listeners.delete(event);
  };

  class Element extends EventTarget {
    children = [];
    setAttribute() {}
    append(...nodes) { this.children.push(...nodes); }
    replaceChildren(...nodes) { this.children = nodes; }
    contains(node) { return this.children.includes(node); }
  }
  const root = new Element();
  root.ownerDocument = Object.assign(new EventTarget(), {
    defaultView: new EventTarget(), createElement: () => new Element()
  });
  const mount = () => {
    const panel = mountThirdwebFunding(root, options);
    t.after(() => {
      panel?.destroy();
      assert.equal(listeners.size, 0);
    });
    return panel;
  };
  async function check() {
    root.children[1].dispatchEvent(new Event('click'));
    await setImmediate();
    return root.children[2]?.children[0];
  }
  return { ...fixture, root, listeners, mount, check };
}

test('an opted-in Arbitrum payer can check a Base shortfall without switching networks', async t => {
  const { root, state, calls, mount, check, listeners } = sourceCheckout(t);
  mount();
  assert.equal(calls.length, 0);
  assert.equal(listeners.size, 4);
  state.balance = 25000000n;
  assert.equal(await check(), undefined);
  assert.deepEqual(calls.map(r => [r.chain.id, r.tokenAddress]), [[8453, base.asset]]);
  state.balance = 18000000n;
  const link = await check();
  assert.equal(link.href, 'https://www.bitpont.com/bridge/arbitrum/usdc/base/usdc/#bridgeTicket');
  assert.match(root.children[0].textContent, /7 USDC/);
  assert.deepEqual(calls.slice(1).map(r => [r.chain.id, r.tokenAddress]),
    [[8453, base.asset], [42161, undefined], [42161, arb.asset]]);
  state.tokens = 7999999n;
  assert.equal(await check(), undefined);
  state.tokens++;
  state.gas = 99n;
  assert.equal(await check(), undefined);
  root.children[3].dispatchEvent(new Event('click'));
  assert.equal(listeners.size, 0);
  assert.deepEqual(root.children, []);
});

test('requires explicit consent, the selected network and exact native USDC metadata', t => {
  const { mount, options, calls, state } = sourceCheckout(t);
  for (const allow of [undefined, false, 1, 'true']) {
    assert.equal(thirdwebFundingReader({ ...options, allowSourceChain: allow }), undefined);
  }
  const reader = change => thirdwebFundingReader({ ...options, source: { ...options.source, ...change } });
  for (const change of [{ asset: undefined }, { decimals: undefined },
    { token: 'native', asset: '0x' + '0'.repeat(40), decimals: 18 }]) {
    assert.equal(reader(change), undefined);
  }
  for (const chainId of [8453, 42161]) {
    state.chainId = chainId;
    for (const change of [{ asset: base.asset }, { network: base.network }, { decimals: 18 },
      { asset: '0xff970a61a04b1ca14834a43f5de4533ebddb5cc8' }]) {
      assert.equal(reader(change), undefined);
    }
  }
  state.chainId = 1;
  assert.equal(mount(), undefined);
  state.chainId = 42161;
  state.address = recipient;
  assert.equal(mount(), undefined);
  state.address = payer;
  options.source.expiresAt = Date.now();
  assert.equal(mount(), undefined);
  assert.deepEqual(calls, []);
});

test('pins the initial wallet chain even when both networks are allowed', async t => {
  const { options, state, calls } = sourceCheckout(t);
  const get = options.getWalletBalance;
  options.getWalletBalance = async request => {
    state.chainId = 8453;
    return get(request);
  };
  await assert.rejects(thirdwebFundingReader(options)(), /Refresh/);
  assert.equal(calls.length, 1);
});

test('discards late results and removes the entire review on every wallet event', async t => {
  for (const event of ['accountChanged', 'accountsChanged', 'chainChanged', 'disconnect']) {
    const { mount, check, calls, listeners, root } = sourceCheckout(t);
    const panel = mount();
    const pending = check();
    listeners.get(event)();
    assert.equal(await pending, undefined);
    assert.equal(calls.length, 1);
    assert.deepEqual(root.children, []);
    assert.equal(listeners.size, 0);
    panel.destroy();
  }
});

test('cleans up partial subscriptions including a synchronous disconnect', t => {
  for (const failure of ['throw', 'disconnect', 'changed']) {
    const { options, mount, listeners, root, state } = sourceCheckout(t);
    const subscribe = options.wallet.subscribe;
    options.wallet.subscribe = (event, fn) => {
      if (event === 'chainChanged') {
        if (failure === 'throw') throw new Error('Subscription failed');
        if (failure === 'disconnect') fn();
        if (failure === 'changed') state.address = recipient;
      }
      return subscribe(event, fn);
    };
    assert.equal(mount(), undefined);
    assert.deepEqual(root.children, []);
    assert.equal(listeners.size, 0);
  }
});
