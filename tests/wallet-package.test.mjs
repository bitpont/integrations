import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const build = join(root, 'examples/usdc-funding/package_wallet.py');
const python = ['-I', '-B'];
const hash = data => createHash('sha256').update(data);
function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'wallet checkout '));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('standalone checkout is reproducible and usable after extraction without installing dependencies', t => {
  const cwd = temp(t);
  const zip = join(cwd, 'review.zip');
  for (const name of [zip, join(cwd, 'rebuilt.zip')]) {
    const result = execFileSync('python3', [...python, build, name], { cwd, encoding: 'utf8' });
    assert.equal(result.trim().split(' ')[0], hash(readFileSync(name)).digest('hex'));
  }
  assert.deepEqual(readFileSync(zip), readFileSync(join(cwd, 'rebuilt.zip')));
  execFileSync('python3', [...python, '-m', 'zipfile', '-e', zip, cwd], { cwd });
  const dir = join(cwd, 'Bitpont-Wallet-Checkout');
  const read = file => readFileSync(join(dir, file), 'utf8');
  const files = ['LICENSE', 'tests/coinbase-checkout.test.mjs', 'tests/mipd-funding.test.mjs',
    ...['COINBASE.md', 'MIPD.md', 'coinbase-checkout.mjs', 'mipd-funding.mjs', 'source-panel.mjs',
      'funding.mjs', 'wallet-checkout.html', 'wallet-checkout.mjs'].map(file => 'examples/usdc-funding/' + file)];
  for (const file of files) assert.equal(read(file), readFileSync(join(root, file), 'utf8'));
  const listed = [...files, 'README.md', 'checkout.html'].sort();
  assert.equal(read('SHA256SUMS'), listed.map(file => hash(read(file)).digest('hex') + '  ' + file + '\n').join(''));
  for (const file of listed.filter(f => f.endsWith('.md'))) {
    for (const [, path] of read(file).matchAll(/\]\(([^)]+)\)/g)) {
      if (path.startsWith('https://') || path.startsWith('#')) continue;
      assert.ok(existsSync(join(dir, dirname(file), path.split('#')[0])), file + ' links to ' + path);
    }
  }
  const page = read('checkout.html');
  const script = page.match(/<script>([\s\S]+?)<\/script>/)[1];
  assert.ok(page.includes("script-src 'sha256-" + hash(script).digest('base64') + "'"));
  assert.ok(page.includes("connect-src 'none'"));
  assert.doesNotMatch(page, /<script[^>]+src=|window\.ethereum|eth_requestAccounts|eth_sendTransaction/);
  execFileSync(process.execPath, ['--test', 'tests/coinbase-checkout.test.mjs', 'tests/mipd-funding.test.mjs'],
    { cwd: dir, env: { ...process.env, NODE_TEST_CONTEXT: undefined } });
});

test('missing files and symbolic links fail before any archive is written', t => {
  const cwd = temp(t);
  const script = join(cwd, 'examples/usdc-funding/package_wallet.py');
  mkdirSync(dirname(script), { recursive: true });
  copyFileSync(build, script);
  const license = join(cwd, 'LICENSE');
  for (const state of ['missing', 'empty', 'symlink']) {
    if (state === 'empty') writeFileSync(license, '');
    if (state === 'symlink') {
      rmSync(license);
      symlinkSync(script, license);
    }
    const result = spawnSync('python3', [...python, script, 'review.zip'], { cwd, encoding: 'utf8' });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Missing or unsafe source file LICENSE/);
    assert.equal(existsSync(join(cwd, 'review.zip')), false);
  }
});

test('building a checkout cannot overwrite an existing download', t => {
  const cwd = temp(t);
  const dest = join(cwd, 'existing.zip');
  writeFileSync(dest, 'keep');
  const result = spawnSync('python3', [...python, build, dest], { cwd, encoding: 'utf8' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /FileExistsError/);
  assert.equal(readFileSync(dest, 'utf8'), 'keep');
});

// Opt in with BITPONT_WALLET_BROWSER=1 from a development checkout with Playwright.
if (process.env.BITPONT_WALLET_BROWSER === '1') {
  test('the offline review shows the minimum through Cancel and returns focus for a retry', async t => {
    const { chromium } = await import('playwright');
    const { pathToFileURL } = await import('node:url');
    const cwd = temp(t);
    const zip = join(cwd, 'example.zip');
    execFileSync('python3', [...python, build, zip], { cwd });
    execFileSync('python3', [...python, '-m', 'zipfile', '-e', zip, cwd], { cwd });
    const url = pathToFileURL(join(cwd, 'Bitpont-Wallet-Checkout', 'checkout.html')).href;
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
    t.after(() => browser.close());
    for (const [width, height] of [[320, 568], [360, 780], [1280, 840]]) {
      const touch = width < 700;
      const page = await browser.newPage({ viewport: { width, height }, hasTouch: touch, isMobile: touch,
        offline: true, serviceWorkers: 'block' });
      page.setDefaultTimeout(5000);
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(url);
      const check = page.locator('#panel > button').first();
      const sources = await page.locator('#source option').evaluateAll(nodes => nodes.map(n => n.value));
      assert.equal(sources.filter(value => value !== 'skip').length, 7);
      for (const scenario of ['short', 'wallet']) {
        await page.selectOption('#sample', scenario);
        for (const source of sources) {
          if (source === 'skip') continue;
          await page.selectOption('#source', source);
          await page.evaluate(() => window.scrollTo(0, 0));
          if (touch) await check.tap();
          else await check.press('Enter');
          await page.locator('#panel > div > a').waitFor();
          for (const selector of ['#minimum', '#panel [role=status]', '#panel > button:first-of-type',
            '#panel > div > a', '#panel > div > p', '#panel > button:last-child']) {
            const box = await page.locator(selector).boundingBox();
            assert.ok(box && box.y >= 0 && box.y + box.height <= height, [width, scenario, source, selector].join(' '));
          }
          if (touch) await page.locator('#panel > button:last-child').tap();
          else {
            for (let i = 0; i < 3; i++) await page.keyboard.press('Tab');
            assert.ok(await page.locator('#panel > button:last-child:focus').count());
            await page.keyboard.press('Space');
          }
          assert.equal(await page.locator('#panel a').count(), 0);
          assert.equal(await page.locator('#refresh:focus').count(), 1);
          await page.keyboard.press('Enter');
          await check.waitFor();
        }
      }
      assert.deepEqual(errors, []);
      await page.close();
    }
  });
}
