import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { allowed, marketId, networks, resolveMarket, tokensFor } from '../core/catalogue.mjs';

const script = fileURLToPath(new URL('../examples/swap.mjs', import.meta.url));
const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
const usdc = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
const sol = 'So11111111111111111111111111111111111111112';
const solUsdc = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

function rejects(...args) {
  const result = run(...args);
  assert.equal(result.status, 1, args.join(' '));
  assert.equal(result.stdout, '');
  assert.ok(result.stderr.trim());
}

test('network list uses swap slugs and distinguishes assets with no native selector', () => {
  const result = run('--networks');
  assert.equal(result.status, 0, result.stderr);
  const rows = result.stdout.trim().split('\n').slice(1);
  assert.equal(rows.length, 26);
  assert.deepEqual(rows.map(row => row.split('\t')[0]).sort(), networks.swap.map(n => n.network).sort());
  assert.match(result.stdout, /^bnb\tBNB Chain\tnative \(BNB\)/m);
  for (const slug of ['arc', 'solana']) {
    assert.doesNotMatch(rows.find(row => row.startsWith(slug + '\t')), /native/i);
  }
  assert.match(result.stderr, /Offline catalogue/);
});

test('one valid direction on every swap network produces a canonical market link', async () => {
  for (const { network } of networks.swap) {
    const tokens = await tokensFor('swap', network);
    const from = tokens.find(t => t.reviewed && !t.flagged);
    const choices = tokens.filter(t => !t.flagged && allowed(from, t));
    const to = choices.find(t => t.reviewed) ?? choices[0];
    const pair = await resolveMarket(marketId(from, to));
    const result = run(network, from.native ? 'native' : from.address, to.address);
    assert.equal(result.status, 0, network + ' ' + result.stderr);
    assert.equal(result.stdout, '<script defer src="/bitpont.js"></script>\n' +
      `<bitpont-swap market="${pair.id}" theme="dark"></bitpont-swap>\n`, network);
    assert.ok(result.stderr.includes('Market ID ' + pair.id), network);
    assert.ok(result.stderr.includes('Review URL ' + pair.url), network);
    if (!to.reviewed) assert.match(result.stderr, /Unreviewed token/i);
  }
});

test('case-insensitive exact symbol lookup shows both Ethereum USDC contracts separately', () => {
  const result = run('--find', 'ethereum', 'uSdC');
  assert.equal(result.status, 0, result.stderr);
  const [header, ...rows] = result.stdout.trim().split('\n');
  assert.equal(header, 'Identifier\tReview\tSelector');
  const other = '0x564fa4e3eee769b911643ddc637e8fb8489cc1a2';
  assert.deepEqual(rows.sort(), [
    usdc + '\treviewed\taddress only',
    other + '\tunreviewed\taddress only'
  ].sort());
  rejects('--find', 'ethereum', 'USDC-no-such-asset');
  rejects('ethereum', 'native', 'USDC');
});

test('EVM identifiers normalize while Solana requires exact mint case', () => {
  const result = run('ethereum', '0x' + usdc.slice(2).toUpperCase(), 'native');
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.stdout.includes(`s~ethereum~${usdc}~0x${'0'.repeat(40)}"`));
  rejects('solana', sol, solUsdc.toLowerCase());
  rejects('solana', 'native', solUsdc);
  rejects('arc', 'native', '0xbef5f6d51cb62b58e6a8f77868681825c6fe21c1');
});

test('flagged assets, restricted TRON pairs and identical assets produce no embed', async () => {
  const flagged = (await tokensFor('swap', 'solana')).find(t => t.flagged);
  const found = run('--find', 'solana', flagged.symbol);
  assert.equal(found.status, 0, found.stderr);
  assert.ok(found.stdout.split('\n').includes(flagged.address + '\tflagged\tblocked'));
  rejects('solana', sol, flagged.address);
  rejects('solana', flagged.address, solUsdc);
  rejects('tron', 'native', 'TNUC9Qb1rRpS5CbWLmNMxXBjyFoydXjWFR');
  rejects('ethereum', usdc, usdc);
});

test('rejects bridge slugs, malformed arguments and HTML in an identifier', () => {
  rejects('evm-56', 'native', '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d');
  rejects('ethereum', 'native');
  rejects('ethereum', 'native', usdc, 'extra');
  rejects('ethereum', 'native', usdc + '~extra');
  rejects('ethereum', 'native', '"><script>');
});
