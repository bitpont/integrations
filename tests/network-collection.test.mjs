import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { networks } from '../core/catalogue.mjs';

const generator = fileURLToPath(new URL('../examples/network-collection.mjs', import.meta.url));
const file = readFileSync(new URL('../examples/Bitpont.postman_collection.json', import.meta.url), 'utf8');
const collection = JSON.parse(file);
const run = (...args) => spawnSync(process.execPath, [generator, ...args], { encoding: 'utf8' });
const allowed = networks.bridge.filter(n => !['evm:2741', 'evm:48900'].includes(n.chain));

test('the checked-in Postman v2.1 download is reproducible', () => {
  const full = run();
  assert.equal(full.status, 0, full.stderr);
  assert.equal(full.stdout, file);
  assert.equal(collection.info.schema, 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json');
});

test('each folder joins only matching chains, including networks whose slugs differ', () => {
  const chains = new Map([...allowed, ...networks.swap].map(n => [n.chain, n.name]));
  assert.equal(chains.size, 58);
  assert.equal(collection.item.length, chains.size);
  assert.equal(new Set(collection.item.map(f => f.name)).size, chains.size);
  for (const [chain, name] of chains) {
    const folder = collection.item.find(f => f.name === name);
    const swap = networks.swap.find(n => n.chain === chain);
    const expected = [];
    if (swap) expected.push('https://www.bitpont.com/api/v1/agent/discovery/swap-integration?network=' + swap.network);
    if (allowed.some(n => n.chain === chain)) expected.push('https://www.bitpont.com/api/v1/read/bridge.tokens?chainId=' + chain);
    assert.deepEqual(folder.item.map(i => i.request.url.raw), expected, name);
  }
});

test('78 distinct read-only requests use matching raw and structured URLs without pre-encoding', () => {
  const requests = collection.item.flatMap(f => f.item);
  assert.equal(new Set(requests.map(i => i.request.url.raw)).size, 78);
  assert.equal(requests.length, 78);
  for (const { request } of requests) {
    const { url } = request;
    assert.equal(request.method, 'GET');
    assert.equal(url.query.length, 1);
    const [{ key, value }] = url.query;
    assert.doesNotMatch(value, /%/);
    const target = new URL(url.raw);
    assert.equal(target.origin, 'https://www.bitpont.com');
    assert.equal(target.searchParams.get(key), value);
    assert.equal(url.protocol + '://' + url.host.join('.') + '/' + url.path.join('/') + '?' + key + '=' + value, url.raw);
  }
  assert.doesNotMatch(file, /"(?:auth|event|script|variable|body|header|cookie|proxy|certificate)"\s*:|\{\{/);
});

test('a single chain can be exported by exact chain ID', () => {
  for (const [id, name] of [['evm:5042', 'Arc'], ['solana:mainnet', 'Solana'], ['evm:3343', 'Edge'], ['aptos:1', 'Aptos']]) {
    const one = run(id);
    assert.equal(one.status, 0, one.stderr);
    assert.deepEqual(JSON.parse(one.stdout).item, collection.item.filter(f => f.name === name));
  }
});

test('a typo, held network or extra argument never falls back to all networks', () => {
  for (const args of [[''], ['arc'], ['evm:2741'], ['evm:48900'], ['evm:1&x=1'], ['evm:1','evm:10']]) {
    const bad = run(...args);
    assert.equal(bad.status, 1);
    assert.equal(bad.stdout, '');
  }
});
