import test from 'node:test';
import assert from 'node:assert/strict';
import { markets, reviewUsdcSource } from '../examples/usdc-funding/funding.mjs';
import { erc20PaymentOrder } from '../examples/usdc-funding/erc20-request.mjs';
import { thirdwebFundingReader } from '../examples/usdc-funding/thirdweb.mjs';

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
