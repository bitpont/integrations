import test from 'node:test';
import assert from 'node:assert/strict';
import { destination, sources, projectBtcpayUsdcInvoice, reviewBtcpayFunding, reviewBtcpayCheckout } from '../examples/btcpay/funding.mjs';

const now = 1798624800000;
const invoice = Object.freeze({ status: 'open', currency: 'USDC', network: 'base',
  asset: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', amount: '25.00',
  accountId: 'merchant-account-123', expiresAt: now + 30000 });
const destinationBalance = { accountId: invoice.accountId, network: destination.network,
  asset: destination.asset, units: '18000000', expiresAt: now + 10000 };
const arbitrumSource = { accountId: invoice.accountId, network: 'arbitrum',
  asset: sources.find(source => source.id === 'arbitrum-usdc').asset,
  units: '10000000', gasReady: true, expiresAt: now + 20000 };

test('projects a trusted invoice and preserves exact amount', () => {
  const order = projectBtcpayUsdcInvoice(invoice, now);
  assert.equal(order.amount, 25000000n);
  assert.equal(order.accountId, invoice.accountId);
  assert.equal(projectBtcpayUsdcInvoice({ ...invoice, asset: '0x' + '1'.repeat(40) }, now), undefined);
});

test('reports the net shortfall and selected Arbitrum market without invoice data', () => {
  const result = reviewBtcpayFunding(invoice, { destination: destinationBalance, source: arbitrumSource }, 'arbitrum-usdc', now);
  assert.equal(result.state, 'shortfall');
  assert.equal(result.missingUnits, '7000000');
  assert.equal(result.validUntil, now + 10000);
  assert.equal(result.url, 'https://www.bitpont.com/bridge/arbitrum/usdc/base/usdc/#bridgeTicket');
  assert.equal(result.url.includes(invoice.accountId), false);
  assert.equal(result.url.includes(invoice.amount), false);
});

test('does not show a route before a source is selected or when destination is covered', () => {
  const pending = reviewBtcpayFunding(invoice, { destination: destinationBalance }, undefined, now);
  assert.equal(pending.state, 'shortfall');
  assert.equal(pending.url, undefined);
  const covered = reviewBtcpayFunding(invoice, { destination: { ...destinationBalance, units: '25000000' } }, 'arbitrum-usdc', now);
  assert.deepEqual(covered, { state: 'covered' });
});

test('rejects stale, mismatched and unready balances', () => {
  assert.equal(projectBtcpayUsdcInvoice({ ...invoice, expiresAt: now }, now), undefined);
  const mismatch = reviewBtcpayFunding(invoice, { destination: { ...destinationBalance, asset: '0x' + '2'.repeat(40) }, source: arbitrumSource }, 'arbitrum-usdc', now);
  assert.equal(mismatch.state, 'balance-unknown');
  const unready = reviewBtcpayFunding(invoice, { destination: destinationBalance, source: { ...arbitrumSource, gasReady: false } }, 'arbitrum-usdc', now);
  assert.equal(unready.state, 'check-source');
  const stale = reviewBtcpayFunding(invoice, { destination: { ...destinationBalance, expiresAt: now }, source: arbitrumSource }, 'arbitrum-usdc', now);
  assert.equal(stale.state, 'balance-unknown');
});

test('a verified zero Base balance shows the full shortfall for each supported source', () => {
  const destination = { ...destinationBalance, units: '0' };
  assert.deepEqual(sources.map(s => s.id), [
    'base-eth', 'ethereum-usdc', 'arbitrum-usdc', 'optimism-usdc', 'polygon-usdc', 'solana-usdc', 'avalanche-usdc', 'bnb-usdc'
  ]);
  for (const { id, network, asset, url } of sources) {
    const amount = id === 'bnb-usdc' ? { chainId: 56, decimals: 18, units: '50000000000000000000' } : { units: '50000000' };
    const source = { ...arbitrumSource, network, asset, ...amount };
    const result = reviewBtcpayFunding(invoice, { destination, source }, id, now);
    assert.equal(result.state, 'shortfall');
    assert.equal(result.missingUnits, '25000000');
    assert.equal(result.url, url);
    assert.equal(JSON.stringify(result).split('https://').length, 2);
    for (const change of [{ units: '0' }, { accountId: 'other' }, { expiresAt: now }, { gasReady: false }]) {
      const bad = reviewBtcpayFunding(invoice, { destination, source: { ...source, ...change } }, id, now);
      assert.equal(bad.state, 'check-source');
      assert.equal(JSON.stringify(bad).includes('https://'), false);
    }
  }
});

