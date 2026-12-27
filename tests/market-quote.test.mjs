import test from 'node:test';
import assert from 'node:assert/strict';
import {routes} from '../core/routes.mjs';
import {resolveMarket} from '../core/catalogue.mjs';
import {quoteInput,quoteMarket,checkMarketView,needsWallet,acceptsWallet} from '../core/market-quote.mjs';

const base=routes.find(r=>r.id==='swap-base-weth-usdc');
const bridge=routes.find(r=>r.id==='bridge-base-usdc-ethereum-usdc');
const solana=routes.find(r=>r.id==='swap-sol-usdc');
const owner='0x'+'1'.repeat(40);
const standard='0x4a0f8dbdf1118dcf9c69baf1cb486599d6dbc677';
const url='https://www.bitpont.com';
const future=()=>Date.now()+30000;
const asset=t=>({chainId:t.chain,address:t.address,decimals:t.decimals});
const stub=data=>async()=>Response.json(data);
function swap(network,chain,a,b){
  const token=([symbol,address,decimals])=>({symbol,address,decimals,network,chain});
  return {kind:'swap',from:token(a),to:token(b),url:url+'/swap/'+network+'/a/b/'};
}
function wrapped(route,quote,operation,amountBaseUnits){
  return {state:'available',data:{network:route.from.network,workspace:new URL(route.url).pathname,
    operation,amountBaseUnits,steps:{quote:operation},quote}};
}
const evm=(route=base,wallet='')=>({id:'r',from:asset(route.from),to:asset(route.to),
  amount:'100000000000000000',network:route.from.network,slippageBps:50,wallet,expiresAt:future(),
  routes:[{provider:'kyber',amountOut:'146116223',minOut:'145385640',feeBps:40,feeRecipient:standard,
    expectedFeeBaseUnits:'400000000000000'}]});
