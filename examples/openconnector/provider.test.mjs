import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bitpont, checkImport } from './provider.mjs'

const contract = '0x' + 'a'.repeat(40)
const input = { chainId: 'evm:42161', contract, expectedDecimals: 6 }
const token = { chainId: input.chainId, address: contract, decimals: 6, symbol: 'USDC', isNative: false }
const servedAt = 1704067200000
const snapshot = (...tokens) => ({
  resource: 'bridge.tokens', state: 'available', servedAt, data: { isPartial: false, tokens }
})
const stub = body => ({ fetcher: async () => Response.json(body) })

test('registers one no-auth, read-only action without a proxy', async () => {
  const { actions, authTypes } = bitpont.definition
  assert.deepEqual(authTypes, ['no_auth'])
  assert.deepEqual(actions.map(action => [action.id, action.operationType]), [['bitpont.check_arbitrum_usdc', 'read']])
  const loaded = await bitpont.load()
  assert.deepEqual(Object.keys(loaded.executors), [actions[0].id])
  assert.equal(loaded.proxy, undefined)
})

test('looks up the fixed catalog once, keeps user input local and compares the full address', async () => {
  const other = { ...token, address: '0x' + 'b'.repeat(40), decimals: 18 }
  const body = snapshot(other, token)
  body.state = 'partial'
  let calls = 0
  const result = await checkImport({ ...input, contract: '0x' + 'A'.repeat(40) }, {
    fetcher: async (url, opts) => {
      calls++
      assert.equal(url, 'https://www.bitpont.com/api/v1/read/bridge.tokens?chainId=evm:42161&q=USDC')
      assert.equal(opts.method, 'GET')
      assert.equal(opts.redirect, 'error')
      assert.deepEqual(opts.headers, { accept: 'application/json' })
      assert.equal(opts.body, undefined)
      return Response.json(body)
    }
  })
  assert.equal(calls, 1)
  assert.equal(result.contract, contract)
  assert.equal(result.result, 'match')
  assert.equal(result.catalogDecimals, 6)
  assert.equal(result.partial, true)
  assert.equal(result.servedAt, '2024-01-01T00:00:00.000Z')
})

test('distinguishes precision mismatch from absence on the requested network', async () => {
  const mismatch = await checkImport({ ...input, expectedDecimals: 18 }, stub(snapshot(token)))
  assert.equal(mismatch.result, 'precision_mismatch')
  assert.equal(mismatch.partial, false)
  const missing = await checkImport(input, stub({
    ...snapshot({ ...token, chainId: 'evm:1' }), pagination: { nextCursor: 'another-page' }
  }))
  assert.equal(missing.result, 'not_returned')
  assert.equal(missing.catalogDecimals, null)
  assert.equal(missing.partial, true)
})

test('rejects invalid import rows before making a request', async () => {
  for (const change of [{ chainId: 'evm:1' }, { contract: '0x1234' }, { contract: '0x' + '0'.repeat(40) },
    { expectedDecimals: -1 }, { expectedDecimals: '6' }, { expectedDecimals: 256 }, { expectedDecimals: 0.1 }]) {
    await assert.rejects(checkImport({ ...input, ...change }, { fetcher: assert.fail }), { status: 400 })
  }
})

test('rejects unavailable, ambiguous, native, malformed and different-symbol records', async () => {
  for (const body of [null, { ...snapshot(token), state: 'unavailable' }, snapshot(token, token),
    snapshot({ ...token, isNative: true }), snapshot({ ...token, decimals: null }),
    snapshot({ ...token, symbol: 'syrupUSDC' })]) {
    await assert.rejects(checkImport(input, stub(body)), { status: 502 })
  }
})

test('preserves a rate-limit error without retrying', async () => {
  let calls = 0
  await assert.rejects(checkImport(input, { fetcher: async () => {
    calls++
    return new Response(null, { status: 429 })
  } }), { status: 429 })
  assert.equal(calls, 1)
})