test('the picker carries only choices and never outlives the checked balance', () => {
  const snapshot = { destination: destinationBalance };
  const pending = reviewBtcpayFunding(invoice, snapshot, undefined, now);
  assert.deepEqual(pending.options, sources.map(({ id, label }) => ({ id, label })));
  assert.equal(pending.validUntil, destinationBalance.expiresAt);
  const retry = reviewBtcpayFunding(invoice, snapshot, 'arbitrum-usdc', now);
  assert.equal(retry.state, 'check-source');
  assert.equal(retry.validUntil, destinationBalance.expiresAt);
  const source = { ...arbitrumSource, expiresAt: now + 1 };
  const ready = reviewBtcpayFunding(invoice, { ...snapshot, source }, 'arbitrum-usdc', now);
  assert.equal(ready.validUntil, now + 1);
  assert.equal(reviewBtcpayFunding(invoice, { ...snapshot, source }, 'arbitrum-usdc', now + 1).url, undefined);
  const early = { ...invoice, expiresAt: now + 2 };
  assert.equal(reviewBtcpayFunding(early, snapshot, '', now).validUntil, early.expiresAt);
  assert.equal(reviewBtcpayFunding(invoice, snapshot, '', pending.validUntil).state, 'balance-unknown');
});

test('invalid amounts and clocks cannot be interpreted as a funded or empty wallet', () => {
  const snapshot = { destination: destinationBalance, source: arbitrumSource };
  for (const units of [null, undefined, 0, '00', ' 0', '-1', '0.0', '1e6', '1'.repeat(79), String(1n << 256n)]) {
    const destination = { ...destinationBalance, units };
    assert.deepEqual(reviewBtcpayFunding(invoice, { ...snapshot, destination }, '', now), { state: 'balance-unknown' });
    const source = { ...arbitrumSource, units };
    assert.equal(reviewBtcpayFunding(invoice, { ...snapshot, source }, 'arbitrum-usdc', now).url, undefined);
  }
  for (const clock of [null, NaN, -1, 0.5, '0', Infinity]) {
    assert.equal(projectBtcpayUsdcInvoice(invoice, clock), undefined);
  }
  for (const amount of ['0', '0.0000001', '9'.repeat(73)]) {
    assert.equal(projectBtcpayUsdcInvoice({ ...invoice, amount }, now), undefined);
  }
  assert.equal(projectBtcpayUsdcInvoice({ ...invoice, amount: '0.000001' }, now).amount, 1n);
  const solana = sources.find(s => s.network === 'solana');
  const source = { ...arbitrumSource, network: 'solana', asset: solana.asset, units: String(1n << 64n) };
  assert.equal(reviewBtcpayFunding(invoice, { ...snapshot, source }, solana.id, now).url, undefined);
});

test('only native Avalanche C-Chain USDC can fund a verified Base gap from Avalanche', () => {
  const id = 'avalanche-usdc';
  const native = '0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E';
  const source = { ...arbitrumSource, network: 'avalanche', asset: native, units: '8000000', expiresAt: now + 3000 };
  const review = (change = {}, order = invoice) =>
    reviewBtcpayFunding(order, { destination: destinationBalance, source: { ...source, ...change } }, id, now);
  const ready = review();
  assert.equal(ready.state, 'shortfall');
  assert.equal(ready.missingUnits, '7000000');
  assert.equal(ready.validUntil, source.expiresAt);
  assert.equal(ready.url, 'https://www.bitpont.com/bridge/avalanche/usdc/base/usdc/#bridgeTicket');
  assert.equal(review({ asset: native.toLowerCase() }).url, ready.url);
  assert.match(ready.label, /Avalanche C-Chain/);
  assert.ok(ready.options.every(item => !item.url));
  for (const change of [{ asset: 'USDC.e' }, { asset: destination.asset }, { asset: 'native' },
    { network: 'ethereum' }, { units: '0' }, { gasReady: false }, { accountId: 'other' },
    { expiresAt: now }]) {
    const blocked = review(change);
    assert.equal(blocked.state, 'check-source');
    assert.equal(blocked.url, undefined);
  }
  for (const change of [{status: 'pending'}, {status: 'paid'}, { expiresAt: now }, { amount: '18' }]) {
    assert.equal(review({}, { ...invoice, ...change }).url, undefined);
  }
});

