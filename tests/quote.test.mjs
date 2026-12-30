import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {requestQuote} from '../core/quote.mjs';
import {describeQuote,formatQuote,decimal} from '../core/display.mjs';
import {routes} from '../core/routes.mjs';

const load=n=>JSON.parse(readFileSync(new URL(n,import.meta.url)));
const samples=load('recorded.json'),fixtures=load('fixtures.json');
const bridge='bridge-base-usdc-ethereum-usdc',sol='swap-sol-usdc',evm='swap-base-usdc-weth';
const get=id=>routes.find(r=>r.id===id);
const ask=(id,change=()=>{},revision='1.36.0')=>{
 const j=structuredClone(fixtures[id]);
 j.servedAt=Date.now();
 if(j.data.expiresAt)j.data.expiresAt=Date.now()+25000;
 change(j.data,j);
 return requestQuote(id,id===sol?'1':'100',50,fixtures[id].data.wallet,async()=>
   Response.json(j,{headers:{'X-Bitpont-API-Revision':revision}}));
};
test('captured records cover every market and keep historical fees distinct',()=>{
 assert.deepEqual(Object.keys(samples).sort(),routes.map(r=>r.id).sort());
 for(const {id,kind,from} of routes){
   const {rows}=samples[id].view;
   assert.equal(rows.filter(row=>row.rate==='0.40%').length,1);
   if(kind==='swap'&&!['solana','sui'].includes(from.network))assert.equal(rows.filter(row=>row.rate==='0%').length,1);
 }
});
test('preserves precision, including a one-unit fractional balance',()=>{
 assert.equal(decimal('1',18),'0.000000000000000001');
 assert.equal(decimal('100000000000000000001',18),'100.000000000000000001');
 assert.throws(()=>decimal('1e10',6));
});
test('bridge source fee and interface fee are distinct',async()=>{
 const q=await ask(bridge);
 const t=formatQuote(get(bridge),q);
 assert.match(t,/0.001 ETH/);assert.match(t,/0.4 USDC/);
 assert.equal(t.includes('0x'),false);
});
test('bridge shortcuts distinguish missing disclosures from explicit nulls',async()=>{
 const q=await ask(bridge,d=>d.additionalSourceFee=null);
 assert.equal(q.warning,false);assert.equal(q.additionalSourceFee,null);
 for(const change of [d=>delete d.warning,d=>d.warning=false,d=>delete d.additionalSourceFee,
   d=>d.additionalSourceFee=[]])await assert.rejects(ask(bridge,change));
});
test('bridge rejects substituted assets, amounts, destination URLs and unsupported extra fees',async()=>{
 for(const change of [
   d=>d.destination.decimals=18,d=>d.fee.expectedBaseUnits='400001',d=>d.fee.recipient=d.destination.address,
   d=>d.reviewUrl='https://example.com',d=>d.additionalSourceFee.symbol='USDC',d=>d.executable=true,
   d=>d.provider='debridge?',d=>d.slippageBps=200,d=>d.additionalSourceFee.decimals=6])
   await assert.rejects(ask(bridge,change));
});
test('EVM comparisons omit wallet addresses, external data and untrusted text',async()=>{
 const q=await ask(evm,d=>d.routes[0].name='http://untrusted.invalid');
 assert.equal(q.routes.length,2);
 assert.doesNotMatch(JSON.stringify(q),/untrusted|0x11111111/i);
 for(const change of [d=>d.routes[1].feeRecipient=d.wallet,d=>d.routes[1].feeBps=0,d=>d.routes[0].feeBps=0,
    d=>d.routes[0].provider='malformed',d=>d.routes.push(d.routes[0]),d=>d.routes[0].expectedFeeBaseUnits='5'])
   await assert.rejects(ask(evm,change));
});
test('Solana fee recipient, exact account, readiness and actual mint are checked',async()=>{
 const q=await ask(sol);
 assert.ok(q.expiresAt-Date.now()<=20000);
 for(const change of [d=>d.feeReady=false,d=>d.fee.recipient=d.fee.account,d=>d.fee.account=d.inputMint,
   d=>d.fee.mint=d.inputMint,d=>d.fee.collectionAccountState='unknown',(d,j)=>j.servedAt-=30000])
   await assert.rejects(ask(sol,change));
});
test('a Jupiter shortcut accepts the wrapped SOL account only for SOL fees',async()=>{
 const account='B3HiHN6tDz2frTVYCn29fcS8n1qV1jmR3Q27PPhvqrzh';
 const input=d=>Object.assign(d.fee,{mint:d.inputMint,side:'input',amount:'4000000',account});
 const q=await ask(sol,input);
 assert.equal(describeQuote(get(sol),q).rows[0].fee,'0.004 SOL');
 await assert.rejects(ask(sol,d=>{input(d);d.fee.account=d.inputMint;}));
 await assert.rejects(ask(sol,d=>d.fee.account=account));
});
test('unexpected contract, provider state, expiry or mismatched market is refused',async()=>{
 await assert.rejects(ask(bridge,undefined,'1.36.1'));
 await assert.rejects(ask(evm,(d,j)=>j.state='unknown'));
 await assert.rejects(ask(bridge,d=>d.expiresAt=Date.now()+86400000));
 const q=await ask(bridge);
 assert.throws(()=>describeQuote(get(bridge),q,q.expiresAt));
 assert.throws(()=>describeQuote(get('bridge-base-usdc-arbitrum-usdc'),q));
});

