import test from 'node:test';
import assert from 'node:assert/strict';
import { marketId, resolveMarket, tokensFor } from '../core/catalogue.mjs';
import { markets, reviewGasSource } from '../examples/usdc-funding/funding.mjs';

const native = '0x' + '0'.repeat(40);
const chains = markets.filter(m => m.native === 'ETH');
const [base, ethereum] = chains;
const accountId = 'private-session';
const other = '0x' + 'cd'.repeat(20);
const row = (m, asset, units) => ({ accountId, network: m.network, asset, units });
const gas = (m, wei, requiredWei) => ({ ...row(m, native, wei), requiredWei });
function fixture(to = base, from = ethereum, asset = native) {
  const order = { accountId, network: to.network, asset: to.asset, amount: '25000000', expiresAt: Date.now() + 60000 };
  const snapshot = {
    validUntil: Date.now() + 30000, usdc: row(to, to.asset, order.amount), gas: gas(to, '0', '12000000000000'),
    source: { network: from.network, asset, amount: '100', gas: gas(from, '120', '20'),
      usdc: row(from, from.asset, '100') }
  };
  return { order, snapshot };
}
const check = ({ order, snapshot }) => reviewGasSource(order, snapshot);

test('24 cross-chain ETH gas links match the local bridge catalogue and contain no payer or amount', async () => {
  const seen = new Set();
  for (const to of chains) for (const from of chains) {
    if (from === to) continue;
    for (const asset of [from.asset, native]) {
      const input = (await tokensFor('bridge', from.name.toLowerCase())).find(t => t.address === asset);
      const output = (await tokensFor('bridge', to.name.toLowerCase())).find(t => t.native);
      for (const [t, m] of [[input, from], [output, to]]) {
        assert.ok(t.reviewed && !t.flagged);
        assert.equal(t.chain, m.network.replace('eip155:', 'evm:'));
        assert.equal(t.decimals, t.native ? 18 : 6);
      }
      assert.equal(output.address, native);
      assert.equal(output.symbol, 'ETH');
      const fixtureData = fixture(to, from, asset);
      const result = check(fixtureData);
      assert.equal(result.state, 'shortfall');
      assert.equal(result.url, (await resolveMarket(marketId(input, output))).url + '#bridgeTicket');
      assert.equal(result.missingWei, '12000000000000');
      assert.equal(result.validUntil, fixtureData.snapshot.validUntil);
      assert.ok(!JSON.stringify(result).includes(accountId));
      fixtureData.snapshot.source.focusSourceToken = 'true';
      assert.equal(check(fixtureData).url, result.url);
      fixtureData.snapshot.source.focusSourceToken = true;
      const focus = from.network === 'eip155:42161' && to.network === 'eip155:8453';
      assert.equal(check(fixtureData).url, focus ? result.url.replace('#bridgeTicket', '#sourceToken') : result.url);
      seen.add(result.url);
    }
  }
  assert.equal(seen.size, 24);
});

test('one wei below, at and above the estimate using exact arithmetic', () => {
  const f = fixture();
  f.snapshot.gas.requiredWei = '9007199254740993';
  f.snapshot.gas.units = '9007199254740992';
  f.snapshot.usdc.asset = base.asset.replace('a', 'A');
  assert.equal(check(f).missingWei, '1');
  for (const value of ['9007199254740993', '9007199254740994']) {
    f.snapshot.gas.units = value;
    delete f.snapshot.source;
    assert.deepEqual(check(f), { state: 'covered', validUntil: f.snapshot.validUntil });
  }
});

test('require the active account and exact native and USDC identities on the requested network', () => {
  const weth = '0x4200000000000000000000000000000000000006';
  for (const key of ['gas', 'usdc']) {
    for (const override of [{ accountId: other }, { network: ethereum.network }, { asset: weth }, { asset: 'ETH' }]) {
      const f = fixture();
      Object.assign(f.snapshot[key], override);
      assert.deepEqual(check(f), { state: 'unknown' });
    }
  }
  for (const override of [{ accountId: '  ' }, { accountId: 1 }, { asset: ethereum.asset },
    { network: 'eip155:8453/' }, { network: 8453 }, { amount: '0' }]) {
    const f = fixture();
    Object.assign(f.order, override);
    assert.deepEqual(check(f), { state: 'unsupported' });
  }
  const f = fixture();
  f.snapshot.usdc.units = '24999999';
  assert.deepEqual(check(f), { state: 'payment-shortfall', validUntil: f.snapshot.validUntil });
});

test('unknown, unsafe and out of range balances never become known zero', () => {
  for (const bad of [null, undefined, -1, 0, 1n, '00', '1e6', '0x1', '1.2', '1 ', '1\n', (2n ** 256n).toString()]) {
    const f = fixture();
    f.snapshot.gas.units = bad;
    assert.deepEqual(check(f), { state: 'unknown' });
    assert.deepEqual(check({ ...f, order: { ...f.order, amount: bad } }), { state: 'unsupported' });
  }
  const f = fixture();
  f.snapshot.gas.requiredWei = '0';
  assert.deepEqual(check(f), { state: 'unknown' });
  delete f.snapshot.gas;
  assert.deepEqual(check(f), { state: 'unknown' });
});

