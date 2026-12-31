import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { createConfig, connect, custom, disconnect, getConnection, mock, switchChain } from '@wagmi/core';
import { base, arbitrum, bsc, mainnet, optimism, polygon, avalanche } from 'viem/chains';
import { JSDOM } from 'jsdom';
import { erc20PaymentOrder } from './erc20-request.mjs';
import { x402Client } from '@x402/core/client';
import { mountWagmiFunding, wagmiX402Order } from './wagmi.mjs';

const payer = '0x' + '1'.repeat(40);
const recipient = '0x' + '2'.repeat(40);
const asset = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
const peg = '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d';
const arbAsset = '0xaf88d065e77c8cc2239327c5edb3a432268e5831';
const hex = n => '0x' + n.toString(16);
const input = { chainId: 42161, token: 'USDC', amount: '10000000', gasReserve: '1100000000000000' };
const local = { ...input, chainId: 8453, token: 'native', amount: '10000000000000000' };

async function fixture(t, options = {}) {
  const calls = [];
  const rpc = (chain, tokenAddress, block, tokens) => custom({
    async request({ method, params }) {
      calls.push([chain.id, method]);
      if (method === 'eth_chainId') return hex(options.wrong === chain.id ? 1 : chain.id);
      if (method === 'eth_getBlockByNumber') {
        assert.deepEqual(params, ['latest', false]);
        const age = options.blockAge?.[chain.id];
        return { number: block, timestamp: age === null ? undefined : hex(Math.floor((Date.now() - (age ?? 0)) / 1000)) };
      }
      if (method === 'eth_getBalance') {
        assert.deepEqual(params, [payer, block]);
        return hex(options.gas ?? 20000000000000000n);
      }
      if (method === 'eth_call') {
        const [tx, tag] = params;
        assert.equal(tag, block);
        assert.equal(tx.to.toLowerCase(), tokenAddress);
        if (chain.id === bsc.id && tx.data === '0x313ce567') {
          await options.onDecimals?.();
          if (options.tokenDecimals === null) return '0x';
          return '0x' + (options.tokenDecimals ?? 18).toString(16).padStart(64, '0');
        }
        assert.equal(tx.data, '0x70a08231' + payer.slice(2).padStart(64, '0'));
        await options.onCall?.();
        if (options.empty) return '0x';
        return '0x' + tokens.toString(16).padStart(64, '0');
      }
      throw new Error('Unexpected RPC ' + method);
    }
  }, { retryCount: 0 });

  const extra = options.extraChain;
  const config = createConfig({
    chains: extra ? [base, arbitrum, bsc, extra] : [base, arbitrum, bsc], connectors: [mock({ accounts: [payer] })],
    storage: null, multiInjectedProviderDiscovery: false, batch: { multicall: false },
    transports: {
      ...(extra && { [extra.id]: rpc(extra, options.source.asset, '0x44', 10000000n) }),
      [base.id]: rpc(base, asset, '0x11', options.paid ?? 18000000n),
      [bsc.id]: rpc(bsc, peg, '0x33', options.funds ?? 0n),
      [arbitrum.id]: rpc(arbitrum, arbAsset, '0x22', options.funds ?? 10000000n)
    }
  });
  await connect(config, { connector: config.connectors[0], chainId: options.connected ?? base.id });
  const expiresAt = Date.now() + 60000;
  const invoice = { network: 'eip155:8453', asset, recipient, amount: '25000000', accountId: 'private', expiresAt };
  const uri = 'ethereum:' + asset + '@8453/transfer?address=' + recipient + '&uint256=25000000';
  const order = erc20PaymentOrder(uri, invoice);
  const { window } = new JSDOM('<main></main>');
  const root = window.document.querySelector('main');
  const source = { expiresAt, ...input, ...options.source };
  const panel = mountWagmiFunding(root, { config, payer, order, source, ...options.override });
  t.after(() => {
    panel?.destroy();
    window.close();
  });
  const click = () => root.querySelector('button').click();
  async function check() {
    click();
    for (let i = 0; i < 100 && root.textContent.includes('Checking'); i++) await sleep(5);
    assert.ok(!root.textContent.includes('Checking'), 'balance request did not settle');
    return root.querySelector('a')?.href;
  }
  return { calls, config, root, check, click, panel };
}

