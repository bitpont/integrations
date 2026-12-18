import {makeQuote,routes} from './routes.mjs';
import {describeQuote} from './display.mjs';

function agrees(asset, token,strict=true){
  return asset.chain===token?.chainId && typeof token.address==='string' &&
    (asset.network==='solana'?asset.address===token.address:asset.address===token.address.toLowerCase()) &&
    ((!strict&&token.decimals===undefined)||token.decimals===asset.decimals);
}
function pick(obj,keys){
  return Object.fromEntries(keys.split(' ').filter(k=>Object.hasOwn(obj,k)).map(k=>[k,obj[k]]));
}
function check(v){if(!v)throw Error('Quote identity or state does not match the request.')}
export async function requestQuote(id,quantity,slippageBps,wallet,transport=fetch) {
  const {endpoint,body,market}=makeQuote(id,quantity,slippageBps,wallet);
  const route=routes.find(x=>x.id===id);
  const started=Date.now();
  const r=await transport(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(body),redirect:'error',credentials:'omit',referrerPolicy:'same-origin',cache:'no-store',
    signal:AbortSignal.timeout(26000)});
  if (!r.ok) {
    const err = Error('Quote unavailable. HTTP '+r.status);
    err.retryAfter = r.headers?.get('retry-after')??null;
    err.status=r.status;
    throw err;
  }
  const revision=r.headers?.get('x-bitpont-api-revision');
  check(!revision || revision==='1.36.0');
  const {data:d,state,servedAt}=await r.json();
  check(d && d.amount===body.amount && d.submitted!==true && d.executable!==true &&
      (state===undefined||state==='available') && (d.slippageBps===undefined || d.slippageBps===slippageBps));
  let quote={market,amount:d.amount,expiresAt:d.expiresAt};
  if(route.kind==='bridge'){
    check(d.provider==='debridge' && agrees(route.from,d.source,false) && agrees(route.to,d.destination,false) &&
      d.submitted===false && (!d.reviewUrl || d.reviewUrl===new URL(market).pathname));
    Object.assign(quote,{provider:d.provider,outAmount:d.outAmount,minOut:d.minOut,warning:!!d.warning,
      fee:pick(d.fee,'basis bps recipient chainId referralCode sourceAsset state expectedBaseUnits settlementVerified'),
      additionalSourceFee:d.additionalSourceFee==null?null:pick(d.additionalSourceFee,'symbol amount decimals')});
  }else if(route.from.network==='solana'){
    check(d.inputMint===body.inputMint && d.outputMint===body.outputMint && d.slippageBps===slippageBps &&
      d.feeReady===true && d.submitted===false);
    // Jupiter reports no expiry. Cap display lifetime at 20s and retain any earlier provider expiry.
    const expiry=Math.min(started+20000,(servedAt??started)+20000,d.expiresAt??Infinity);
    Object.assign(quote,{provider:'jupiter',expiresAt:expiry,outAmount:d.outAmount,minOut:d.minOut,
       fee:pick(d.fee,'feeBps bps account collectionAccountState recipient amount side mint')});
  }else{
    check(d.id && Array.isArray(d.routes) && d.routes.length<=4 && d.network===body.network &&
        d.slippageBps===slippageBps && agrees(route.from,d.from) && agrees(route.to,d.to) &&
        typeof d.wallet==='string' && d.wallet.toLowerCase()===body.wallet.toLowerCase());
    quote.routes=d.routes.map(item=>pick(item,
      'provider amountOut minOut feeBps expectedFeeBaseUnits feeRecipient gasExceedsInput'+
      (item.provider==='lifi'&&item.feeBps===40?' feeBasis feeToken':'')));
  }
  describeQuote(route,quote);
  return quote;
}
