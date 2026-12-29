import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewPayouts, readSafePayouts } from '../examples/usdc-funding/safe-payouts.mjs';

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
    ['base-eth', 'swap/base/eth/usdc/#swap-workspace']
  ]) {
    const result = reviewPayouts(batch(), { ...opts, source });
    assert.equal(result.url, 'https://www.bitpont.com/' + path);
    assert.equal(result.count, 2);
    assert.equal(result.totalUnits, '25000000');
    assert.equal(result.missingUnits, '7000000');
    assert.equal(result.state, 'shortfall');
    assert.ok(!JSON.stringify(result).includes(safeAddress));
  }
  for (const source of [undefined, 'https://example.net', 'base-usdc']) {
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
