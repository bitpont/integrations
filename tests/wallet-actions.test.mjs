import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {actions, networks, walletAction} from '../examples/wallet-actions/links.mjs';

const readme = readFileSync(new URL('../examples/wallet-actions/README.md', import.meta.url), 'utf8');
const selector = readFileSync(new URL('../examples/wallet-actions/Bitpont-Wallet-Actions.html', import.meta.url), 'utf8');

test('only supported networks and explicit actions are accepted', () => {
  for (const pair of [['__proto__', 'batch'], ['base', 'wallet'], ['solana', 'https://invalid.example/'],
    ['bnb', 'batch?amount=10'], ['ethereum', 'buy'], ['base', 'constructor'], ['base', null]]) {
    assert.throws(() => walletAction(...pair), RangeError);
  }
});

test('all public links open just the intended page and expose no account or amount', () => {
  const seen = new Set();
  for (const network of networks) {
    for (const action of actions) {
      const {url, mobile, review} = walletAction(network, action);
      const destination = new URL(url);
      assert.equal(destination.origin, 'https://www.bitpont.com');
      assert.equal(destination.search + destination.hash, '');
      const launch = new URL(mobile);
      if (network === 'solana') {
        assert.equal(launch.origin, 'https://phantom.com');
        assert.equal(launch.pathname, '/ul/browse/' + encodeURIComponent(url));
        assert.deepEqual([...launch.searchParams], [['ref', 'https://github.com/bitpont/integrations/tree/main/examples/wallet-actions']]);
      } else {
        assert.equal(launch.origin + launch.pathname, 'https://rainbow.me/dapp');
        assert.deepEqual([...launch.searchParams], [['url', url]]);
        assert.ok(destination.pathname.includes('/' + network + '/'));
      }
      assert.equal(review.includes('Safe'), network === 'base');
      assert.ok(readme.includes('](' + url + ')'));
      assert.ok(readme.includes('](' + mobile + ')'));
      assert.ok(selector.includes(JSON.stringify(walletAction(network, action))));
      seen.add(url);
    }
  }
  assert.equal(seen.size, 9);
});
