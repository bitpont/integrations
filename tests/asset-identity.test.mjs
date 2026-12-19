import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { networks, resolveMarket } from '../core/catalogue.mjs';
import { quoteInput } from '../core/market-quote.mjs';

const script = fileURLToPath(new URL('../examples/asset-identity.mjs', import.meta.url));
const run = (code, ...args) => {
  const result = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
  assert.equal(result.status, code, result.stderr);
  if (code === 1) {
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /--address/);
  } else {
    assert.equal(result.stderr, '');
    return JSON.parse(result.stdout);
  }
};
const zero = '0x' + '0'.repeat(40);
const arcUsdc = '0x3600000000000000000000000000000000000000';
const solana = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

test('all snapshot chains appear once and match the reference and discovery holds', () => {
  const { networks: list } = run(0, '--networks');
  const doc = readFileSync(new URL('../docs/network-reference.md', import.meta.url), 'utf8');
  assert.equal(list.length, 60);
  assert.equal(new Set(list.map(n => n.chain)).size, 60);
  for (const n of list) {
    assert.ok(doc.includes('| ' + n.name + ' | `' + n.chain + '` |'));
    for (const [product, ns] of Object.entries(networks)) {
      assert.equal(n.products[product], ns.find(t => t.chain === n.chain)?.network);
    }
  }
  assert.deepEqual(list.filter(n => n.discoveryPaused).map(n => n.name), ['Abstract','Zircuit']);
});

test('symbol searches return every distinct address with no automatic choice', () => {
  const r = run(2, 'evm:5042', '--symbol', 'uSdC');
  assert.equal(r.status, 'address-required');
  assert.equal(r.count, 13);
  assert.equal(new Set(r.matches.map(t => t.address)).size, 13);
  assert.ok(r.matches.some(t => t.address === zero && t.listings[0].decimals === 18));
  const erc = r.matches.find(t => t.address === arcUsdc);
  assert.deepEqual(erc.listings.map(t => t.decimals), [6, 6]);
  assert.equal(run(2, 'evm:3343', '--symbol', 'USDC').status, 'address-required');
});

test('exact addresses never fall back to tickers or prefixes', () => {
  for (const input of ['USDC', arcUsdc.slice(0, -1), '0x0']) {
    const r = run(2, 'evm:5042', '--address', input);
    assert.equal(r.status, 'absent-from-snapshot');
    assert.deepEqual(r.matches, []);
  }
});

test('same sentinel has different meanings on Arc and Etherlink', () => {
  for (const [id, ticker, product] of [['evm:42793', 'XTZ', 'swap'], ['evm:5042', 'USDC', 'bridge']]) {
    const r = run(0, id, '--address', zero);
    assert.equal(r.count, 1);
    const [listing] = r.matches[0].listings;
    assert.equal(listing.native, true);
    assert.equal(listing.product, product);
    assert.equal(listing.symbol, ticker);
  }
});

test('bridge amounts use the selected Stable or Arc interface, not the ticker or destination', async () => {
  const stable = '0x779ded0c9e1022225f8e0630b35a9b54be713736';
  const record = run(0, 'evm:988', '--address', stable);
  assert.deepEqual(record.matches[0].listings, [
    { product: 'bridge', symbol: 'USDT0', decimals: 6, native: false, flagged: false }
  ]);
  assert.equal(run(2, 'evm:988', '--address', zero).status, 'absent-from-snapshot');

  // Exercise input conversion only. No provider request or liquidity assumption.
  for (const [network, address, units] of [
    ['evm-988', stable, '1250000'],
    ['evm-5042', arcUsdc, '1250000'],
    ['evm-5042', zero, '1250000000000000000']
  ]) {
    const route = await resolveMarket(`b~${network}~${address}~ethereum~${zero}`);
    const { body } = quoteInput(route, '1.25', 50);
    assert.equal(body.from, address);
    assert.equal(body.amount, units);
    if (units === '1250000') assert.throws(() => quoteInput(route, '1.2500001', 50), /precision/);
  }
});

test('a checksummed EVM address matches only the selected network', () => {
  const edge = '0x98d2919b9A214E6Fa5384AC81E6864bA686Ad74c';
  const r = run(0, 'evm:3343', '--address', edge);
  assert.equal(r.matches[0].address, edge.toLowerCase());
  assert.equal(r.matches[0].listings[0].decimals, 6);
  assert.equal(run(2, 'evm:81224', '--address', edge).count, 0);
});

test('Solana mints are case sensitive and flagged tokens require review', () => {
  assert.equal(run(0, 'solana:mainnet', '--address', solana).count, 1);
  assert.equal(run(2, 'solana:mainnet', '--address', solana.toLowerCase()).count, 0);
  const flag = run(2, 'solana:mainnet', '--address', '5NervA6LyRtqeacVug3wint61ExBJn2paE7xG3iPW9Tv');
  assert.equal(flag.status, 'review-required');
  assert.ok(flag.matches[0].warnings.includes('flagged'));
});

test('audit reconciles all records with no precision or native flag conflicts', () => {
  const r = run(2, '--audit');
  assert.deepEqual([r.listings, r.identities, r.shared, r.flagged], [70421, 59002, 11419, 2]);
  assert.equal(r.listings, r.identities + r.shared);
  assert.deepEqual(r.conflicts, []);
});

test('paused networks stay paused even for exact identifiers', () => {
  for (const id of ['evm:2741', 'evm:48900']) {
    assert.equal(run(2, id, '--address', zero).status, 'discovery-paused');
  }
});

test('invalid inputs never trigger a broad search', () => {
  for (const args of [[], ['--audit', 'x'], ['evm:99999999', '--address', zero],
    ['evm:1', '--address', ''], ['evm:1', '--symbol', 'USDC\n'], ['evm:1', '--unknown', zero]]) {
    run(1, ...args);
  }
});
