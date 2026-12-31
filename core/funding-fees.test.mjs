import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fundingRoutes,validateAmount} from './routes.mjs';

// Explicit opt-in only. Run with BITPONT_CHECK_FEES=1 node --test core/funding-fees.test.mjs.
// This requests indicative quotes. Settlement still requires a matching on-chain credit.
const bridges=fundingRoutes.filter(r=>r.kind==='bridge' && r.from.symbol!=='WBNB');
function request({from,to}){
  return {sourceChain:from.chain,from:from.address,destinationChain:to.chain,to:to.address,
    amount:validateAmount({from},from.symbol==='BNB'?'0.1':'100'),slippageBps:50};
}
function verify(route,data){
  const body=request(route);
  assert.equal(data.provider,'debridge',route.id);
  assert.equal(data.amount,body.amount);
  for(const [asset,token] of [[route.from,data.source],[route.to,data.destination]]){
    assert.equal(token.chainId,asset.chain);
    assert.equal(token.address,asset.address);
    assert.equal(token.decimals,asset.decimals);
  }
  const f=data.fee;
  assert.equal(f.bps,40);
  assert.equal(f.referralCode,33127);
  assert.equal(f.chainId,body.sourceChain);
  assert.equal(f.recipient,route.from.network==='solana'?
    'CX2FXhaxKj4QkpKcZ6ZNCF4CfTnCSQZ91CSCUUo3YE9A':'0x780f073c511C72fd49ead763F75e89a68B3075D9');
  assert.equal(f.expectedBaseUnits,String(BigInt(body.amount)*40n/10000n));
}
test('USDC funding checks preserve source units for all 63 directions',()=>{
  assert.equal(new Set(bridges.map(r=>r.id)).size,63);
  for(const r of bridges){
    const units=request(r).amount;
    assert.equal(units,r.from.symbol==='BNB'?'100000000000000000':
      r.from.network==='bnb'?'100000000000000000000':'100000000');
  }
});
if(process.env.BITPONT_CHECK_FEES==='1'){
  test('inspect direct deBridge fee terms without signing',async()=>{
    for(const route of bridges){
      const response=await fetch('https://www.bitpont.com/api/v1/agent/bridge/quote',{
        method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},
        body:JSON.stringify(request(route)),signal:AbortSignal.timeout(35000)
      });
      assert.equal(response.status,200,route.id);
      const result=await response.json();
      assert.equal(result.state,'available',route.id);
      verify(route,result.data);
    }
  });
}