test('reads only after a click and pins one block per network', async t => {
  const { calls, root, check, config } = await fixture(t);
  assert.deepEqual(calls, []);
  assert.equal(await check(), 'https://www.bitpont.com/bridge/arbitrum/usdc/base/usdc/#sourceToken');
  assert.match(root.textContent, /7 USDC needed/);
  assert.deepEqual(calls, [
    [8453, 'eth_chainId'], [8453, 'eth_getBlockByNumber'], [8453, 'eth_call'], [8453, 'eth_chainId'],
    [42161, 'eth_chainId'], [42161, 'eth_getBlockByNumber'], [42161, 'eth_getBalance'], [42161, 'eth_call'],
    [42161, 'eth_chainId']
  ]);
  await disconnect(config);
  assert.equal(root.childElementCount, 0);
});

const walletLink = root => root.querySelector('a[href^="https://link.metamask.io/"]');

test('explicit MetaMask choice opens the same bridge or swap without checkout data', async t => {
  for (const [source, path] of [
    [input, '/bridge/arbitrum/usdc/base/usdc/#sourceToken'],
    [local, '/swap/base/eth/usdc/#swap-workspace']
  ]) {
    const { root, check, config } = await fixture(t, { source, override: { mobileWallet: 'metamask' } });
    assert.equal(root.querySelector('a'), null);
    assert.equal(await check(), 'https://www.bitpont.com' + path);
    const mobile = walletLink(root);
    assert.equal(mobile.href, 'https://link.metamask.io/dapp/www.bitpont.com' + path);
    assert.equal(mobile.rel, 'noopener noreferrer');
    assert.equal(mobile.target, '_blank');
    assert.match(root.textContent, /MetaMask receives the market path/);
    await disconnect(config);
    assert.equal(root.childElementCount, 0);
    const event = new root.ownerDocument.defaultView.Event('click', { cancelable: true });
    assert.equal(mobile.dispatchEvent(event), false);
  }
});

test('Trust Wallet opens the exact market on the source network and expires on disconnect', async t => {
  for (const [source, coinId, path] of [
    [input, 10042221, '/bridge/arbitrum/usdc/base/usdc/#sourceToken'],
    [local, 8453, '/swap/base/eth/usdc/#swap-workspace']
  ]) {
    const { root, check, config } = await fixture(t, { source, override: { mobileWallet: 'trust' } });
    assert.equal(root.querySelector('a'), null);
    const market = 'https://www.bitpont.com' + path;
    assert.equal(await check(), market);
    const mobile = root.querySelector('a[href^="https://link.trustwallet.com/"]');
    assert.equal(mobile?.href, 'https://link.trustwallet.com/open_url?coin_id=' + coinId +
      '&url=' + encodeURIComponent(market));
    assert.equal(mobile.rel, 'noopener noreferrer');
    assert.equal(mobile.target, '_blank');
    assert.match(root.textContent, /Trust Wallet receives/);
    await disconnect(config);
    assert.equal(root.childElementCount, 0);
    const event = new root.ownerDocument.defaultView.Event('auxclick', { cancelable: true });
    assert.equal(mobile.dispatchEvent(event), false);
  }
});

test('Trust Wallet stays hidden for a covered invoice or an unverified source', async t => {
  for (const opts of [{ paid: 25000000n }, { funds: 9999999n }, { wrong: 42161 }]) {
    const { root, check } = await fixture(t, { ...opts, override: { mobileWallet: 'trust' } });
    assert.equal(await check(), undefined);
    assert.equal(root.querySelector('a'), null);
  }
});

test('missing or unsupported wallet choices keep only the direct market and fee links', async t => {
  for (const mobileWallet of [undefined, 'phantom', 'https://example.invalid/']) {
    const { root, check } = await fixture(t, { override: { mobileWallet } });
    assert.ok(await check());
    assert.deepEqual([...root.querySelectorAll('a')].map(a => a.host), ['www.bitpont.com', 'www.bitpont.com']);
  }
});

test('Cancel releases the Wagmi subscription exactly once, even before a balance read', async t => {
  const { config, root, panel } = await fixture(t);
  panel.destroy();
  const subscribe = config.subscribe;
  let active = 0;
  let stops = 0;
  const tracked = Object.create(config, {
    subscribe: { value(...args) {
      const stop = subscribe(...args);
      active++;
      return () => { active--; stops++; stop(); };
    } }
  });
  const expiresAt = Date.now() + 60000;
  const order = { network: 'eip155:8453', asset, amount: '25000000', accountId: 'private', expiresAt };
  const review = mountWagmiFunding(root, { config: tracked, payer, order, source: { ...input, expiresAt } });
  assert.equal(active, 1);
  root.querySelectorAll('button')[1].click();
  assert.equal(root.childElementCount, 0);
  assert.equal(active, 0);
  review.destroy();
  await disconnect(config);
  assert.equal(stops, 1);
});