test('disconnected EVM quote uses base units, no credentials or address, optional connected comparison uses decimal amount',async()=>{
  assert.equal(acceptsWallet(base),true);assert.equal(needsWallet(base),false);
  const x=await quoteMarket(base,'0.1',50,undefined,async(endpoint,options)=>{
    assert.equal(endpoint,url+'/api/evm-swap/quote');
    assert.equal(options.credentials,'omit');assert.equal(options.redirect,'error');
    const body=JSON.parse(options.body);assert.equal(body.wallet,'');assert.equal(body.amount,evm().amount);
    return Response.json(evm());
  });
  assert.equal(x.rows[0].fee,'0.0004 WETH');assert.equal(x.market,base.url);
  const input=quoteInput(base,'0.1',50,owner);
  assert.equal(input.endpoint,url+'/api/v1/agent/swap/network-quote');
  assert.equal(input.body.amount,'0.1');assert.equal(input.body.wallet,owner);
  const q=evm(base,owner);
  q.routes.unshift({provider:'oneinch',feeBps:0,feeRecipient:null,expectedFeeBaseUnits:'0',
    amountOut:'146349277',minOut:'145617531'});
  const data=wrapped(base,q,'swapQuote',q.amount);
  const result=await quoteMarket(base,'0.1',50,owner,stub(data));
  checkMarketView(result,base,'0.1',50);
  assert.deepEqual(result.rows.map(r=>[r.name,r.rate]),[['1inch','0%'],['KyberSwap','0.40%']]);
  assert.ok(!JSON.stringify(result).includes(owner));
  data.data.workspace='/swap/elsewhere/';
  await assert.rejects(quoteMarket(base,'0.1',50,owner,stub(data)));
});
test('identity, fee, slippage, recipient, availability and expiry failures never return a partial price',async()=>{
  const q=evm();
  for(const delta of [{wallet:owner},{from:q.to},{slippageBps:20},{network:'ethereum'},{amount:'1'},
    {degraded:true},{state:'degraded'},{freshness:'stale'},{status:'pending'},{expiresAt:Date.now()-1},{submitted:true},
    ...[{provider:'untrusted'},{minOut:'146116224'},{minOut:'1'},{feeRecipient:owner},{expectedFeeBaseUnits:'42'}]
      .map(change=>({routes:[{...q.routes[0],...change}]}))]){
    await assert.rejects(quoteMarket(base,'0.1',50,'',stub({...q,...delta})));
  }
});
test('rejects invalid quantities and EVM keys before transport',()=>{
  for(const amount of ['0','-1','1e6','0.0000000000000000001',3])assert.throws(()=>quoteInput(base,amount,50));
  for(const invalid of ['0x'+'1'.repeat(64),'0x'+'0'.repeat(40),'bad'])assert.throws(()=>quoteInput(base,'1',50,invalid));
  assert.throws(()=>quoteInput(base,'1',301));
});
test('Kyber exemptions retain a confirmed zero interface fee',async()=>{
  for(const [network,chain] of [['etherlink','evm:42793'],['megaeth','evm:4326']]){
    const r=swap(network,chain,['A',base.from.address,18],['B',base.to.address,6]);
    const q=evm(r);
    Object.assign(q.routes[0],{feeBps:0,feeRecipient:null,expectedFeeBaseUnits:'0'});
    const view=await quoteMarket(r,'0.1',50,'',stub(q));
    checkMarketView(view,r,'0.1',50);
    assert.equal(view.rows[0].rate,'0%');
    view.rows[0].rate='0.40%';
    assert.throws(()=>checkMarketView(view,r,'0.1',50));
  }
});
test('DragonSwap output fee is denominated in the receive token',async()=>{
  const r=swap('sei','evm:1329',['SEI','0x'+'0'.repeat(40),18],['USDC','0xe15fc38f6d8c56af07bbcbe3baf5708a2bf42392',6]);
  const q=evm(r);q.amount='10000000000000000000';
  q.routes=[{provider:'dragonswap',amountOut:'298622',minOut:'297128',feeBps:40,feeBasis:'output',
    feeRecipient:'0xf0ecb82c638ca3da3fbdaa8908694adc0b9e16ca',feeToken:r.to.address,expectedFeeBaseUnits:'1199'}];
  const view=await quoteMarket(r,'10',50,'',stub(q));
  checkMarketView(view,r,'10',50);
  assert.equal(view.rows[0].fee,'0.001199 USDC');
  view.rows[0].fee='0.0012 USDC';
  assert.throws(()=>checkMarketView(view,r,'10',50));
  q.routes[0].feeToken=r.from.address;await assert.rejects(quoteMarket(r,'10',50,'',stub(q)));
});
const backedEthereum=[
  '0x14A5f2872396802C3Cc8942A39Ab3E4118EE5038',
  '0xaC28C9178ACc8BA4A11A29E013a3A2627086e422',
  '0xA34C5e0AbE843E10461E2C9586Ea03E55Dbcc495'
];
test('Ethereum bTSLA, bMSTR and bNVDA use the same exact units for swaps and bridges',async()=>{
  for(const id of backedEthereum){
    const swapRoute=await resolveMarket('s~ethereum~'+id+'~'+bridge.to.address);
    const out=await resolveMarket('b~ethereum~'+id+'~base~'+bridge.from.address);
    const incoming=await resolveMarket('b~base~'+bridge.from.address+'~ethereum~'+id);
    for(const route of [swapRoute,out]){
      assert.equal(route.from.decimals,18);
      assert.equal(quoteInput(route,'1',50).body.amount,'1000000000000000000');
      assert.equal(quoteInput(route,'0.5',50).body.amount,'500000000000000000');
      assert.equal(quoteInput(route,'0.000000000000000001',50).body.amount,'1');
      assert.throws(()=>quoteInput(route,'0.0000000000000000001',50));
      const stale={...route,from:{...route.from,address:id,decimals:0}};
      assert.throws(()=>quoteInput(stale,'1',50),/precision mismatch/);
    }
    const stale={...incoming,to:{...incoming.to,decimals:0}};
    assert.throws(()=>quoteInput(stale,'1',50),/precision mismatch/);
    const q={provider:'debridge',source:asset(incoming.from),destination:asset(incoming.to),submitted:false,
      warning:null,additionalSourceFee:null,
      amount:'1000000',outAmount:'500000000000000001',minOut:'500000000000000000',expiresAt:future(),
      fee:{bps:40,recipient:'0x780f073c511C72fd49ead763F75e89a68B3075D9',chainId:incoming.from.chain,
        referralCode:33127,state:'quoted',expectedBaseUnits:'4000',sourceAsset:incoming.from.address,
        basis:'source-input',settlementVerified:false}};
    const read=()=>quoteMarket(incoming,'1',50,null,stub({data:q}));
    const view=await read();
    checkMarketView(view,incoming,'1',50);
    assert.equal(view.rows[0].output,'0.500000000000000001');
    assert.equal(view.rows[0].minimum,'0.5');
    for(const decimals of [0,undefined]){
      q.destination.decimals=decimals;
      await assert.rejects(read(),/Quote terms/);
    }
  }
});
test('deBridge preserves the source fee, additional network fee, canonical market and warning privacy',async()=>{
  const q={provider:'debridge',source:asset(bridge.from),destination:asset(bridge.to),submitted:false,
    amount:'100000000',outAmount:'99169633',minOut:'99169633',expiresAt:future(),warning:'untrusted',
    additionalSourceFee:{amount:'1000000000000000',decimals:18,symbol:'ETH'},
    fee:{bps:40,recipient:'0x780f073c511C72fd49ead763F75e89a68B3075D9',chainId:bridge.from.chain,
      referralCode:33127,state:'quoted',expectedBaseUnits:'400000',sourceAsset:bridge.from.address,
      basis:'source-input',settlementVerified:false}};
  const input=quoteInput(bridge,'100',50,owner);
  assert.equal(input.body.amount,q.amount);assert.equal('wallet' in input.body,false);
  const view=await quoteMarket(bridge,'100',50,null,stub({data:q}));
  checkMarketView(view,bridge,'100',50);
  assert.equal(view.rows[0].fee,'0.4 USDC');
  assert.match(view.notes.join(' '),/0.001 ETH/);assert.doesNotMatch(view.notes.join(' '),/untrusted/);
  for(const change of [{warning:undefined},{warning:false},{additionalSourceFee:undefined},{additionalSourceFee:[]}])
    await assert.rejects(quoteMarket(bridge,'100',50,null,stub({data:{...q,...change}})));
  await quoteMarket(bridge,'100',50,null,stub({data:{...q,warning:null,additionalSourceFee:null}}));
  q.destination.chainId=q.source.chainId;await assert.rejects(quoteMarket(bridge,'100',50,null,stub({data:q})));
});
test('deBridge extra costs use the source network’s native symbol and precision',async()=>{
  for(const [route,symbol,decimals,unverified=false] of [
    [bridge,'ETH',18],
    [routes.find(r=>r.kind==='bridge'&&r.from.network==='bnb'),'BNB',18],
    [routes.find(r=>r.kind==='bridge'&&r.from.network==='solana'),'SOL',9],
    [await resolveMarket('b~evm-5042~0x3600000000000000000000000000000000000000~base~'+bridge.from.address),'USDC',18],
    [await resolveMarket('b~evm-81224~0xd996633a415985dbd7d6d12f4a4343e31f5037cf~base~'+bridge.from.address),'GAS',18,true]
  ]){
    const a=route.from,amount=10n**BigInt(a.decimals);
    const q={provider:'debridge',source:asset(a),destination:asset(route.to),submitted:false,warning:null,
      amount:String(amount),outAmount:'990000',minOut:'980000',expiresAt:future(),
      fee:{bps:40,recipient:a.network==='solana'?'CX2FXhaxKj4QkpKcZ6ZNCF4CfTnCSQZ91CSCUUo3YE9A':
        '0x780f073c511C72fd49ead763F75e89a68B3075D9',chainId:a.chain,
        referralCode:33127,state:'quoted',expectedBaseUnits:String(amount*40n/10000n),sourceAsset:a.address,
        basis:'source-input',settlementVerified:false}};
    const extra={amount:String(10n**BigInt(decimals-3)),symbol,decimals};
    const read=change=>quoteMarket(route,'1',50,null,stub({data:{...q,additionalSourceFee:{...extra,...change}}}));
    if(unverified){
      await assert.rejects(read({}),/Verify this route on Bitpont/);
      continue;
    }
    const {notes}=await read({});
    assert.ok(notes.includes('Additional source fee 0.001 '+symbol+'.'));
    await assert.rejects(read({symbol:symbol==='ETH'?'USDC':'ETH'}));
    await assert.rejects(read({decimals:6}));
  }
});
test('Jupiter validates a mint-specific collector and enforces a short refresh window',async()=>{
  const q={inputMint:solana.from.address,outputMint:solana.to.address,amount:'1000000000',outAmount:'39840000',
    minOut:'39640800',slippageBps:50,feeReady:true,submitted:false,fee:{bps:40,feeBps:40,side:'output',
    recipient:'Dy1rNjNSqYNtdCj2YqKFLp4uytBXEUW712PGatynn74H',account:'3jxYbKdyyVvnucTBMnUEXGiK6BCJvFHuDUcJx9qUCptA',
    collectionAccountState:'ready',amount:'160000',amountSource:'provider',mint:solana.to.address}};
  const data=wrapped(solana,q,'solQuote',q.amount);
  const response=await quoteMarket(solana,'1',50,null,stub(data));
  checkMarketView(response,solana,'1',50);
  assert.equal(response.rows[0].fee,'0.16 USDC');assert.ok(response.expiresAt<=Date.now()+20000);
  const read=()=>quoteMarket(solana,'1',50,null,stub(data));
  for(const layer of [data,data.data,q]){
    layer.error={message:'untrusted'};await assert.rejects(read());delete layer.error;
    layer.expiresAt=Date.now()-1;await assert.rejects(read());
    layer.expiresAt=Date.now()+5000;assert.equal((await read()).expiresAt,layer.expiresAt);delete layer.expiresAt;
  }
  for(const source of [undefined,'input-estimate']){
    q.fee.amountSource=source;await assert.rejects(read());
  }
  q.fee.amountSource='output-estimate';await read();
  const oversized=structuredClone(data),large=oversized.data.quote;
  large.outAmount=large.minOut=String(1n<<64n);
  large.fee.amount=String((1n<<64n)*40n/9960n);
  await assert.rejects(quoteMarket(solana,'1',50,null,stub(oversized)));
  await assert.rejects(quoteMarket(solana,'1',50,null,async()=>Response.json(data,{status:206})));
  q.feeReady=false;await assert.rejects(quoteMarket(solana,'1',50,null,stub(data)));
});
test('Jupiter rounds a fractional minimum down once at the requested slippage',async()=>{
  const route=routes.find(r=>r.id==='swap-usdc-sol');
  const q={inputMint:route.from.address,outputMint:route.to.address,amount:'1000000',
    outAmount:'20000001',minOut:'19750000',slippageBps:125,submitted:false,feeReady:true,
    fee:{bps:40,feeBps:40,side:'input',amount:'4000',amountSource:'provider',mint:route.from.address,
      recipient:'Dy1rNjNSqYNtdCj2YqKFLp4uytBXEUW712PGatynn74H',account:'3jxYbKdyyVvnucTBMnUEXGiK6BCJvFHuDUcJx9qUCptA',
      collectionAccountState:'ready'}};
  const read=()=>quoteMarket(route,'1',125,null,stub(wrapped(route,q,'solQuote',q.amount)));
  assert.equal((await read()).rows[0].minimum,'0.01975');
  q.minOut='19749999';
  await assert.rejects(read(),/slippage/);
});
test('Jupiter checks the wrapped SOL collector on output without restricting other mints',async()=>{
  const route=routes.find(r=>r.id==='swap-usdc-sol');
  const q={inputMint:route.from.address,outputMint:route.to.address,amount:'1000000',
    outAmount:'24900000',minOut:'24800000',slippageBps:50,submitted:false,feeReady:true,
    fee:{bps:40,feeBps:40,side:'output',amount:'100000',amountSource:'provider',mint:route.to.address,
      recipient:'Dy1rNjNSqYNtdCj2YqKFLp4uytBXEUW712PGatynn74H',account:'B3HiHN6tDz2frTVYCn29fcS8n1qV1jmR3Q27PPhvqrzh',
      collectionAccountState:'ready'}};
  const read=r=>quoteMarket(r,'1',50,null,stub(wrapped(r,q,'solQuote',q.amount)));
  assert.equal((await read(route)).rows[0].fee,'0.0001 SOL');
  q.fee.account='3jxYbKdyyVvnucTBMnUEXGiK6BCJvFHuDUcJx9qUCptA';
  await assert.rejects(read(route));
  const other=swap('solana','solana:mainnet',['USDC',q.inputMint,6],['TEST','A'.repeat(44),9]);
  q.fee.account='B'.repeat(44);
  q.outputMint=q.fee.mint=other.to.address;
  assert.equal((await read(other)).rows[0].fee,'0.0001 TEST');
});
test('the widget rejects a relayed Jupiter minimum one base unit below the floor',()=>{
  const verify=minimum=>checkMarketView({market:solana.url,quantity:'1',expiresAt:Date.now()+15000,notes:[],
    rows:[{name:'Jupiter',output:'39.84',minimum,symbol:'USDC',rate:'0.40%',fee:'0.16 USDC'}]},solana,'1',50);
  verify('39.6408');
  assert.throws(()=>verify('39.640799'),/slippage/);
});
test('a relay cannot extend a Jupiter swap to the general five-minute window',()=>{
  const view={market:solana.url,quantity:'1',expiresAt:Date.now()+20000,notes:[],
    rows:[{name:'Jupiter',output:'39.84',minimum:'39.6408',symbol:'USDC',rate:'0.40%',fee:'0.16 USDC'}]};
  assert.equal(checkMarketView(view,solana,'1',50),view);
  assert.throws(()=>checkMarketView({...view,expiresAt:Date.now()+240000},solana,'1',50));
  const solBridge=routes.find(r=>r.kind==='bridge'&&r.from.network==='solana');
  const bridgeView={...view,market:solBridge.url,expiresAt:Date.now()+240000,
    rows:[{name:'deBridge',output:'0.98',minimum:'0.96',symbol:solBridge.to.symbol,
      rate:'0.40%',fee:'0.004 '+solBridge.from.symbol}]};
  assert.equal(checkMarketView(bridgeView,solBridge,'1',50),bridgeView);
});
test('Cetus validates each route without exposing external labels',async()=>{
  const r=swap('sui','sui:mainnet',['SUI','0x2::sui::SUI',9],['USDC','0xa::usdc::USDC',6]);
  const row={from:asset(r.from),to:asset(r.to),amount:'10000000000',id:'s',feeAmount:'40000000',
    output:'5675565',minimum:'5647187',slippageBps:50,netInput:'9960000000',expiresAt:future(),feeBps:40,
    feeRecipient:'0x5ce1dab0abb58d703c7b03986f3b6b8cb07c6a8bbd557a657d87ebca12e9a419',label:'unsafe'};
  const data=wrapped(r,{routes:[row],failures:2},'suiQuote',row.amount);
  const result=await quoteMarket(r,'10',50,null,stub(data));
  checkMarketView(result,r,'10',50);
  assert.equal(result.rows[0].fee,'0.04 SUI');assert.doesNotMatch(JSON.stringify(result),/unsafe/);
});
test('TRON fees are deducted from gross proceeds',async()=>{
  const r=swap('tron','tron:728126428',['TRX','T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb',6],['USDT','TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t',6]);
  const q={from:r.from.address,to:r.to.address,amountIn:'100000000',grossAmountOut:'28132344',
    amountOut:'28019815',minimumOut:'27879716',quoteId:'t',slippageBps:50,route:{version:'v3'},
    fee:{bps:40,expectedBaseUnits:'112529',token:r.to.address,recipient:'TTHn31VoqZKjyCDQJnR1NmBn1pdCZFjF7h',side:'output'},expiresAt:future()};
  const data=wrapped(r,q,'tronQuote',q.amountIn);
  const view=await quoteMarket(r,'100',50,null,stub(data));
  checkMarketView(view,r,'100',50);
  assert.equal(view.rows[0].fee,'0.112529 USDT');
  // Keep the existing SunSwap allowance for rounding a fee on gross output.
  q.minimumOut='27879714';
  checkMarketView(await quoteMarket(r,'100',50,null,stub(data)),r,'100',50);
  q.minimumOut='27879713';
  await assert.rejects(quoteMarket(r,'100',50,null,stub(data)),/slippage/);
  q.minimumOut='27879716';
  q.grossAmountOut='1';await assert.rejects(quoteMarket(r,'100',50,null,stub(data)));
});
test('Eclipse and Sonic SVM enforce chain and net input',async()=>{
  for(const [network,chain,operation] of [['eclipse','solana:EAQLJCV2mh23BsK2P9oYpV5CHVLDNHTx','eclipseQuote'],
    ['sonic-svm','solana:9qoRTAHGWBZHYzMJGkt62wBbFRASj6H7','sonicSvmQuote']]){
    const r=swap(network,chain,['A',solana.from.address,9],['B',solana.to.address,6]);
    const q={from:r.from.address,to:r.to.address,chainId:chain,amountIn:'1000000000',netAmountIn:'996000000',
      amountOut:'1955000',minimumOut:'1945225',slippageBps:50,quoteId:'svm',expiresAt:future(),
      fee:{bps:40,basis:'input',token:r.from.address,recipient:'AX36bWw5gAT4T2EZ2C4woe2X4e3sk7BVyjRYddzUAi3N',expectedBaseUnits:'4000000'}};
    const data=wrapped(r,q,operation,q.amountIn);
    const view=await quoteMarket(r,'1',50,null,stub(data));
    checkMarketView(view,r,'1',50);
    assert.equal(view.rows[0].fee,'0.004 A');
    q.chainId='solana:mainnet';await assert.rejects(quoteMarket(r,'1',50,null,stub(data)));
  }
});
test('Aptos binds the owner and labels Panora gross fees',async()=>{
  const r=swap('aptos','aptos:1',['APT','0xa',8],['USDC','0xbae207659db88bea0cbead6da0ed00aac12edcdda169e591cd41c94180b46f3b',6]);
  assert.equal(needsWallet(r),true);assert.throws(()=>quoteInput(r,'10',50));
  const q={quoteId:'apt',owner:'0x01',from:r.from.address,to:r.to.address,amountIn:'1000000000',
    amountOut:'49800000',minimumOut:'49551000',expiresAt:future(),fee:{bps:40,state:'requested',
    recipient:'0xd87a1cdc968859c85dfc92f0c0fad00cdaf2dd6a0c86185e9b1977c9fd145301',providerFeeToken:r.to.address,
    providerFeeBaseUnits:'200000',receivedBaseUnits:null}};
  const data=wrapped(r,q,'aptosQuote',q.amountIn);
  const view=await quoteMarket(r,'10',50,'0x1',stub(data));
  checkMarketView(view,r,'10',50);
  assert.match(view.notes[0],/gross/);
  await assert.rejects(quoteMarket(r,'10',50,'0x2',stub(data)));
  q.fee.providerFeeBaseUnits='100000000000000000000';
  await assert.rejects(quoteMarket(r,'10',50,'0x1',stub(data)));
  view.rows[0].fee='100000000000000 USDC';
  assert.throws(()=>checkMarketView(view,r,'10',50));
});
test('HTTP refusal carries Retry-After with no retries',async()=>{
  let calls=0;
  await assert.rejects(quoteMarket(base,'0.1',50,'',async()=>{calls++;return new Response('',{status:429,headers:{'retry-after':'60'}});}),
    e=>e.retryAfter==='60'&&e.status===429);
  assert.equal(calls,1);
});
test('LI.FI 40 bps must match explicit input terms in dynamic and legacy APIs, with no second deduction',async()=>{
  const {requestQuote}=await import('../core/quote.mjs');
  const {describeQuote}=await import('../core/display.mjs');
  const q=evm(base,owner);
  const option={provider:'lifi',feeBps:40,feeBasis:'input',feeRecipient:standard,
    feeToken:base.from.address,expectedFeeBaseUnits:'400000000000000',
    amountOut:'145763880',minOut:'145035061'};
  async function dynamic(){
    const data=wrapped(base,q,'swapQuote',q.amount);
    return quoteMarket(base,'0.1',50,owner,stub(data));
  }
  async function legacy(){
    return describeQuote(base,await requestQuote(base.id,'0.1',50,owner,stub({data:q})));
  }
  q.routes.unshift(option);
  const live=await dynamic();
  checkMarketView(live,base,'0.1',50);
  for(const view of [live,await legacy()]){
    const first=view.rows[0];
    assert.equal(first.name,'LI.FI');assert.equal(first.output,'145.76388');
    assert.equal(first.minimum,'145.035061');assert.equal(first.rate,'0.40%');
    assert.equal(first.fee,'0.0004 WETH');assert.equal(view.rows[1].name,'KyberSwap');
    assert.match(view.notes.join(' '),/Other provider costs/);
  }
  for(const change of [{feeRecipient:owner},{feeToken:base.to.address},{feeBasis:'output'},
    {feeBps:0,expectedFeeBaseUnits:'0',feeRecipient:null,feeToken:undefined,feeBasis:undefined},
    {feeBps:undefined},{feeRecipient:undefined},{feeToken:undefined},{expectedFeeBaseUnits:undefined},
    {feeBasis:undefined},{expectedFeeBaseUnits:'399999999999999'},{feeBps:5},{provider:'oneinch'},{provider:'zerox'}]){
    q.routes[0]={...option,...change};
    await assert.rejects(dynamic());await assert.rejects(legacy());
  }
});
test('the widget rejects zero, missing and mismatched LI.FI fees from older relays',async()=>{
  const {checkLifiRow}=await import('../core/market-quote.mjs');
  const row={name:'LI.FI',rate:'0.40%',fee:'0.0004 WETH'};
  checkLifiRow(base,'0.100000000000000001',row);
  for(const change of [{rate:'0%',fee:'0 WETH'},{rate:undefined},{fee:'0.0004 USDC'},{fee:'0 WETH'},{fee:undefined}])
    assert.throws(()=>checkLifiRow(base,'0.1',{...row,...change}));
  assert.throws(()=>checkLifiRow(base,'0.000000000000000249',{...row,fee:'0 WETH'}));
});
test('the widget checks every swap row and uses the selected slippage even with an older relay',async()=>{
  const view=await quoteMarket(base,'0.1',50,'',stub(evm()));
  const row=view.rows[0];
  const verify=(value,bps=50)=>checkMarketView(value,base,'0.1000',bps);
  assert.equal(verify(view),view);
  assert.throws(()=>verify(view,10));
  for(const delta of [{market:bridge.url},{expiresAt:Date.now()},{quantity:'1'},{partial:true},
    {rows:[]},{notes:[{}]},{rows:[row,row]}]){
    assert.throws(()=>verify({...view,...delta}));
  }
  for(const delta of [{minimum:'146.116224'},{minimum:'145'},{minimum:'145.3856401'},
    {output:'1e2'},{output:'0'},{output:'146.1162230'},{symbol:'WETH'},{stale:true},
    {name:'other'},{rate:'0%',fee:'0 WETH'},{fee:'0.0004 USDC'},{fee:'0.000400000000000001 WETH'}]){
    assert.throws(()=>verify({...view,rows:[{...row,...delta}]}));
  }
  const free={...row,name:'1inch',rate:'0%',fee:'0 WETH'};
  verify({...view,rows:[free,row]});
  assert.throws(()=>verify({...view,rows:[free,{...row,fee:'0 WETH'}]}));
  assert.throws(()=>verify({...view,rows:[{...row,name:'1inch'}]}));
  assert.throws(()=>verify({...view,rows:[{...free,name:'0x'}]}));
});

