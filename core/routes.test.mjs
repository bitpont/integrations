import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {routes,nextMarkets,makeQuote} from './routes.mjs';
import {requestQuote} from './quote.mjs';
import {describeQuote} from './display.mjs';
import {check} from './check.mjs';

const read=name=>JSON.parse(readFileSync(new URL('./cases/'+name+'.json',import.meta.url)));
const demoWallet='0x'+'1'.repeat(40);
const bridge='bridge-base-usdc-ethereum-usdc',sol='swap-sol-usdc',evm='swap-base-weth-usdc';
const reply=data=>async()=>({ok:true,json:async()=>({data})});

test('one distinct Bitpont pair URL per direction, no trackers or wallet information',()=>{
  assert.equal(routes.filter(r=>r.kind==='swap').length,24);
  assert.equal(routes.filter(r=>r.kind==='bridge').length,23);
  assert.equal(new Set(routes.map(r=>r.url)).size,47);
  for(const r of routes){
    const u=new URL(r.url);
    assert.equal(u.origin,'https://www.bitpont.com');
    assert.equal(u.pathname.slice(1,-1).replaceAll('/','-'),r.id);
    assert.equal(u.search+u.hash,'');
    assert.equal(r.from.chain===r.to.chain,r.kind==='swap');
  }
});
for(const r of routes){
  test(r.id+' preserves both asset identities, chain and precision',()=>{
    const q=makeQuote(r.id,'1',50,demoWallet),p=q.body;
    assert.equal(q.market,r.url);
    assert.equal(p.amount,(10n**BigInt(r.from.decimals)).toString());
    if(r.from.network==='sui') {
      assert.equal(p.from,r.from.symbol.toLowerCase());
      assert.equal(p.to,r.to.symbol.toLowerCase());
      assert.match(r.from.address,/::/); assert.match(r.to.address,/::/);
    } else {
      assert.equal(p.from??p.inputMint,r.from.address);
      assert.equal(p.to??p.outputMint,r.to.address);
    }
    assert.equal(p.slippageBps,50);
    if(r.kind==='bridge'){
      assert.equal(p.sourceChain,r.from.chain);assert.equal(p.destinationChain,r.to.chain);
      assert.ok(!('wallet' in p || 'recipient' in p || 'sourceWallet' in p));
    }else if (r.from.network==='solana')assert.ok(!('wallet' in p));
    else if (r.from.network==='sui') {
      assert.deepEqual({from:p.from,to:p.to},{from:r.from.symbol.toLowerCase(),to:r.to.symbol.toLowerCase()});
      assert.ok(!('wallet' in p));
    }
    else {assert.equal(p.network,r.from.network);assert.equal(p.wallet,demoWallet);}
  });
}
test('Base credit offers only Base native USDC as input',()=>{
  const result=nextMarkets(check(read('base')));
  assert.equal(result.length,8);
  assert.deepEqual(result.map(r=>r.to.name),['Base','Base','Ethereum','Solana','Arbitrum','Optimism','Polygon','Avalanche']);
});
test('the expanded EVM funding markets retain reviewed chain and token identities',()=>{
  const expected={
    'swap-optimism-eth-usdc':['evm:10','0x0000000000000000000000000000000000000000','0x0b2c639c533813f4aa9d7837caf62653d097ff85'],
    'swap-polygon-pol-usdc':['evm:137','0x0000000000000000000000000000000000000000','0x3c499c542cef5e3811e1192ce70d8cc03d5c3359'],
    'swap-avalanche-avax-usdc':['evm:43114','0x0000000000000000000000000000000000000000','0xb97ef9ef8734c71904d8002f8b6bc66dd9c48a6e']
  };
  for(const [id,[chain,from,to]] of Object.entries(expected)){
    const route=routes.find(r=>r.id===id);
    assert.ok(route,id); assert.equal(route.from.chain,chain); assert.equal(route.from.address,from);
    assert.equal(route.to.chain,chain); assert.equal(route.to.address,to); assert.equal(route.kind,'swap');
  }
  for(const [id,chain] of [['bridge-optimism-usdc-base-usdc','evm:10'],['bridge-polygon-usdc-base-usdc','evm:137'],['bridge-avalanche-usdc-base-usdc','evm:43114']]){
    const route=routes.find(r=>r.id===id); assert.ok(route,id); assert.equal(route.from.chain,chain);
    assert.equal(route.to.chain,'evm:8453'); assert.equal(route.to.address,'0x833589fcd6edb6e08f4c7c32d4f71b54bda02913');
  }
});
test('BNB credit starts the bridge with the correct WBNB identity',()=>{
  const result=nextMarkets(check(read('bsc')));
  assert.deepEqual(result.map(r=>r.id),['swap-bnb-wbnb-usdt','bridge-evm-56-wbnb-base-usdc']);
});
test('pending, below minimum, malformed, ambiguous or unknown credits never suggest a follow-up',()=>{
  const x=read('base');
  for(const v of [{...x,receipt:null},{...x,decimals:18},{...x,chainId:9,receiptChainId:9},
      {...x,minimum:'7'}, {...x,token:demoWallet},null,{}]) assert.deepEqual(nextMarkets(check(v)),[]);
  x.receipt.logs.length=0;assert.deepEqual(nextMarkets(check(x)),[]);
});
test('BNB stablecoins and Solana USDT keep their own units and chain',()=>{
  const q=makeQuote('bridge-evm-56-usdt-arbitrum-usdc','500.000000000000000001',50);
  assert.deepEqual(q.body,{
    sourceChain:'evm:56',from:'0x55d398326f99059ff775485246999027b3197955',
    destinationChain:'evm:42161',to:'0xaf88d065e77c8cc2239327c5edb3a432268e5831',
    amount:'500000000000000000001',slippageBps:50
  });
  assert.equal(makeQuote('swap-usdt-sol','0.000001',50).body.amount,'1');
  assert.throws(()=>makeQuote('swap-usdt-sol','0.0000001',50));
  const context={chainId:56,receiptChainId:56,token:q.body.from,decimals:18};
  assert.deepEqual(nextMarkets({state:'observed',context}).map(r=>r.id),
    ['swap-bnb-usdt-wbnb','bridge-evm-56-usdt-base-usdc','bridge-evm-56-usdt-solana-usdc','bridge-evm-56-usdt-arbitrum-usdc']);
  assert.deepEqual(nextMarkets({state:'observed',context:{...context,decimals:6}}),[]);
});
test('base units retain precision and cannot silently round to zero',()=>{
  assert.equal(makeQuote(bridge,'0.000001',1).body.amount,'1');
  assert.equal(makeQuote(sol,'1.000000001',300).body.amount,'1000000001');
  for(const amount of ['0','1.0000001','-1','1e2',1,'0x12',''])assert.throws(()=>makeQuote(bridge,amount,50));
  for(const bps of [0,301,4.2,'1'])assert.throws(()=>makeQuote(bridge,'1',bps));
  assert.throws(()=>makeQuote(sol,'18446744074',50));
  assert.throws(()=>makeQuote('swap-sui-sui-usdc','18446744074',50));
});
test('Sui native SUI and native USDC use the hosted Sui quote contract',()=>{
  const forward=makeQuote('swap-sui-sui-usdc','1.000000001',50);
  assert.equal(forward.endpoint,'https://www.bitpont.com/api/v1/agent/swap/sui/quote');
  assert.deepEqual(forward.body,{from:'sui',to:'usdc',amount:'1000000001',slippageBps:50});
  const reverse=makeQuote('swap-sui-usdc-sui','1.000001',50);
  assert.deepEqual(reverse.body,{from:'usdc',to:'sui',amount:'1000001',slippageBps:50});
  for(const wallet of [undefined,'0x'+'1'.repeat(40)])
    assert.deepEqual(makeQuote('swap-sui-sui-usdc','1',50,wallet).body.from,'sui');
});
test('only allowlisted markets and valid EVM wallet forms',()=>{
  assert.throws(()=>makeQuote('https://example.com','1',50));
  for(const wallet of ['0x'+'0'.repeat(40),'0x'+'a'.repeat(64),undefined])assert.throws(()=>makeQuote(evm,'1',50,wallet));
});
test('a bridge quote is an estimate, no workspace or order creation headers are sent',async()=>{
  const q=makeQuote(bridge,'100',50);
  const data={source:{chainId:'evm:8453',address:q.body.from},destination:{chainId:'evm:1',address:q.body.to},
    submitted:false,provider:'debridge',warning:null,additionalSourceFee:null,
    amount:'100000000',minOut:'97500000',outAmount:'98000000',
    expiresAt:Date.now()+60000,fee:{basis:'source-input',referralCode:33127,
    recipient:'0x780f073c511C72fd49ead763F75e89a68B3075D9',sourceAsset:q.body.from,chainId:'evm:8453',state:'quoted',settlementVerified:false,
    bps:40,expectedBaseUnits:'400000'},workspace:'dummy'};
  const r=await requestQuote(bridge,'100',50,undefined,async(url,options)=>{
    assert.equal(url,'https://www.bitpont.com/api/v1/agent/bridge/quote');
    assert.equal(options.redirect,'error');assert.equal(options.credentials,'omit');
    assert.deepEqual(JSON.parse(options.body),q.body);
    assert.deepEqual(Object.keys(options.headers),['Content-Type']);
    return reply(data)();
  });
  assert.ok(!('workspace' in r));assert.equal(r.fee.settlementVerified,false);
  for(const inc of [{amount:'1'},{submitted:true},{expiresAt:1},{fee:{...data.fee,recipient:demoWallet}},{fee:{...data.fee,settlementVerified:true}},
      {source:data.destination},{destination:data.source},{minOut:'99999999999'}])
    await assert.rejects(requestQuote(bridge,'100',50,undefined,reply({...data,...inc})));
});
test('Jupiter estimates retain the actual fee mint and reject contradictory fees',async()=>{
  const p=makeQuote(sol,'1',50).body;
  const data={...p,outAmount:'39840000',minOut:'39800000',feeReady:true,submitted:false,fee:{side:'output',mint:p.outputMint,feeBps:40,bps:40,amount:'160000',amountSource:'provider',account:'3jxYbKdyyVvnucTBMnUEXGiK6BCJvFHuDUcJx9qUCptA',collectionAccountState:'ready',recipient:'Dy1rNjNSqYNtdCj2YqKFLp4uytBXEUW712PGatynn74H'}};
  assert.equal((await requestQuote(sol,'1',50,null,reply(data))).fee.mint,p.outputMint);
  data.fee.mint=p.inputMint;await assert.rejects(requestQuote(sol,'1',50,null,reply(data)));
});
test('show all returned EVM routes, including zero-fee alternatives',async()=>{
  const routes=[{provider:'kyber',amountOut:'123',minOut:'122',feeBps:40,expectedFeeBaseUnits:'4000000000000000',feeRecipient:'0x4a0f8dbdf1118dcf9c69baf1cb486599d6dbc677'},{provider:'oneinch',amountOut:'124',minOut:'123',feeBps:0,expectedFeeBaseUnits:'0',feeRecipient:null}];
  const q=makeQuote(evm,'1',50,demoWallet);
  const x={...q.body,id:'i',expiresAt:Date.now()+60000,routes,
    from:{chainId:'evm:8453',address:q.body.from,decimals:18},
    to:{chainId:'evm:8453',address:q.body.to,decimals:6}};
  assert.deepEqual((await requestQuote(evm,'1',50,demoWallet,reply(x))).routes,routes);
  for(const inc of [{routes:[]},{from:x.to},{wallet:'0x'+'2'.repeat(40)},{amount:'1'},{expiresAt:Date.now()-1},
      {routes:[{provider:'kyber',amountOut:'1',minOut:'3'}]}])
    await assert.rejects(requestQuote(evm,'1',50,demoWallet,reply({...x,...inc})));
});
test('do not retry failures or guess a price',async()=>{
  let count=0;
  await assert.rejects(requestQuote(bridge,'1',50,null,async()=>{count++;return {ok:false,status:503}}));
  assert.equal(count,1);
});
test('honor a wait instruction without retrying',async()=>{
  await assert.rejects(requestQuote(bridge,'100',50,null,async()=>({ok:false,status:502,
    headers:new Headers({'retry-after':'60'})})),e=>e.retryAfter==='60');
});

