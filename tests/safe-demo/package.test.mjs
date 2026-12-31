import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

const cwd = fileURLToPath(new URL('../../', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'Safe review '));
after(() => rmSync(dir, { recursive: true, force: true }));
const demo = 'examples/usdc-funding/safe-demo/';
const build = ['-I', '-B', demo + 'package.py'];
const zip = join(dir, 'review.zip');
execFileSync('python3', [...build, zip], { cwd });
execFileSync('unzip', ['-q', zip, '-d', dir]);
const root = join(dir, 'Bitpont-Safe-Review');
const read = name => readFileSync(join(root, name), 'utf8');
const html = read('Bitpont-Safe-Simulator.html');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];

test('the offline ZIP is reproducible and never overwrites an earlier download', () => {
  const other = join(dir, 'again.zip');
  execFileSync('python3', [...build, other], { cwd });
  for (const target of [zip, join(dir, 'index.html')]) {
    assert.notEqual(spawnSync('python3', [...build, target], { cwd }).status, 0);
  }
  assert.deepEqual(readFileSync(zip), readFileSync(other));
  const names = execFileSync('unzip', ['-Z1', zip], { encoding: 'utf8' }).trim().split('\n');
  const sums = read('SHA256SUMS').trim().split('\n');
  assert.equal(sums.length, 9);
  const listed = sums.map(line => {
    const [sha, name] = line.split('  ');
    assert.equal(createHash('sha256').update(read(name)).digest('hex'), sha);
    return 'Bitpont-Safe-Review/' + name;
  });
  assert.deepEqual(names.sort(), [...listed, 'Bitpont-Safe-Review/SHA256SUMS'].sort());
});

test('one offline script and stylesheet match the policy, with no external resources', () => {
  for (const tag of ['script', 'style']) {
    const blocks = [...html.matchAll(new RegExp('<' + tag + '>(.*?)</' + tag + '>', 'gs'))];
    assert.equal(blocks.length, 1);
    const sha = createHash('sha256').update(blocks[0][1]).digest('base64');
    assert.ok(html.includes(tag + "-src 'sha256-" + sha + "'"));
  }
  assert.ok(html.includes("connect-src 'none'"));
  assert.doesNotMatch(html, /<script\s|<(?:iframe|input|form)\b|@@[A-Z_]+@@|\b(?:fetch|WebSocket|XMLHttpRequest|sendBeacon)\(/i);
});

test('extracted CLI checks eight markets, opt-out, stale reads and invalid choices', () => {
  for (const source of ['', 'base-eth', 'ethereum-usdc', 'solana-usdc', 'optimism-usdc',
    'arbitrum-usdc', 'polygon-usdc', 'avalanche-usdc', 'bnb-usdc']) {
    const args = source ? [source] : [];
    const output = execFileSync(process.execPath, [demo + 'try-safe.mjs', ...args],
      { cwd: root, encoding: 'utf8' });
    assert.equal(output.split('https://www.bitpont.com/').length, source ? 2 : 1);
    assert.match(output, /old result was discarded/);
    assert.match(output, /No funding link\.\s*$/);
    if (source) assert.match(output, /6\.999999 USDC/);
  }
  for (const args of [[''], ['solana-sol'], ['bnb-usdc.e'], ['polygon-usdc?ref=1'], ['base-eth', 'bnb-usdc']]) {
    const result = spawnSync(process.execPath, [demo + 'try-safe.mjs', ...args], { cwd: root });
    assert.equal(result.status, 1);
    assert.equal(result.stdout.length, 0);
  }
});

// Run the actual inline script with an in-memory document and no network or wallet.
async function simulate(scenario, source, code = script) {
  const fields = new Map();
  const window = Object.assign(new EventTarget(), { matchMedia: () => ({ matches: false }) });
  const document = Object.assign(new EventTarget(), {
    defaultView: window, hidden: false,
    createElement: tag => Object.assign(new EventTarget(), {
      tag, setAttribute(key, value) { this[key] = value; },
      getBoundingClientRect: () => ({ bottom: 1 })
    }),
    getElementById(id) {
      if (!fields.has(id)) fields.set(id, Object.assign(new EventTarget(), { dataset: {}, value: '' }));
      return fields.get(id);
    }
  });
  const get = id => document.getElementById(id);
  const root = get('action');
  Object.assign(root, {
    ownerDocument: document, children: [],
    replaceChildren() { this.textContent = ''; this.children = []; },
    append(...items) { this.children.push(...items); },
    querySelector(tag) { return this.children.find(el => el.tag === tag); }
  });
  Object.defineProperty(root, 'textContent', {
    get() { return this.firstChild?.textContent ?? ''; },
    set(value) { this.firstChild = { textContent: value }; }
  });
  const copies = [];
  const listen = document.addEventListener.bind(document);
  document.addEventListener = (name, fn, options) => {
    if (options === true) copies.push([name, fn]);
    listen(name, fn, options);
  };
  get('scenario').value = scenario;
  get('source').value = source;
  let run;
  get('check').addEventListener = (event, fn) => { if (event === 'click') run = fn; };
  runInNewContext(code, { window, document, innerHeight: 800, performance, AbortController,
    setTimeout, clearTimeout, MutationObserver: class { observe() {} } });
  try {
    await run();
    return { state: get('state').textContent, link: root.querySelector('a')?.href,
      numbers: !get('numbers').hidden, copies };
  } finally {
    window.dispatchEvent(new Event('pagehide'));
  }
}

test('the selected balance cannot turn a rejected batch into coverage or a shortfall', async () => {
  const rejected = script.replace('0x' + '1'.repeat(40), '0x' + '4'.repeat(40));
  assert.notEqual(rejected, script);
  for (const balance of ['exact', 'surplus', 'gap', 'tiny']) {
    for (const source of ['', 'solana-usdc']) {
      const bad = await simulate(balance, source, rejected);
      assert.equal(bad.state, 'Unavailable');
      assert.equal(bad.link, undefined);
      assert.equal(bad.numbers, false);
      const good = await simulate(balance, source);
      const covered = balance === 'exact' || balance === 'surplus';
      assert.equal(good.state, covered ? 'Covered' : 'Shortfall');
      assert.equal(good.numbers, true);
      assert.equal(good.link, covered || !source ? undefined :
        'https://www.bitpont.com/bridge/solana/usdc/base/usdc/#sourceToken');
    }
  }
});

test('a late summary copy cannot reopen a retired review', async () => {
  const { copies, link } = await simulate('gap', 'base-eth');
  assert.equal(link, 'https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace');
  assert.deepEqual(copies.map(([type]) => type), ['click', 'auxclick', 'contextmenu', 'dragstart']);
  for (const [, handler] of copies) {
    const copy = { href: link, removeAttribute(key) { delete this[key]; } };
    let blocked = false;
    handler({ target: { closest: () => copy }, preventDefault() { blocked = true; } });
    assert.ok(blocked);
    assert.equal(copy.href, undefined);
  }
});