test('the widget keeps bridge costs separate from swap slippage and checks the source fee',()=>{
  const row={name:'deBridge',output:'98.1',minimum:'96',rate:'0.40%',fee:'0.4 USDC',symbol:'USDC'};
  const verify=change=>checkMarketView({market:bridge.url,quantity:'100',expiresAt:future(),
    rows:[{...row,...change}],notes:[]},bridge,'100',50);
  verify({});
  for(const change of [{name:'KyberSwap'},{minimum:'98.100001'},{rate:'0%',fee:'0 USDC'},
    {fee:'0.4 ETH'},{fee:'0.399999 USDC'}])assert.throws(()=>verify(change));
});

test('the widget preserves one-unit rounding and refuses impossible minima above 2^53',()=>{
  const route=swap('base','evm:8453',['A',base.from.address,6],['B',base.to.address,18]);
  const out=1000000000000000001n,limit=out*9950n/10000n;
  const format=n=>'0.'+String(n).padStart(18,'0');
  const verify=minimum=>checkMarketView({market:route.url,quantity:'1',expiresAt:future(),notes:[],
    rows:[{name:'KyberSwap',output:'1.000000000000000001',minimum,symbol:'B',fee:'0.004 A',rate:'0.40%'}]},
    route,'1',50);
  verify(format(limit-1n));
  assert.throws(()=>verify(format(limit-2n)));
  assert.throws(()=>verify('1.000000000000000002'));
});