test('reuses the destination block for a swap and reserves native gas', async t => {
  const ok = await fixture(t, { source: local });
  assert.equal(await ok.check(), 'https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace');
  assert.deepEqual(ok.calls.map(c => c[1]),
    ['eth_chainId', 'eth_getBlockByNumber', 'eth_call', 'eth_getBalance', 'eth_chainId']);
  const low = await fixture(t, { source: local, gas: BigInt(local.amount) + BigInt(local.gasReserve) - 1n });
  assert.equal(await low.check(), undefined);
  assert.match(low.root.textContent, /Check the funding amount/);
});

test('skips all source reads when the payment balance is sufficient', async t => {
  const { calls, root, check } = await fixture(t, { paid: 25000000n });
  assert.equal(await check(), undefined);
  assert.match(root.textContent, /covers this amount/);
  assert.ok(calls.every(([id]) => id === 8453));
});

test('withholds the market for insufficient bridge input or source gas', async t => {
  for (const options of [{ funds: 9999999n }, { gas: BigInt(input.gasReserve) - 1n }]) {
    const { check, root } = await fixture(t, options);
    assert.equal(await check(), undefined);
    assert.match(root.textContent, /Check the funding amount/);
  }
});

test('rejects stale terms, unsupported sources and another payer before any RPC', async t => {
  for (const options of [
    { override: { payer: recipient } }, { source: { chainId: 1 } }, { source: { chainId: 8453 } },
    { source: { asset } }, { source: { decimals: 18 } }, { source: { ...local, asset: arbAsset } },
    { source: { token: 'USDC.e' } }, { source: { amount: '0' } }, { source: { expiresAt: Date.now() - 1 } }
  ]) {
    const { panel, calls } = await fixture(t, options);
    assert.equal(panel, undefined);
    assert.deepEqual(calls, []);
  }
});

test('wrong RPC networks and empty contract results are unknown balances', async t => {
  for (const options of [{ wrong: 8453 }, { wrong: 42161 }, { empty: true }]) {
    const { check, root } = await fixture(t, options);
    assert.equal(await check(), undefined);
    assert.match(root.textContent, /Could not verify/);
  }
});

for (const [label, id, terms] of [
  ['destination', 8453, {}], ['source', 42161, {}],
  ['local swap', 8453, { source: local }], ['covered balance', 8453, { paid: 25000000n }]
]) {
  test('reject an RPC network change during the ' + label + ' read', async t => {
    let balances = 0;
    const options = { ...terms, onCall() {
      if (++balances === (id === 8453 ? 1 : 2)) options.wrong = id;
    } };
    const { check, root, calls } = await fixture(t, options);
    const url = await check();
    assert.equal(options.wrong, id);
    assert.equal(url, undefined);
    assert.match(root.textContent, /Could not verify/);
    if (id === 8453) assert.ok(calls.every(([chain]) => chain === 8453));
  });
}

test('rejects stale, future and missing block times before reading balances on that chain', async t => {
  for (const [chainId, age] of [[8453, 31000], [42161, 31000], [8453, -6100], [8453, null]]) {
    const { check, root, calls } = await fixture(t, { blockAge: { [chainId]: age } });
    assert.equal(await check(), undefined);
    assert.match(root.textContent, /Could not verify/);
    assert.deepEqual(calls.filter(([id]) => id === chainId).map(([, method]) => method),
      ['eth_chainId', 'eth_getBlockByNumber']);
  }
});

test('rejects a balance that arrives after its block deadline', async t => {
  let now = Math.floor(Date.now() / 1000) * 1000;
  t.mock.method(Date, 'now', () => now);
  const { check, root, calls } = await fixture(t, {
    blockAge: { 8453: 29000 },
    onCall() { now += 1000; }
  });
  assert.equal(await check(), undefined);
  assert.match(root.textContent, /Could not verify/);
  assert.ok(calls.every(([id]) => id === 8453));
});

test('withholds a market when the source block expires before link activation', async t => {
  let now = Math.floor(Date.now() / 1000) * 1000;
  t.mock.method(Date, 'now', () => now);
  const { check, root } = await fixture(t, {
    blockAge: { 42161: 29000 }, override: { mobileWallet: 'metamask' }
  });
  assert.equal(await check(), 'https://www.bitpont.com/bridge/arbitrum/usdc/base/usdc/#sourceToken');
  const links = [walletLink(root), root.querySelector('a')];
  now += 1000;
  for (const link of links) {
    const event = new link.ownerDocument.defaultView.MouseEvent('click', { bubbles: true, cancelable: true });
    assert.equal(link.dispatchEvent(event), false);
  }
  assert.equal(root.querySelector('a'), null);
  assert.match(root.textContent, /expired/);
});

