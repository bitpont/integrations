import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { BrowserProvider } from 'ethers';
import { JSDOM } from 'jsdom';
import { erc20PaymentOrder } from './erc20-request.mjs';
import { mountEthersGas } from './ethers-gas.mjs';
import { mountUsdcReview } from './source-panel.mjs';

const payer = '0x' + '1'.repeat(40);
const recipient = '0x' + '2'.repeat(40);
const asset = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
const arbAsset = '0xaf88d065e77c8cc2239327c5edb3a432268e5831';
const accountId = 'private-session';
const network = 'eip155:8453';
const amount = '25000000';
const requiredWei = '150000000000000';
const reserveWei = '1100000000000000';
const sourceAmount = '10000000000000000';
const hex = n => '0x' + n.toString(16);
const launch = root => root.querySelector('a[href^="https://link.metamask.io/"],a[href^="https://phantom.com/"],a[href^="https://link.trustwallet.com/"]');

function page(t, url = 'https://checkout.example/private/123?invoice=secret#receipt') {
  const { window } = new JSDOM('<main></main>', { url });
  const root = window.document.querySelector('main');
  t.after(() => window.close());
  return root;
}

function transport(chain, block, contract, tokens, balance, opts = {}) {
  const rpc = new EventEmitter();
  rpc.calls = [];
  rpc.request = async ({ method, params }) => {
    rpc.calls.push(method);
    if (method === 'eth_accounts') return opts.accounts ?? [payer];
    if (method === 'eth_chainId') return hex(chain);
    if (method === 'eth_getBlockByNumber') {
      assert.deepEqual(params, ['latest', false]);
      const now = Math.floor(Date.now() / 1000);
      return { number: hex(block), timestamp: hex(now - (opts.age ?? 0)), ...opts.head };
    }
    if (method === 'eth_getBalance') {
      assert.deepEqual(params, [payer, hex(block)]);
      return hex(balance);
    }
    if (method === 'eth_call') {
      const [tx, tag] = params;
      assert.equal(tag, hex(block));
      assert.equal(tx.to.toLowerCase(), contract);
      assert.equal(tx.data, '0x70a08231' + payer.slice(2).padStart(64, '0'));
      await opts.onToken?.();
      return opts.empty ? '0x' : '0x' + tokens.toString(16).padStart(64, '0');
    }
    throw new Error('Unexpected request ' + method);
  };
  return rpc;
}

function setup(t, opts = {}) {
  const root = page(t);
  const wallet = transport(opts.chain ?? 8453, 17, asset, opts.usdc ?? 25000000n, opts.eth ?? 0n, opts);
  const rpc = transport(opts.sourceId ?? 42161, 34, arbAsset, opts.tokens ?? 50000000n, opts.funds ?? 30000000000000000n, opts.sourceRpc);
  const provider = new BrowserProvider(rpc, undefined, { cacheTimeout: -1 });
  const expiresAt = Date.now() + 60000;
  const invoice = { asset, network, recipient, amount, accountId, expiresAt };
  const order = erc20PaymentOrder('ethereum:' + asset + '@8453/transfer?address=' + recipient + '&uint256=' + amount, invoice);
  const gas = { paidBy: 'payer', requiredWei, accountId, network, amount, expiresAt, ...opts.gas };
  const source = { provider, chainId: 42161, amount: sourceAmount, token: 'ETH', reserveWei, expiresAt, ...opts.source };
  opts.configureWallet?.(wallet);
  Object.assign(order, opts.order);
  const options = { wallet, payer, order, gas, source, mobileWallet: opts.mobileWallet, isCurrent: opts.isCurrent };
  const panel = mountEthersGas(root, options);
  t.after(() => {
    panel?.destroy();
    provider.destroy();
    for (const method of [...wallet.calls, ...rpc.calls]) {
      assert.ok(['eth_chainId', 'eth_accounts', 'eth_getBlockByNumber', 'eth_call', 'eth_getBalance'].includes(method));
    }
  });
  return { root, wallet, rpc, panel, order, gas, source, options };
}

async function check(root) {
  root.querySelector('button').click();
  for (let i = 0; i < 200 && root.textContent.includes('Checking'); i++) await sleep(5);
  assert.ok(!root.textContent.includes('Checking'), 'request did not finish');
  return root.querySelector('a')?.href;
}

