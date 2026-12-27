import test from 'node:test';
import assert from 'node:assert/strict';
import { base, checkout, sampleRequest } from '../examples/usdc-funding/checkout.mjs';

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
