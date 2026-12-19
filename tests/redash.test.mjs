import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'

const read = file => readFileSync(new URL('../examples/redash/' + file, import.meta.url), 'utf8')
const sql = read('bitpont-gmx.sql')
const source = read('bitpont-gmx.yaml')
const hour = 3600
const cutoff = Date.UTC(2026, 0, 3, 15) / 1000
const now = cutoff + 240
const observed = (now - 5) * 1000
const market = 'https://www.bitpont.com/perps/arbitrum/btc/'

// Redash maps nested field names to SQL identifiers and serializes arrays to JSON.
function sample () {
  return {
    resource: 'gmx.chart', state: 'available', freshness: 'observed',
    observedAt: observed, servedAt: now * 1000,
    data_network: 'arbitrum', data_market: 'btc', data_symbol: 'BTC',
    data_interval: '1h', data_at: observed, data_stale: 0,
    data_candles: Array.from({ length: 26 }, (_, i) => ({
      time: cutoff - (25 - i) * hour, open: 100, low: 98, high: 125,
      close: i === 25 ? 99 : 100 + i
    }))
  }
}

function run (row, count = 1, clock = now) {
  const db = new DatabaseSync(':memory:')
  try {
    const keys = Object.keys(row)
    db.exec('CREATE TABLE query_123 (' + keys.join(',') + ')')
    const insert = db.prepare('INSERT INTO query_123 VALUES (' + keys.map(() => '?').join(',') + ')')
    for (let i = 0; i < count; i++) {
      // Match the Python query runner's integer timestamps in untyped SQLite columns.
      insert.run(...Object.values(row).map(x => {
        if (Number.isSafeInteger(x)) return BigInt(x)
        return Array.isArray(x) ? JSON.stringify(x) : x
      }))
    }
    const query = sql.replace("strftime('%s','now')", String(clock))
    assert.notEqual(query, sql)
    const rows = db.prepare(query).all()
    assert.equal(rows.length, 1)
    assert.equal(rows[0].market_url, market)
    return rows[0]
  } finally { db.close() }
}

function withheld (result) {
  assert.notEqual(result.status, 'ready')
  for (const key of ['btc_usd_close', 'change_24h_pct', 'closed_through_utc']) {
    assert.equal(result[key], null, key)
  }
}

test('Redash makes one public read and preserves all envelope fields', () => {
  const fields = Object.keys(sample()).map(k => '  - ' + k.replace('data_', 'data.'))
  assert.deepEqual(source.trimEnd().split('\n'), [
    'url: "https://www.bitpont.com/api/v1/read/gmx.chart?market=btc&interval=1h"',
    'method: get', 'fields:', ...fields
  ])
  assert.match(sql, /FROM query_123 AS q/)
  assert.ok(read('README.md').includes(market))
  assert.ok(readFileSync(new URL('../README.md', import.meta.url), 'utf8').includes('](examples/redash/README.md)'))
})

test('Redash compares completed hours independent of order or a forming candle', () => {
  const row = sample()
  const result = run(row)
  assert.equal(result.status, 'ready')
  assert.equal(result.closed_through_utc, '2026-01-03 15:00:00')
  assert.equal(result.btc_usd_close, 124)
  assert.equal(result.change_24h_pct, 24)
  row.data_candles.pop()
  row.data_candles.reverse()
  assert.deepEqual(run(row), result)
  row.data_candles[0].close = 98
  assert.equal(run(row).change_24h_pct, -2)
})

test('Redash refuses old or mismatched snapshots and checks UTC hour rollover', () => {
  for (const patch of [
    { state: 'partial' }, { freshness: 'stale' }, { data_stale: 1 },
    { data_symbol: 'ETH' }, { data_network: 'other' }, { data_interval: '5m' },
    { data_at: observed - 1 }, { servedAt: observed - 1 }, { servedAt: (now + 31) * 1000 }
  ]) withheld(run({ ...sample(), ...patch }))
  withheld(run(sample(), 1, now + 601))
  withheld(run(sample(), 1, cutoff + hour))
  const previous = (cutoff - 1) * 1000
  withheld(run({ ...sample(), data_at: previous, observedAt: previous }))
  for (const field of Object.keys(sample())) {
    const row = sample()
    delete row[field]
    withheld(run(row))
  }
})

test('Redash withholds the change for broken windows and malformed OHLC values', () => {
  for (const edit of [
    c => c.splice(12, 1), c => c.shift(), c => c.splice(-2, 1),
    c => c.push(c[0]), c => { c[4].time += 1 }, c => { c[25].time += hour },
    c => { c[0] = null }, c => { c[1].close = '101' }, c => { c[4].high = 90 },
    c => { c[5].low = false }, c => { c[0].open = 0 }, c => { delete c[7].close }
  ]) {
    const row = sample()
    edit(row.data_candles)
    withheld(run(row))
  }
  for (const invalid of ['broken', '{}', null, []]) withheld(run({ ...sample(), data_candles: invalid }))
  for (const count of [0, 2]) withheld(run(sample(), count))
})