test('reads on demand at one block per network and offers only a direct ETH bridge by default', async t => {
  const { root, wallet, rpc } = setup(t);
  assert.deepEqual(wallet.calls, []);
  assert.deepEqual(rpc.calls, []);
  assert.equal(await check(root), 'https://www.bitpont.com/bridge/arbitrum/eth/base/eth/#bridgeTicket');
  assert.match(root.textContent, /0\.00015 ETH needed/);
  assert.equal(launch(root), null);
  for (const p of [wallet, rpc]) assert.equal(p.calls.filter(m => m === 'eth_getBlockByNumber').length, 1);
  assert.ok(!rpc.calls.includes('eth_call'));
});

test('one wei short can use verified Arbitrum USDC with an optional MetaMask browser link', async t => {
  const { root, rpc } = setup(t, {
    eth: BigInt(requiredWei) - 1n, source: { token: 'USDC', amount: '50000000' }, mobileWallet: 'metamask'
  });
  const url = 'https://www.bitpont.com/bridge/arbitrum/usdc/base/eth/#bridgeTicket';
  assert.equal(await check(root), url);
  assert.ok(rpc.calls.includes('eth_call'));
  const mobile = launch(root);
  assert.equal(mobile.href, 'https://link.metamask.io/dapp/' + url.slice(8));
  assert.equal(mobile.rel, 'noopener noreferrer');
  assert.match(root.textContent, /MetaMask receives/);
  const direct = root.querySelector('a');
  mobile.addEventListener('click', event => event.preventDefault());
  mobile.click();
  assert.equal(root.querySelector('a'), null);
  assert.equal(direct.dispatchEvent(new root.ownerDocument.defaultView.Event('click', { cancelable: true })), false);
});

test('Trust Wallet receives only the source coin ID and the gas market, including its fragment', async t => {
  for (const source of [undefined, { token: 'USDC', amount: '50000000' }]) {
    const { root, panel } = setup(t, { source, mobileWallet: 'trust' });
    const asset = source ? 'usdc' : 'eth';
    const market = 'https://www.bitpont.com/bridge/arbitrum/' + asset + '/base/eth/#bridgeTicket';
    assert.equal(await check(root), market);
    const link = launch(root);
    assert.equal(link?.href, 'https://link.trustwallet.com/open_url?coin_id=10042221&url=' +
      encodeURIComponent(market));
    assert.equal(link.rel, 'noopener noreferrer');
    panel.invalidate();
    assert.equal(root.querySelector('a'), null);
    const event = new root.ownerDocument.defaultView.Event('click', { cancelable: true });
    assert.equal(link.dispatchEvent(event), false);
  }
});

test('no source RPC for a USDC shortfall or enough ETH', async t => {
  for (const [opts, message] of [
    [{ usdc: 24999999n }, /needs USDC/],
    [{ eth: BigInt(requiredWei) }, /gas is covered/]
  ]) {
    const { root, rpc } = setup(t, opts);
    assert.equal(await check(root), undefined);
    assert.match(root.textContent, message);
    assert.deepEqual(rpc.calls, []);
  }
});

test('holds back source gas and extra charges for both input types', async t => {
  for (const opts of [
    { funds: BigInt(sourceAmount) + BigInt(reserveWei) - 1n },
    { funds: BigInt(reserveWei) - 1n, source: { token: 'USDC', amount: '50000000' } },
    { tokens: 49999999n, source: { token: 'USDC', amount: '50000000' } }
  ]) {
    const { root } = setup(t, opts);
    assert.equal(await check(root), undefined);
    assert.match(root.textContent, /Check the funding amount/);
  }
});

test('rejects sponsored payments, stale or mismatched estimates, invalid units and same-chain sources', t => {
  for (const opts of [
    { order: { decimals: 18 } }, { gas: { decimals: 6 } },
    { gas: { paidBy: 'sponsor' } }, { gas: { accountId: 'other' } }, { gas: { network: 'eip155:1' } },
    { gas: { amount: '42' } }, { gas: { expiresAt: Date.now() - 1 } }, { gas: { requiredWei: '0' } },
    { source: { amount: '1.2' } }, { source: { chainId: 8453 } }, { source: { chainId: 137 } },
    { source: { token: 'USDC.e' } }, { source: { expiresAt: 0 } }
  ]) {
    const { panel, wallet, rpc } = setup(t, opts);
    assert.equal(panel, undefined);
    assert.deepEqual([...wallet.calls, ...rpc.calls], []);
  }
});