test('disconnect during a pending balance check suppresses late results and source reads', async t => {
  const start = Promise.withResolvers();
  const result = Promise.withResolvers();
  const { click, root, config, calls } = await fixture(t, {
    onCall() { start.resolve(); return result.promise; }
  });
  click();
  await start.promise;
  await disconnect(config);
  result.resolve();
  await sleep(0);
  assert.equal(root.childElementCount, 0);
  assert.ok(calls.every(([id]) => id === 8453));
});

const onArbitrum = {
  connected: arbitrum.id, source: { asset: arbAsset, decimals: 6 },
  override: { allowSourceChain: true }
};

test('a payer on Arbitrum can check a Base shortfall without changing networks', async t => {
  const { calls, root, check, config } = await fixture(t, {
    ...onArbitrum, override: { ...onArbitrum.override, mobileWallet: 'metamask' }
  });
  assert.deepEqual(calls, []);
  assert.equal(await check(), 'https://www.bitpont.com/bridge/arbitrum/usdc/base/usdc/#sourceToken');
  assert.match(root.textContent, /7 USDC needed/);
  assert.deepEqual(calls, [
    [8453, 'eth_chainId'], [8453, 'eth_getBlockByNumber'], [8453, 'eth_call'], [8453, 'eth_chainId'],
    [42161, 'eth_chainId'], [42161, 'eth_getBlockByNumber'], [42161, 'eth_getBalance'], [42161, 'eth_call'],
    [42161, 'eth_chainId']
  ]);
  assert.equal(getConnection(config).chainId, arbitrum.id);
  const mobile = walletLink(root);
  assert.equal(mobile.href, 'https://link.metamask.io/dapp/www.bitpont.com/bridge/arbitrum/usdc/base/usdc/#sourceToken');
  await switchChain(config, { chainId: base.id });
  assert.equal(root.childElementCount, 0);
  assert.equal(mobile.dispatchEvent(new root.ownerDocument.defaultView.Event('click', { cancelable: true })), false);
});

test('a source connection requires explicit consent, the same payer and native USDC terms', async t => {
  for (const change of [
    { override: {} }, { override: { allowSourceChain: 'true' } },
    { override: { ...onArbitrum.override, payer: recipient } },
    { source: {} }, { source: { asset: arbAsset } }, { source: { asset, decimals: 6 } },
    { source: { asset: arbAsset, decimals: 18 } },
    { source: { asset: arbAsset, decimals: 6, token: 'native' } }, { source: local }
  ]) {
    const { panel, calls } = await fixture(t, { ...onArbitrum, ...change });
    assert.equal(panel, undefined);
    assert.deepEqual(calls, []);
  }
});

test('a covered Base order skips the connected Arbitrum balance and RPC failures withhold the bridge', async t => {
  for (const change of [
    { paid: 25000000n }, { wrong: base.id }, { wrong: arbitrum.id },
    { gas: 0n }, { funds: 9999999n }, { blockAge: { [arbitrum.id]: 31000 } }
  ]) {
    const { check, calls } = await fixture(t, { ...onArbitrum, ...change });
    assert.equal(await check(), undefined);
    if (change.paid || change.wrong === base.id) assert.ok(calls.every(([id]) => id === base.id));
  }
});

test('switching from source to destination during a pending read drops the result', async t => {
  const pending = Promise.withResolvers();
  const started = Promise.withResolvers();
  const { config, root, click, calls } = await fixture(t, {
    ...onArbitrum, onCall() { started.resolve(); return pending.promise; }
  });
  click();
  await started.promise;
  await switchChain(config, { chainId: base.id });
  pending.resolve();
  await sleep(0);
  assert.equal(root.childElementCount, 0);
  assert.ok(calls.every(([id]) => id === base.id));
});