test('earliest expiry governs, including checks at the deadline', () => {
  const f = fixture();
  f.snapshot.validUntil = Date.now();
  assert.deepEqual(check(f), { state: 'expired' });
  f.snapshot.validUntil = Date.now() + 90000;
  assert.equal(check(f).validUntil, f.order.expiresAt);
  f.order.expiresAt = Date.now();
  assert.deepEqual(check(f), { state: 'expired' });
  f.order.expiresAt = Date.now() + 60000;
  for (const bad of [null, undefined, '2000', NaN, Infinity, -1]) {
    f.snapshot.validUntil = bad;
    assert.deepEqual(check(f), { state: 'expired' });
  }
});

test('a later snapshot deadline cannot revive an expired source or destination read', () => {
  const f = fixture();
  for (const row of [f.snapshot.gas, f.snapshot.usdc, f.snapshot.source,
    f.snapshot.source.gas, f.snapshot.source.usdc]) {
    row.expiresAt = Date.now() + 10000;
    assert.equal(check(f).validUntil, row.expiresAt);
    for (const value of [Date.now(), 'stale', null]) {
      row.expiresAt = value;
      assert.deepEqual(check(f), { state: 'expired' });
    }
    delete row.expiresAt;
  }
});

test('gas warnings expire with the earliest supporting read, even without a route', () => {
  const f = fixture();
  const deadline = Date.now() + 5000;
  f.snapshot.usdc.expiresAt = deadline;
  delete f.snapshot.source;
  for (const [balance, state] of [['1', 'payment-shortfall'], [f.order.amount, 'check-source']]) {
    f.snapshot.usdc.units = balance;
    assert.deepEqual(check(f), { state, validUntil: deadline });
  }
  f.snapshot.usdc.expiresAt = Date.now();
  assert.deepEqual(check(f), { state: 'expired' });
});

test('reject same-chain inputs and insufficient native ETH after reserving source gas', () => {
  const blocked = f => assert.deepEqual(check(f), { state: 'check-source', validUntil: f.snapshot.validUntil });
  blocked(fixture(base, base));
  for (const override of [{ amount: '101' }, { amount: '0' }, { amount: 1 }, { network: 'eip155:10' },
    { asset: 'ETH' }, { gas: gas(ethereum, '120', '0') }, { gas: null }]) {
    const f = fixture();
    Object.assign(f.snapshot.source, override);
    blocked(f);
  }
  const f = fixture();
  delete f.snapshot.source;
  blocked(f);
});

test('source USDC needs its own confirmed token balance and a separate ETH gas budget', () => {
  const f = fixture(base, ethereum, ethereum.asset);
  const source = f.snapshot.source;
  source.gas.units = '20';
  assert.equal(check(f).state, 'shortfall');
  for (const [key, override] of [['usdc', { units: '99' }], ['usdc', { asset: base.asset }],
    ['usdc', { accountId: other }], ['gas', { accountId: other }], ['gas', { units: '19' }]]) {
    const copy = structuredClone(f);
    Object.assign(copy.snapshot.source[key], override);
    assert.deepEqual(check(copy), { state: 'check-source', validUntil: copy.snapshot.validUntil });
  }
  delete source.usdc;
  assert.deepEqual(check(f), { state: 'check-source', validUntil: f.snapshot.validUntil });
});

test('the gas review compares USDC in millionths and native ETH in wei', () => {
  for (const [field, decimals, state] of [
    ['order', 18, 'unsupported'], ['usdc', 18, 'unknown'], ['gas', 6, 'unknown'],
    ['source', 6, 'check-source'], ['source.gas', 6, 'check-source']
  ]) {
    const data = fixture();
    const entry = field === 'order' ? data.order : field.split('.').reduce((x, key) => x[key], data.snapshot);
    entry.decimals = decimals;
    assert.equal(check(data).state, state, field);
    assert.equal(check(data).url, undefined);
    entry.decimals = decimals === 6 ? 18 : 6;
    assert.equal(check(data).state, 'shortfall');
  }
  const data = fixture(base, ethereum, ethereum.asset);
  data.snapshot.source.usdc.decimals = 18;
  assert.equal(check(data).state, 'check-source');
  data.snapshot.source.usdc.decimals = 6;
  assert.equal(check(data).state, 'shortfall');
  data.snapshot.source.accountId = 'previous-session';
  assert.equal(check(data).state, 'check-source');
});

test('gas funding checks the chain of the payment and each required source read independently', () => {
  const data = fixture(base, ethereum, ethereum.asset);
  const { order, snapshot } = data;
  const { usdc, gas, source } = snapshot;
  const expected = check(data);
  assert.equal(expected.state, 'shortfall');
  for (const [entry, chain, state] of [
    [order, 8453, 'unsupported'], [usdc, 8453, 'unknown'], [gas, 8453, 'unknown'],
    [source, 1, 'check-source'], [source.gas, 1, 'check-source'], [source.usdc, 1, 'check-source']
  ]) {
    entry.chainId = chain === 1 ? 8453 : 1;
    const result = check(data);
    assert.equal(result.state, state);
    assert.equal(result.url, undefined);
    entry.chainId = chain;
    assert.deepEqual(check(data), expected);
  }
  gas.units = gas.requiredWei;
  source.chainId = 8453;
  assert.equal(check(data).state, 'covered');
  gas.chainId = 1;
  assert.equal(check(data).state, 'unknown');
});
