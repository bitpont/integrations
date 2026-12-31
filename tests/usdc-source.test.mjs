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

const peg = { network: 'eip155:56', native: 'BNB', asset: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d' };

function fromBnb(to = base) {
  const data = fixture(to, peg);
  data.order.amount = '25010000';
  data.snapshot.usdc.units = '18010000';
  const { source } = data.snapshot;
  source.usdc.units = source.amount = '8000000000000000000';
  source.usdc.decimals = source.decimals = 18;
  source.gas.units = source.gas.requiredUnits = '2000000000000000';
  return data;
}

test('offer only the reviewed Binance-Peg USDC to Base USDC market for a verified gap', async () => {
  const data = fromBnb();
  const result = check(data);
  assert.equal(result.state, 'shortfall');
  assert.equal(result.missingUnits, '7000000');
  assert.equal(result.label, 'Bridge Binance-Peg USDC from BNB Smart Chain to USDC on Base');
  assert.equal(result.url, 'https://www.bitpont.com/bridge/evm-56/usdc/base/usdc/#sourceToken');
  assert.ok(!JSON.stringify(result).includes(accountId));
  const [input, output] = await Promise.all([[peg, 'evm-56', 18], [base, 'base', 6]].map(async ([token, network, decimals]) => {
    const item = (await tokensFor('bridge', network)).find(t => t.address === token.asset);
    assert.ok(item?.reviewed && !item.flagged && item.decimals === decimals);
    return item;
  }));
  assert.equal(result.url, (await resolveMarket(marketId(input, output))).url + '#sourceToken');
});

test('one atomic unit short on either BNB Chain balance prevents the offer', () => {
  for (const key of ['usdc', 'gas']) {
    const data = fromBnb();
    const row = data.snapshot.source[key];
    assert.ok(check(data).url);
    row.units = String(BigInt(row.units) - 1n);
    assert.equal(check(data).url, undefined);
  }
});

test('reject contradictory precision, identities, missing costs and switched accounts', () => {
  for (const [path, patch] of [
    ['order', { decimals: 18 }], ['snapshot.usdc', { decimals: 18 }],
    ['snapshot.usdc', { asset: peg.asset }], ['snapshot.source', { asset: evmNative }],
    ['snapshot.source', { decimals: 6 }], ['snapshot.source', { accountId: 'other' }],
    ['snapshot.source.usdc', { decimals: undefined }], ['snapshot.source.usdc', { asset: base.asset }],
    ['snapshot.source.usdc', { accountId: 'other' }], ['snapshot.source.gas', { requiredUnits: '0' }],
    ['snapshot.source.gas', { requiredUnits: undefined }], ['snapshot.source.gas', { accountId: 'other' }],
    ['snapshot.source.gas', { decimals: 6 }], ['snapshot.source.gas', { network: base.network }],
    ['snapshot.source.gas', { asset: peg.asset }]
  ]) {
    const data = fromBnb();
    Object.assign(path.split('.').reduce((value, key) => value[key], data), patch);
    assert.equal(check(data).url, undefined, path + ' ' + JSON.stringify(patch));
  }
});

test('respect the earliest BNB read expiry and remove the link when Base USDC covers the order', () => {
  const data = fromBnb();
  const { gas } = data.snapshot.source;
  gas.expiresAt = Date.now() + 5000;
  assert.equal(check(data).validUntil, gas.expiresAt);
  data.snapshot.usdc.units = data.order.amount;
  assert.deepEqual(check(data), { state: 'covered', validUntil: gas.expiresAt });
  data.snapshot.usdc.units = '0';
  gas.expiresAt = Date.now();
  assert.deepEqual(check(data), { state: 'expired' });
});

test('Binance-Peg USDC remains source only and funds all seven native USDC markets', () => {
  assert.equal(check(fromBnb(solana)).url, 'https://www.bitpont.com/bridge/evm-56/usdc/solana/usdc/#bridgeTicket');
  for (const other of markets.slice(2)) {
    const data = fromBnb(other);
    assert.equal(check(data).url, `https://www.bitpont.com/bridge/evm-56/usdc/${other.name.toLowerCase()}/usdc/#bridgeTicket`);
    data.snapshot.source.gas.units = '0';
    assert.equal(check(data).state, 'check-source');
  }
  assert.equal(check(fromBnb(peg)).state, 'unsupported');
});

test('do not report a covered payment from a mismatched USDC precision', () => {
  for (const to of markets) {
    const data = fromBnb(to);
    data.snapshot.usdc.units = data.order.amount;
    assert.equal(check(data).state, 'covered');
    data.snapshot.usdc.decimals = 18;
    assert.equal(check(data).state, 'unknown');
    data.snapshot.usdc.decimals = 6;
    data.order.decimals = 18;
    assert.equal(check(data).state, 'unsupported');
    data.order.decimals = 6;
    assert.equal(check(data).state, 'covered');
  }
});

test('all Binance-Peg routes require consistent source identity and BNB units', () => {
  for (const to of markets) {
    const data = fromBnb(to);
    const { source } = data.snapshot;
    source.accountId = 'different-wallet';
    assert.equal(check(data).state, 'check-source');
    source.accountId = accountId;
    source.gas.decimals = 6;
    assert.equal(check(data).state, 'check-source');
    source.gas.decimals = 18;
    assert.equal(check(data).state, 'shortfall');
  }
});

test('a conflicting chain cannot establish USDC coverage or a payment shortfall', () => {
  for (const to of markets) {
    const data = fixture(to, to === base ? ethereum : base);
    const { order, snapshot } = data;
    const chainId = to === base ? 1 : 8453;
    for (const units of ['0', order.amount]) {
      const expected = units === '0' ? 'shortfall' : 'covered';
      snapshot.usdc.units = units;
      assert.equal(check(data).state, expected);
      assert.deepEqual(reviewUsdcSource({...order, chainId}, snapshot), {state: 'unsupported'});
      const usdc = {...snapshot.usdc, chainId};
      assert.deepEqual(reviewUsdcSource(order, {...snapshot, usdc}), {state: 'unknown'});
    }
  }
});

test('each token input and its native gas reserve belong to the selected source chain', () => {
  for (const [data, chainId] of [[fixture(), 1], [fixture(base, solana), undefined],
    [fromBnb(), 56], [fromBnb(solana), 56]]) {
    const {source} = data.snapshot;
    const expected = check(data);
    assert.equal(expected.state, 'shortfall');
    for (const read of [source, source.gas, source.usdc]) {
      read.chainId = 8453;
      assert.deepEqual(check(data), {state: 'check-source', validUntil: data.snapshot.validUntil});
      read.chainId = chainId;
      assert.deepEqual(check(data), expected);
    }
  }
  const swap = fixture(base, base, evmNative);
  swap.snapshot.source.gas.chainId = 1;
  assert.equal(check(swap).state, 'check-source');
  swap.snapshot.source.gas.chainId = 8453;
  assert.equal(check(swap).url, 'https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace');
});
