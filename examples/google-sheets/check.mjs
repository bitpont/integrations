// Run with Node.js 24. No network, Google credentials or spreadsheet required.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'

const src = readFileSync(new URL('./Bitpont.gs', import.meta.url), 'utf8')
const epoch = 1800000000000
function fixture (time = epoch) {
  const markets = [['BTC', 0, '0.0000125'], ['ETH', 1, '-0.0000125'], ['SOL', 5, '0']].map(
    ([symbol, asset, funding]) => ({
      key: 'perp:' + asset, asset, coin: symbol, symbol, kind: 'perp', dex: '', quote: 'USD',
      collateralToken: 0, mark: '123.45', funding, at: time, metrics: true, delisted: false, stale: false
    }))
  return {
    resource: 'hyperliquid.markets', state: 'available', freshness: 'observed',
    observedAt: time, servedAt: time, pagination: null,
    data: { kind: 'perp', dex: '', collateralToken: 0, stale: false, at: time, markets }
  }
}

function simulate () {
  const rows = []
  const run = { rows, now: epoch, page: fixture(), http: 200, calls: 0, released: 0, capacity: 4 }
  const sheet = {
    getLastRow: () => rows.length,
    getLastColumn: () => rows[0].length,
    getMaxRows: () => run.capacity,
    insertRowsAfter (last, count) { assert.equal(last, run.capacity); run.capacity += count },
    setFrozenRows: () => {},
    setColumnWidth: () => {},
    getRange (row, col, n, width) {
      assert.equal(col, 1)
      assert.ok(row + n - 1 <= run.capacity)
      return {
        getValues: () => rows.slice(row - 1, row - 1 + n).map(r => r.slice(0, width)),
        setValues (data) {
          assert.equal(row, rows.length + 1, 'append only')
          assert.equal(data.length, n)
          assert.ok(data.every(r => r.length === width))
          rows.push(...structuredClone(data))
          return this
        },
        setFontColor () { return this },
        setBackground () { return this },
        setFontWeight () { return this },
        setNumberFormats (fmts) { assert.equal(fmts.length, n); return this }
      }
    }
  }
  const book = {
    getSheetByName: name => name === 'Bitpont Funding' && rows.length ? sheet : null,
    insertSheet (name) { assert.equal(name, 'Bitpont Funding'); assert.equal(rows.length, 0); return sheet },
    toast: msg => { run.notice = msg }
  }
  const context = {
    Date: class extends Date { static now () { return run.now } },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => book,
      getUi: () => ({
        createMenu: () => ({
          addItem (name, handler) { run.handler = handler; return this },
          addToUi: () => {}
        })
      }),
      flush: () => {}
    },
    LockService: { getDocumentLock: () => ({
      tryLock: () => !run.busy,
      releaseLock: () => { run.released++ }
    }) },
    UrlFetchApp: { fetch (url, options) {
      run.calls++
      assert.equal(url, 'https://www.bitpont.com/api/v1/read/hyperliquid.markets?kind=perp')
      assert.deepEqual(structuredClone(options), {
        method: 'get', headers: { Accept: 'application/json' }, followRedirects: false, muteHttpExceptions: true
      })
      return { getResponseCode: () => run.http, getContentText: () => JSON.stringify(run.page) }
    } }
  }
  runInNewContext(src, context)
  context.onOpen()
  assert.equal(run.calls, 0)
  run.capture = context[run.handler]
  return run
}

test('manual menu only, native markets in order, negative funding, basis points and safe links', () => {
  const t = simulate()
  t.page.data.markets.reverse()
  t.capture()
  assert.equal(t.calls, 1)
  assert.equal(t.rows.length, 4)
  assert.equal(t.released, 1)
  assert.deepEqual(t.rows[2], [new Date(epoch).toISOString(), 'ETH', 123.45, -0.0000125, -0.25,
    'https://www.bitpont.com/perps/hyperliquid/eth/'])
  assert.deepEqual(t.rows.slice(1).map(row => row[4]), [0, -0.25, -0.125])
})

test('reuse the tab, skip rapid clicks and identical observations, extend capacity for new rows', () => {
  const t = simulate()
  t.capture()
  t.capture()
  assert.equal(t.calls, 1)
  t.now += 61000
  t.capture()
  assert.equal(t.rows.length, 4)
  t.page = fixture(t.now)
  t.capture()
  assert.equal(t.calls, 3)
  assert.equal(t.rows.length, 7)
  assert.equal(t.capacity, 7)
})

test('leave conflicting tabs and simultaneous recordings alone', () => {
  const t = simulate()
  t.busy = true
  assert.throws(t.capture, /already running/)
  t.busy = false
  t.rows.push(['Other data'])
  assert.throws(t.capture, /different layout/)
  assert.equal(t.calls, 0)
  assert.deepEqual(t.rows, [['Other data']])
})

test('stop on HTTP errors and redirects with no retry and no sheet writes', () => {
  for (const status of [302, 429, 503]) {
    const t = simulate()
    t.http = status
    assert.throws(t.capture, new RegExp(String(status)))
    assert.equal(t.calls, 1)
    assert.equal(t.rows.length, 0)
    assert.equal(t.released, 1)
  }
})

test('reject incomplete, stale or inconsistent snapshots without changing any cells', () => {
  for (const mutate of [
    p => { p.pagination = { next: '1' } }, p => { p.partial = true }, p => { p.state = 'error' },
    p => { p.data.stale = true }, p => { p.servedAt += 5001 }, p => { p.data.dex = 'other' },
    p => { p.data.markets[0].at-- }, p => { p.data.markets.pop() },
    p => { p.data.markets.push(p.data.markets[0]) }
  ]) {
    const t = simulate()
    mutate(t.page)
    assert.throws(t.capture)
    assert.equal(t.rows.length, 0)
  }
  const t = simulate()
  t.now += 120001
  assert.throws(t.capture, /Stale/)
})

test('reject formula payloads, unexpected native identities and out-of-range values', () => {
  for (const update of [
    { funding: '=IMPORTXML("https://example.org")' }, { mark: '+7' }, { coin: '@x' },
    { symbol: '=5' }, { asset: 99 }, { collateralToken: 2 }, { quote: 'BTC' },
    { delisted: true }, { metrics: false }, { stale: true }, { funding: '0.006' }, { mark: '0' }
  ]) {
    const t = simulate()
    Object.assign(t.page.data.markets[0], update)
    assert.throws(t.capture)
    assert.equal(t.rows.length, 0)
  }
})

if (process.argv[2]) {
  test('inspect a captured response at its reported serving time', () => {
    const t = simulate()
    t.page = JSON.parse(readFileSync(process.argv[2], 'utf8'))
    t.now = t.page.servedAt
    t.capture()
    assert.equal(t.rows.length, 4)
    assert.equal(t.calls, 1)
    console.log(JSON.stringify(t.rows))
  })
}
