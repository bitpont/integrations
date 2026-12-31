import test from 'node:test';
import assert from 'node:assert/strict';
import { markets, reviewUsdcSource } from '../examples/usdc-funding/funding.mjs';
import { solanaPayOrder, solanaPayReview } from '../examples/usdc-funding/solana-pay.mjs';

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

test('checks recipient byte length even when the trusted terms and QR agree', () => {
  const match = recipient => solanaPayOrder(
    'solana:' + recipient + '?amount=25.000001&spl-token=' + mint, { ...checkout(), recipient });
  // These pass a 32–44-character alphabet check but decode to 23 and 33 bytes.
  for (const bad of ['2'.repeat(32), 'z'.repeat(44), '1' + '9'.repeat(43), '2'.repeat(43) + '0']) {
    assert.equal(match(bad), undefined);
  }
  // Leading ones encode zero bytes, including the shortest valid nonzero key.
  for (const good of ['1'.repeat(31) + '2', '9'.repeat(43), recipient]) {
    assert.equal(match(good)?.amount, '25000001');
  }
});

test('rejects system, token program and USDC mint recipients before offering funding', () => {
  for (const bad of ['1'.repeat(32), 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', mint]) {
    assert.equal(solanaPayOrder(uri().replace(recipient, bad), { ...checkout(), recipient: bad }), undefined);
  }
});

test('checks each reference as 32 bytes and keeps valid references out of the order', () => {
  const terms = checkout();
  const valid = uri() + '&reference=' + '1'.repeat(32) + '&reference=' + '9'.repeat(43);
  assert.deepEqual(solanaPayOrder(valid, terms), solanaPayOrder(uri(), terms));
  for (const bad of ['', '2'.repeat(32), 'z'.repeat(44), '0'.repeat(44)]) {
    assert.equal(solanaPayOrder(valid + '&%72eference=' + bad, terms), undefined);
  }
});

test('two invoices with the same merchant and amount require their own references', () => {
  const first = '7'.repeat(44);
  const second = '8'.repeat(44);
  const terms = { ...checkout(), references: [first] };
  const request = uri() + '&reference=' + second;
  const snapshot = {
    usdc: { accountId, network: sol.network, asset: mint, units: '18000000' },
    source: { network: polygon.network, asset: polygon.asset, amount: '10000000',
      gas: { accountId, network: polygon.network, asset: '0x' + '0'.repeat(40),
        units: '2000000000000000000', requiredUnits: '1000000000000000' },
      usdc: { accountId, network: polygon.network, asset: polygon.asset, units: '10000000' } },
    validUntil: Date.now() + 15000
  };
  const stale = reviewUsdcSource(solanaPayOrder(request, terms), snapshot);
  assert.equal(stale.url, undefined);
  const order = solanaPayOrder(request, { ...terms, references: [second] });
  assert.deepEqual(order, { network: sol.network, asset: mint, amount: terms.amount,
    accountId, expiresAt: terms.expiresAt });
  const review = reviewUsdcSource(order, snapshot);
  assert.equal(review.missingUnits, '7000001');
  assert.equal(review.url, 'https://www.bitpont.com/bridge/polygon/usdc/solana/usdc/#bridgeTicket');
});

test('match the entire ordered reference list, including encoded parameters', () => {
  const a = '1'.repeat(32);
  const b = '9'.repeat(43);
  const terms = { ...checkout(), references: [a, b] };
  const pair = uri() + '&reference=' + a + '&%72eference=%39' + b.slice(1);
  assert.equal(solanaPayOrder(pair, terms)?.amount, terms.amount);
  for (const refs of [[], [a], [b, a], [a, a], [b, b], [a, b, b]]) {
    const request = uri() + refs.map(ref => '&reference=' + ref).join('');
    assert.equal(solanaPayOrder(request, terms), undefined);
  }
});

test('distinguish an omitted reference policy from an empty or malformed list', () => {
  const ref = '7'.repeat(44);
  const request = uri() + '&reference=' + ref;
  const terms = checkout();
  const noRefs = { ...terms, references: [] };
  assert.deepEqual(solanaPayOrder(uri(), noRefs), solanaPayOrder(request, terms));
  assert.equal(solanaPayOrder(request, noRefs), undefined);
  for (const references of [undefined, null, ref, { 0: ref, length: 1 }, Array(1), [null], ['']]) {
    assert.equal(solanaPayOrder(request, { ...terms, references }), undefined);
  }
});

test('skip pending, non-open or conflicting Solana Pay invoices before funding', () => {
  const valid = { ...checkout(), status: 'open', pending: false, decimals: 6 };
  assert.deepEqual(solanaPayReview(uri(), valid).order, solanaPayOrder(uri(), valid));
  assert.ok(solanaPayOrder(uri(), valid));
  for (const change of [{ pending: true }, { pending: 'false' }, { pending: null },
    { status: 'pending' }, { status: 'cancelled' }, { status: 'paid' }, { status: 'settled' },
    { status: 'expired' }, { status: null }, { status: '' }, { decimals: 18 }, { decimals: '6' },
    { chainId: 8453 }, { chainId: 'solana:devnet' }, { chainId: null }]) {
    assert.equal(solanaPayOrder(uri(), { ...valid, ...change }), undefined);
  }
  const unreadable = { ...valid, get references() { throw Error('Checkout unavailable'); } };
  assert.equal(solanaPayOrder(uri(), unreadable), undefined);
});

test('recheck trusted references by value and preserve the original reference policy', () => {
  const a = '7'.repeat(44);
  const b = '8'.repeat(44);
  const pair = uri() + '&reference=' + a + '&%72eference=' + b;
  for (const change of [
    f => { f.references[0] = b; }, f => f.references.reverse(), f => f.references.pop(),
    f => f.references.push(a), f => { delete f.references; }, f => { f.references = undefined; },
    f => { Object.defineProperty(f, 'references', { get() { throw Error(); } }); }
  ]) {
    const terms = { ...checkout(), references: [a, b] };
    const review = solanaPayReview(pair, terms);
    terms.references = [a, b];
    assert.equal(review.isCurrent(), true);
    change(terms);
    assert.equal(review.isCurrent(), false);
  }
  const terms = checkout();
  const omitted = solanaPayReview(uri(), terms);
  terms.references = [];
  assert.equal(omitted.isCurrent(), false);
  const empty = solanaPayReview(uri(), terms);
  delete terms.references;
  assert.equal(empty.isCurrent(), false);
  assert.equal(omitted.isCurrent(), false);
  assert.equal(solanaPayReview(pair, terms).isCurrent(), true);
});

test('a stale Solana Pay review stays closed until a new check, including at the deadline', t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const verified = { ...checkout(), status: 'open', pending: false, revision: 1 };
  for (const change of [{ pending: true }, { status: 'paid' }, { revision: 2 }, { id: 'other' },
    { reviewId: 'other' }, { recipient: '7'.repeat(44) }, { accountId: 'other' }, { payer: 'other' },
    { amount: '18000000' }, { decimals: 18 }, { asset: polygon.asset }, { network: polygon.network },
    { chainId: 1 }, { expiresAt: verified.expiresAt + 1 }]) {
    const live = { ...verified };
    const { order, isCurrent } = solanaPayReview(uri(), live);
    assert.deepEqual(order, solanaPayOrder(uri(), verified));
    Object.assign(live, change);
    assert.equal(isCurrent(), false);
    for (const key of Object.keys(change)) live[key] = verified[key];
    assert.equal(isCurrent(), false);
    assert.equal(solanaPayReview(uri(), live).isCurrent(), true);
  }
  const review = solanaPayReview(uri(), verified);
  t.mock.timers.tick(60000);
  assert.equal(review.isCurrent(), false);
  assert.equal(solanaPayReview(uri(), verified), undefined);
});
