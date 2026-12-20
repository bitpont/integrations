// Keep units exact. This formatter never interprets provider markup, URLs or labels.
const evmFee='0x4a0f8dbdf1118dcf9c69baf1cb486599d6dbc677';
const bridgeFee='0x780f073c511c72fd49ead763f75e89a68b3075d9';
const solBridge='CX2FXhaxKj4QkpKcZ6ZNCF4CfTnCSQZ91CSCUUo3YE9A';
const solSwap='Dy1rNjNSqYNtdCj2YqKFLp4uytBXEUW712PGatynn74H';
// Treasury associated token accounts for wrapped SOL and USDC on Solana mainnet.
export function jupiterCollector(mint){
  if(mint==='So11111111111111111111111111111111111111112')return 'B3HiHN6tDz2frTVYCn29fcS8n1qV1jmR3Q27PPhvqrzh';
  if(mint==='EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v')return '3jxYbKdyyVvnucTBMnUEXGiK6BCJvFHuDUcJx9qUCptA';
}
const labels=new Map([['lifi','LI.FI'],['kyber','KyberSwap'],['0x','0x'],['1inch','1inch'],['zerox','0x'],['oneinch','1inch']]);
function requireValue(value){if(!value)throw new Error('Unrecognized quote, fee terms or expiry. Check the market on Bitpont.')}
const units=n=>typeof n==='string' && /^[1-9][0-9]{0,77}$/.test(n);
// Live LI.FI estimates must include explicit input fee terms. Historical views
// remain separate. The provider has already accounted for fees in its output.
export function isLifiInputFee(option,source,expected){
  return option.provider==='lifi' && option.feeBps===40 && option.feeBasis==='input' &&
    typeof option.feeRecipient==='string' && option.feeRecipient.toLowerCase()===evmFee &&
    typeof option.feeToken==='string' && option.feeToken.toLowerCase()===source.toLowerCase() &&
    units(expected) && option.expectedFeeBaseUnits===expected;
}
export function decimal(n,d) {
  requireValue((units(n)||n==='0') && Number.isInteger(d) && d>=0 && d<=18);
  if(!d)return n;
  const x=n.padStart(d+1,'0'),fraction=x.slice(-d).replace(/0+$/,'');
  return x.slice(0,-d)+(fraction?'.'+fraction:'');
}
function row(name,out,min,asset,bps,cost,feeAsset){
  requireValue(units(out)&&units(min)&&BigInt(min)<=BigInt(out));
  return {name,output:decimal(out,asset.decimals),minimum:decimal(min,asset.decimals),symbol:asset.symbol,
    rate:bps===40?'0.40%':'0%',fee:decimal(cost,feeAsset.decimals)+' '+feeAsset.symbol};
}
export function describeQuote(route,q,now=Date.now()){
  requireValue(q?.market===route.url && units(q.amount) && Number.isSafeInteger(q.expiresAt) &&
      q.expiresAt>now && q.expiresAt<=now+300000);
  const a=route.from,b=route.to,f=q.fee,expected=(BigInt(q.amount)*40n/10000n).toString();
  const result={expiresAt:q.expiresAt,quantity:decimal(q.amount,a.decimals),rows:[],notes:[]};
  if(route.kind==='bridge'){
    requireValue(q.provider==='debridge' && f?.bps===40 && f.state==='quoted' && f.chainId===a.chain &&
      f.referralCode===33127 && f.basis==='source-input' && f.settlementVerified===false &&
      f.expectedBaseUnits===expected && units(expected) &&
      (a.network==='solana'?f.recipient===solBridge && f.sourceAsset===a.address :
       f.recipient?.toLowerCase()===bridgeFee && f.sourceAsset?.toLowerCase()===a.address));
    result.rows.push(row('deBridge',q.outAmount,q.minOut,b,40,expected,a));
    const extra=q.additionalSourceFee;
    if(extra!=null){
      const [symbol,decimals]=a.network==='solana'?['SOL',9]:a.network==='bnb'?['BNB',18]:['ETH',18];
      requireValue(extra.symbol===symbol && extra.decimals===decimals);
      result.notes.push('Additional source fee '+decimal(extra.amount,decimals)+' '+symbol+'.');
    }
    if(q.warning)result.notes.push('The provider flagged this route. Read the warning on Bitpont before continuing.');
  }else if(a.network==='solana'){
    requireValue(f?.recipient===solSwap && f.collectionAccountState==='ready' && f.bps===40 && f.feeBps===40 &&
      typeof f.account==='string' && f.account===jupiterCollector(f.mint) && units(f.amount) &&
      (f.side==='input' || f.side==='output'));
    const token=f.side==='input'?a:b;
    requireValue(f.mint===token.address && (f.side!=='input'||f.amount===expected));
    result.rows.push(row('Jupiter',q.outAmount,q.minOut,b,40,f.amount,token));
    result.notes.push('Indicative only. Refresh on Bitpont.');
  }else{
    requireValue(Array.isArray(q.routes)&&q.routes.length>0&&q.routes.length<=4);
    const seen=new Set();
    for(const option of q.routes){
      const label=labels.get(option.provider);
      requireValue(label&&!seen.has(label));seen.add(label);
      if(option.provider==='lifi'){
        requireValue(isLifiInputFee(option,a.address,expected));
        result.notes.push('LI.FI includes the Bitpont fee in the estimated output. Other provider costs may apply.');
      }else if(option.provider==='kyber'){
        requireValue(option.feeBps===40 && option.feeRecipient?.toLowerCase()===evmFee &&
          option.expectedFeeBaseUnits===expected && units(expected));
      }else{
        requireValue(option.feeBps===0 && option.expectedFeeBaseUnits==='0' && option.feeRecipient==null);
      }
      result.rows.push(row(label,option.amountOut,option.minOut,b,option.feeBps,option.expectedFeeBaseUnits,a));
      if(option.gasExceedsInput)result.notes.push(label+' gas may exceed the input.');
    }
  }
  result.notes.push('Network and approval costs may be extra.');
  return result;
}
export function formatQuote(route,quote){
  const q=describeQuote(route,quote);
  return ['Estimate for '+q.quantity+' '+route.from.symbol,
    ...q.rows.map(r=>r.name+' · '+r.output+' '+r.symbol+' · minimum '+r.minimum+' '+r.symbol+
     ' · Bitpont fee '+r.rate+' ('+r.fee+')'), ...q.notes,
    (route.kind==='swap'&&route.from.network==='solana'?'Refresh by ':'Expires ')+new Date(q.expiresAt).toISOString()].join('\n');
}
