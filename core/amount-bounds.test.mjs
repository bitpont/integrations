import {test} from 'node:test';
import assert from 'node:assert/strict';
import {routes,makeQuote} from './routes.mjs';
import {requestQuote} from './quote.mjs';
import {quoteMarket,checkMarketView} from './market-quote.mjs';
import {decimal,describeQuote} from './display.mjs';

const feeRecipient='0x780f073c511C72fd49ead763F75e89a68B3075D9';
const now=()=>Date.now()+60000;
const transport=data=>async()=>({ok:true,json:async()=>({data})});
const find=id=>routes.find(r=>r.id===id);
const feeFor=r=>({basis:'source-input',referralCode:33127,recipient:feeRecipient,
  sourceAsset:r.from.address,chainId:r.from.chain,state:'quoted',settlementVerified:false,
  bps:40,expectedBaseUnits:'400000'});
const bridgeQuote=(r,out,min=out)=>({
  source:{chainId:r.from.chain,address:r.from.address,decimals:r.from.decimals},
  destination:{chainId:r.to.chain,address:r.to.address,decimals:r.to.decimals},
  submitted:false,provider:'debridge',warning:null,additionalSourceFee:null,
  amount:'100000000',minOut:min,outAmount:out,
  expiresAt:now(),fee:feeFor(r)
});

for(const [id,bits] of [['bridge-base-usdc-solana-usdc',64n],['bridge-base-usdc-ethereum-usdc',256n]]){
  const r=find(id);
  const max=((1n<<bits)-1n).toString(),over=(1n<<bits).toString();
  test(id+' enforces the destination atomic-unit limit in named quotes',async()=>{
    assert.ok(await requestQuote(id,'100',50,null,transport(bridgeQuote(r,max))));
    await assert.rejects(requestQuote(id,'100',50,null,transport(bridgeQuote(r,over))));
    await assert.rejects(requestQuote(id,'100',50,null,transport(bridgeQuote(r,over,max))));
  });
  test(id+' enforces the destination atomic-unit limit in general market quotes',async()=>{
    const valid=await quoteMarket(r,'100',50,null,transport(bridgeQuote(r,max)));
    assert.equal(valid.rows[0].output,decimal(max,r.to.decimals));
    await assert.rejects(quoteMarket(r,'100',50,null,transport(bridgeQuote(r,over))));
    await assert.rejects(quoteMarket(r,'100',50,null,transport(bridgeQuote(r,over,max))));
  });
  test(id+' rejects an oversized destination value in formatted relay data',()=>{
    const view={market:r.url,quantity:'100',expiresAt:now(),notes:[],rows:[
      {name:'deBridge',symbol:r.to.symbol,output:decimal(max,r.to.decimals),
        minimum:decimal(max,r.to.decimals),rate:'0.40%',fee:'0.4 USDC'}
    ]};
    assert.equal(checkMarketView(view,r,'100',50),view);
    for(const min of [max,over]){
      const malformed={...view,rows:[{...view.rows[0],output:decimal(over,r.to.decimals),minimum:decimal(min,r.to.decimals)}]};
      assert.throws(()=>checkMarketView(malformed,r,'100',50));
    }
  });
}

for(const id of ['swap-sui-sui-usdc','swap-sui-usdc-sui']){
  const r=find(id),amount=makeQuote(id,'100',50).body.amount;
  const max=((1n<<64n)-1n).toString(),over=(1n<<64n).toString();
  const expectedFeeBaseUnits=String(BigInt(amount)*40n/10000n);
  const q=out=>({market:r.url,amount,expiresAt:now(),routes:[{
    providerName:'Cetus',amountOut:out,minOut:out,feeBps:40,expectedFeeBaseUnits,
    feeRecipient:'0x5ce1dab0abb58d703c7b03986f3b6b8cb07c6a8bbd557a657d87ebca12e9a419'
  }]});
  test(id+' enforces the Sui destination limit before formatting',()=>{
    assert.ok(describeQuote(r,q(max)));
    assert.throws(()=>describeQuote(r,q(over)));
  });
  test(id+' enforces the Sui output limit in a rendered relay quote',()=>{
    const view={market:r.url,quantity:'100',expiresAt:now(),notes:[],rows:[{
      name:'Cetus',symbol:r.to.symbol,output:decimal(max,r.to.decimals),minimum:decimal(max,r.to.decimals),
      rate:'0.40%',fee:decimal(expectedFeeBaseUnits,r.from.decimals)+' '+r.from.symbol
    }]};
    assert.equal(checkMarketView(view,r,'100',50),view);
    assert.throws(()=>checkMarketView({...view,rows:[{...view.rows[0],output:decimal(over,r.to.decimals)}]},r,'100',50));
  });
}
