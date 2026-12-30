import {makeQuote,routes} from './routes.mjs';
import {describeQuote} from './display.mjs';
import {checkQuoteRevision,safeState,checkSwapMinimum,checkJupiterFee,jupiterExpiry,limitExpiry,checkBridgeDisclosures} from './market-quote.mjs';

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
  if (!r.ok||r.status===206) {
    const err = Error('Quote unavailable. HTTP '+r.status);
    err.retryAfter = r.headers?.get('retry-after')??null;
    err.status=r.status;
    throw err;
  }
  checkQuoteRevision(r);
  const payload=await r.json();
  safeState(payload);
  const {data:d,servedAt}=payload;
  safeState(d);
  if(route.from.network!=='sui')
    check(d.amount===body.amount && (d.slippageBps===undefined || d.slippageBps===slippageBps));
  let quote={market,amount:d.amount,expiresAt:d.expiresAt};
  if(route.from.network==='sui') {
    check(Array.isArray(d.routes) && d.routes.length>0 && d.routes.length<=5);
    const expected=String(BigInt(body.amount)*40n/10000n);
    const seen=new Set();
    quote={market,amount:body.amount,expiresAt:Math.min(...d.routes.map(item=>item.expiresAt))};
    quote.routes=d.routes.map((item,index)=>{
      safeState(item);
      check(item.from?.chainId===route.from.chain && item.from?.address===route.from.address &&
        item.to?.chainId===route.to.chain && item.to?.address===route.to.address &&
        item.from.decimals===route.from.decimals && item.to.decimals===route.to.decimals &&
        (item.from.symbol===undefined || item.from.symbol===route.from.symbol) &&
        (item.to.symbol===undefined || item.to.symbol===route.to.symbol) &&
        item.amount===body.amount && item.slippageBps===slippageBps && item.feeBps===40 &&
        item.feeRecipient==='0x5ce1dab0abb58d703c7b03986f3b6b8cb07c6a8bbd557a657d87ebca12e9a419' &&
        item.feeAmount===expected && Number.isSafeInteger(item.expiresAt) && item.expiresAt>started &&
        BigInt(item.netInput)+BigInt(item.feeAmount)===BigInt(item.amount));
      checkSwapMinimum(item.output,item.minimum,slippageBps,'sui');
      const venues=Array.isArray(item.venues)?item.venues.filter(v=>typeof v==='string'&&/^[A-Za-z0-9 _-]{1,48}$/.test(v)):[];
      const name=venues[0]||item.label;
      check(typeof name==='string'&&/^[A-Za-z0-9 _-]{1,48}$/.test(name)&&!seen.has(name)); seen.add(name);
      return {provider:'sui-'+index,providerName:name,amountOut:item.output,minOut:item.minimum,
        feeBps:item.feeBps,expectedFeeBaseUnits:item.feeAmount,feeRecipient:item.feeRecipient};
    });
  }
  if(route.kind==='bridge'){
    checkBridgeDisclosures(d);
    check(d.provider==='debridge' && agrees(route.from,d.source,false) && agrees(route.to,d.destination,false) &&
      d.submitted===false && (!d.reviewUrl || d.reviewUrl===new URL(market).pathname));
    Object.assign(quote,{provider:d.provider,outAmount:d.outAmount,minOut:d.minOut,warning:!!d.warning,
      fee:pick(d.fee,'basis bps recipient chainId referralCode sourceAsset state expectedBaseUnits settlementVerified'),
      additionalSourceFee:d.additionalSourceFee==null?null:pick(d.additionalSourceFee,'symbol amount decimals')});
  }else if(route.from.network==='solana'){
    check(d.inputMint===body.inputMint && d.outputMint===body.outputMint && d.slippageBps===slippageBps &&
      d.feeReady===true && d.submitted===false);
    checkSwapMinimum(d.outAmount,d.minOut,slippageBps,route.from.network);
    checkJupiterFee(d.fee,d.outAmount,String(BigInt(d.amount)*40n/10000n));
    const expiry=jupiterExpiry(started,servedAt,d.expiresAt);
    Object.assign(quote,{provider:'jupiter',expiresAt:expiry,outAmount:d.outAmount,minOut:d.minOut,
       fee:pick(d.fee,'feeBps bps account collectionAccountState recipient amount side mint')});
  }else if(route.from.network!=='sui'){
    check(d.id && Array.isArray(d.routes) && d.routes.length<=5 && d.network===body.network &&
        d.slippageBps===slippageBps && agrees(route.from,d.from) && agrees(route.to,d.to) &&
        typeof d.wallet==='string' && d.wallet.toLowerCase()===body.wallet.toLowerCase());
    for(const item of d.routes){
      safeState(item);
      checkSwapMinimum(item.amountOut,item.minOut,slippageBps,route.from.network);
    }
    quote.routes=d.routes.map(item=>{
      const option=pick(item,'provider amountOut minOut feeBps expectedFeeBaseUnits feeRecipient gasExceedsInput'+
        (['lifi','velora','zerox','0x'].includes(item.provider)?' feeBasis feeToken':''));
      if(['velora','zerox','0x'].includes(item.provider))option.id=item.id;
      if(item.provider==='velora')option.grossOutput=item.grossOutput;
      if(['zerox','0x'].includes(item.provider)&&item.providerFee!=null)
        option.providerFee=pick(item.providerFee,'amount token');
      return option;
    });
  }
  quote.expiresAt=limitExpiry(quote.expiresAt,payload);
  describeQuote(route,quote);
  return quote;
}
