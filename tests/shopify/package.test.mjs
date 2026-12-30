import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const dir = 'examples/shopify/';
const builder = dir + 'package_dawn.py';
const asset = 'assets/bitpont-dawn.js';
const section = 'sections/bitpont-usdc.liquid';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'Dawn cart #1 '));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, dir), { recursive: true });
  for (const name of ['LICENSE', builder, dir + 'prepare-dawn.mjs',
    dir + 'bitpont-usdc.liquid', dir + 'bitpont-dawn.js']) {
    writeFileSync(join(cwd, name), readFileSync(join(root, name), 'utf8').replace(/\r?\n/g, '\r\n'));
  }
  writeFileSync(join(cwd, dir, 'draft.txt'), 'exclude this file');
  return cwd;
}

function run(cwd, command, args, expected = 0) {
  const r = spawnSync(command, args, { cwd, encoding: 'utf8', timeout: 15000 });
  assert.equal(r.status, expected, r.stderr);
  return r.stdout;
}

const build = (cwd, output, expected) =>
  run(cwd, 'python3', ['-I', '-B', builder, output], expected);

test('the review ZIP contains only the prepared pair, instructions, checksums and license', t => {
  const cwd = fixture(t);
  const output = join(cwd, 'Dawn cart.zip');
  // Exercise an existing local installation. Packaging must leave it untouched.
  const local = join(cwd, 'bitpont-dawn', asset);
  mkdirSync(dirname(local), { recursive: true });
  writeFileSync(local, 'local edits');
  const digest = build(cwd, output);
  assert.equal(digest.trim(), sha(readFileSync(output)) + '  ' + output);
  assert.equal(readFileSync(local, 'utf8'), 'local edits');
  build(root, join(cwd, 'second.zip'));
  assert.deepEqual(readFileSync(output), readFileSync(join(cwd, 'second.zip')));

  const dest = join(cwd, 'extracted');
  run(cwd, 'python3', ['-I', '-B', '-m', 'zipfile', '-e', output, dest]);
  const names = readdirSync(dest, { recursive: true, withFileTypes: true })
    .filter(f => f.isFile()).map(f => relative(dest, join(f.parentPath, f.name)).replaceAll('\\', '/'));
  const listed = ['LICENSE', 'README.md', asset, section].sort();
  assert.deepEqual(names.sort(), [...listed, 'SHA256SUMS'].sort().map(n => 'bitpont-dawn/' + n));
  const read = name => readFileSync(join(dest, 'bitpont-dawn', name), 'utf8');
  assert.equal(read('SHA256SUMS'), listed.map(n => sha(read(n)) + '  ' + n + '\n').join(''));
  assert.equal(read('LICENSE'), readFileSync(join(root, 'LICENSE'), 'utf8').replaceAll('\r\n', '\n'));
  assert.ok(read('README.md').includes(sha(read(asset))));
  assert.match(read('README.md'), /unpublished duplicate theme/);
  assert.match(read('README.md'), /roll back/);

  const manual = join(cwd, 'manual');
  mkdirSync(manual);
  run(manual, process.execPath, [join(root, dir, 'prepare-dawn.mjs')]);
  for (const name of [asset, section]) {
    const expected = readFileSync(join(manual, 'bitpont-dawn', name), 'utf8');
    assert.equal(read(name), expected.replaceAll('\r\n', '\n'));
  }
  assert.match(read(section), /<template data-bitpont-dawn-v3>/);
  assert.match(read(section), /"id": "enable_help",\s*"default": false/);
  assert.match(read(asset), /data-bitpont-dawn-market/);
});

test('refuse an existing ZIP, a non-ZIP output and missing generator inputs', t => {
  const cwd = fixture(t);
  const existing = join(cwd, 'existing.zip');
  writeFileSync(existing, 'preserve');
  build(cwd, existing, 1);
  assert.equal(readFileSync(existing, 'utf8'), 'preserve');
  build(cwd, 'cart.liquid', 2);
  assert.ok(!existsSync(join(cwd, 'cart.liquid')));
  for (const name of ['bitpont-usdc.liquid', 'bitpont-dawn.js', 'prepare-dawn.mjs']) {
    const file = join(cwd, dir, name);
    rmSync(file);
    build(cwd, 'invalid.zip', 1);
    assert.ok(!existsSync(join(cwd, 'invalid.zip')));
    writeFileSync(file, readFileSync(join(root, dir, name)));
  }
});