function challenge() {
  const network = 'eip155:8453';
  const amount = '250000';
  const resourceUrl = 'https://example.invalid/report';
  const invoice = { network, asset, amount, recipient, resourceUrl, accountId: 'private', expiresAt: Date.now() + 60000 };
  const selectedRequirements = {
    scheme: 'exact', network, asset, amount, payTo: recipient,
    maxTimeoutSeconds: 60, extra: { name: 'USD Coin', version: '2' }
  };
  const paymentRequired = {
    x402Version: 2, resource: { url: resourceUrl, description: 'Report', mimeType: 'text/plain' },
    accepts: [selectedRequirements]
  };
  return { invoice, context: { selectedRequirements, paymentRequired } };
}

function registerPreview(client, invoice, onAttempt) {
  client.register(invoice.network, {
    scheme: 'exact',
    findDefaultAsset(id, chain) {
      if (chain === invoice.network && id === asset) return { asset, decimals: 6, symbol: 'USDC' };
    },
    async createPaymentPayload() { onAttempt(); throw new Error('Unexpected payment'); }
  });
}

test('x402 client spend limits take precedence over a funding preview', async () => {
  const { invoice, context } = challenge();
  const client = new x402Client();
  let called = false;
  registerPreview(client, invoice, () => { called = true; });
  client.onBeforePaymentCreation(async () => {
    called = true;
    return { abort: true, reason: 'Unexpected preview' };
  });
  context.selectedRequirements.amount = '25000000';
  await assert.rejects(client.createPaymentPayload(context.paymentRequired), /spendControls\.maxAmountPerPayment/);
  assert.equal(called, false);
});

test('x402 preview checks the selected invoice before a Wagmi read and never creates a payment', async t => {
  const { invoice, context } = challenge();
  const client = new x402Client();
  let order, attempted = false;
  registerPreview(client, invoice, () => { attempted = true; });
  client.onBeforePaymentCreation(async selected => {
    order = wagmiX402Order(selected, invoice);
    return { abort: true, reason: 'Funding preview only' };
  });
  await assert.rejects(client.createPaymentPayload(context.paymentRequired), /Funding preview only/);
  assert.equal(attempted, false);
  assert.deepEqual(order, {
    network: invoice.network, asset, amount: invoice.amount, accountId: 'private', expiresAt: invoice.expiresAt
  });
  const { check, root, calls } = await fixture(t, { paid: 100000n, override: { order } });
  assert.deepEqual(calls, []);
  assert.equal(await check(), 'https://www.bitpont.com/bridge/arbitrum/usdc/base/usdc/#sourceToken');
  assert.match(root.textContent, /0\.15 USDC needed/);
  assert.equal(attempted, false);
});

test('rejects detached x402 offers, altered terms and unrelated resources', () => {
  const { invoice, context } = challenge();
  const copy = { ...context.selectedRequirements };
  assert.equal(wagmiX402Order({ ...context, selectedRequirements: copy }, invoice), undefined);
  for (const change of [
    { amount: '1' }, { decimals: 18 }, { recipient: payer }, { resourceUrl: 'https://example.invalid/another' },
    { network: 'eip155:42161', asset: arbAsset }, { expiresAt: Date.now() - 1 }
  ]) assert.equal(wagmiX402Order(context, { ...invoice, ...change }), undefined);
  for (const change of [{ scheme: 'upto' }, { maxTimeoutSeconds: 0 }, { payTo: null }, { asset: 'USDC' }]) {
    const data = challenge();
    Object.assign(data.context.selectedRequirements, change);
    assert.equal(wagmiX402Order(data.context, invoice), undefined);
  }
  for (const url of ['http://example.invalid/', 'https://user@example.invalid/', 'not a URL']) {
    context.paymentRequired.resource.url = url;
    assert.equal(wagmiX402Order(context, { ...invoice, resourceUrl: url }), undefined);
  }
});

test('rejects a previous network or payer session before any balance read', async t => {
  const exposed = [];
  for (const [kind, chosen, network] of [['swap', local, 'eip155:8453'], ['bridge', input, 'eip155:42161']]) {
    const source = { ...chosen, network, accountId: 'private' };
    for (const change of [{}, { network: 'eip155:1' }, { accountId: 'previous-checkout' }]) {
      const { check, calls, panel, root } = await fixture(t, {
        source: { ...source, ...change }, override: { mobileWallet: 'metamask' }
      });
      const url = panel && await check();
      const links = [...root.querySelectorAll('a')].map(a => a.href);
      if (!Object.keys(change).length) {
        assert.equal(url, kind === 'swap' ? 'https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace' :
          'https://www.bitpont.com/bridge/arbitrum/usdc/base/usdc/#sourceToken');
      } else if (panel || calls.length || links.length) exposed.push({kind,change,url});
    }
  }
  assert.deepEqual(exposed, []);
});

