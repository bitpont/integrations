import test from 'node:test';
import assert from 'node:assert/strict';
import { markets, reviewUsdcSource } from '../examples/usdc-funding/funding.mjs';
import { solanaPayOrder } from '../examples/usdc-funding/solana-pay.mjs';

const sol = markets.find(m => m.native === 'SOL');
const polygon = markets.find(m => m.name === 'Polygon');
const recipient = '6'.repeat(44);
const accountId = 'local-session';
const mint = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const uri = (amount = '25.000001') => 'solana:' + recipient + '?amount=' + amount + '&spl-token=' + mint;
const checkout = () => ({
  network: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp', asset: mint,
  accountId, recipient, amount: '25000001', expiresAt: Date.now() + 60000
});

test('maps exact six-decimal amounts and strips payment metadata', () => {
  const request = uri() + '&reference=' + '7'.repeat(44) + '&reference=' + '8'.repeat(44) +
    '&memo=private&message=hello&label=shop';
  const terms = { ...checkout(), privateNote: 'local' };
  const order = solanaPayOrder(request, terms);
  assert.deepEqual(order, { network: sol.network, asset: mint, amount: '25000001',
    accountId, expiresAt: terms.expiresAt });
  for (const [shown, amount] of [
    ['25', '25000000'], ['25.1', '25100000'], ['0.000001', '1'],
    ['18446744073709.551615', '18446744073709551615']
  ]) assert.equal(solanaPayOrder(uri(shown), { ...terms, amount })?.amount, amount);
  assert.equal(solanaPayOrder(uri('18446744073709.551616'),
    { ...terms, amount: '18446744073709551616' }), undefined);
  assert.equal(solanaPayOrder(uri('0'), { ...terms, amount: '0' }), undefined);
});

test('declines ambiguous requests, unrelated tokens and stale or changed checkouts', () => {
  const terms = checkout();
  for (const bad of [null, {}, 'solana:https%3A%2F%2Fexample.invalid', 'solana:' + recipient,
    uri().split('&')[0], uri().replace(mint, mint.toLowerCase()), uri().replace(recipient, '7'.repeat(44)),
    uri() + '&%61mount=25.000001', uri() + '&spl-token=' + mint, uri() + '#fragment',
    uri() + '&cluster=devnet', uri() + '&message=' + 'a'.repeat(4100),
    ...['', '025.000001', '25.0000010', '25.000001e0', '+25.000001', '2\t5.000001',
      '25.000001%0A', '-25.000001', '25.000002'].map(uri)
  ]) assert.equal(solanaPayOrder(bad, terms), undefined);
  for (const change of [{ network: 'devnet' }, { asset: polygon.asset }, { amount: 25000001 },
    { accountId: '' }, { expiresAt: Date.now() }, { recipient: undefined }]) {
    assert.equal(solanaPayOrder(uri(), { ...terms, ...change }), undefined);
  }
  assert.equal(solanaPayOrder(uri(), undefined), undefined);
});

test('offers one fixed market only for a verified shortfall and a funded source', () => {
  const order = solanaPayOrder(uri(), checkout());
  const usdc = { accountId, network: sol.network, asset: mint, units: '18000000' };
  const source = { network: sol.network, asset: '1'.repeat(32), amount: '200000000',
    gas: { accountId, network: sol.network, asset: '1'.repeat(32),
      units: '210000000', requiredUnits: '10000000' } };
  const snapshot = { usdc, source, validUntil: Date.now() + 15000 };
  const review = () => reviewUsdcSource(order, snapshot);
  assert.equal(review().missingUnits, '7000001');
  assert.equal(review().url, 'https://www.bitpont.com/swap/sol/usdc/#swap-workspace');
  source.gas.units = '209999999';
  assert.equal(review().url, undefined);
  snapshot.source = { network: polygon.network, asset: polygon.asset, amount: '10000000',
    gas: { accountId, network: polygon.network, asset: '0x' + '0'.repeat(40),
      units: '2000000000000000000', requiredUnits: '1000000000000000000' },
    usdc: { accountId, network: polygon.network, asset: polygon.asset, units: '10000000' } };
  assert.equal(review().url, 'https://www.bitpont.com/bridge/polygon/usdc/solana/usdc/#bridgeTicket');
  usdc.units = order.amount;
  assert.equal(review().state, 'covered');
  assert.equal(review().url, undefined);
  usdc.units = '0';
  usdc.accountId = 'different-wallet';
  assert.equal(review().url, undefined);
  usdc.accountId = accountId;
  snapshot.validUntil = Date.now();
  assert.equal(review().url, undefined);
});

test('keep a Binance-Peg input in 18 decimals and the Solana payment gap in 6', () => {
  const order = solanaPayOrder(uri(), checkout());
  const token = { network: 'eip155:56', asset: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d', decimals: 18 };
  const amount = '250000000000000000000';
  const source = {
    ...token, amount,
    usdc: { ...token, accountId, units: amount },
    gas: { network: token.network, accountId, asset: '0x' + '0'.repeat(40),
      units: '1000000000000000', requiredUnits: '1000000000000000' }
  };
  const usdc = { accountId, network: sol.network, asset: mint, units: '18000000' };
  const review = () => reviewUsdcSource(order, { usdc, source, validUntil: Date.now() + 15000 });
  assert.equal(review().missingUnits, '7000001');
  assert.equal(review().url, 'https://www.bitpont.com/bridge/evm-56/usdc/solana/usdc/#bridgeTicket');
  source.usdc.units = '249999999999999999999';
  assert.equal(review().url, undefined);
  source.usdc.units = amount;
  source.decimals = 6;
  assert.equal(review().url, undefined);
});
