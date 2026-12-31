import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { markets, reviewUsdcSource } from '../examples/usdc-funding/funding.mjs';
import { erc20PaymentOrder, erc20PaymentReview } from '../examples/usdc-funding/erc20-request.mjs';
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

test('honor merchant status, pending transfers and destination chain on every EVM invoice', () => {
  for (const market of markets.filter(m => m.network.startsWith('eip155:'))) {
    const { network, asset } = market;
    const chainId = Number(network.split(':')[1]);
    const checkout = { ...invoice(), network, asset, chainId, pending: false, status: 'open' };
    const link = uri(market);
    assert.deepEqual(erc20PaymentOrder(link, checkout),
      { network, asset, amount: checkout.amount, accountId: 'session', expiresAt: checkout.expiresAt });
    for (const status of ['pending', 'paid', 'settled', 'cancelled', 'refunded', 'expired', '', null, true]) {
      assert.equal(erc20PaymentOrder(link, { ...checkout, status }), undefined);
    }
    for (const change of [{ pending: true }, { pending: 'false' }, { pending: null },
      { chainId: chainId + 1 }, { chainId: String(chainId) }, { chainId: null }]) {
      assert.equal(erc20PaymentOrder(link, { ...checkout, ...change }), undefined);
    }
    assert.equal(erc20PaymentOrder(link, { ...checkout, get status() { throw Error(); } }), undefined);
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
  assert.equal(bridge.url, 'https://www.bitpont.com/bridge/arbitrum/usdc/base/usdc/#sourceToken');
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
  assert.equal(link.href, 'https://www.bitpont.com/bridge/arbitrum/usdc/base/usdc/#sourceToken');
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

function fundingChoice(t, swap, mobileWallet) {
  const checkout = sourceCheckout(t);
  const { options, state } = checkout;
  options.mobileWallet = mobileWallet;
  if (swap) {
    state.chainId = 8453;
    Object.assign(options.source, {
      chain: options.destination, token: 'native', amount: '100',
      asset: '0x' + '0'.repeat(40), decimals: 18
    });
  }
  Object.assign(options.source, { accountId: options.order.accountId, payer });
  return checkout;
}

test('rejects a previous payer or checkout session before reading balances or subscribing', t => {
  for (const swap of [true, false]) {
    const { mount, options, calls, root, listeners } = fundingChoice(t, swap, 'metamask');
    const original = options.source;
    for (const change of [{ accountId: 'earlier' }, { accountId: null }, { payer: recipient }, { payer: 42 }]) {
      options.source = { ...original, ...change };
      assert.equal(thirdwebFundingReader(options), undefined);
      assert.equal(mount(), undefined);
      assert.deepEqual(root.children, []);
      assert.equal(listeners.size, 0);
      assert.deepEqual(calls, []);
    }
  }
});

test('a session replaced during a balance read cannot trigger a source read or funding link', async t => {
  for (const field of ['order', 'source']) {
    const { options, calls, mount, check, root } = fundingChoice(t, false, 'trust');
    const read = options.getWalletBalance;
    options.getWalletBalance = request => {
      options[field].accountId = 'replacement';
      return read(request);
    };
    mount();
    assert.equal(await check(), undefined);
    assert.deepEqual(root.children[2].children, []);
    assert.equal(calls.length, 1);
  }
});

test('mobile funding is opt-in and shares only the reviewed swap or bridge market', async t => {
  for (const swap of [true, false]) {
    const market = 'https://www.bitpont.com/' + (swap
      ? 'swap/base/eth/usdc/#swap-workspace' : 'bridge/arbitrum/usdc/base/usdc/#sourceToken');
    const coin = swap ? '8453' : '10042221';
    for (const [wallet, url] of [
      [undefined], ['phantom'], ['https://example.invalid/'],
      ['metamask', 'https://link.metamask.io/dapp/' + market.slice(8)],
      ['trust', 'https://link.trustwallet.com/open_url?coin_id=' + coin + '&url=' + encodeURIComponent(market)]
    ]) {
      const { mount, check, root, listeners, state } = fundingChoice(t, swap, wallet);
      mount();
      state.balance = 25000000n;
      assert.equal(await check(), undefined);
      assert.deepEqual(root.children[2].children, []);
      state.balance = 18000000n;
      const direct = await check();
      assert.equal(direct.href, market);
      const review = root.children[2];
      assert.equal(review.children.length, url ? 4 : 2);
      if (!url) continue;
      const mobile = review.children[3];
      assert.equal(mobile.href, url);
      assert.equal(mobile.rel, 'noopener noreferrer');
      assert.equal(mobile.target, '_blank');
      listeners.get('accountChanged')();
      assert.deepEqual(root.children, []);
      for (const link of [direct, mobile]) {
        assert.equal(link.dispatchEvent(new Event('click', { cancelable: true })), false);
      }
    }
  }
});

test('discard a changed, unreadable or expired merchant review until freshly validated', t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const checkout = { ...invoice(), id: 'one', revision: 1, status: 'open', pending: false };
  for (const change of [{ id: 'two' }, { revision: 2 }, { reviewId: 'replacement' },
    { payer: recipient }, { accountId: 'other' }, { amount: '18000000' }, { recipient: payer },
    { chainId: 1 }, { network: arb.network }, { asset: arb.asset }, { decimals: 18 },
    { status: 'paid' }, { pending: true }, { expiresAt: checkout.expiresAt + 1 }]) {
    const live = { ...checkout };
    const review = erc20PaymentReview(uri(), live);
    assert.equal(review.isCurrent(), true);
    Object.assign(live, change);
    assert.equal(review.isCurrent(), false);
    for (const key of Object.keys(change)) live[key] = checkout[key];
    assert.equal(review.isCurrent(), false);
  }
  const live = { ...checkout };
  const unreadable = erc20PaymentReview(uri(), live);
  Object.defineProperty(live, 'status', { get() { throw Error(); } });
  assert.equal(unreadable.isCurrent(), false);
  const review = erc20PaymentReview(uri(), checkout);
  t.mock.timers.tick(60000);
  assert.equal(review.isCurrent(), false);
  assert.equal(erc20PaymentReview(uri(), checkout), undefined);
});

test('stop both funding paths when the original EIP-681 invoice changes', async t => {
  for (const swap of [true, false]) {
    for (const when of ['before', 'during', 'after']) {
      const checkout = { ...invoice(), status: 'open', pending: false };
      const { options, calls, listeners, root, mount, check } = fundingChoice(t, swap, 'trust');
      const review = erc20PaymentReview(uri(), checkout);
      options.order = review.order;
      options.isCurrent = review.isCurrent;
      if (when === 'before') {
        checkout.pending = true;
        assert.equal(mount(), undefined);
        assert.equal(calls.length, 0);
      } else if (when === 'during') {
        const read = options.getWalletBalance;
        options.getWalletBalance = request => {
          checkout.status = 'paid';
          return read(request);
        };
        const panel = mount();
        assert.ok(panel);
        assert.equal(await check(), undefined);
        checkout.status = 'open';
        assert.equal(await check(), undefined);
        assert.equal(calls.length, 1);
        panel.destroy();
      } else {
        assert.ok(mount());
        const direct = await check();
        const link = swap ? direct : root.children[2].children[3];
        assert.ok(link.href);
        checkout.pending = true;
        const event = new Event('contextmenu', { cancelable: true });
        Object.defineProperty(event, 'target', { value: { closest: () => link } });
        assert.equal(root.dispatchEvent(event), false);
        assert.deepEqual(root.children, []);
      }
      assert.equal(listeners.size, 0);
    }
  }
});

test('skip pending payments, an earlier invoice and invalid host checks before subscribing', t => {
  for (const change of [
    o => { o.order.status = 'pending'; },
    o => { o.order.payer = recipient; },
    o => { o.order.reviewId = 'new'; o.source.reviewId = 'previous'; },
    o => { o.isCurrent = () => 'yes'; },
    o => { o.isCurrent = () => { throw new Error('Checkout unavailable'); }; }
  ]) {
    const { options, mount, calls, listeners } = fundingChoice(t, false);
    change(options);
    assert.equal(mount(), undefined);
    assert.equal(listeners.size, 0);
    assert.equal(calls.length, 0);
  }
});

test('a discount, payment or source change during the Base read stops further requests', async t => {
  for (const swap of [true, false]) {
    for (const change of [
      o => { o.order.amount = '18000000'; }, // The payer now has the full amount.
      o => { o.order.expiresAt = Date.now() - 1; },
      o => { o.order.status = 'approved'; },
      o => { o.order = { ...o.order }; },
      o => { o.source.amount = '1'; },
      o => { o.source.gasReserve = '999'; },
      o => { o.source = { ...o.source }; }
    ]) {
      const { options, mount, check, calls } = fundingChoice(t, swap, 'metamask');
      const read = options.getWalletBalance;
      options.getWalletBalance = request => {
        change(options);
        return read(request);
      };
      assert.ok(mount());
      assert.equal(await check(), undefined);
      assert.equal(calls.length, 1);
    }
  }
});

test('recheck direct and app links with the original checkout before navigation', async t => {
  for (const type of ['click', 'auxclick', 'contextmenu']) {
    for (const mobile of [false, true]) {
      const { options, root, listeners, calls, mount, check } = fundingChoice(t, mobile, 'trust');
      let current = true;
      options.isCurrent = () => current;
      assert.ok(mount());
      const direct = await check();
      const link = mobile ? root.children[2].children[3] : direct;
      assert.ok(link.href);
      const count = calls.length;
      // The test DOM has no propagation. Model the link target during root capture.
      function activate() {
        const event = new Event(type, { cancelable: true });
        Object.defineProperty(event, 'target', { value: { closest: () => link } });
        return root.dispatchEvent(event);
      }
      assert.equal(activate(), true);
      if (mobile) current = false;
      else options.order.amount = '18000000';
      assert.equal(activate(), false);
      assert.equal(calls.length, count);
      assert.equal(listeners.size, 0);
      assert.deepEqual(root.children, []);
    }
  }
});

const peg = '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d';
const bnbMarket = 'https://www.bitpont.com/bridge/evm-56/usdc/base/usdc/#sourceToken';

function bnbCheckout(t) {
  const checkout = sourceCheckout(t);
  const { state, options } = checkout;
  state.chainId = 56;
  state.gas = 2000000000000000n;
  state.tokens = 8000000000000000001n;
  Object.assign(options.source, {
    chain: { id: 56 }, network: 'eip155:56', asset: peg, decimals: 18,
    amount: String(state.tokens), gasReserve: String(state.gas)
  });
  const read = options.getWalletBalance;
  options.getWalletBalance = async request => {
    const row = await read(request);
    if (request.chain.id !== 56) return row;
    return { ...row, decimals: 18, symbol: request.tokenAddress ? 'USDC' : 'BNB' };
  };
  return checkout;
}

test('a payer on BNB Smart Chain can check Base USDC without switching or revealing the order', async t => {
  const { state, calls, root, check, mount } = bnbCheckout(t);
  assert.ok(mount());
  assert.deepEqual(calls, []);
  state.balance = 25000000n;
  assert.equal(await check(), undefined);
  assert.deepEqual(calls.map(r => [r.chain.id, r.tokenAddress]), [[8453, base.asset]]);
  state.balance -= 1n;
  const link = await check();
  assert.equal(link.href, bnbMarket);
  assert.equal(link.textContent, 'Bridge Binance-Peg USDC from BNB Smart Chain to USDC on Base');
  assert.match(root.children[0].textContent, /0\.000001 USDC/);
  assert.equal(root.children[2].children.length, 2);
  assert.deepEqual(calls.slice(1).map(r => [r.chain.id, r.tokenAddress]),
    [[8453, base.asset], [56, undefined], [56, peg]]);
  for (const request of calls) {
    assert.equal(request.address, payer);
    assert.deepEqual(Object.keys(request).sort(), request.tokenAddress
      ? ['address', 'chain', 'client', 'tokenAddress'] : ['address', 'chain', 'client']);
  }
  assert.equal(state.chainId, 56);
});

test('one unit short on either BNB balance withholds the link until the next successful check', async t => {
  const { mount, state, check } = bnbCheckout(t);
  assert.ok(mount());
  for (const key of ['tokens', 'gas']) {
    state[key]--;
    assert.equal(await check(), undefined);
    state[key]++;
    assert.equal((await check()).href, bnbMarket);
  }
});

test('require the pegged input and Base payment identities on both connected networks', t => {
  for (const connected of [8453, 56]) for (const patch of [
    { token: 'native' }, { asset: undefined }, { asset: arb.asset }, { asset: base.asset },
    { decimals: undefined }, { decimals: '18' }, { decimals: 6 }, { network: arb.network },
    { accountId: 'earlier' }, { payer: recipient }
  ]) {
    const { state, options, calls, listeners, mount } = bnbCheckout(t);
    state.chainId = connected;
    Object.assign(options.source, patch);
    assert.equal(mount(), undefined);
    assert.deepEqual(calls, []);
    assert.equal(listeners.size, 0);
  }
  for (const change of [
    o => { o.allowSourceChain = false; }, o => { o.allowSourceChain = 'true'; },
    o => { o.order.decimals = 18; }, o => { o.order.asset = peg; },
    o => { o.destination = { id: 42161 }; Object.assign(o.order, arb); },
    o => { o.destination = { id: 56 }; Object.assign(o.order, { network: 'eip155:56', asset: peg }); }
  ]) {
    const { options, mount, calls } = bnbCheckout(t);
    change(options);
    assert.equal(mount(), undefined);
    assert.deepEqual(calls, []);
  }
});

test('check returned BNB and Binance-Peg token metadata independently of the selected source', async t => {
  for (const token of [true, false]) for (const patch of [
    { chainId: 8453 }, { tokenAddress: token ? native : peg }, { decimals: 6 }, { decimals: undefined },
    { symbol: token ? 'USDT' : 'ETH' }, { value: '8000000000000000001' }
  ]) {
    const { options, calls } = bnbCheckout(t);
    const get = options.getWalletBalance;
    options.getWalletBalance = async request => {
      const row = await get(request);
      return request.chain.id === 56 && !!request.tokenAddress === token ? { ...row, ...patch } : row;
    };
    const read = thirdwebFundingReader(options);
    assert.ok(read);
    await assert.rejects(read());
    assert.equal(calls.length, token ? 3 : 2);
  }
});

test('drop BNB checks if the order changes during the gas read or a wallet disconnects', async t => {
  for (const change of ['disconnect', 'covered', 'expired', 'account', 'asset']) {
    const { state, options, calls, mount, check, listeners, root } = bnbCheckout(t);
    const get = options.getWalletBalance;
    options.getWalletBalance = async request => {
      const row = await get(request);
      if (request.chain.id === 56 && !request.tokenAddress) {
        if (change === 'disconnect') listeners.get('disconnect')();
        if (change === 'covered') options.order.amount = '18000000';
        if (change === 'expired') options.source.expiresAt = Date.now();
        if (change === 'account') state.address = recipient;
        if (change === 'asset') options.source.asset = arb.asset;
      }
      return row;
    };
    assert.ok(mount());
    assert.equal(await check(), undefined);
    assert.equal(calls.length, 2);
    assert.equal(root.children[2]?.children.length ?? 0, 0);
  }
});

test('direct and optional BNB wallet links expire on changed terms, including a drag', async t => {
  for (const [wallet, url] of [
    [undefined, bnbMarket],
    ['trust', 'https://link.trustwallet.com/open_url?coin_id=20000714&url=' + encodeURIComponent(bnbMarket)],
    ['metamask', 'https://link.metamask.io/dapp/' + bnbMarket.slice(8)]
  ]) {
    for (const type of ['click', 'auxclick', 'dragstart', 'contextmenu']) {
      const { options, state, mount, check, root, calls, listeners } = bnbCheckout(t);
      state.chainId = 8453;
      options.mobileWallet = wallet;
      assert.ok(mount());
      const direct = await check();
      assert.equal(direct.href, bnbMarket);
      const link = wallet ? root.children[2].children[3] : direct;
      assert.equal(link.href, url);
      const count = calls.length;
      if (wallet) options.order.decimals = 18;
      else options.source.decimals = 6;
      const event = new Event(type, { cancelable: true });
      Object.defineProperty(event, 'target', { value: { closest: () => link } });
      assert.equal(root.dispatchEvent(event), false);
      assert.equal(calls.length, count);
      assert.equal(listeners.size, 0);
      assert.deepEqual(root.children, []);
    }
  }
});

test('selected USDC bridges focus the source token only for a Base payment', async t => {
  for (const [id, slug, coin] of [
    [1, 'ethereum', 60], [10, 'optimism', 10000070], [137, 'polygon', 966],
    [43114, 'avalanche', 10009000], [42161, 'arbitrum', 10042221]
  ]) {
    const { options, state, root, mount, check } = fundingChoice(t, false, 'trust');
    const market = markets.find(m => m.network === 'eip155:' + id);
    state.chainId = id;
    Object.assign(options.source, { chain: { id }, asset: market.asset });
    mount();
    const url = 'https://www.bitpont.com/bridge/' + slug + '/usdc/base/usdc/#sourceToken';
    assert.equal((await check()).href, url);
    assert.equal(root.children[2].children[3].href,
      'https://link.trustwallet.com/open_url?coin_id=' + coin + '&url=' + encodeURIComponent(url));
  }
  const { options, state, mount, check } = fundingChoice(t, false);
  const eth = markets.find(m => m.network === 'eip155:1');
  options.destination = { id: 1 };
  Object.assign(options.order, { network: eth.network, asset: eth.asset });
  state.tokens = 18000000n;
  mount();
  assert.equal((await check()).href, 'https://www.bitpont.com/bridge/arbitrum/usdc/ethereum/usdc/#bridgeTicket');
});
