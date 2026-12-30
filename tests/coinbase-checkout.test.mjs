import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { coinbaseFundingOrder, mountCoinbaseReview } from '../examples/usdc-funding/coinbase-checkout.mjs';
import { markets } from '../examples/usdc-funding/funding.mjs';

const [base, , ethereum] = markets;
const native = '0x' + '0'.repeat(40);
const accountId = 'local-payer';
const reviewId = 'checkout-version-a';

function fixture() {
  const requestedAt = Date.now();
  const session = { accountId, reviewId, environment: 'production', paymentMethod: 'base-usdc', requestedAt };
  const invoice = { status: 'open', accountId, reviewId, network: base.network, asset: base.asset,
    amount: '25010000', expiresAt: requestedAt + 60000,
    checkoutId: '0123456789abcdef01234567', recipient: '0x' + 'a'.repeat(40) };
  const checkout = { id: invoice.checkoutId, status: 'ACTIVE', currency: 'USDC', network: 'base',
    tokenAddress: '0x' + base.asset.slice(2).toUpperCase(), address: '0x' + 'A'.repeat(40),
    amount: '25.01', expiresAt: new Date(requestedAt + 90000).toISOString(),
    url: 'https://example.invalid/private', x402_url: 'https://example.invalid/agent',
    metadata: { customerId: 'private' }, successRedirectUrl: 'https://example.invalid/redirect' };
  return { checkout, invoice, session };
}

test('only project the local funding fields and cap the lifetime of the read', () => {
  const { checkout, invoice, session } = fixture();
  const order = coinbaseFundingOrder(checkout, invoice, session);
  assert.deepEqual(order, { reviewId, accountId, network: base.network, asset: base.asset,
    amount: '25010000', expiresAt: session.requestedAt + 30000 });
  invoice.expiresAt = session.requestedAt + 15000;
  assert.equal(coinbaseFundingOrder(checkout, invoice, session).expiresAt, invoice.expiresAt);
  checkout.expiresAt = new Date(session.requestedAt + 10000).toISOString().replace('Z', '123456Z');
  assert.equal(coinbaseFundingOrder(checkout, invoice, session).expiresAt, session.requestedAt + 10000);
});

test('compare exact cents to verified USDC units without number conversion', () => {
  const { checkout, invoice, session } = fixture();
  for (const [amount, units] of [['1', '1000000'], ['1.2', '1200000'], ['0.01', '10000'],
    ['9007199254740993.99', '9007199254740993990000']]) {
    const read = value => coinbaseFundingOrder({ ...checkout, amount }, { ...invoice, amount: value }, session);
    assert.equal(read(units).amount, units);
    assert.equal(read(String(BigInt(units) + 1n)), undefined);
  }
  for (const amount of ['25.010', '025.01', 25.01, '25.01 ', '2501e-2', '+25.01', '25,01', '0', null]) {
    assert.equal(coinbaseFundingOrder({ ...checkout, amount }, invoice, session), undefined);
  }
});

test('require an active, unexpired Base USDC checkout and independent merchant terms', () => {
  const { checkout, invoice, session } = fixture();
  const statuses = ['PROCESSING', 'EXPIRED', 'DEACTIVATED', 'COMPLETED', 'FAILED', 'REFUNDED',
    'PARTIALLY_REFUNDED', 'NEW', 'active', undefined];
  for (const patch of [
    ...statuses.map(status => ({ status })), { id: 'b'.repeat(24) }, { decimals: 18 }, { currency: 'USD' }, { network: 'solana' },
    { tokenAddress: ethereum.asset }, { tokenAddress: null }, { address: '0x' + 'b'.repeat(40) },
    { fiatAmount: '25.01' }, { fiatCurrency: 'EUR' }, { transactionHash: 'pending' },
    { settlement: {} }, { settlement: { currency: 'USDC', totalAmount: '25.01' } },
    { refundedAmount: '0.01' }, { refunds: [{}] }, { expiresAt: undefined }, { expiresAt: Date.now() },
    { expiresAt: '2099-02-31T12:00:00Z' }, { expiresAt: '2099-01-01T10:00:00' },
    { expiresAt: new Date().toISOString() }
  ]) assert.equal(coinbaseFundingOrder({ ...checkout, ...patch }, invoice, session), undefined, JSON.stringify(patch));
  for (const address of [native, base.asset, '0x123']) {
    assert.equal(coinbaseFundingOrder({ ...checkout, address }, { ...invoice, recipient: address }, session), undefined);
  }
  for (const patch of [{ decimals: 18 }, { accountId: 'another' }, { reviewId: 'another' }, { status: 'pending' },
    { network: ethereum.network, asset: ethereum.asset }, { amount: '0' }, { expiresAt: Date.now() }]) {
    assert.equal(coinbaseFundingOrder(checkout, { ...invoice, ...patch }, session), undefined);
  }
  for (const patch of [{ environment: 'sandbox' }, { paymentMethod: 'usdt' }, { paymentMethod: undefined },
    { accountId: 'another' }, { reviewId: undefined }, { requestedAt: Date.now() - 30000 },
    { requestedAt: Date.now() + 60000 }]) {
    assert.equal(coinbaseFundingOrder(checkout, invoice, { ...session, ...patch }), undefined);
  }
});

