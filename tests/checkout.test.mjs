import test from 'node:test';
import assert from 'node:assert/strict';
import { base, checkout, invoiceCheckout, sampleRequest } from '../examples/usdc-funding/checkout.mjs';

const read = (units, overrides = {}) => () => ({ ...base, units, ...overrides });
const request = () => sampleRequest();

test('Base shortfall shows optional hosted routes only for the missing balance', async () => {
  const session = checkout();
  const result = await session.check(read('18000000'), request);
  assert.equal(result.state, 'shortfall');
  assert.equal(result.missingUnits, '7000000');
  assert.equal(result.options.length, 13);
  for (const {url} of result.options) {
    const link = new URL(url);
    assert.equal(link.origin, 'https://www.bitpont.com');
    assert.equal(link.search, '');
    assert.match(link.pathname, /^\/(swap|bridge)\/.+\/usdc\/$/);
  }
  assert.equal(session.state, 'shortfall');
  const covered = await session.check(read('25000000'), request);
  assert.equal(covered.state, 'covered');
  assert.deepEqual(covered.options, []);
  assert.equal(session.state, 'covered');
});

test('missing, malformed and wrong-network balances never become zero', async () => {
  for (const get of [read('25000000', {network:'eip155:1'}), read('0', {asset:'USDC'}),
    read('-1'), read(0), () => null, async () => { throw Error('timeout'); }]) {
    const result = await checkout().check(get, request);
    assert.equal(result.state, 'balance-unknown');
    assert.deepEqual(result.options, []);
  }
  assert.equal((await checkout().check(read('0'), request)).missingUnits, '25000000');
});

test('request refresh can change terms or make funding unavailable', async () => {
  const session = checkout();
  assert.equal((await session.check(read('25000000'), request)).state, 'covered');
  assert.equal((await session.check(read('25000000'), () => sampleRequest('25000001'))).missingUnits, '1');
  for (const refresh of [() => { throw Error('expired'); }, () => sampleRequest('0'), () => {
    const context = sampleRequest();
    context.selectedRequirements.network = 'eip155:1';
    return context;
  }]) assert.deepEqual(await session.check(read('0'), refresh), {state:'unsupported', options:[]});
});

test('cancellation during the balance read prevents all subsequent requests', async () => {
  const session = checkout();
  let resolve, calls = 0;
  const pending = session.check(() => new Promise(done => { resolve = done; }), () => { calls++; });
  assert.equal(session.cancel().state, 'cancelled');
  resolve(read('18000000')());
  assert.deepEqual(await pending, {state:'superseded', options:[]});
  assert.equal((await session.check(() => { calls++; }, request)).state, 'cancelled');
  assert.equal(calls, 0);
});

test('an older response cannot overwrite a more recent balance check', async () => {
  const session = checkout();
  let resolve;
  const old = session.check(read('0'), () => new Promise(done => { resolve = done; }));
  await Promise.resolve();
  const latest = await session.check(read('26000000'), request);
  resolve(request());
  assert.equal(latest.state, 'covered');
  assert.equal((await old).state, 'superseded');
  assert.equal(session.state, 'covered');
});

test('Base USDC comparisons use the same address rules as funding review', async () => {
  const session = checkout();
  const offer = sampleRequest();
  offer.selectedRequirements.asset = '0x' + base.asset.slice(2).toUpperCase();
  const missing = await session.check(read('18000000'), () => offer);
  assert.equal(missing.state, 'shortfall');
  assert.equal(missing.missingUnits, '7000000');
  for (const asset of [base.asset + '0', 'USDC', '0x' + '1'.repeat(40), null]) {
    offer.selectedRequirements.asset = asset;
    assert.deepEqual(await session.check(read('0'), () => offer), {state: 'unsupported', options: []});
  }
});

test('cancel settles a stalled balance check without requesting an offer', async () => {
  let calls = 0;
  const session = checkout();
  const pending = session.check(() => new Promise(() => {}), () => { calls++; });
  session.cancel();
  const result = await Promise.race([pending, new Promise(done => setImmediate(done, 'stalled'))]);
  assert.deepEqual(result, {state: 'superseded', options: []});
  assert.equal(session.state, 'cancelled');
  assert.equal(calls, 0);
});

test('a new check releases a stalled offer refresh and ignores its later failure', async () => {
  const session = checkout();
  let rejectOffer;
  const started = Promise.withResolvers();
  const pending = session.check(read('0'), () => new Promise((_, reject) => {
    rejectOffer = reject;
    started.resolve();
  }));
  await started.promise;
  const next = session.check(read('25000000'), request);
  const result = await Promise.race([pending, new Promise(done => setImmediate(done, 'stalled'))]);
  assert.deepEqual(result, {state: 'superseded', options: []});
  assert.equal((await next).state, 'covered');
  rejectOffer(Error('expired'));
  await new Promise(done => setImmediate(done));
  assert.equal(session.state, 'covered');
});

