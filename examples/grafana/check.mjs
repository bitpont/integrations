import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { strict as assert } from 'node:assert'

const dashboard = JSON.parse(readFileSync(new URL('./Bitpont-Pendle.json', import.meta.url), 'utf8'))
assert.equal(dashboard.refresh, '')
assert.equal(dashboard.panels.length, 1)
const [panel] = dashboard.panels
assert.equal(panel.targets.length, 1)
const [target] = panel.targets
assert.equal(target.datasource.uid, '${DS_BITPONT}')
assert.equal(target.parser, 'jq-backend')
assert.equal(target.url, 'https://www.bitpont.com/api/v1/read/pendle.markets?network=ethereum')
assert.deepEqual(target.url_options, { method: 'GET' })

const market = {
  name: 'Example', protocol: 'Protocol', address: '0x' + '1'.repeat(40),
  impliedApy: 0.06, underlyingApy: 0.08, expiry: '2031-02-01T00:00:00.000Z', liquidityUsd: 100
}
const data = { network: 'ethereum', markets: [market, {
  ...market, address: '0x' + '2'.repeat(40), liquidityUsd: 300, underlyingApy: 0
}] }
const now = Date.now()
const page = {
  resource: 'pendle.markets', state: 'available', freshness: 'observed',
  servedAt: now, observedAt: now, data
}
function run (body) {
  const result = spawnSync('jq', ['-ce', target.root_selector], {
    input: JSON.stringify(body), encoding: 'utf8'
  })
  if (result.error) throw result.error
  return result
}
const valid = run(page)
assert.equal(valid.status, 0, valid.stderr)
const rows = JSON.parse(valid.stdout)
assert.equal(rows.length, 2)
assert.equal(rows[0].Contract, data.markets[1].address)
assert.equal(rows[0].Underlying, 0)
assert.equal(rows[0].Gap, 6)
assert.ok(Math.abs(rows[1].Gap + 2) < 1e-10)
assert.equal(rows[0].Observed, now)
assert.deepEqual(Object.keys(rows[0]).sort(), target.columns.map(c => c.selector).sort())
for (const patch of [
  { state: 'partial' }, { freshness: 'stale' }, { observedAt: now - 121000, servedAt: now - 121000 },
  { data: { ...data, network: 'arbitrum' } },
  { data: { ...data, markets: [market, market] } },
  { data: { ...data, markets: [{ ...market, impliedApy: null }] } },
  { data: { ...data, markets: [{ ...market, address: '../wrong' }] } }
]) {
  const bad = run({ ...page, ...patch })
  assert.notEqual(bad.status, 0)
  assert.equal(bad.stdout, '')
}
console.log('Pendle dashboard checks passed')