test('rejects source estimates for another payer before reading either network', async t => {
  for (const chosen of [local, input]) {
    const source = { ...chosen, payer: recipient };
    const { panel, check, calls } = await fixture(t, { source });
    assert.equal(panel && await check(), undefined);
    assert.deepEqual(calls, []);
  }
});

test('stops a swap or bridge if its estimate or invoice changes during a balance read', async t => {
  for (const chosen of [local, input]) {
    for (const field of ['accountId', 'payer', 'amount', 'invoice', 'chainId']) {
      const expiresAt = Date.now() + 60000;
      const source = { ...chosen, accountId: 'private', payer, expiresAt };
      const order = { network: 'eip155:8453', asset, amount: '25000000', accountId: 'private', expiresAt };
      const { check, calls, root } = await fixture(t, {
        override: { order, source, mobileWallet: 'metamask' },
        onCall() {
          if (field === 'invoice') order.amount = '26000000';
          else if (field === 'chainId') order.chainId = 42161;
          else source[field] = field === 'payer' ? recipient : field === 'amount' ? '1' : 'next';
        }
      });
      assert.equal(await check(), undefined);
      assert.equal(root.querySelectorAll('a').length, 0);
      assert.equal(calls.at(-1)[1], 'eth_call');
      assert.equal(calls.length, 3);
    }
  }
});

test('skip pending invoices, another payer or a replaced quote before any balance requests', async t => {
  for (const change of [
    o => { o.order.status = 'pending'; },
    o => { o.order.chainId = 42161; },
    o => { o.order.payer = recipient; },
    o => { o.source.reviewId = 'previous'; },
    o => { o.isCurrent = () => 'yes'; },
    o => { o.isCurrent = () => { throw new Error('Checkout unavailable'); }; }
  ]) {
    const expiresAt = Date.now() + 60000;
    const source = { ...input, expiresAt };
    const order = { network: 'eip155:8453', asset, amount: '25000000', accountId: 'private', reviewId: 'now', expiresAt };
    const override = { order, source };
    change(override);
    const { panel, calls } = await fixture(t, { override });
    assert.equal(panel, undefined);
    assert.deepEqual(calls, []);
  }
});

test('stop a discount or approval during the first balance read, including a copied invoice', async t => {
  for (const chosen of [local, input]) {
    for (const field of ['status', 'copy']) {
      const expiresAt = Date.now() + 60000;
      const order = { network: 'eip155:8453', asset, amount: '25000000', accountId: 'private', expiresAt };
      let current = true;
      const { check, calls } = await fixture(t, {
        override: { order, source: { ...chosen, expiresAt }, isCurrent: () => current },
        onCall() {
          if (field === 'status') order.status = 'approved';
          else current = false;
        }
      });
      assert.equal(await check(), undefined);
      assert.equal(calls.at(-1)[1], 'eth_call');
      assert.equal(calls.length, 3);
    }
  }
});

test('recheck direct and app links on click, middle-click or context menu without extra RPC', async t => {
  for (const action of ['click', 'auxclick', 'contextmenu']) {
    for (const mobile of [false, true]) {
      const expiresAt = Date.now() + 60000;
      const order = { network: 'eip155:8453', asset, amount: '25000000', accountId: 'private', expiresAt };
      const source = { ...(mobile ? local : input), expiresAt };
      const { check, root, calls } = await fixture(t, { override: { order, source, mobileWallet: 'metamask' } });
      assert.ok(await check());
      const link = root.querySelectorAll('a')[mobile ? 2 : 0];
      const count = calls.length;
      if (mobile) source.gasReserve = '1';
      else order.amount = '18000000';
      const event = new root.ownerDocument.defaultView.MouseEvent(action, { cancelable: true, button: 1 });
      assert.equal(link.dispatchEvent(event), false);
      assert.equal(root.querySelector('a'), null);
      assert.equal(calls.length, count);
    }
  }
});

const bnbSource = {
  chainId: 56, network: 'eip155:56', token: 'USDC', asset: peg, decimals: 18,
  amount: '8000000000000000001', gasReserve: '2000000000000000'
};
const onBnb = {
  connected: bsc.id, source: bnbSource, funds: BigInt(bnbSource.amount),
  gas: BigInt(bnbSource.gasReserve), override: { allowSourceChain: true }
};
const bnbMarket = 'https://www.bitpont.com/bridge/evm-56/usdc/base/usdc/#sourceToken';

