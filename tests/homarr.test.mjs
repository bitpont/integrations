import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const widget = JSON.parse(readFileSync(new URL('../examples/homarr/bitpont-gmx-homarr.json', import.meta.url)))
const base = 'https://www.bitpont.com'

test('Homarr has a single unauthenticated, cached, read-only request', () => {
  assert.equal(widget.$schema, 'homarr-custom-widget-v2')
  assert.deepEqual(widget.sources, { default: { name: 'Bitpont', baseUrl: base, auth: 'none' } })
  assert.deepEqual(widget.requests, {
    gmx: { method: 'GET', kind: 'query', path: '/api/v1/read/gmx.markets', cacheSeconds: 300 }
  })
  assert.deepEqual(widget.options, {})
  assert.equal(widget.actions, undefined)
})

test('Homarr opens only fixed Bitpont market links', () => {
  const links = [...widget.template.matchAll(/\bhref="([^"]+)"/g)].map(m => m[1])
  assert.deepEqual(links, ['btc/', 'eth/', ''].map(part => base + '/perps/arbitrum/' + part))
  assert.equal((widget.template.match(/\bhref\s*=/g) || []).length, 3)
  assert.doesNotMatch(widget.template, /\bonClick\b|\bfetch\s*\(/i)
})

test('Snapshot checks include venue, age, status and the two market addresses', () => {
  for (const token of ['"arbitrum"', '"gmx.markets"', '"available"', '"observed"',
    'Date.now() - data.gmx.observedAt > 600000',
    '0x47c031236e19d024b42f8ae6780e44a573170703',
    '0x70d95587d40a2caf56bd97485ab3eec10bee6336']) {
    assert.ok(widget.template.includes(token), token)
  }
  assert.equal((widget.template.match(/\.length === 1/g) || []).length, 2)
})