test('shortcut swaps enforce the requested minimum on every route', async () => {
  await assert.rejects(ask(sol, d => d.minOut = '1'));
  for (const i of [0, 1]) await assert.rejects(ask(evm, d => d.routes[i].minOut = '1'));
  // Existing Kyber fixture is one unit below the rounded bound. A second unit fails.
  await ask(evm);
  await assert.rejects(ask(evm, d => d.routes[1].minOut = String(BigInt(d.routes[1].minOut) - 1n)));
});

test('Jupiter shortcuts reject a minimum one unit below the rounded threshold', async () => {
  const exact = await ask(sol, d => d.minOut = '55526138');
  assert.equal(exact.minOut, '55526138');
  await assert.rejects(ask(sol, d => d.minOut = '55526137'), /slippage/);
});

test('shortcut quotes reject stale envelopes, data and individual providers', async () => {
  for (const change of [(d,j) => j.stale = true, d => d.freshness = 'stale',
    d => d.routes[0].stale = true, d => d.routes[1].status = 'expired',
    d => d.routes[0].submitted = true, d => d.routes[0].available = false,
    d => d.routes[1].status = 'partial', d => d.isPartial = true,
    (d,j) => j.partial = true]) await assert.rejects(ask(evm, change));
});

test('Jupiter output fees must match the net amount within one unit', async () => {
  for (const fee of ['224116','224117','224118']) await ask(sol, d => d.fee.amount = fee);
  for (const fee of ['1','224115','224119']) await assert.rejects(ask(sol, d => d.fee.amount = fee));
});

test('Jupiter shortcuts reject malformed times and honor a shorter provider deadline',async()=>{
  for(const patch of [(d,j)=>j.servedAt=String(Date.now()-120000),
    (d,j)=>j.servedAt=Date.now()-1.5,d=>d.expiresAt=String(Date.now()+60000)]){
    await assert.rejects(ask(sol,patch));
  }
  const deadline=Date.now()+10000;
  assert.equal((await ask(sol,d=>d.expiresAt=deadline)).expiresAt,deadline);
  for(const change of [(d,j)=>j.error='unavailable',(d,j)=>j.expiresAt=Date.now()-1,
    d=>d.fee.amountSource='input-estimate',d=>delete d.fee.amountSource]) await assert.rejects(ask(sol,change));
  assert.equal((await ask(sol,(d,j)=>j.expiresAt=deadline)).expiresAt,deadline);
});

test('reviewed API 1.37.0 supports shortcuts without skipping receipt or fee checks',async()=>{
 for(const id of [bridge,sol,evm])await ask(id,undefined,'1.37.0');
 await assert.rejects(ask(bridge,d=>d.fee.recipient=d.destination.address,'1.37.0'));
 await assert.rejects(ask(sol,d=>d.feeReady=false,'1.37.0'));
 await assert.rejects(ask(evm,(d,j)=>j.state='partial','1.37.0'));
 await assert.rejects(ask(evm,undefined,'1.37.1'));
});
