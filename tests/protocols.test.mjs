import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { readPage, sources } from '../examples/hosted/protocols/sources.mjs'

const dir = new URL('../examples/hosted/protocols/', import.meta.url)
const json = file => JSON.parse(readFileSync(new URL(file, dir)))
const envelope = (resource, data, extra = {}) => JSON.stringify({ resource, state: 'available', data, ...extra })

test('the published Node-RED flow and Postman collection use the reviewed public sources', () => {
  execFileSync(process.execPath, [fileURLToPath(new URL('build.mjs', dir)), '--check'])
  const flow = json('Bitpont-Node-RED.json')
  const collection = json('Bitpont-Protocols.postman_collection.json')
  const buttons = flow.filter(n => n.type === 'inject')
  assert.deepEqual(buttons.map(b => b.payload), Object.keys(sources))
  assert.ok(buttons.every(b => b.once === false && b.repeat === ''))
  assert.equal(flow.find(n => n.type === 'http request').method, 'GET')
  assert.equal(collection.auth.type, 'noauth')
  assert.deepEqual(collection.item.map(x => x.request.url), Object.values(sources).map(s => s.url))
  for (const {request} of collection.item) {
    assert.equal(request.method, 'GET')
    assert.equal(new URL(request.url).origin, 'https://www.bitpont.com')
  }
})

test('Phoenix reads only the named directory and preserves the contract link', () => {
  const page = 'https://www.bitpont.com/perps/markets/sol-perp/'
  const md = 'Browse 1 contracts\n| 1 | [SOL-PERP Solana](<' + page + '>) | Phoenix Solana | 45 |'
  const result = readPage(sources.phoenix, md)
  assert.equal(result.observedAt, null)
  assert.equal(result.rows[0].page, page)
  for (const changed of [md.replace('Phoenix', 'Other'), md.replace('www.bitpont.com','example.org'),
    md.replace('1 contracts','2 contracts'), md.replace('Browse', 'Missing')]) {
    assert.throws(() => readPage(sources.phoenix, changed))
  }
})

test('preserve both Hyperliquid book sides and decimal text for the expected instrument', () => {
  const book = { market: 'perp:0', coin: 'BTC', levels: [[{px:'42.30', sz:'1.0'}], [{px:'43', sz:'1.2'}]] }
  const parse = change => readPage(sources['btc-book'], envelope('hyperliquid.book', {...book,...change}))
  assert.deepEqual(parse({}).rows.map(row => [row.fields.side, row.fields.px]), [['bid','42.30'],['ask','43']])
  for (const change of [{ coin:'ETH' }, { market:'spot:0' }, { levels:[[], []] }, { stale:true }]) {
    assert.throws(() => parse(change))
  }
})

test('keep page coverage and zero identifiers, reject mismatched or unavailable resources', () => {
  const data = { rows:[{pairId:0, from:'BTC', to:'USD'}], unavailable:[3], nextCursor:'7' }
  const read = d => readPage(sources.ostium, envelope('ostium.markets', d))
  assert.equal(read(data).rows[0].id, '0')
  assert.deepEqual(read(data).unavailable,[3])
  assert.equal(read(data).next,'7')
  assert.throws(() => read({rows:[{},{}]}))
  assert.throws(() => read({rows:[...data.rows,...data.rows]}))
  assert.throws(() => readPage(sources.gmx, envelope('ostium.markets', data)))
  assert.throws(() => readPage(sources.ostium, envelope('ostium.markets', data, { state:'unavailable' })))
  assert.throws(() => readPage(sources.ostium, envelope('ostium.markets', data, { freshness:'stale' })))
})