test('a payer on BNB Smart Chain can check a Base invoice without switching networks', async t => {
  const { config, root, calls, panel, check } = await fixture(t, onBnb);
  assert.ok(panel);
  assert.deepEqual(calls, []);
  assert.equal(await check(), bnbMarket);
  assert.match(root.textContent, /7 USDC needed/);
  assert.match(root.textContent, /Binance-Peg USDC from BNB Smart Chain to USDC on Base/);
  assert.equal(root.querySelectorAll('a').length, 2);
  assert.deepEqual(calls, [
    [8453, 'eth_chainId'], [8453, 'eth_getBlockByNumber'], [8453, 'eth_call'], [8453, 'eth_chainId'],
    [56, 'eth_chainId'], [56, 'eth_getBlockByNumber'], [56, 'eth_getBalance'],
    [56, 'eth_call'], [56, 'eth_call'], [56, 'eth_chainId']
  ]);
  assert.equal(getConnection(config).chainId, bsc.id);
  await switchChain(config, { chainId: base.id });
  assert.equal(root.childElementCount, 0);
});

test('both wallet browsers use the BNB input and carry only the public market', async t => {
  for (const [mobileWallet, url] of [
    ['trust', 'https://link.trustwallet.com/open_url?coin_id=20000714&url=' + encodeURIComponent(bnbMarket)],
    ['metamask', 'https://link.metamask.io/dapp/' + bnbMarket.slice('https://'.length)]
  ]) {
    const { root, panel, check } = await fixture(t, { ...onBnb, connected: base.id, override: { mobileWallet } });
    assert.ok(panel);
    assert.equal(await check(), bnbMarket);
    const link = root.querySelectorAll('a')[2];
    assert.equal(link.href, url);
    assert.equal(link.rel, 'noopener noreferrer');
    root.querySelectorAll('button')[1].click();
    assert.equal(root.childElementCount, 0);
  }
});

test('require an explicit pegged contract and precision even with the wallet on Base', async t => {
  for (const connected of [bsc.id, base.id]) {
    for (const change of [
      { token: 'native' }, { asset: undefined }, { asset }, { asset: arbAsset },
      { decimals: undefined }, { decimals: 6 }, { decimals: '18' }, { network: 'eip155:1' },
      { accountId: 'other' }, { payer: recipient }, { amount: '0' }, { gasReserve: '0' }
    ]) {
      const { panel, calls } = await fixture(t, { ...onBnb, connected, source: { ...bnbSource, ...change } });
      assert.equal(panel, undefined);
      assert.deepEqual(calls, []);
    }
  }
  for (const override of [{}, { allowSourceChain: 'true' }]) {
    const { panel, calls } = await fixture(t, { ...onBnb, override });
    assert.equal(panel, undefined);
    assert.deepEqual(calls, []);
  }
});

test('restrict the pegged input to six-decimal native USDC orders on Base', async t => {
  for (const change of [
    { network: 'eip155:42161', asset: arbAsset }, { network: 'eip155:56', asset: peg },
    { decimals: 18 }, { asset: peg }
  ]) {
    const order = { network: 'eip155:8453', asset, amount: '25000000', accountId: 'private',
      expiresAt: Date.now() + 60000, ...change };
    const { panel, calls } = await fixture(t, { ...onBnb, override: { ...onBnb.override, order } });
    assert.equal(panel, undefined);
    assert.deepEqual(calls, []);
  }
});

test('check contract decimals at the pinned block and withhold the bridge on any short balance', async t => {
  for (const change of [
    { funds: onBnb.funds - 1n }, { gas: onBnb.gas - 1n }, { tokenDecimals: 6 },
    { tokenDecimals: 0 }, { tokenDecimals: null }, { wrong: bsc.id },
    { blockAge: { [bsc.id]: 31000 } }, { paid: 25000000n }
  ]) {
    const { panel, calls, check, root } = await fixture(t, { ...onBnb, ...change });
    assert.ok(panel);
    assert.equal(await check(), undefined);
    assert.equal(root.querySelector('a'), null);
    if (change.paid) assert.ok(calls.every(([id]) => id === base.id));
  }
});

test('a failed BNB decimals check can recover only on a fresh balance check', async t => {
  const options = { ...onBnb, tokenDecimals: 6 };
  const { panel, check, root } = await fixture(t, options);
  assert.ok(panel);
  assert.equal(await check(), undefined);
  options.tokenDecimals = 18;
  assert.equal(root.querySelector('a'), null);
  assert.equal(await check(), bnbMarket);
});