const invoice = (status = 'open', id = 'local-order') => ({ id, status });

test('an invoice must be open before reading a balance or requesting terms', async () => {
  for (const [value, state] of [
    [invoice('pending'), 'invoice-pending'], [invoice('settled'), 'invoice-settled'],
    [invoice('failed'), 'invoice-unknown'], [invoice('open', ' '), 'invoice-unknown'],
    [null, 'invoice-unknown'], [true, 'invoice-unknown'], ['open', 'invoice-unknown'],
  ]) {
    let calls = 0;
    const session = invoiceCheckout(() => value);
    const result = await session.check(() => { calls++; }, () => { calls++; });
    assert.deepEqual(result, { state, options: [] });
    assert.equal(session.state, state);
    assert.equal(calls, 0);
  }
  assert.throws(() => invoiceCheckout(), TypeError);
});

test('the same invoice must remain open after the balance and terms refresh', async () => {
  for (const [next, state] of [
    [invoice('pending'), 'invoice-pending'], [invoice('settled'), 'invoice-settled'],
    [invoice('open', 'another-order'), 'invoice-unknown'], [null, 'invoice-unknown']
  ]) {
    let current = invoice();
    const session = invoiceCheckout(() => current);
    const result = await session.check(read('18000000'), () => {
      current = next;
      return request();
    });
    assert.deepEqual(result, { state, options: [] });
  }
  const mutable = invoice();
  const result = await invoiceCheckout(() => mutable).check(read('0'), () => {
    mutable.id = 'changed-in-place';
    return request();
  });
  assert.deepEqual(result, { state: 'invoice-unknown', options: [] });
});

test('an unavailable invoice at either read hides routes without authorizing another payment', async () => {
  for (const failAt of [1, 2]) {
    let count = 0;
    const session = invoiceCheckout(async () => {
      if (++count === failAt) throw Error('unavailable');
      return invoice();
    });
    assert.deepEqual(await session.check(read('25000000'), request), { state: 'invoice-unknown', options: [] });
    assert.equal(count, failAt);
  }
});

test('only an open invoice exposes the existing untagged market choices', async () => {
  let status = 'pending';
  const session = invoiceCheckout(() => invoice(status));
  assert.equal((await session.check(read('0'), request)).state, 'invoice-pending');
  status = 'open';
  const result = await session.check(read('18000000'), request);
  assert.deepEqual(result, await checkout().check(read('18000000'), request));
  assert.equal(result.options.length, 13);
  assert.ok(!JSON.stringify(result).includes('local-order'));
  status = 'settled';
  assert.deepEqual(await session.check(read('0'), request), { state: 'invoice-settled', options: [] });
});

test('cancellation and newer checks release stalled invoice reads', async () => {
  for (const stopAt of [1, 2]) {
    const started = Promise.withResolvers();
    const prior = Promise.withResolvers();
    let calls = 0;
    const session = invoiceCheckout(() => {
      if (++calls === stopAt) {
        started.resolve();
        return prior.promise;
      }
      return invoice();
    });
    const check = session.check(read('0'), request);
    await started.promise;
    if (stopAt === 1) session.cancel();
    else assert.equal((await session.check(read('25000000'), request)).state, 'covered');
    assert.deepEqual(await Promise.race([check, new Promise(done => setImmediate(done, 'stalled'))]),
      { state: 'superseded', options: [] });
    prior.resolve(invoice());
    await new Promise(done => setImmediate(done));
    assert.equal(session.state, stopAt === 1 ? 'cancelled' : 'covered');
  }
});

function priced() {
  const { network, asset, amount, payTo } = request().selectedRequirements;
  return { ...invoice(), terms: { network, asset, amount, payTo, revision: 'v1', expiresAt: Date.now() + 30000 } };
}

test('the same open invoice can be repriced or replaced in place during a read', async () => {
  for (const patch of [{ amount: '18000000' }, { payTo: '0x' + '2'.repeat(40) }, { revision: 'v2' },
    { network: 'eip155:1' }, { asset: 'USDC' }, { expiresAt: Date.now() + 60000 }, null]) {
    const record = priced();
    const result = await invoiceCheckout(() => record).check(read('18000000'), () => {
      if (patch) Object.assign(record.terms, patch);
      else delete record.terms;
      return request();
    });
    assert.deepEqual(result, { state: 'invoice-unknown', options: [] });
  }
});

test('incorrect or expired invoice terms stop the check before requesting a balance', async () => {
  for (const patch of [{ expiresAt: Date.now() }, { expiresAt: Infinity }, { payTo: '0x' + '0'.repeat(40) },
    { asset: 'USDC' }, { network: 'eip155:1' }, { amount: '0' }, { amount: 25 }, { revision: ' ' }, null]) {
    const record = priced();
    record.terms = patch && { ...record.terms, ...patch };
    let reads = 0;
    const result = await invoiceCheckout(() => record).check(() => { reads++; return read('0')(); }, request);
    assert.deepEqual(result, { state: 'invoice-unknown', options: [] });
    assert.equal(reads, 0);
  }
});

