import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../examples/chain-metadata.mjs', import.meta.url));
const row = (chainId, name, symbol, decimals = 18) =>
  ({ chainId, name, nativeCurrency: { name: symbol, symbol, decimals } });
const stable = row(988, 'Stable Mainnet', 'USDT0');
function check(code, data, ...ids) {
  const dir = mkdtempSync(join(tmpdir(), 'bitpont-registry-'));
  try {
    const file = join(dir, 'chains.json');
    writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data));
    const r = spawnSync(process.execPath, [script, file, ...ids], { encoding: 'utf8', timeout: 10000 });
    assert.equal(r.status, code, r.stderr);
    assert.doesNotMatch(r.stdout + r.stderr, /do-not-log/);
    if (code === 1) {
      assert.equal(r.stdout, '');
      assert.ok(r.stderr.trim());
      return;
    }
    assert.equal(r.stderr, '');
    return JSON.parse(r.stdout);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('Stable gas reference is independent of ERC-20 precision and rejects the old label', () => {
  const r = check(0, [{ ...stable, rpc: ['https://do-not-log.invalid'] }], 'evm:988');
  assert.deepEqual(r.results[0].reference, [{ source: 'Stable v1.2.0', symbol: 'USDT0', decimals: 18 }]);
  assert.equal(r.review, 0);
  const old = check(2, [row(988, 'Stable', 'gUSDT', 6)], 'evm:988');
  assert.deepEqual(old.results[0].findings, ['legacy-gas-name', 'different-symbol', 'different-decimals']);
});

test('missing, duplicate and malformed records never select an arbitrary currency', () => {
  const records = [stable, stable, row(5042, 'Arc', 'USDC', '18'), { chainId: 1 }];
  const r = check(2, records, 'evm:988', 'evm:42018', 'evm:5042', 'evm:1');
  assert.deepEqual(r.results.map(v => v.findings),
    [['duplicate-id'], ['missing-id'], ['invalid-metadata'], ['invalid-metadata']]);
  assert.ok(r.results.every(v => v.registry === null));
});

test('resolves by ID and reports collisions, unknown native data and registry warnings', () => {
  const r = check(2, [
    row(81224, 'Codex', 'ETH'), row(999, 'Wanchain Testnet', 'WAN'), row(5042, 'Arc', 'USDC'),
    { ...row(2020, 'Ronin', 'RON'), redFlags: ['reusedChainId'] }, row(100, 'Gnosis', 'XDAI')
  ], 'evm:999', 'evm:81224', 'evm:5042', 'evm:2020', 'evm:100');
  assert.deepEqual(r.results.map(v => v.findings),
    [['testnet', 'different-symbol'], ['native-unknown'], [], ['registry-flag'], ['symbol-case']]);
  assert.deepEqual(r.results[1].reference, []);
  assert.equal(r.results[2].reference[0].decimals, 18);
  assert.equal(r.review, 4);
});

test('default covers every EVM ID once and retains both discovery holds', () => {
  const r = check(2, [stable]);
  assert.equal(r.checked, 54);
  assert.equal(new Set(r.results.map(v => v.chain)).size, 54);
  assert.equal(r.review, 53);
  assert.deepEqual(r.results.filter(v => v.findings.includes('discovery-paused')).map(v => v.name),
    ['Abstract', 'Zircuit']);
});

test('rejects malformed or ambiguous input without printing the source data', () => {
  for (const bad of ['{do-not-log', {}, [null], [{ chainId: '988' }], [{ chainId: 2 ** 53 }]])
    check(1, bad);
  for (const ids of [['evm:988', 'evm:988'], ['evm:0988'], ['solana:mainnet'], ['--live']])
    check(1, [stable], ...ids);
});