test('rejects conflicting gas bridge metadata before contacting either provider', t => {
  const nativeEth = '0x' + '0'.repeat(40);
  for (const change of [
    { asset: '0xff970a61a04b1ca14834a43f5de4533ebddb5cc8' }, { asset }, { asset: nativeEth },
    { asset: null }, { asset: 0 }, { decimals: '6' }, { accountId: null },
    { decimals: 18 }, { network }, { network: null }, { accountId: 'stale-session' },
    { token: 'ETH', asset: arbAsset, decimals: 18 },
    { token: 'ETH', asset: nativeEth, decimals: 6 },
    { token: 'ETH', asset: '0x' + 'e'.repeat(40), decimals: 18 }
  ]) {
    const { panel, wallet, rpc, root } = setup(t, {
      source: { token: 'USDC', amount: '50000000', asset: arbAsset, decimals: 6,
        network: 'eip155:42161', accountId, ...change }
    });
    assert.equal(panel, undefined);
    assert.deepEqual(wallet.calls, []);
    assert.deepEqual(rpc.calls, []);
    assert.deepEqual(wallet.eventNames(), []);
    assert.equal(root.childElementCount, 0);
  }
});

test('accepts a verified gas bridge input and preserves legacy input choices', async t => {
  for (const [token, address, decimals, units] of [
    ['USDC', '0x' + arbAsset.slice(2).toUpperCase(), 6, '50000000'], ['ETH', '0x' + '0'.repeat(40), 18, sourceAmount]
  ]) {
    const { root } = setup(t, {
      source: { token, asset: address, decimals, amount: units, network: 'eip155:42161', accountId }
    });
    assert.equal(await check(root),
      'https://www.bitpont.com/bridge/arbitrum/' + token.toLowerCase() + '/base/eth/#bridgeTicket');
  }
});

test('an explicit mobile entry keeps the exact gas market for direct and wallet links', async t => {
  for (const token of ['USDC', 'ETH']) {
    const source = { token, amount: token === 'ETH' ? sourceAmount : '50000000', focusSourceToken: true };
    const { root } = setup(t, { source, mobileWallet: 'metamask' });
    const url = 'https://www.bitpont.com/bridge/arbitrum/' + token.toLowerCase() + '/base/eth/#sourceToken';
    assert.equal(await check(root), url);
    assert.equal(launch(root).href, 'https://link.metamask.io/dapp/' + url.slice(8));
    assert.equal(root.querySelector('a').rel, 'noopener noreferrer');
  }
});

test('partial wallet subscriptions leave no listeners, requests or visible review', t => {
  for (const fail of ['throw', 'change']) {
    const { root, wallet, rpc, panel } = setup(t, {
      configureWallet(wallet) {
        const attach = wallet.on.bind(wallet);
        wallet.on = (event, fn) => {
          attach(event, fn);
          if (event === 'chainChanged') {
            if (fail === 'throw') throw new Error('Unsupported event');
            wallet.emit('accountsChanged', [recipient]);
          }
        };
      }
    });
    assert.equal(panel, undefined);
    assert.deepEqual(wallet.eventNames(), []);
    assert.deepEqual([...wallet.calls, ...rpc.calls], []);
    assert.equal(root.childElementCount, 0);
  }
});

test('an earlier source or estimate deadline expires a pending review', t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() });
  for (const key of ['source', 'gas']) {
    const { root, rpc } = setup(t, { [key]: { expiresAt: Date.now() + 2000 } });
    root.querySelector('button').click();
    assert.match(root.textContent, /Checking/);
    t.mock.timers.tick(2001);
    assert.match(root.textContent, /expired/);
    assert.equal(root.querySelector('a'), null);
    assert.deepEqual(rpc.calls, []);
  }
});

test('wrong networks, unavailable accounts and malformed token reads show no market', async t => {
  for (const opts of [{ chain: 1 }, { accounts: [] }, { accounts: [recipient, payer] }, { empty: true }, { sourceId: 1 }]) {
    const { root, rpc } = setup(t, opts);
    assert.equal(await check(root), undefined);
    assert.match(root.textContent, /Could not verify/);
    assert.ok(!rpc.calls.includes('eth_getBalance'));
  }
});

test('wallet changes and Cancel clear both links and remove all wallet listeners', async t => {
  for (const event of ['accountsChanged', 'chainChanged', 'disconnect', 'cancel']) {
    const { root, wallet } = setup(t, { mobileWallet: 'metamask' });
    await check(root);
    assert.ok(launch(root));
    if (event === 'cancel') root.querySelectorAll('button')[1].click();
    else wallet.emit(event);
    assert.equal(root.childElementCount, 0);
    assert.deepEqual(wallet.eventNames(), []);
  }
});

test('an account change while reading cannot revive the old offer', async t => {
  const started = Promise.withResolvers();
  const gate = Promise.withResolvers();
  const { root, wallet, rpc } = setup(t, { onToken() { started.resolve(); return gate.promise; } });
  root.querySelector('button').click();
  await started.promise;
  wallet.emit('accountsChanged', [recipient]);
  gate.resolve();
  await sleep(20);
  assert.equal(root.childElementCount, 0);
  assert.deepEqual(rpc.calls, []);
  assert.deepEqual(wallet.eventNames(), []);
});

