import assert from 'node:assert/strict';
// Quote-only regression fixture from SoFinance PR 683 discussion. No wallet or signing.
const usdc='EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const sol='So11111111111111111111111111111111111111112';
const samples=[
  [usdc,sol,'10000000','165145236','164319510','input','40000'],
  [sol,usdc,'165145236','9920667','9871064','output','39842']
];
for (const [inputMint,outputMint,amount,outAmount,minOut,side,feeAmount] of samples) {
  const request={inputMint,outputMint,amount,slippageBps:50};
  let q={...request,outAmount,minOut,fee:{mint:side==="input"?inputMint:outputMint,side,amount:feeAmount,bps:40},feeReady:true,submitted:false};
  if(process.argv.includes('--live')){
    const res=await fetch('https://www.bitpont.com/api/v1/agent/swap/solana/quote',{
      method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(request),signal:AbortSignal.timeout(15000)
    });
    assert.ok(res.ok,'HTTP '+res.status);
    q=(await res.json()).data;
  }
  for(const [key,value] of Object.entries(request)) assert.equal(String(q[key]),String(value),key);
  assert.equal(q.submitted,false);
  assert.equal(q.feeReady,true);
  assert.ok(['input','output'].includes(q.fee.side));
  assert.equal(q.fee.mint,q.fee.side==='input'?inputMint:outputMint);
  assert.equal(Number(q.fee.bps),40);
  assert.ok(BigInt(q.fee.amount)>0n);
  assert.ok(BigInt(q.minOut)>0n && BigInt(q.minOut)<=BigInt(q.outAmount));
  if(q.fee.side==='input') assert.equal(BigInt(q.fee.amount),BigInt(amount)*40n/10000n);
  console.log({side:q.fee.side,feeMint:q.fee.mint,feeBaseUnits:q.fee.amount,quotedMinimum:q.minOut,submitted:q.submitted});
}
