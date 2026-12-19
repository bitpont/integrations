import assert from 'node:assert/strict'
import { test } from 'node:test'
import { lookup } from '../opencli/lookup.mjs'

const args = { chain: 'evm:5042', symbol: 'USDC' }
const native = { chainId: args.chain, symbol: 'USDC', address: '0x' + '0'.repeat(40), decimals: 18, isNative: true }
const contract = { ...native, address: '0x' + 'a'.repeat(40), isNative: false, decimals: 6 }
const response = (...tokens) => ({ resource: 'bridge.tokens', state: 'available', data: { tokens, isPartial: false } })
const read = body => lookup(args, async () => Response.json(body))

test('one public Bitpont GET keeps native and contract entries distinct and shows partial coverage', async () => {
  let calls = 0
  const rows = await lookup(args, async (url, options) => {
    calls++
    assert.equal(url.href, 'https://www.bitpont.com/api/v1/read/bridge.tokens?chainId=evm%3A5042&q=USDC')
    assert.equal(options.method, 'GET')
    assert.equal(options.credentials, 'omit')
    assert.equal(options.redirect, 'error')
    assert.equal(options.headers, undefined)
    const body = response(native, contract, { ...contract, address: contract.address.toUpperCase() },
      { ...contract, symbol: 'USDC.e' }, { ...contract, chainId: 'evm:1' })
    return Response.json({ ...body, state: 'partial' })
  })
  assert.equal(calls, 1)
  assert.deepEqual(rows.map(row => [row.kind, row.contract, row.decimals, row.coverage]), [
    ['native', null, 18, 'partial'], ['contract', contract.address, 6, 'partial']
  ])
})

test('preserves multiple contracts with the same symbol and reports incomplete sources', async () => {
  const body = response(contract, { ...contract, symbol: 'usdc', address: '0x' + 'b'.repeat(40) })
  assert.equal((await read(body)).length, 2)
  body.data.unavailableProviders = ['example']
  assert.ok((await read(body)).every(row => row.coverage === 'partial'))
  await assert.rejects(read({ ...response(), state: 'partial' }), /No exact matches in the partial response/)
})

test('stops on inconsistent precision, malformed identity, unavailable data or throttling', async () => {
  await assert.rejects(read(response(contract, { ...contract, decimals: 18 })), /Conflicting/)
  await assert.rejects(read(response(contract, { ...contract, isNative: true })), /Conflicting native/)
  await assert.rejects(read(response({ ...contract, decimals: -1 })), /Invalid/)
  await assert.rejects(read(response({ ...native, isNative: false })), /Invalid/)
  await assert.rejects(read({ ...response(contract), state: 'unavailable' }), /unexpected/)
  await assert.rejects(read({ ...response(contract), resource: 'other' }), /unexpected/)
  let calls = 0
  await assert.rejects(lookup(args, async () => { calls++; return new Response(null, { status: 429 }) }), /Retry-After/)
  assert.equal(calls, 1)
})

test('rejects invalid chain IDs and full address inputs before any request', async () => {
  let calls = 0
  for (const change of [{ symbol: contract.address }, { symbol: 'A&B' }, { chain: 'solana' }, { chain: 'evm:0' }]) {
    await assert.rejects(lookup({ ...args, ...change }, () => { calls++ }), /Example/)
  }
  assert.equal(calls, 0)
})
