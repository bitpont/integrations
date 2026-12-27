import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
const catalog = JSON.parse(read('quantcept-marketplace.json'))
const manifest = JSON.parse(read('quantcept/bitpont-mcp-remote/quantcept-plugin.json'))
const guide = read('quantcept/README.md')

test('Bitpont catalog selects exactly the intended Git folder', () => {
  assert.equal(catalog.name, 'bitpont')
  assert.equal(catalog.plugins.length, 1)
  const [entry] = catalog.plugins
  assert.equal(entry.name, 'bitpont-mcp-remote')
  assert.equal(entry.name, manifest.name)
  assert.deepEqual(entry.source, {
    source: 'git-subdir',
    url: 'https://github.com/bitpont/integrations.git',
    path: 'quantcept/bitpont-mcp-remote'
  })
})

test('Manifest declares only a hosted server and metadata', () => {
  assert.deepEqual(Object.keys(manifest).sort(), ['author', 'description', 'mcpServers', 'name', 'version'])
  assert.deepEqual(manifest.mcpServers, {
    bitpont: { type: 'http', url: 'https://www.bitpont.com/api/v1/mcp?catalog=full' }
  })
})

test('Guide covers installation, permissions and removal for this catalog', () => {
  assert.ok(read('README.md').includes('](quantcept/README.md)'))
  assert.ok(guide.includes('quantcept plugin marketplace add github:bitpont/integrations'))
  assert.ok(guide.includes('quantcept plugin install ' + manifest.name + '@' + catalog.name))
  assert.ok(guide.includes('quantcept plugin uninstall ' + manifest.name))
  assert.ok(guide.includes(manifest.mcpServers.bitpont.url))
  assert.ok(guide.includes('Keep approvals enabled'))
})