test('a refreshed offer must match the independent merchant amount and recipient', async () => {
  const record = priced();
  const session = invoiceCheckout(() => record);
  const review = await session.check(read('18000000'), request);
  assert.equal(review.expiresAt, record.terms.expiresAt);
  assert.equal(review.missingUnits, '7000000');
  assert.ok(!JSON.stringify(review).includes(record.terms.payTo));
  record.terms.amount = '18000000';
  const unavailable = { state: 'invoice-unknown', options: [] };
  assert.deepEqual(await session.check(read('18000000'), request), unavailable);
  const discounted = () => sampleRequest('18000000');
  assert.equal((await session.check(read('18000000'), discounted)).state, 'covered');
  record.terms.payTo = '0x' + 'a'.repeat(40);
  assert.deepEqual(await session.check(read('0'), discounted), unavailable);
  const offer = discounted();
  offer.selectedRequirements.payTo = '0x' + 'A'.repeat(40);
  assert.equal((await session.check(read('0'), () => offer)).missingUnits, '18000000');
});

test('terms expiring during a balance read cannot be used even if the invoice still says open', async t => {
  const record = priced();
  const result = await invoiceCheckout(() => record).check(() => {
    t.mock.method(Date, 'now', () => record.terms.expiresAt);
    return read('0')();
  }, request);
  assert.deepEqual(result, { state: 'invoice-unknown', options: [] });
});

test('the USDC token contract itself cannot be the merchant recipient', async () => {
  const record = priced();
  const offer = request();
  record.terms.payTo = base.asset;
  offer.selectedRequirements.payTo = base.asset;
  const result = await invoiceCheckout(() => record).check(read('0'), () => offer);
  assert.deepEqual(result, { state: 'invoice-unknown', options: [] });
});

test('a stale or contradictory Base read cannot prove a shortfall or coverage', async () => {
  const record = priced();
  for (const session of [checkout(), invoiceCheckout(() => record)]) {
    for (const units of ['18000000', '25000000']) {
      for (const expiresAt of [0, Date.now(), NaN, Infinity, null, String(record.terms.expiresAt), 2 ** 53]) {
        const result = await session.check(read(units, { expiresAt }), request);
        assert.equal(result.state, 'balance-unknown');
        assert.deepEqual(result.options, []);
      }
      for (const change of [{ chainId: 1 }, { chainId: '8453' }, { decimals: 18 }, { decimals: null }]) {
        const result = await session.check(read(units, change), request);
        assert.equal(result.state, 'balance-unknown');
        assert.deepEqual(result.options, []);
      }
      const result = await session.check(read(units, { chainId: 8453, decimals: 6 }), request);
      assert.equal(result.state, units === '18000000' ? 'shortfall' : 'covered');
    }
  }
});

test('the earlier of the invoice and balance deadlines limits both shortfall and coverage', async () => {
  const record = priced();
  for (const session of [checkout(), invoiceCheckout(() => invoice()), invoiceCheckout(() => record)]) {
    for (const units of ['18000000', '25000000']) {
      const expiresAt = record.terms.expiresAt - 10000;
      const result = await session.check(read(units, { expiresAt }), request);
      assert.equal(result.expiresAt, expiresAt);
      assert.equal(result.state, units === '18000000' ? 'shortfall' : 'covered');
    }
  }
  const session = invoiceCheckout(() => record);
  const later = await session.check(read('0', { expiresAt: record.terms.expiresAt + 1 }), request);
  assert.equal(later.expiresAt, record.terms.expiresAt);
  assert.equal((await checkout().check(read('0'), request)).expiresAt, undefined);
});

test('the last invoice read can outlive a previously fresh balance', async t => {
  const record = priced();
  let time = Date.now(), reads = 0;
  t.mock.method(Date, 'now', () => time);
  const session = invoiceCheckout(() => {
    if (++reads === 2) time += 1000;
    return record;
  });
  const result = await session.check(read('0', { expiresAt: time + 1000 }), request);
  assert.equal(result.state, 'balance-unknown');
  assert.deepEqual(result.options, []);
  assert.equal((await session.check(read('25000000', { expiresAt: time + 1000 }), request)).state, 'covered');
});

test('a host mutating the balance in place must supply another fresh read', async () => {
  const record = priced();
  const session = invoiceCheckout(() => record);
  for (const change of [{ network: 'eip155:1' }, { asset: 'USDC' }, { units: '25000000' },
    { decimals: 18 }, { chainId: 1 }, { expiresAt: Date.now() + 60000 }]) {
    const balance = read('18000000', { expiresAt: Date.now() + 10000 })();
    const result = await session.check(() => balance, () => {
      Object.assign(balance, change);
      return request();
    });
    assert.equal(result.state, 'balance-unknown');
    assert.deepEqual(result.options, []);
  }
  assert.equal((await session.check(read('18000000'), request)).missingUnits, '7000000');
});
