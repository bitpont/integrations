import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { Script } from 'node:vm'

const flow = JSON.parse(readFileSync(new URL('../examples/node-red/Bitpont-BTC-Freshness.json', import.meta.url)))
const [tab, trigger, request, onError, gate, ready, review] = flow
const now = Date.UTC(2026, 0, 1)
const btc = {
  key: 'perp:0', kind: 'perp', dex: '', coin: 'BTC', quote: 'USD', delisted: false,
  metrics: true, mark: '32100.000000000001', at: now - 7_000, stale: false
}
const snapshot = () => ({
  resource: 'hyperliquid.markets', state: 'available', freshness: 'observed',
  observedAt: now - 4_000, pagination: null,
  data: { kind: 'perp', dex: '', stale: false, at: now - 5_000, markets: [{ ...btc }] }
})

// Compile the checked-in node only. Supply API responses separately as data.
const rule = new Script('(function () {\n' + gate.func + '\n})()')
const run = msg => rule.runInNewContext({ msg, Date: class extends Date { static now() { return now } } }, { timeout: 1000 })
const read = page => run({ statusCode: 200, payload: JSON.stringify(page) })

test('manual trigger, one bounded public read, scoped transport errors and two local outputs', () => {
  assert.deepEqual(flow.map(n => n.type), ['tab', 'inject', 'http request', 'catch', 'function', 'debug', 'debug'])
  assert.ok(flow.slice(1).every(n => n.z === tab.id))
  assert.equal(trigger.once, false)
  assert.equal(trigger.repeat, '')
  assert.equal(trigger.crontab, '')
  assert.deepEqual(trigger.props, [
    { p: 'requestTimeout', v: '15000', vt: 'num' },
    { p: 'followRedirects', v: 'false', vt: 'bool' }
  ])
  assert.equal(request.method, 'GET')
  assert.equal(request.url, 'https://www.bitpont.com/api/v1/read/hyperliquid.markets?kind=perp')
  assert.equal(request.authType, '')
  assert.equal(request.senderr, true)
  assert.deepEqual(onError.scope, [request.id])
  assert.deepEqual(trigger.wires, [[request.id]])
  assert.deepEqual(request.wires, [[gate.id]])
  assert.deepEqual(onError.wires, [[gate.id]])
  assert.deepEqual(gate.wires, [[ready.id], [review.id]])
  assert.equal(gate.outputs, 2)
  assert.deepEqual(gate.libs, [])
})

test('outputs only the expected market fields, using the oldest observation for age', () => {
  const page = snapshot()
  page.data.markets.unshift({ ...btc, key: 'perp:110009', dex: 'other', mark: '1' })
  const [result, warning] = read(page)
  assert.equal(warning, null)
  assert.deepEqual(JSON.parse(JSON.stringify(result)), {
    topic: 'bitpont/hyperliquid/perp:0',
    payload: {
      state: 'ready', market: 'perp:0', markUsd: btc.mark, ageMs: 7000,
      observedAt: new Date(btc.at).toISOString(),
      url: 'https://www.bitpont.com/perps/hyperliquid/btc/'
    }
  })
})

test('rejects stale data, partial catalogs and invalid or ambiguous markets', () => {
  for (const [reason, change] of [
    ['wrong_resource', p => { p.resource = 'other' }],
    ['unavailable', p => { p.state = 'unavailable' }],
    ['unexpected_catalog', p => { p.pagination = { next: '2' } }],
    ['market_count', p => { p.data.markets = [] }],
    ['market_count', p => { p.data.markets.push(btc) }],
    ['market_identity', (p, b) => { b.dex = 'other' }],
    ['market_identity', (p, b) => { b.delisted = true }],
    ['stale_flag', p => { p.data.stale = true }],
    ['stale_flag', (p, b) => { b.stale = true }],
    ['stale_flag', p => { p.freshness = 'stale' }],
    ['invalid_time', p => { delete p.observedAt }],
    ['invalid_time', (p, b) => { b.at = now + 5_001 }],
    ['too_old', p => { p.data.at = now - 120_001 }],
    ['too_old', (p, b) => { b.at = now - 120_001 }],
    ['invalid_mark', (p, b) => { b.mark = '0.00' }],
    ['invalid_mark', (p, b) => { b.mark = '1e100' }]
  ]) {
    const page = snapshot()
    change(page, page.data.markets[0])
    const [result, warning] = read(page)
    assert.equal(result, null)
    assert.equal(warning.payload.reason, reason)
    assert.equal(warning.payload.state, 'review')
    assert.ok(!('markUsd' in warning.payload))
  }
})

test('errors use the review output without leaking raw messages or headers', () => {
  for (const [message, reason] of [
    [{ error: { message: 'private' } }, 'transport'],
    [{ statusCode: 302 }, 'http'],
    [{ statusCode: 503 }, 'http'],
    [{ statusCode: 200, payload: 'private' }, 'invalid_json'],
    [{ statusCode: 429, headers: { 'retry-after': '9', 'set-cookie': 'private' } }, 'rate_limit']
  ]) {
    const [result, warning] = run(message)
    assert.equal(result, null)
    assert.equal(warning.payload.reason, reason)
    assert.ok(!JSON.stringify(warning).includes('private'))
    if (reason === 'rate_limit') assert.equal(warning.payload.retryAfterSeconds, 9)
  }
})