// Synthetic raw responses use the units and 40-bps terms observed in the public
// read-only route checks. Expiry is generated only for offline fixture replay;
// these are not current prices, receipts, or evidence of fee settlement.
const baseFunding = [
  ['swap-base-eth-usdc','0.1','163742665','162923950','400000000000000','0.0004 ETH'],
  ['swap-base-usdc-eth','250','151459184144824544','150701888224100420','1000000','1 USDC'],
  ['bridge-evm-56-usdc-base-usdc','250','248757465','248757465','1000000000000000000','1 USDC'],
  ['bridge-evm-56-usdt-base-usdc','250','248305102','248305102','1000000000000000000','1 USDT']
];
for(const [id,quantity,out,min,fee,displayFee] of baseFunding){
  test(id+' resolves the verified catalogue assets and replays its exact fee units',async()=>{
    const r=routes.find(route=>route.id===id);
    const {tokensFor,marketId,resolveMarket}=await import('./catalogue.mjs');
    const from=(await tokensFor(r.kind,r.kind==='swap'?r.from.network:r.from.bridgeSlug))
      .find(t=>t.address===r.from.address);
    const to=(await tokensFor(r.kind,r.kind==='swap'?r.to.network:r.to.bridgeSlug))
      .find(t=>t.address===r.to.address);
    assert.ok([from,to].every(t=>t?.reviewed&&!t.flagged));
    assert.deepEqual([from.decimals,to.decimals],[r.from.decimals,r.to.decimals]);
    assert.equal((await resolveMarket(marketId(from,to))).url,r.url);

    const wallet=r.kind==='swap'?demoWallet:undefined;
    const {body}=makeQuote(id,quantity,50,wallet);
    const terms={chainId:r.from.chain,address:r.from.address,decimals:r.from.decimals};
    const destination={chainId:r.to.chain,address:r.to.address,decimals:r.to.decimals};
    const expiresAt=Date.now()+60000;
    let data;
    if(r.kind==='swap'){
      data={...body,id:'offline',expiresAt,from:terms,to:destination,routes:[
        {provider:'kyber',amountOut:out,minOut:min,feeBps:40,expectedFeeBaseUnits:fee,
          feeRecipient:'0x4a0f8dbdf1118dcf9c69baf1cb486599d6dbc677'}
      ]};
    }else{
      assert.equal(r.from.decimals,18);
      assert.equal(r.to.decimals,6);
      assert.ok(!('wallet' in body || 'recipient' in body));
      assert.match(r.label,/Binance-Peg/);
      data={source:terms,destination,submitted:false,provider:'debridge',warning:null,
        additionalSourceFee:null,amount:body.amount,minOut:min,outAmount:out,expiresAt,
        fee:{basis:'source-input',referralCode:33127,recipient:'0x780f073c511C72fd49ead763F75e89a68B3075D9',
          sourceAsset:r.from.address,chainId:r.from.chain,state:'quoted',settlementVerified:false,
          bps:40,expectedBaseUnits:fee}};
    }
    const result=await requestQuote(id,quantity,50,wallet,reply(data));
    const view=describeQuote(r,result);
    assert.equal(view.rows[0].rate,'0.40%');
    assert.equal(view.rows[0].fee,displayFee);
    assert.equal(result.market,r.url);
  });
}
