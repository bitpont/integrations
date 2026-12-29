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
