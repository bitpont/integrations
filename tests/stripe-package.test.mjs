import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {fileURLToPath} from 'node:url';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';

const folder = 'examples/usdc-funding/';
const root = fileURLToPath(new URL('../', import.meta.url));
const sha = data => createHash('sha256').update(data).digest('hex');
test('show recovery instructions until the developer checkout initializes', () => {
  const page = readFileSync(join(root, folder, 'stripe-checkout.html'), 'utf8');
  assert.match(page, /id="startup" role="status">[^]*Bitpont-Stripe-checkout-test\.html[^]*STRIPE\.md/);
  assert.match(page, /render\(\);\s+get\('startup'\)\.remove\(\);/);
});

const original = [
  'LICENSE', 'tests/stripe.test.mjs', 'tests/stripe-package.test.mjs',
  ...['STRIPE.md', 'funding.mjs', 'stripe.mjs', 'stripe-checkout.html',
    'package_stripe.py'].map(name => folder + name)
];

function sample(t) {
  const dir = mkdtempSync(join(tmpdir(), 'stripe review '));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const name of original) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), readFileSync(join(root, name), 'utf8').replace(/\r?\n/g, '\r\n'));
  }
  writeFileSync(join(dir, folder, 'scratch.txt'), 'must stay outside the package');
  return dir;
}

function python(cwd, args, expected = 0) {
  const proc = spawnSync('python3', ['-I', '-B', ...args], { cwd, encoding: 'utf8', timeout: 15000 });
  assert.equal(proc.status, expected, proc.stderr);
  return proc.stdout;
}

test('rebuild the walkthrough from a clean ZIP with no packages or Git metadata', t => {
  const dir = sample(t);
  const output = join(dir, 'first.zip');
  const build = folder + 'package_stripe.py';
  const page = 'Bitpont-Stripe-checkout-test.html';
  const digest = python(join(dir, folder), ['package_stripe.py', output]);
  assert.equal(digest.trim(), sha(readFileSync(output)) + '  ' + output);
  const extracted = join(dir, 'unpacked', 'bitpont-stripe');
  python(dir, ['-m', 'zipfile', '-e', output, dirname(extracted)]);
  assert.deepEqual(readdirSync(dirname(extracted)), ['bitpont-stripe']);
  const files = readdirSync(extracted, { recursive: true, withFileTypes: true })
    .filter(file => file.isFile()).map(file => relative(extracted, join(file.parentPath, file.name)).replaceAll('\\', '/'));
  const listed = [...original, page, 'README.md'].sort();
  assert.deepEqual(files.sort(), [...listed, 'SHA256SUMS'].sort());
  const get = name => readFileSync(join(extracted, name), 'utf8');
  assert.equal(get('SHA256SUMS'), listed.map(name => sha(get(name)) + '  ' + name + '\n').join(''));
  for (const name of original) assert.equal(get(name), readFileSync(join(root, name), 'utf8').replaceAll('\r\n', '\n'));
  python(extracted, [build, 'second.zip']);
  assert.deepEqual(readFileSync(join(extracted, 'second.zip')), readFileSync(output));
  const html = get(page);
  assert.match(html, /default-src 'none'/);
  assert.doesNotMatch(html, /unsafe-inline|<script[^>]+src=|@MODULES@|\r/);
  const script = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
  assert.ok(script.includes(get(folder + 'funding.mjs')));
  assert.ok(script.includes(get(folder + 'stripe.mjs').split("from './funding.mjs';")[1]));
  assert.doesNotMatch(script, /^\s*import\b/m);
  for (const [type, block] of [['script', script], ['style', html.match(/<style>([\s\S]*?)<\/style>/)[1]]]) {
    const hash = createHash('sha256').update(block).digest('base64');
    assert.ok(html.includes(type + "-src 'sha256-" + hash + "'"));
  }
  assert.ok(html.includes(get('LICENSE')));
  const check = spawnSync(process.execPath, ['--input-type=module', '--check'], {
    input: script, encoding: 'utf8', timeout: 8000
  });
  assert.equal(check.status, 0, check.stderr);
});

test('refuse overwritten files, unexpected imports, missing sources and broken templates', t => {
  const dir = sample(t);
  const build = folder + 'package_stripe.py';
  writeFileSync(join(dir, 'existing.zip'), 'keep');
  python(dir, [build, 'existing.zip'], 1);
  assert.equal(readFileSync(join(dir, 'existing.zip'), 'utf8'), 'keep');
  python(dir, [build, 'example.html'], 2);
  for (const [name, content] of [['stripe.mjs', 'import "./other.mjs";'],
    ['funding.mjs', '</script>'], ['stripe-checkout.html', '<html>'], ['stripe.mjs', null]]) {
    const file = join(dir, folder, name);
    if (content === null) rmSync(file);
    else writeFileSync(file, content);
    python(dir, [build, 'invalid.zip'], 1);
    assert.ok(!readdirSync(dir).includes('invalid.zip'));
    writeFileSync(file, readFileSync(join(root, folder, name)));
  }
});
