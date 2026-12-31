import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {actions, actionsFor, networks, walletAction, walletsFor} from '../examples/wallet-actions/links.mjs';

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

test('all six Solana pairs and mass send open the exact market in each supported wallet', () => {
  const handlers = new Map([
    ['Phantom', 'https://phantom.com/ul/browse/'],
    ['Solflare', 'https://solflare.com/ul/v1/browse/'],
    ['Backpack', 'https://backpack.app/ul/v1/browse/'],
  ]);
  assert.deepEqual(walletsFor('solana'), [...handlers.keys()]);
  const embedded = JSON.parse(selector.split('const data=')[1].split(',images=')[0]);
  const images = JSON.parse(selector.split(',images=')[1].split(',get=id=>')[0]);
  const expected = [];
  for (const network of networks) {
    for (const wallet of walletsFor(network)) {
      for (const action of actionsFor(network)) {
        const row = walletAction(network, action, wallet);
        expected.push(row);
        assert.ok(readme.includes('](' + row.url + ')'));
        assert.ok(readme.includes('](' + row.mobile + ')'));
        if (network !== 'solana') continue;
        const launch = new URL(row.mobile);
        assert.equal(launch.origin + launch.pathname, handlers.get(wallet) + encodeURIComponent(row.url));
        assert.deepEqual([...launch.searchParams], [['ref', 'https://github.com/bitpont/integrations/tree/main/examples/wallet-actions']]);
        if (action !== 'batch' && action !== 'bridge') {
          const pair = row.title.split(' → ').map(token => token.toLowerCase());
          assert.equal(row.url, 'https://www.bitpont.com/swap/' + pair.join('/') + '/');
        }
      }
    }
  }
  assert.deepEqual(embedded, expected);
  assert.equal(new Set(images).size, expected.length);
  assert.equal(images.length, 31);
  assert.equal(new Set(expected.map(x => x.mobile)).size, 31);
});

test('bridge links open the exact native USDC route for the source wallet', () => {
  for (const [source, destination] of [['solana', 'base'], ['base', 'solana']]) {
    assert.ok(actionsFor(source).includes('bridge'));
    for (const wallet of walletsFor(source)) {
      const {url, mobile, title, review} = walletAction(source, 'bridge', wallet);
      const destName = destination === 'base' ? 'Base' : 'Solana';
      assert.equal(title, 'Bridge USDC to ' + destName);
      assert.ok(review.includes(destName + ' recipient'));
      assert.equal(url, 'https://www.bitpont.com/bridge/' + source + '/usdc/' + destination +
        '/usdc/?utm_source=github&utm_medium=repository&utm_campaign=usdc_bridge&utm_content=wallet_actions_' +
        source + '_' + destination + '#bridgeTicket');
      const launch = new URL(mobile);
      if (source === 'base') {
        assert.equal(launch.origin + launch.pathname, 'https://rainbow.me/dapp');
        assert.deepEqual([...launch.searchParams], [['url', url]]);
      } else {
        assert.equal(decodeURIComponent(launch.pathname.split('/').pop()), url);
      }
    }
  }
  assert.ok(!actionsFor('bnb').includes('bridge'));
  assert.throws(() => walletAction('bnb', 'bridge'), RangeError);
  assert.throws(() => walletAction('solana', 'bridge', 'Rainbow'), RangeError);
  assert.throws(() => walletAction('base', 'bridge', 'Phantom'), RangeError);
});

test('chain-specific wallet and action choices cannot be mixed', () => {
  for (const args of [['base', 'usdt-usdc'], ['solana', 'buy', 'Rainbow'], ['bnb', 'batch', 'Phantom'],
    ['solana', 'sell', 'https://invalid.example'], ['solana', 'usdt-sol', '__proto__']]) {
    assert.throws(() => walletAction(...args), RangeError);
  }
});

test('Solana mass send opens wallet execution while EVM payment links identify drafts', () => {
  for (const wallet of walletsFor('solana')) {
    const row = walletAction('solana', 'batch', wallet);
    assert.equal(row.url, 'https://www.bitpont.com/treasury/solana-workspace/');
    assert.equal(row.title, 'Mass send');
    assert.ok(decodeURIComponent(row.mobile).includes(row.url));
    assert.ok(!row.mobile.includes('solana-bulk-payments'));
  }
  for (const name of ['base', 'bnb']) {
    const row = walletAction(name, 'batch');
    assert.equal(row.title, 'Payment draft');
    assert.equal(row.url, 'https://www.bitpont.com/treasury/' + name + '/bulk-payments/');
    assert.ok(readme.includes('[Payment draft](' + row.url + ')'));
  }
});
