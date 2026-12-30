import {test} from 'node:test';
import assert from 'node:assert/strict';
import {requestQuote} from '../core/quote.mjs';
import {formatQuote} from '../core/display.mjs';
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
