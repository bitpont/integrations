import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tokensFor } from '../core/catalogue.mjs';

const script = fileURLToPath(new URL('../examples/bridge.mjs', import.meta.url));
const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
const elysium = 'evm-99901';
const zero = '0x' + '0'.repeat(40);

function rejects(...args) {
  const result = run(...args);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.ok(result.stderr.trim());
}

test('native selects the Elysium gas asset even when another token shares its symbol', async () => {
  const hype = (await tokensFor('bridge', elysium)).filter(token => token.symbol === 'HYPE');
  assert.ok(hype.some(token => !token.native));
  assert.ok(hype.some(token => token.native && token.address === zero));
  const result = run('ethereum', 'native', elysium, 'native');
  const id = `b~ethereum~${zero}~${elysium}~${zero}`;
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, '<script defer src="/bitpont.js"></script>\n' +
    `<bitpont-bridge market="${id}" theme="light"></bitpont-bridge>\n`);
  assert.ok(result.stderr.includes('Market ID ' + id));
  assert.ok(result.stderr.includes('Review URL https://www.bitpont.com/bridge/ethereum/eth/evm-99901/hype/'));
  rejects('ethereum', 'native', elysium, 'HYPE');
});

test('an exact unreviewed HYPE contract keeps its own address and emits a warning', () => {
  const contract = '0x1f7c76fbd2a3b819f91a2a918797242a17008487';
  const result = run('ethereum', 'native', elysium, contract);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.stdout.includes(`~${elysium}~${contract}"`));
  assert.match(result.stderr, /Unreviewed token/);
});

test('preserves Solana mint case and normalizes EVM addresses', () => {
  const mint = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
  const usdc = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
  const result = run('solana', mint, 'base', usdc);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.stdout.includes(`b~solana~${mint}~base~${usdc.toLowerCase()}`));
  rejects('solana', mint.toLowerCase(), 'base', usdc);
});

test('rejects missing native flags, same-chain pairs and networks on hold', () => {
  for (const network of ['evm-4217', 'ethereum', 'evm-2741', 'evm-48900']) {
    rejects('ethereum', 'native', network, 'native');
  }
});

test('Abstract ETH withdrawals offer only a hosted gas estimate and explain where to execute', () => {
  const result = run('evm-2741', 'native', 'ethereum', 'native');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, '<a href="https://www.bitpont.com/bridge/evm-2741/eth/ethereum/eth/" rel="noreferrer">' +
    'Estimate gas for an Abstract ETH withdrawal to Ethereum</a>\n' +
    '<p>Submit on Abstract’s native bridge and finalize on Ethereum. Both steps require wallet approval.</p>\n');
  assert.match(result.stderr, /Estimate only/);
  assert.doesNotMatch(result.stderr, /Market ID/);
});

test('the withdrawal link cannot be used for other tokens, networks or directions', () => {
  rejects('ethereum', 'native', 'evm-2741', 'native');
  rejects('evm-2741', 'native', 'base', 'native');
  rejects('evm-2741', zero, 'ethereum', 'native');
  rejects('evm-2741', 'native', 'ethereum', 'ETH');
  rejects('evm-2741', 'native', 'ethereum', 'native', 'extra');
  rejects('evm-48900', 'native', 'ethereum', 'native');
});

test('invalid input never produces an HTML fragment', () => {
  rejects('ethereum', 'native', elysium);
  rejects('ethereum', 'native', elysium, 'native', 'extra');
  rejects('ethereum', 'native', elysium, 'native~extra');
  rejects('ethereum', 'native', elysium, '"><script>');
  rejects('unknown', 'native', elysium, 'native');
});

test('network list distinguishes explicit addresses from reviewed native selectors', () => {
  const result = run('--networks');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^evm-99901\tElysium\tnative \(HYPE\)/m);
  assert.match(result.stdout, /^evm-4217\tTempo\taddress only$/m);
  assert.doesNotMatch(result.stdout, /^evm-(2741|48900)\t/m);
  assert.match(result.stderr, /Offline catalogue/);
});

test('bridge search keeps the two HYPE assets separate and excludes networks on hold', () => {
  const result = run('--find', elysium, 'hype');
  assert.equal(result.status, 0, result.stderr);
  const rows = result.stdout.trim().split('\n').slice(1);
  assert.equal(rows.length, 2);
  assert.ok(rows.includes(zero + '\treviewed\tnative or address'));
  assert.ok(rows.some(row => row.endsWith('\tunreviewed\taddress only')));
  rejects('--find', 'evm-2741', 'ETH');
  rejects('--find', 'evm-48900', 'ETH');
});
