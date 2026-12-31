import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';

const demo = fileURLToPath(new URL('../examples/btcpay/try-btcpay.mjs',import.meta.url));
const scenarios=['fresh','expired','stale-base','stale-source','no-gas'];
const ids=['none','base-eth','ethereum-usdc','arbitrum-usdc','optimism-usdc','polygon-usdc','solana-usdc','avalanche-usdc','bnb-usdc'];
const run=(args,code=0)=>{
  const p=spawnSync(process.execPath,[demo,...args],{encoding:'utf8',timeout:8000});
  assert.equal(p.status,code,p.stderr);
  assert.equal(p.signal,null);
  assert.equal(code?p.stdout:p.stderr,'');
  const text=code?p.stderr:p.stdout;
  assert.doesNotMatch(text,/synthetic-shopper|0x[0-9a-f]{40}|17986248|user@example|customer-data/i);
  return text;
};
const field=(text,key)=>text.split('\n').find(line=>line.startsWith(key.padEnd(15)))?.slice(15);
for(const balance of ['0','18','25']) {
  test('9 choices across 5 scenarios with '+balance+' USDC on Base',()=>{
    for(const id of ids) for(const mode of scenarios){
      const text=run([balance,id,mode]);
      const state=mode==='expired'?'unsupported':mode==='stale-base'?'balance-unknown':
        balance==='25'?'covered':id!=='none'&&mode!=='fresh'?'check-source':'shortfall';
      const gap=['shortfall','check-source'].includes(state);
      const offer=state==='shortfall'&&id!=='none';
      assert.equal(field(text,'Result'),state);
      assert.equal(field(text,'Base sample'),balance+' USDC');
      assert.equal(field(text,'Scenario'),mode);
      assert.equal(field(text,'Source'),id);
      assert.equal(field(text,'Shortfall'),gap?(balance==='18'?'7':'25')+' USDC':undefined);
      assert.equal(field(text,'Review window'),gap||state==='covered'?(offer?'5':'10')+' simulated seconds':undefined);
      const market=id==='base-eth'?'swap/base/eth/usdc/#swap-workspace':
        'bridge/'+(id==='bnb-usdc'?'evm-56':id.split('-')[0])+'/usdc/base/usdc/#bridgeTicket';
      assert.deepEqual(text.match(/https?:\/\/\S+/g)??[],offer?['https://www.bitpont.com/'+market]:[]);
      if(offer) {
        if(id==='bnb-usdc')assert.match(text,/8 Binance-Peg USDC.*chain 56, 18 decimals.*BNB for approvals and gas/);
        if(id==='avalanche-usdc')assert.match(text,/USDC.e and reserve AVAX/);
        assert.match(text,id==='base-eth'?/connected wallet/:/receiving address/);
        assert.match(text,/Replace any preset amount/);
        assert.match(text,/Bitpont can earn fees/);
        assert.match(text,/minimum received after costs/);
      }
      if(state==='shortfall'&&id==='none')for(const choice of ids.slice(1))assert.ok(field(text,choice));
      assert.match(text,/No live quote or payment/);
    }
  });
}
test('defaults, help and blank selection never navigate or show a market URL',()=>{
  assert.equal(run([]),run(['18','none','fresh']));
  for(const balance of ['0','18','25'])for(const mode of scenarios)
    assert.equal(run([balance,'',mode]),run([balance,'none',mode]));
  assert.doesNotMatch(run(['--help']),/https?:/);
});
test('rejects undeclared values without echoing them',()=>{
  const invalid=[['1'],['-1'],['18.0'],['018'],[''],[' 18'],['25 '],['customer-data'],
    ['18','SOL'],['18','user@example'],['18','https://invalid.invalid'],['18','solana-usdc','old'],
    ['18','none','fresh','extra'],['0','__proto__'],['25','base-eth','']];
  for(const args of invalid){
    const text=run(args,2);
    assert.doesNotMatch(text,/https?:|Result\s+/);
    assert.match(text,/Use only these sample choices/);
  }
});

const folder = 'examples/btcpay/';
const root = fileURLToPath(new URL('../', import.meta.url));
const sha = data => createHash('sha256').update(data).digest('hex');
const original = [
  'LICENSE', 'tests/btcpay-funding.test.mjs', 'tests/btcpay-panel.test.mjs',
  'tests/btcpay-package.test.mjs', ...['README.md', 'panel.mjs', 'funding.mjs',
    'try-btcpay.mjs', 'package_demo.py', 'simulator.html.in'].map(name => folder + name)
];

function sample(t) {
  const dir = mkdtempSync(join(tmpdir(), 'invoice review '));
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
  const build = folder + 'package_demo.py';
  const page = 'Bitpont-BTCPay-Simulator.html';
  const digest = python(join(dir, folder), ['package_demo.py', output]);
  assert.equal(digest.trim(), sha(readFileSync(output)) + '  ' + output);
  const extracted = join(dir, 'unpacked');
  python(dir, ['-m', 'zipfile', '-e', output, extracted]);
  const files = readdirSync(extracted, { recursive: true, withFileTypes: true })
    .filter(file => file.isFile()).map(file => relative(extracted, join(file.parentPath, file.name)).replaceAll('\\', '/'));
  const listed = [...original, page, 'README.md', 'try-btcpay.mjs'].sort();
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
  assert.ok(script.includes(get(folder + 'panel.mjs').split('\n').slice(1).join('\n')));
  assert.doesNotMatch(script, /^\s*import\b/m);
  for (const [type, block] of [['script', script], ['style', html.match(/<style>([\s\S]*?)<\/style>/)[1]]]) {
    const hash = createHash('sha256').update(block).digest('base64');
    assert.ok(html.includes(type + "-src 'sha256-" + hash + "'"));
  }
  const cli = spawnSync(process.execPath, ['try-btcpay.mjs', '18', 'bnb-usdc'], { cwd: extracted, encoding: 'utf8' });
  assert.equal(cli.status, 0, cli.stderr);
  assert.match(cli.stdout, /Shortfall\s+7 USDC/);
  assert.match(cli.stdout, /evm-56\/usdc\/base\/usdc\/#bridgeTicket/);
});

test('refuse overwritten files, unexpected imports, missing sources and broken templates', t => {
  const dir = sample(t);
  const build = folder + 'package_demo.py';
  writeFileSync(join(dir, 'existing.zip'), 'keep');
  python(dir, [build, 'existing.zip'], 1);
  assert.equal(readFileSync(join(dir, 'existing.zip'), 'utf8'), 'keep');
  python(dir, [build, 'example.html'], 2);
  for (const [name, content] of [['panel.mjs', 'import "./other.mjs";'],
    ['funding.mjs', '</script>'], ['simulator.html.in', '<html>'], ['panel.mjs', null]]) {
    const file = join(dir, folder, name);
    if (content === null) rmSync(file);
    else writeFileSync(file, content);
    python(dir, [build, 'invalid.zip'], 1);
    assert.ok(!readdirSync(dir).includes('invalid.zip'));
    writeFileSync(file, readFileSync(join(root, folder, name)));
  }
});
