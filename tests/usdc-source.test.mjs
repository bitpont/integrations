import test from 'node:test';
import assert from 'node:assert/strict';
import { marketId, resolveMarket, tokensFor } from '../core/catalogue.mjs';
import { markets, reviewUsdcSource } from '../examples/usdc-funding/funding.mjs';

const [base, solana, ethereum] = markets;
const accountId = 'local-session-private';
const evmNative = '0x' + '0'.repeat(40);
const native = market => market.native === 'SOL' ? '1'.repeat(32) : evmNative;
const row = (market, asset, units) => ({ accountId, network: market.network, asset, units });

function fixture(to = base, from = ethereum, asset = from.asset) {
  const order = { ...row(to, to.asset, undefined), amount: '25100000', expiresAt: Date.now() + 60000 };
  const snapshot = {
    validUntil: Date.now() + 30000,
    usdc: row(to, to.asset, '25000000'),
    source: {
      network: from.network, asset, amount: '100',
      gas: { ...row(from, native(from), '120'), requiredUnits: '20' },
      usdc: row(from, from.asset, '100')
    }
  };
  return { order, snapshot };
}

const check = ({ order, snapshot }) => reviewUsdcSource(order, snapshot);

test('offers one reviewed market for each verified source across the seven wallets', async () => {
  const seen = new Set();
  for (const to of markets) for (const from of markets) {
    for (const asset of from === to ? [native(from)] : [from.asset, native(from)]) {
      const kind = from === to ? 'swap' : 'bridge';
      const [inputs, outputs] = await Promise.all([tokensFor(kind, from.name.toLowerCase()), tokensFor(kind, to.name.toLowerCase())]);
      const input = inputs.find(t => {
        if (asset !== native(from)) return t.address === asset;
        if (kind === 'swap' && from === solana) return t.address === 'So11111111111111111111111111111111111111112';
        return t.native;
      });
      const output = outputs.find(t => t.address === to.asset);
      assert.ok(input?.reviewed && output?.reviewed && !input.flagged && !output.flagged, JSON.stringify([kind, to.name, from.name, asset, input?.address, output?.address]));
      const data = fixture(to, from, asset);
      const result = check(data);
      assert.equal(result.state, 'shortfall', JSON.stringify([to.name, from.name, asset, result]));
      assert.equal(result.missingUnits, '100000');
      assert.equal(result.validUntil, data.snapshot.validUntil);
      const market = await resolveMarket(marketId(input, output));
      assert.equal(result.url, market.url + (kind === 'swap' ? '#swap-workspace' : '#bridgeTicket'));
      data.snapshot.source.focusSourceToken = 'true';
      assert.equal(check(data).url, result.url);
      data.snapshot.source.focusSourceToken = true;
      const focusToken = [
        'https://www.bitpont.com/bridge/ethereum/usdc/base/usdc/',
        'https://www.bitpont.com/bridge/arbitrum/usdc/base/usdc/',
        'https://www.bitpont.com/bridge/optimism/usdc/base/usdc/',
        'https://www.bitpont.com/bridge/avalanche/usdc/base/usdc/',
        'https://www.bitpont.com/bridge/polygon/usdc/base/usdc/'
      ].includes(market.url);
      assert.equal(check(data).url, focusToken ? market.url + '#sourceToken' : result.url);
      assert.ok(!JSON.stringify(result).includes(accountId));
      assert.equal(new URL(result.url).search, '');
      seen.add(result.url);
    }
  }
  assert.equal(seen.size, 91);
});

test('each native source covers the input and gas in its own atomic units', () => {
  for (const from of [ethereum, solana]) {
    const data = fixture(base, from, native(from));
    for (const balance of ['119', '120', '121']) {
      data.snapshot.source.gas.units = balance;
      assert.equal(check(data).state, balance === '119' ? 'check-source' : 'shortfall');
    }
    data.snapshot.source.gas.units = '9007199254740992';
    data.snapshot.source.amount = '9007199254740993';
    assert.equal(check(data).state, 'check-source');
  }
});

test('a USDC bridge requires both independently sufficient balances', () => {
  const data = fixture();
  data.snapshot.source.gas.units = '20';
  assert.equal(check(data).state, 'shortfall');
  for (const [which, amount] of [['usdc', '99'], ['gas', '19']]) {
    const row = data.snapshot.source[which];
    const previous = row.units;
    row.units = amount;
    assert.equal(check(data).state, 'check-source');
    row.units = previous;
  }
  assert.equal(check(fixture(base, base)).state, 'check-source');
});

test('missing or mismatched account, network, or asset never yields a link', () => {
  for (const kind of ['usdc', 'source.gas', 'source.usdc']) {
    for (const [field, value] of [['accountId', 'other'], ['network', 'eip155:5'], ['asset', 'fake'], ['units', '0x100']]) {
      const data = fixture();
      const row = kind.split('.').reduce((value, key) => value[key], data.snapshot);
      row[field] = value;
      const result = check(data);
      assert.equal(result.state, kind === 'usdc' ? 'unknown' : 'check-source');
      assert.equal(result.url, undefined);
    }
  }
  const data = fixture();
  delete data.snapshot.usdc;
  assert.equal(check(data).state, 'unknown');
  assert.equal(reviewUsdcSource({ ...data.order, asset: 'USDC' }, data.snapshot).state, 'unsupported');
});

test('expiry applies to the order, the combined snapshot and each relevant read', () => {
  const data = fixture();
  data.snapshot.source.usdc.expiresAt = Date.now() + 3000;
  assert.equal(check(data).validUntil, data.snapshot.source.usdc.expiresAt);
  for (const kind of ['usdc', 'source', 'source.gas', 'source.usdc']) {
    const copy = fixture();
    kind.split('.').reduce((value, key) => value[key], copy.snapshot).expiresAt = Date.now() - 1;
    assert.deepEqual(check(copy), { state: 'expired' });
  }
  data.order.expiresAt = Date.now() - 1;
  assert.deepEqual(check(data), { state: 'expired' });
});

test('a fresh covered balance only removes the funding offer', () => {
  const data = fixture();
  assert.equal(check(data).state, 'shortfall');
  delete data.snapshot.source;
  data.snapshot.usdc.units = data.order.amount;
  assert.deepEqual(check(data), { state: 'covered', validUntil: data.snapshot.validUntil });
});
