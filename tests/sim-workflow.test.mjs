import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { Script } from 'node:vm'

const state = JSON.parse(readFileSync(new URL('../examples/sim/Bitpont-GMX-Interest.json', import.meta.url)))
const [start, api, compare] = Object.values(state.blocks).sort((a, b) => a.position.x - b.position.x)

test('manual trigger, one read and one comparison', () => {
  assert.deepEqual(Object.values(state.blocks).map(b => b.type).sort(), ['api', 'function', 'start_trigger'])
  assert.deepEqual(state.edges.map(e => [e.source, e.target]), [[start.id, api.id], [api.id, compare.id]])
  assert.equal(state.isDeployed, false)
  assert.equal(api.name, 'bitpont')
  assert.equal(api.subBlocks.url.value, 'https://www.bitpont.com/api/v1/read/gmx.markets')
  assert.equal(api.subBlocks.method.value, 'GET')
  assert.equal(api.subBlocks.retries.value, '0')
  assert.deepEqual(api.subBlocks.headers.value, [])
  assert.equal(compare.subBlocks.language.value, 'javascript')
})

// Compile only the checked-in block. Pass fixture values separately, as data.
const code = compare.subBlocks.code.value
  .replace('<bitpont.status>', 'httpStatus')
  .replace('<bitpont.data>', 'responseBody')
const script = new Script('(function () {\n' + code + '\n})()')
const run = (responseBody, httpStatus = 200) =>
  script.runInNewContext({ responseBody, httpStatus }, { timeout: 1000 })

const market = {
  available: true, symbol: 'EXAMPLE/USD', address: '0x' + 'a'.repeat(40),
  longInterest: '1000000000000000000000000000000000001',
  shortInterest: '1000000000000000000000000000000000000'
}
const snapshot = (...markets) => ({
  resource: 'gmx.markets', state: 'available', observedAt: 1704067200000,
  freshness: 'observed', data: { network: 'arbitrum', markets }
})

test('preserves one-unit differences and distinguishes addresses with matching symbols', () => {
  const other = { ...market, address: '0x' + 'b'.repeat(40),
    longInterest: market.shortInterest, shortInterest: market.longInterest }
  const result = run(snapshot(market, other, { available: false }))
  assert.equal(result.observedAt, '2024-01-01T00:00:00.000Z')
  assert.equal(result.unavailable, 1)
  assert.equal(result.markets.length, 2)
  assert.equal(result.markets[0].network, 'arbitrum')
  assert.equal(result.markets[0].address, market.address)
  assert.equal(result.markets[0].longInterest, market.longInterest)
  assert.equal(result.markets[0].shortInterest, market.shortInterest)
  assert.equal(result.markets[0].longMinusShort, '1')
  assert.equal(result.markets[1].address, other.address)
  assert.equal(result.markets[1].longMinusShort, '-1')
  assert.doesNotThrow(() => JSON.stringify(result))
})

test('rejects invalid raw inputs, bad addresses and duplicates', () => {
  for (const raw of [null, 50, '', '2.5', '-1', '1e10']) {
    assert.throws(() => run(snapshot({ ...market, longInterest: raw })), /decimal integer/)
  }
  assert.throws(() => run(snapshot({ ...market, address: '0xabc' })), /Invalid GMX market/)
  assert.throws(() => run(snapshot(market, { ...market, address: '0x' + 'A'.repeat(40) })), /Duplicate/)
})

test('does not present errors or empty coverage as zero interest', () => {
  assert.throws(() => run(snapshot(market), 429), /request failed/)
  for (const invalid of [{ state: 'unavailable' }, { resource: 'other' }, { observedAt: null },
    { data: { network: 'other', markets: [market] } }]) {
    assert.throws(() => run({ ...snapshot(market), ...invalid }), /snapshot/)
  }
  assert.throws(() => run(snapshot({ available: false })), /No available/)
})