test('recheck payment and input precision before opening either BNB link', async t => {
  for (const action of ['click', 'auxclick', 'dragstart', 'contextmenu']) {
    for (const mobile of [false, true]) {
      const expiresAt = Date.now() + 60000;
      const order = { network: 'eip155:8453', asset, amount: '25000000', decimals: 6, accountId: 'private', expiresAt };
      const source = { ...bnbSource, expiresAt };
      const { panel, root, calls, check } = await fixture(t, {
        ...onBnb, override: { ...onBnb.override, order, source, mobileWallet: 'trust' }
      });
      assert.ok(panel);
      assert.equal(await check(), bnbMarket);
      const link = root.querySelectorAll('a')[mobile ? 2 : 0];
      const count = calls.length;
      if (mobile) source.decimals = 6;
      else order.decimals = 18;
      const event = new root.ownerDocument.defaultView.MouseEvent(action, { cancelable: true, button: 1 });
      assert.equal(link.dispatchEvent(event), false);
      assert.equal(root.querySelector('a'), null);
      assert.equal(calls.length, count);
    }
  }
});

test('disconnecting while checking the BNB token stops subsequent reads and links', async t => {
  const held = Promise.withResolvers();
  const started = Promise.withResolvers();
  const { panel, config, calls, click, root } = await fixture(t, {
    ...onBnb, onDecimals() { started.resolve(); return held.promise; }
  });
  assert.ok(panel);
  click();
  await started.promise;
  const count = calls.length;
  await disconnect(config);
  held.resolve();
  await sleep(5);
  assert.equal(root.childElementCount, 0);
  assert.equal(calls.length, count);
});

test('reject a stale RPC chain, changed contract or changed payer during the BNB read', async t => {
  for (const change of ['network', 'contract', 'payer']) {
    const source = { ...bnbSource, payer, expiresAt: Date.now() + 60000 };
    const options = {
      ...onBnb, override: { ...onBnb.override, source },
      onDecimals() {
        if (change === 'network') options.wrong = bsc.id;
        if (change === 'contract') source.asset = arbAsset;
        if (change === 'payer') source.payer = recipient;
      }
    };
    const { panel, check, root, calls } = await fixture(t, options);
    assert.ok(panel);
    assert.equal(await check(), undefined);
    assert.equal(root.querySelector('a'), null);
    assert.equal(calls.at(-1)[1], change === 'network' ? 'eth_chainId' : 'eth_call');
  }
});

test('selected USDC bridges to Base keep the source network and match the wallet link', async t => {
  for (const [chain, slug, asset, coin] of [
    [mainnet, 'ethereum', '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48', 60],
    [optimism, 'optimism', '0x0b2c639c533813f4aa9d7837caf62653d097ff85', 10000070],
    [polygon, 'polygon', '0x3c499c542cef5e3811e1192ce70d8cc03d5c3359', 966],
    [avalanche, 'avalanche', '0xb97ef9ef8734c71904d8002f8b6bc66dd9c48a6e', 10009000]
  ]) {
    const { root, check, config } = await fixture(t, {
      extraChain: chain, connected: chain.id, source: { chainId: chain.id, asset, decimals: 6 },
      override: { allowSourceChain: true, mobileWallet: 'trust' }
    });
    const market = 'https://www.bitpont.com/bridge/' + slug + '/usdc/base/usdc/#sourceToken';
    assert.equal(await check(), market);
    assert.equal(root.querySelector('a[href^="https://link.trustwallet.com/"]').href,
      'https://link.trustwallet.com/open_url?coin_id=' + coin + '&url=' + encodeURIComponent(market));
    assert.equal(getConnection(config).chainId, chain.id);
    await disconnect(config);
  }
});

test('invalidate market and app links when the invoice chain changes after the balance check', async t => {
  for (const chosen of [local, input]) {
    const expiresAt = Date.now() + 60000;
    const order = {network: 'eip155:8453', chainId: 8453, asset, amount: '25000000', accountId: 'private', expiresAt};
    const source = {...chosen, expiresAt};
    const {check, root, calls} = await fixture(t, {override: {order, source, mobileWallet: 'metamask'}});
    assert.ok(await check());
    const link = chosen === local ? walletLink(root) : root.querySelector('a');
    const count = calls.length;
    order.chainId = 42161;
    const event = new root.ownerDocument.defaultView.MouseEvent('contextmenu', {cancelable: true});
    assert.equal(link.dispatchEvent(event), false);
    assert.equal(root.querySelector('a'), null);
    assert.equal(calls.length, count);
  }
});
