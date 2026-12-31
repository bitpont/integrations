import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fundingChoices } from '../examples/hosted/wallets/checkout-routes.mjs'
import { reserveCard } from '../examples/hosted/data/Bitpont-Strapi-reserve-cards.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const dir = join(root, 'examples', 'hosted')
const read = file => readFileSync(join(dir, file), 'utf8')

test('hosted configurations use the public URL and notebooks contain no outputs', () => {
  for (const name of readdirSync(dir, {recursive:true, withFileTypes:true})) {
    if (!name.isFile()) continue
    const text = readFileSync(join(name.parentPath, name.name), 'utf8')
    for (const match of text.matchAll(/https:\/\/www\.bitpont\.com\/api\/v1\/mcp[\w/?.=-]*/g)) {
      assert.equal(match[0], 'https://www.bitpont.com/api/v1/mcp', name.name)
    }
    if (name.name.endsWith('.json')) JSON.parse(text)
    if (name.name.endsWith('.ipynb')) {
      for (const cell of JSON.parse(text).cells.filter(cell => cell.cell_type === 'code')) {
        assert.equal(cell.execution_count, null)
        assert.deepEqual(cell.outputs, [])
      }
    }
  }
  assert.deepEqual(Object.keys(JSON.parse(read('markets/Bitpont-Solana-reads.openapi.json')).paths),
    ['/read/marinade.state', '/read/jupiter-lending.vaults'])
})

test('checkout options require a verified and current mainnet shortfall', () => {
  const order = {verifiedMainnetAsset:true, current:true, status:'open', missingUnits:1n,
    destination:'arbitrum:USDC', walletAddress:'ignored'}
  for (const invalid of [{current:false}, {status:'paid'}, {missingUnits:0n}, {missingUnits:1},
    {verifiedMainnetAsset:false}, {destination:'arbitrum:USDC.e'}]) {
    assert.deepEqual(fundingChoices({...order, ...invalid}), [])
  }
  for (const [destination, count] of [['solana:USDC',2],['arbitrum:USDC',3],['ethereum:ETH',4],['ethereum:USDC',4]]) {
    const choices = fundingChoices({...order,destination})
    assert.equal(choices.length,count)
    for (const {href,rel} of choices) {
      assert.match(href, /^https:\/\/www\.bitpont\.com\/(swap|bridge)\/[a-z0-9/-]+\/$/)
      assert.equal(rel,'noopener noreferrer')
    }
  }
})

test('ambiguous and mismatched Strapi reserves cannot display an active status', () => {
  const entry = {label:'Sample', network:'ethereum', asset:'0x' + 'a'.repeat(40)}
  const row = {...entry, active:true, paused:false, borrowing:true, frozen:false}
  const data = {network:entry.network, rows:[row]}
  const sample = {state:'available', resource:'sparklend.markets', data}
  assert.equal(reserveCard(entry,sample).status,'Borrowing flag on')
  assert.equal(reserveCard({...entry,network:'base'},sample).status,'Unknown')
  assert.equal(reserveCard(entry,{...sample,data:{...data,rows:[row,row]}}).status,'Unknown')
})

test('portable download matches the tracked examples and license', () => {
  execFileSync('python3',['-I','-B','examples/package_hosted.py','--check'],{cwd:root})
})
