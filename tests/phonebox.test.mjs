import test from 'node:test';
import assert from 'node:assert/strict';
import { publish, widget } from '../examples/phonebox/aave-base.mjs';

const now = Date.UTC(2026, 11, 31, 12, 0, 0);
const sample = (changes = {}) => ({
  resource: 'aave.reserve', state: 'available', freshness: 'observed',
  data: {
    slug: 'base', chainId: 8453, symbol: 'USDC', decimals: 6,
    pool: '0xa238dd80c259a72e81d7e4664a9801593f98d1c5',
    asset: '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913',
    active: true, paused: false, frozen: false, blockTimestampMs: now - 90000, apy: 3.678,
    ...changes,
  },
});

test('PhoneBox displays percentage points and expires from block time', () => {
  const p = widget(sample(), now);
  assert.equal(p.value, '3.68%');
  assert.equal(p.sub, 'Block 11:58:30 UTC');
  assert.equal(p.ttl, 810);
  assert.equal(widget(sample({ apy: 0 }), now).value, '0.00%');
  assert.equal(widget(sample({ apy: 0.0001 }), now).value, '<0.01%');
});

test('PhoneBox declines a different, stale, disabled or malformed reserve', () => {
  for (const change of [
    { apy: null }, { apy: '' }, { apy: -1 }, { apy: Infinity }, { chainId: 1 },
    { asset: 'other' }, { pool: 'other' }, { active: false }, { frozen: true }, { paused: true },
    { blockTimestampMs: now - 900000 }, { blockTimestampMs: now + 31000 }, { blockTimestampMs: null },
  ]) assert.equal(widget(sample(change), now).value, 'Unavailable');
  for (const bad of [null, {}, { ...sample(), state: 'partial' }]) {
    assert.equal(widget(bad, now).value, 'Unavailable');
  }
});

test('PhoneBox replaces a failed read without following redirects or sending settings', async () => {
  for (const failure of [() => new Response('', { status: 429 }), () => { throw Error('timeout'); }]) {
    const calls = [];
    await publish('8785', async (url, opts) => {
      calls.push({ url, opts });
      return calls.length === 1 ? failure() : new Response('ok');
    });
    assert.equal(calls.length, 2);
    assert.equal(calls[0].url, 'https://www.bitpont.com/api/v1/read/aave.reserve?network=base');
    assert.equal(calls[0].opts.body, undefined);
    assert.equal(calls[1].url, 'http://127.0.0.1:8785/api/push/aave-base-usdc');
    assert.equal(calls[1].opts.method, 'POST');
    assert.equal(JSON.parse(calls[1].opts.body).value, 'Unavailable');
    assert.ok(calls.every(c => c.opts.redirect === 'error'));
  }
});

test('PhoneBox only accepts a local port, and reports write errors', async () => {
  for (const bad of ['8765@host', '0', '65536', '', '8765/path']) {
    await assert.rejects(publish(bad, () => assert.fail()), /local PhoneBox port/);
  }
  await assert.rejects(publish('8765', async () => new Response('', { status: 503 })), /503/);
});
