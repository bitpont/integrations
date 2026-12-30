import {test} from 'node:test';
import assert from 'node:assert/strict';
import {requestQuote} from '../core/quote.mjs';
import {readFileSync} from 'node:fs';
import {describeQuote,formatQuote} from '../core/display.mjs';
import {routes} from '../core/routes.mjs';

const route=routes.find(r=>r.id==='swap-sui-sui-usdc');
const recipient='0x5ce1dab0abb58d703c7b03986f3b6b8cb07c6a8bbd557a657d87ebca12e9a419';
const response=(routes)=>Response.json({requestId:'synthetic',resource:'agent.suiQuote',state:'available',servedAt:Date.now(),data:{routes}},
  {headers:{'X-Bitpont-API-Revision':'1.37.0'}});
const synthetic=(patch={})=>({
  id:'synthetic-route',from:{address:route.from.address,chainId:route.from.chain,symbol:'SUI',decimals:9},
  to:{address:route.to.address,chainId:route.to.chain,symbol:'USDC',decimals:6},amount:'1000000000',
  output:'547380',minimum:'544643',slippageBps:50,feeBps:40,feeRecipient:recipient,
  feeAmount:'4000000',netInput:'996000000',venues:['FLOWX'],label:'Verified venues',
  expiresAt:Date.now()+25000,...patch
});

test('Sui quote verifies exact Move identities, 40 bps fee and minimum before formatting',async()=>{
  const q=await requestQuote(route.id,'1',50,undefined,async(url,options)=>{
    assert.equal(url,'https://www.bitpont.com/api/v1/agent/swap/sui/quote');
    assert.deepEqual(JSON.parse(options.body),{from:'sui',to:'usdc',amount:'1000000000',slippageBps:50});
    return response([synthetic(),synthetic({venues:['BLUEFIN'],output:'547330',minimum:'544593'})]);
  });
  assert.equal(q.routes.length,2);
  assert.match(formatQuote(route,q),/FLOWX/);
  assert.match(formatQuote(route,q),/BLUEFIN/);
  for(const patch of [
    {from:{address:'0x1',chainId:route.from.chain}},
    {feeAmount:'4000001'}, {netInput:'995999999'}, {feeRecipient:'0x1'},
    {minimum:'1000000'}, {slippageBps:100}, {expiresAt:Date.now()-1}
  ]) await assert.rejects(requestQuote(route.id,'1',50,undefined,async()=>response([synthetic(patch)])));
});

test('reject stale, submitted or mismatched Sui options even in an available response',async()=>{
  for(const patch of [
    {stale:true},{expired:true},{submitted:true},{partial:true},{status:'pending'},
    {from:{...synthetic().from,decimals:6}}, {to:{...synthetic().to,decimals:9}},
    {from:{...synthetic().from,symbol:'USDC'}}, {to:{...synthetic().to,symbol:'SUI'}}
  ]) await assert.rejects(requestQuote(route.id,'1',50,undefined,async()=>response([
    synthetic(),synthetic({venues:['BLUEFIN'],...patch})
  ])),JSON.stringify(patch));
});

test('recorded Sui previews use destination units for outputs and source units for fees',async()=>{
  const records=JSON.parse(readFileSync(new URL('./recorded.json',import.meta.url)));
  for(const [id,output,minimum] of [
    ['swap-sui-sui-usdc','544584','541861'], ['swap-sui-usdc-sui','1820457556','1811355268']
  ]){
    const market=routes.find(item=>item.id===id);
    const {from,to}=market;
    const amount=10n**BigInt(from.decimals),fee=amount*40n/10000n;
    const asset=t=>({chainId:t.chain,address:t.address,symbol:t.symbol,decimals:t.decimals});
    const record=records[id];
    const sample=synthetic({from:asset(from),to:asset(to),amount:String(amount),output,minimum,
      feeAmount:String(fee),netInput:String(amount-fee),venues:[record.view.rows[0].name]});
    const quote=await requestQuote(id,record.quantity,50,undefined,async()=>response([sample]));
    const view=describeQuote(market,quote);
    assert.deepEqual(view.rows,record.view.rows);
    assert.equal(view.quantity,record.view.quantity);
  }
});