test('Binance-Peg USDC funds a Base shortfall only with verified BNB Smart Chain balances', () => {
  const id = 'bnb-usdc';
  const source = { ...arbitrumSource, network: 'evm-56', chainId: 56, decimals: 18,
    asset: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d', units: '8000000000000000000', expiresAt: now + 3000 };
  const review = (change = {}, order = invoice, balance = destinationBalance) =>
    reviewBtcpayFunding(order, { destination: balance, source: { ...source, ...change } }, id, now);
  const ready = review();
  assert.equal(ready.state, 'shortfall');
  assert.equal(ready.missingUnits, '7000000');
  assert.equal(ready.validUntil, source.expiresAt);
  assert.equal(ready.url, 'https://www.bitpont.com/bridge/evm-56/usdc/base/usdc/#bridgeTicket');
  assert.match(ready.label, /Binance-Peg USDC from BNB Smart Chain/);
  assert.equal(ready.options.filter(s => s.id === id).length, 1);
  assert.equal(JSON.stringify(ready).includes(invoice.accountId), false);
  assert.equal(JSON.stringify(ready).includes(source.units), false);
  assert.equal(review({ units: '1000000000000' }).url, ready.url);
  for (const change of [
    { asset: 'USDC' }, { asset: destination.asset }, { network: 'base' }, { chainId: 1 }, { chainId: '56' },
    { chainId: undefined }, { decimals: undefined }, { decimals: 6 }, { decimals: '18' },
    { units: '8000000' }, { units: '999999999999' }, { units: String(1n << 256n) },
    { gasReady: false }, { accountId: 'other' }, { expiresAt: now }
  ]) {
    const denied = review(change);
    assert.equal(denied.state, 'check-source');
    assert.equal(denied.url, undefined);
  }
  for (const change of [{ network: 'evm-56' }, { asset: source.asset }, { chainId: 56 }, { decimals: 18 }]) {
    assert.equal(review({}, { ...invoice, ...change }).state, 'unsupported');
    assert.equal(review({}, invoice, { ...destinationBalance, ...change }).state, 'balance-unknown');
  }
  assert.equal(review({}, invoice, { ...destinationBalance, units: '25000000' }).state, 'covered');
  assert.equal(review({}, { ...invoice, status: 'paid' }).state, 'unsupported');
});

const sourceTerms = [
  ['base-eth', 8453, 18], ['ethereum-usdc', 1, 6], ['arbitrum-usdc', 42161, 6],
  ['optimism-usdc', 10, 6], ['polygon-usdc', 137, 6], ['solana-usdc', undefined, 6],
  ['avalanche-usdc', 43114, 6], ['bnb-usdc', 56, 18]
];

for (const [id, chainId, decimals] of sourceTerms) {
  test(id + ' rejects conflicting network and precision without losing the verified Base gap', () => {
    const market = sources.find(item => item.id === id);
    const balance = { ...arbitrumSource, network: market.network, asset: market.asset,
      units: decimals === 6 ? '10000000' : '10000000000000000' };
    const review = fields => reviewBtcpayFunding(invoice,
      { destination: destinationBalance, source: { ...balance, ...fields } }, id, now);
    const terms = chainId === undefined ? { decimals } : { chainId, decimals };
    assert.equal(review(terms).url, market.url);
    for (const fields of [{}, { chainId }, { decimals }]) {
      // Only BNB requires both fields. The original snapshots remain usable elsewhere.
      assert.equal(review(fields).url, id === 'bnb-usdc' ? undefined : market.url);
    }
    for (const change of [
      { chainId: chainId === 1 ? 8453 : 1 }, { chainId: String(chainId) }, { chainId: null },
      { decimals: decimals === 6 ? 18 : 6 }, { decimals: String(decimals) }, { decimals: null }
    ]) {
      const blocked = review({ ...terms, ...change });
      assert.equal(blocked.state, 'check-source', JSON.stringify(change));
      assert.equal(blocked.missingUnits, '7000000');
      assert.doesNotMatch(JSON.stringify(blocked), /https?:/);
    }
  });
}

test('the published source list distinguishes native amounts, bridged precision and Solana mints', () => {
  assert.deepEqual(sources.map(({ id, chainId, decimals }) => [id, chainId, decimals]), sourceTerms);
});

test('each checkout recheck uses current reads and drops the market when source terms change', () => {
  const expiresAt = Date.now() + 30000;
  const order = { ...invoice, expiresAt };
  const base = { ...destinationBalance, expiresAt };
  const source = { ...arbitrumSource, chainId: 42161, decimals: 6, expiresAt };
  const read = (balances, current = order) =>
    reviewBtcpayCheckout(current, balances, 'arbitrum-usdc').result;
  const ready = () => read({ destination: base, source });
  for (const [snapshot, state] of [
    [undefined, 'balance-unknown'], [{ source }, 'balance-unknown'],
    [{ destination: base }, 'check-source'],
    [{ destination: base, source: { ...source, chainId: 1 } }, 'check-source'],
    [{ destination: base, source: { ...source, decimals: 18 } }, 'check-source'],
    [{ destination: base, source: { ...source, expiresAt: 0 } }, 'check-source'],
    [{ destination: { ...base, units: '25000000' }, source }, 'covered']
  ]) {
    const first = read(snapshot);
    assert.equal(first.state, state);
    assert.equal(first.url, undefined);
    assert.equal(ready().url, 'https://www.bitpont.com/bridge/arbitrum/usdc/base/usdc/#bridgeTicket');
    assert.deepEqual(read(snapshot), first);
  }
  assert.equal(ready().missingUnits, '7000000');
  assert.deepEqual(read({ destination: base, source }, { ...order, status: 'paid' }), { state: 'unsupported' });
});