// Use the real panel and button handlers with a minimal offline document.
function ui(t, readOrder, readBalances, initial) {
  const doc = new EventTarget();
  doc.defaultView = new EventTarget();
  doc.createElement = () => Object.assign(new EventTarget(), {
    ownerDocument: doc, children: [], setAttribute() {},
    append(...items) { this.children.push(...items); },
    replaceChildren(...items) { this.children = items; },
    contains(child) { return this.children.includes(child); }
  });
  const root = doc.createElement();
  const { checkout, invoice, session } = fixture();
  const order = initial ?? coinbaseFundingOrder(checkout, invoice, session);
  const panel = mountCoinbaseReview(root, order, signal => readOrder(order, signal), readBalances);
  t.after(() => panel.destroy());
  const [status, button, output] = root.children;
  button.dispatchEvent(new Event('click'));
  return { root, panel, status, output };
}

function balances(market = base) {
  const input = market === base ? { asset: native, amount: '10000000000000000' } :
    { asset: market.asset, amount: '8000000',
      usdc: { accountId, network: market.network, asset: market.asset, units: '9000000' } };
  return { validUntil: Date.now() + 15000,
    usdc: { accountId, network: base.network, asset: base.asset, units: '18010000' },
    source: { network: market.network, ...input,
      gas: { accountId, network: market.network, asset: native, units: '11000000000000000',
        requiredUnits: '1000000000000000' } } };
}

test('only a shortfall offers one reviewed swap or bridge after a second invoice check', async t => {
  for (const [market, path] of [[base, 'swap/base/eth/usdc/#swap-workspace'],
    [ethereum, 'bridge/ethereum/usdc/base/usdc/#bridgeTicket']]) {
    const calls = [];
    const { output, status } = ui(t, order => { calls.push('order'); return order; },
      () => { calls.push('balances'); return balances(market); });
    await setImmediate();
    assert.deepEqual(calls, ['order', 'balances', 'order']);
    assert.match(status.textContent, /^7 USDC needed/);
    const [link] = output.children;
    assert.equal(link.href, 'https://www.bitpont.com/' + path);
    assert.equal(link.rel, 'noopener noreferrer');
    link.dispatchEvent(new Event('click'));
    assert.equal(output.children.length, 0);
  }
});

test('invalidating a pending wallet read prevents a second request or a stale link', async t => {
  const pending = Promise.withResolvers();
  let reads = 0;
  const { panel, output } = ui(t, order => { reads++; return order; }, () => pending.promise);
  await setImmediate();
  panel.invalidate();
  pending.resolve(balances());
  await setImmediate();
  assert.equal(reads, 1);
  assert.equal(output.children.length, 0);
});

test('suppress stale, mismatched, covered and insufficient source snapshots', async t => {
  for (const change of [s => s.validUntil = String(Date.now()), s => s.validUntil = Date.now(),
    s => s.usdc.accountId = 'other', s => s.usdc.units = '25010000', s => s.source.gas.units = '1']) {
    const snapshot = balances();
    change(snapshot);
    const { output } = ui(t, order => order, () => snapshot);
    await setImmediate();
    assert.equal(output.children.length, 0);
  }
});

test('hide the market on a changed or failed checkout read, including while reading balances', async t => {
  let reads = 0;
  const stopped = ui(t, () => undefined, () => { reads++; return balances(); });
  await setImmediate();
  assert.equal(reads, 0);
  assert.equal(stopped.output.children.length, 0);
  for (const change of [() => undefined, () => { throw Error('unavailable'); },
    { reviewId: 'replacement' }, { accountId: 'other' }, { network: ethereum.network },
    { decimals: 18 }, { amount: '26000000' }, { asset: ethereum.asset }, { expiresAt: Date.now() }]) {
    let first = true;
    const { output } = ui(t, order => {
      if (first) { first = false; return order; }
      return typeof change === 'function' ? change() : { ...order, ...change };
    }, () => balances());
    await setImmediate();
    assert.equal(output.children.length, 0);
  }
});

test('merchant refreshes cannot revive an approved checkout or a changed local amount', async t => {
  for (const mutation of [{ status: 'approved' }, { amount: '18010000' }]) {
    let count = 0;
    const { output } = ui(t, order => {
      const previous = { ...order };
      if (++count === 2) Object.assign(order, mutation);
      return previous;
    }, () => balances());
    await setImmediate();
    assert.equal(output.children.length, 0);
  }
});

test('an order marked pending by the merchant cannot offer a market', async t => {
  let reads = 0;
  const { output } = ui(t, order => ({ ...order, status: 'pending' }), () => {
    reads++;
    return balances();
  });
  await setImmediate();
  assert.equal(reads, 0);
  assert.equal(output.children.length, 0);
});

test('a late timer cannot leave a context menu for a stale balance, order or reserve', async t => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  for (const field of ['order', 'balance', 'merchant', 'source', 'gas', 'usdc']) {
    const { checkout, invoice, session } = fixture();
    const initial = coinbaseFundingOrder(checkout, invoice, session);
    const earlier = now + 2000;
    const snapshot = balances(ethereum);
    if (field === 'order') initial.expiresAt = earlier;
    if (field === 'balance') snapshot.validUntil = earlier;
    if (field === 'source') snapshot.source.expiresAt = earlier;
    if (field === 'gas') snapshot.source.gas.expiresAt = earlier;
    if (field === 'usdc') snapshot.source.usdc.expiresAt = earlier;
    const { root, output } = ui(t, order => field === 'merchant' ? { ...order, expiresAt: earlier } : order,
      () => snapshot, initial);
    await setImmediate();
    const [link] = output.children;
    assert.ok(link);
    root.closest = selector => selector === 'a' ? link : null;
    const open = () => root.dispatchEvent(new Event('contextmenu', { cancelable: true }));
    assert.equal(open(), true);
    now = earlier;
    assert.equal(open(), false, field);
    assert.equal(output.children.length, 0);
  }
});