function solana(t, mobileWallet, pageUrl) {
  const root = page(t, pageUrl);
  const expiresAt = Date.now() + 60000;
  const network = 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp';
  const asset = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
  const sol = '1'.repeat(32);
  const order = { network, asset, accountId, expiresAt, amount: '25000000' };
  const panel = mountUsdcReview(root, order, async () => ({
    validUntil: expiresAt,
    usdc: { accountId, network, asset, units: '18000000' },
    source: { network, asset: sol, amount: '100000000',
      gas: { network, asset: sol, accountId, units: '110000000', requiredUnits: '10000000' } }
  }), { mobileWallet });
  t.after(() => panel.destroy());
  return { root, panel };
}

test('Phantom opens only the fixed SOL market with the HTTPS app origin', async t => {
  const { root, panel } = solana(t, 'phantom');
  const url = 'https://www.bitpont.com/swap/sol/usdc/#swap-workspace';
  assert.equal(await check(root), url);
  const link = launch(root);
  assert.equal(link.href, 'https://phantom.com/ul/browse/' + encodeURIComponent(url) +
    '?ref=' + encodeURIComponent('https://checkout.example'));
  assert.equal(link.rel, 'noopener noreferrer');
  assert.match(root.textContent, /Phantom receives/);
  panel.invalidate();
  assert.equal(root.querySelector('a'), null);
  assert.equal(link.dispatchEvent(new root.ownerDocument.defaultView.Event('auxclick', { cancelable: true })), false);
});

test('unsupported combinations keep only the direct market and fee links', async t => {
  for (const [wallet, url] of [['metamask'], ['trust'], ['phantom', 'http://example.test/'], ['https://other.invalid/']]) {
    const { root } = solana(t, wallet, url);
    await check(root);
    assert.deepEqual([...root.querySelectorAll('a')].map(a => a.host), ['www.bitpont.com', 'www.bitpont.com']);
  }
  const { root } = setup(t, { mobileWallet: 'phantom' });
  assert.ok(await check(root));
  assert.equal(launch(root), null);
});

test('unusable payment blocks stop before the payer balance or source is read', async t => {
  for (const opts of [{ age: 30 }, { age: -10 }, { head: { timestamp: null } }, { head: { number: '0x0' } }]) {
    const { root, wallet, rpc } = setup(t, opts);
    assert.equal(await check(root), undefined);
    assert.match(root.textContent, /Could not verify/);
    assert.ok(!wallet.calls.includes('eth_call'));
    assert.deepEqual(rpc.calls, []);
  }
});

test('stale or future source blocks never lead to a market', async t => {
  for (const age of [90, -15]) {
    const { root, rpc } = setup(t, { sourceRpc: { age } });
    assert.equal(await check(root), undefined);
    assert.ok(rpc.calls.includes('eth_getBlockByNumber'));
    assert.ok(!rpc.calls.includes('eth_getBalance'));
  }
});

test('the older block expires regular and mobile links before the 15 second review window', async t => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const { root } = setup(t, { sourceRpc: { age: 25 }, mobileWallet: 'metamask' });
  assert.ok(await check(root));
  const links = [root.querySelector('a'), launch(root)];
  now += 6000;
  for (const link of links) {
    assert.equal(link.dispatchEvent(new root.ownerDocument.defaultView.Event('click', { cancelable: true })), false);
  }
  assert.equal(root.querySelector('a'), null);
  assert.match(root.textContent, /expired/);
});

test('gas reviews reject mismatched payers and checkout revisions before subscribing', t => {
  for (const opts of [
    { source: { payer: recipient } }, { gas: { payer: recipient } }, { gas: { payer: null } },
    { order: { chainId: 42161 } }, { gas: { chainId: 42161 } }, { gas: { chainId: '8453' } },
    { source: { reviewId: 'old' } }, { order: { reviewId: 'new' }, gas: { reviewId: 'old' } },
    { gas: { recipient } }, { gas: { recipient: payer }, order: { recipient } },
    { order: { status: 'pending' } }, { isCurrent: () => false }, { isCurrent: () => { throw Error(); } }
  ]) {
    const { panel, root, rpc, wallet } = setup(t, opts);
    assert.equal(panel, undefined);
    assert.equal(root.childElementCount, 0);
    assert.deepEqual([...wallet.calls, ...rpc.calls, ...wallet.eventNames()], []);
  }
});

