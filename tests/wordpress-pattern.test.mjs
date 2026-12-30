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

test('the unsynced Base pattern contains 12 balanced core blocks', () => {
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

test('the Solana pattern separates two swaps from two BNB Smart Chain bridges', () => {
  const file = 'Bitpont-USDC-on-Solana.json';
  const solana = JSON.parse(read('examples/wordpress/' + file));
  assert.equal(solana.__file, 'wp_block');
  assert.equal(solana.syncStatus, 'unsynced');
  assert.equal(solana.title, 'Bitpont USDC on Solana');
  const markup = solana.content;
  const stack = [], blocks = [];
  for (const [, close, name, attributes] of markup.matchAll(/<!-- (\/?)wp:([\w/-]+)(.*?) -->/g)) {
    if (close) assert.equal(stack.pop(), name);
    else {
      if (attributes) JSON.parse(attributes);
      stack.push(name);
      blocks.push(name);
    }
  }
  const group = ['group', 'paragraph', 'buttons', 'button', 'button'];
  assert.deepEqual(stack, []);
  assert.deepEqual(blocks, ['group', 'heading', 'paragraph', ...group, ...group, 'paragraph']);
  const expected = [
    ['https://www.bitpont.com/swap/sol/usdc/', 'Swap SOL for USDC'],
    ['https://www.bitpont.com/swap/usdt/usdc/', 'Swap USDT for USDC'],
    ['https://www.bitpont.com/bridge/evm-56/usdc/solana/usdc/', 'Bridge USDC to Solana'],
    ['https://www.bitpont.com/bridge/evm-56/usdt/solana/usdc/', 'Bridge USDT to USDC on Solana'],
    ['https://www.bitpont.com/fees/', '0.40% Bitpont fee']
  ];
  assert.deepEqual([...markup.matchAll(/<a [^>]*href="([^"]+)"[^>]*>([^<]+)<\/a>/g)].map(m => m.slice(1)), expected);
  assert.match(markup, /From Solana[^]*Swap USDT for USDC[^]*From BNB Smart Chain[^]*Bridge USDC/);
  assert.match(markup, /Wait for USDC to arrive on Solana before making a separate payment/);
  assert.doesNotMatch(markup, /<(?:script|img|iframe|form|input|object|embed|link|style)\b|\bon\w+\s*=|javascript:|url\s*\(/i);
  assert.equal((markup.match(/https?:/gi) || []).length, expected.length);
  const guide = read('examples/wordpress/README.md');
  assert.ok(guide.includes(file));
  for (const [url] of expected) assert.ok(guide.includes(url));
});
