import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const directory = new URL('../examples/agent-connections/', import.meta.url)
const read = name => readFileSync(new URL(name, directory), 'utf8')
const full = 'https://www.bitpont.com/api/v1/mcp?catalog=full'
const compact = 'https://www.bitpont.com/api/v1/mcp?catalog=compact'
const allowed = ['bitpont_searchTools', 'bitpont_getTool']
const server = bitpont => ({mcpServers: {bitpont}})
const connector = {type: 'mcp', server_label: 'bitpont', server_url: compact, allowed_tools: allowed}
const configs = {
  'cursor.json': server({url: full}),
  'claude-code.json': server({type: 'http', url: full}),
  'copilot.json': server({type: 'http', url: compact, tools: allowed}),
  'gemini-cli.json': server({httpUrl: compact, includeTools: allowed, trust: false}),
  'openai-responses.json': {tools: [{...connector, require_approval: 'always'}]},
  'grok-responses.json': {tools: [connector]},
  'claude-messages.json': {
    mcp_servers: [{type: 'url', url: compact, name: 'bitpont'}],
    tools: [{
      type: 'mcp_toolset', mcp_server_name: 'bitpont', default_config: {enabled: false},
      configs: Object.fromEntries(allowed.map(name => [name, {enabled: true}]))
    }]
  }
}
const toml = url => '[mcp_servers.bitpont]\nurl = "' + url + '"\n'
const files = {
  ...Object.fromEntries(Object.entries(configs).map(([k, v]) => [k, JSON.stringify(v, null, 2) + '\n'])),
  'grok-build.toml': toml(full),
  'codex.toml': toml(compact) + 'enabled_tools = ' + JSON.stringify(allowed).replace(',', ', ') +
    '\ndefault_tools_approval_mode = "prompt"\n'
}

const guide = read('README.md')
const base = 'https://raw.githubusercontent.com/bitpont/integrations/main/examples/agent-connections/'
for (const [file, settings] of Object.entries(files)) {
  test(file + ' contains only the reviewed settings and is linked', () => {
    assert.equal(read(file), settings)
    assert.ok(guide.includes('](' + base + file + ')'))
  })
}

test('the setup guide covers both catalogues and the compact permission boundary', () => {
  assert.ok(guide.includes(full) && guide.includes(compact))
  for (const name of [...allowed, 'bitpont_callTool', 'bitpont_read_bridge_tokens']) {
    assert.ok(guide.includes(name))
  }
})

test('product guides cover each product once', () => {
  const ids = [...guide.matchAll(/^\| `([a-z]+)` \| \[.+?\]\(https:\/\/www\.bitpont\.com\/[^)]+\) \| \[Guide\]\(https:\/\/www\.bitpont\.com\/help\/ai-agents\/[^)]+\)/gm)]
  assert.deepEqual(ids.map(m => m[1]), [
    'swap', 'bridge', 'earn', 'perps', 'liquidity', 'portfolio', 'treasury',
    'operations', 'options', 'hyperliquid', 'business', 'discovery', 'referrals'
  ])
})

test('the download contains exactly the settings, guide and integration license', () => {
  assert.ok(guide.includes('](' + base + 'Bitpont-Agent-Connections.zip)'))
  execFileSync('python3', ['-I', '-S', '-B', '-c', `
from pathlib import Path
import sys, zipfile
expected = {name: Path(name) for name in sys.argv[1:]}
expected['LICENSE'] = Path('../../LICENSE')
with zipfile.ZipFile('Bitpont-Agent-Connections.zip') as archive:
    assert sorted(archive.namelist()) == sorted(expected)
    for name, path in expected.items():
        assert archive.read(name) == path.read_bytes(), name
        assert archive.getinfo(name).external_attr >> 16 == 0o100644
`, 'README.md', ...Object.keys(files)], {cwd: fileURLToPath(directory)})
})