test('unknown precision on either side blocks a live estimate before network I/O',async()=>{
  let sends=0;
  for(const side of ['from','to']){
    const r={...base,[side]:{...base[side],decimals:null}};
    await assert.rejects(quoteMarket(r,'1',50,undefined,async()=>{sends++;}),/precision/);
  }
  assert.equal(sends,0);
});
test('the packaged catalogue constructs a directed request on every supported source network without HTTP',async()=>{
  const {networks,tokensFor,allowed,marketId,resolveMarket}=await import('../core/catalogue.mjs');
  for(const kind of ['swap','bridge']){
    assert.ok(networks[kind].length>=(kind==='swap'?26:54));
    for(const n of networks[kind]){
      const target=kind==='swap'?n:networks.bridge.find(dest=>dest.chain!==n.chain);
      const source=await tokensFor(kind,n.network),dest=await tokensFor(kind,target.network);
      let pair;
      for(const a of source){
        if(!Number.isInteger(a.decimals))continue;
        const b=dest.find(t=>Number.isInteger(t.decimals)&&allowed(a,t));
        if(b){pair=await resolveMarket(marketId(a,b));break;}
      }
      assert.ok(pair,n.network);
      const {body}=quoteInput(pair,'1',50,n.network==='aptos'?'0x1':undefined);
      assert.equal(body.from,pair.from.address);assert.equal(body.to,pair.to.address);
      if(kind==='swap')assert.equal(body.network,n.network);
      else assert.equal(body.sourceChain,n.chain);
    }
  }
});

