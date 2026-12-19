import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const pattern = JSON.parse(read('examples/wordpress/Bitpont-USDC-on-Base.json'));
const html = pattern.content;
const routes = [
  'https://www.bitpont.com/swap/base/eth/usdc/',
  'https://www.bitpont.com/bridge/ethereum/usdc/base/usdc/',
  'https://www.bitpont.com/fees/'
];

test('the unsynced WordPress pattern contains 12 balanced core blocks', () => {
  assert.equal(pattern.__file, 'wp_block');
  assert.equal(pattern.syncStatus, 'unsynced');
  assert.equal(pattern.title, 'Bitpont USDC on Base');
  const stack = [];
  const names = [];
  for (const [, close, name] of html.matchAll(/<!-- (\/?)wp:([\w/-]+)/g)) {
    if (close) assert.equal(stack.pop(), name);
    else {
      stack.push(name);
      names.push(name);
    }
  }
  assert.deepEqual(stack, []);
  const option = ['group', 'paragraph', 'buttons', 'button'];
  assert.deepEqual(names, ['group', 'heading', 'paragraph', ...option, ...option, 'paragraph']);
});

test('both options lead directly to the stated market and retain the fee disclosure', () => {
  assert.deepEqual([...html.matchAll(/href="([^"]+)"/g)].map(m => m[1]), routes);
  assert.match(html, /I have ETH on Base[^]*?Swap ETH for USDC on Base/);
  assert.match(html, /I have USDC on Ethereum[^]*?Bridge USDC to Base/);
  assert.match(html, /minimum received, gas and provider charges/);
  assert.match(html, /Eligible routes can include a .*0\.40% Bitpont fee/);
  assert.match(html, /approve a transaction in your wallet/);
  assert.doesNotMatch(html, /<(?:script|img|iframe|form|input|object|embed|link|style)\b|\bon\w+\s*=|javascript:|url\s*\(/i);
  assert.equal((html.match(/https?:/gi) || []).length, routes.length);
  const guide = read('examples/wordpress/README.md');
  for (const url of routes) assert.ok(guide.includes(url));
  assert.ok(guide.includes('Bitpont-USDC-on-Base.json'));
  assert.equal(read('README.md').split('](examples/wordpress/README.md)').length, 2);
});