test('a changing invoice, sponsored fee or replaced source stops the pending gas review', async t => {
  for (const token of ['ETH', 'USDC']) {
    for (const change of [
      state => { state.order.amount = '26000000'; },
      state => { state.gas.paidBy = 'merchant'; },
      state => { state.order.chainId = 42161; },
      state => { state.gas.chainId = 42161; },
      state => { state.source.accountId = 'previous'; },
      state => { state.options.gas = { ...state.gas }; }
    ]) {
      const fixture = setup(t, {
        source: { token, amount: token === 'ETH' ? sourceAmount : '8000000', accountId },
        onToken: () => change(fixture)
      });
      assert.equal(await check(fixture.root), undefined);
      assert.equal(launch(fixture.root), null);
      assert.deepEqual(fixture.rpc.calls, []);
      assert.ok(!fixture.wallet.calls.includes('eth_getBalance'));
    }
  }
});

test('recheck the gas invoice before opening direct and wallet links without new requests', async t => {
  for (const action of ['click', 'auxclick', 'contextmenu', 'dragstart']) {
    for (const mobile of [false, true]) {
      let current = true;
      const identity = { payer, recipient, reviewId: 'current' };
      const { root, wallet, rpc, gas } = setup(t, {
        order: identity, gas: identity, source: identity,
        isCurrent: () => current, mobileWallet: 'metamask'
      });
      assert.ok(await check(root));
      const link = mobile ? launch(root) : root.querySelector('a');
      const count = wallet.calls.length + rpc.calls.length;
      if (mobile) current = false;
      else gas.paidBy = 'merchant';
      const event = new root.ownerDocument.defaultView.MouseEvent(action, { cancelable: true, button: 1 });
      assert.equal(link.dispatchEvent(event), false);
      assert.equal(wallet.calls.length + rpc.calls.length, count);
      assert.equal(root.querySelector('a'), null);
      assert.deepEqual(wallet.eventNames(), []);
    }
  }
});

test('a delayed expiry timer cannot expose a stale gas bridge through a menu or drag', async t => {
  for (const action of ['contextmenu', 'dragstart']) {
    for (const mobile of [false, true]) {
      const { root, wallet, rpc } = setup(t, {
        mobileWallet: 'trust', source: { token: 'USDC', amount: '8000000' }
      });
      assert.ok(await check(root));
      const link = mobile ? launch(root) : root.querySelector('a');
      const count = wallet.calls.length + rpc.calls.length;
      const run = () => link.dispatchEvent(new root.ownerDocument.defaultView.MouseEvent(action, {
        cancelable: true, bubbles: true
      }));
      assert.equal(run(), true);
      const now = Date.now();
      const clock = t.mock.method(Date, 'now', () => now + 15001);
      try {
        assert.equal(run(), false);
        assert.equal(root.querySelector('a'), null);
        assert.equal(wallet.calls.length + rpc.calls.length, count);
      } finally {
        clock.mock.restore();
      }
    }
  }
});

test('a clock correction cannot extend a gas link and the fee page stays available', async t => {
  for (const action of ['click', 'auxclick', 'contextmenu', 'dragstart']) {
    const { root } = setup(t, { mobileWallet: 'metamask' });
    assert.ok(await check(root));
    const link = launch(root);
    const fees = root.querySelector('a[href="https://www.bitpont.com/fees/"]');
    const before = Date.now() - 60000;
    const clock = t.mock.method(Date, 'now', () => before);
    const send = (el, type) => el.dispatchEvent(new root.ownerDocument.defaultView.MouseEvent(type, {
      cancelable: true, bubbles: true
    }));
    try {
      assert.equal(send(fees, 'dragstart'), true);
      assert.equal(send(link, action), false);
      assert.equal(launch(root), null);
    } finally {
      clock.mock.restore();
    }
    assert.ok(await check(root));
  }
});

test('invalidate gas links when an estimate or invoice moves off the payment chain', async t => {
  for (const field of ['order', 'gas']) {
    const data = setup(t, {order: {chainId: 8453}, gas: {chainId: 8453}, mobileWallet: 'metamask'});
    const {root, wallet, rpc} = data;
    assert.ok(await check(root));
    const link = field === 'gas' ? launch(root) : root.querySelector('a');
    const count = wallet.calls.length + rpc.calls.length;
    data[field].chainId = 42161;
    const event = new root.ownerDocument.defaultView.MouseEvent('contextmenu', {cancelable: true});
    assert.equal(link.dispatchEvent(event), false);
    assert.equal(root.querySelector('a'), null);
    assert.equal(wallet.calls.length + rpc.calls.length, count);
    assert.deepEqual(wallet.eventNames(), []);
  }
});