test('market quotes accept reviewed revisions only and still check fees',async()=>{
  const q=evm();
  const ask=revision=>quoteMarket(base,'0.1',50,'',async()=>Response.json(q,
    {headers:{'X-Bitpont-API-Revision':revision}}));
  for(const version of ['1.36.0','1.37.0'])await ask(version);
  for(const version of ['','1.37.1','2.0.0'])await assert.rejects(ask(version),/version/);
  q.routes[0].feeRecipient=owner;
  await assert.rejects(ask('1.37.0'));
});

test('both quote clients distinguish gross output fees, input fees and provider costs',async()=>{
  const {requestQuote}=await import('../core/quote.mjs');
  const {describeQuote,formatQuote}=await import('../core/display.mjs');
  const q=evm(base,owner);
  const input={feeBps:40,feeBasis:'input',feeRecipient:standard,feeToken:base.from.address,
    expectedFeeBaseUnits:'400000000000000',amountOut:'156200000',minOut:'155419000'};
  const velora={id:'velora',provider:'velora',grossOutput:'156903861',amountOut:'156276245',
    minOut:'155494863',feeBps:40,feeBasis:'output',feeRecipient:standard,
    feeToken:base.to.address,expectedFeeBaseUnits:'627615'};
  const zeroX={...input,provider:'zerox',id:'zerox',
    providerFee:{amount:'234449',token:base.to.address,label:'hidden'}};
  const others=[...q.routes,{...input,provider:'lifi'},
    {provider:'oneinch',feeBps:0,expectedFeeBaseUnits:'0',amountOut:'156200000',minOut:'155419000'}];
  q.routes=[velora,zeroX,...others];
  const dynamic=()=>quoteMarket(base,'0.1',50,owner,stub(wrapped(base,q,'swapQuote',q.amount)));
  const shortcut=()=>requestQuote(base.id,'0.1',50,owner,stub({data:q}));
  const quote=await shortcut();
  assert.ok(!JSON.stringify(quote).includes('hidden'));
  assert.match(formatQuote(base,quote),/Combined fee 0.40% \(0.627615 USDC\)/);
  const view=await dynamic();
  checkMarketView(view,base,'0.1',50);
  for(const result of [view,describeQuote(base,quote)]){
    assert.equal(result.rows.length,5);
    assert.equal(result.rows[0].output,'156.276245');
    assert.equal(result.rows[0].fee,'0.627615 USDC');
    assert.equal(result.rows[1].fee,'0.0004 WETH');
    assert.match(result.notes.join(' '),/0.234449 USDC/);
  }
  for(const [index,changes] of [
    [0,[{grossOutput:'156903862'},{amountOut:'156276246'},{expectedFeeBaseUnits:'627616'},
        {feeToken:base.from.address},{feeBasis:'input'},{feeRecipient:owner},{feeBps:0}]],
    [1,[{feeBps:0},{expectedFeeBaseUnits:'0'},{feeRecipient:owner},{feeToken:base.to.address},
        {id:'lifi'},{feeBasis:'output'},{providerFee:{token:owner,amount:'1'}},
        {providerFee:{token:base.from.address,amount:'-1'}}]]
  ]){
    const original=q.routes[index];
    for(const delta of changes){
      q.routes[index]={...original,...delta};
      await assert.rejects(dynamic());
      await assert.rejects(shortcut());
    }
    q.routes[index]=original;
  }
  for(const [i,fee] of [[0,'0.627616 USDC'],[1,'0 WETH']]){
    const bad=structuredClone(view);
    bad.rows[i].fee=fee;
    assert.throws(()=>checkMarketView(bad,base,'0.1',50));
  }
  q.routes=[{...zeroX,providerFee:{token:base.from.address,amount:'150000000000000'}}];
  assert.match((await dynamic()).notes.join(' '),/0.00015 WETH/);
  q.routes=[{...zeroX,providerFee:null}];
  assert.match((await dynamic()).notes.join(' '),/did not report/);
  q.routes=[...others,zeroX,velora,zeroX];
  await assert.rejects(dynamic());
  await assert.rejects(shortcut());
});

test('Velora relay fees match independently rounded net output at the base-unit boundary',()=>{
  const accept=(output,fee)=>checkMarketView({
    market:base.url,quantity:'0.1',expiresAt:future(),notes:[],
    rows:[{name:'Velora',rate:'0.40%',symbol:'USDC',output,minimum:output,fee:fee+' USDC'}]
  },base,'0.1',50);
  // Gross USDC of 156249999, 156250000 and 156250001 units produces
  // net 155624999, 155625000 and 155625000, respectively.
  accept('155.624999','0.624999');
  accept('155.625','0.625');
  assert.throws(()=>accept('155.625','0.624999'));
  assert.throws(()=>accept('155.624999','0.625'));
  assert.throws(()=>accept('155.625','0.625001'));
});
