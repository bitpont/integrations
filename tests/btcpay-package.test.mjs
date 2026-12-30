import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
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
