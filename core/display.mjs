// Keep units exact. This formatter never interprets provider markup, URLs or labels.
const evmFee='0x4a0f8dbdf1118dcf9c69baf1cb486599d6dbc677';
const bridgeFee='0x780f073c511c72fd49ead763f75e89a68b3075d9';
const solBridge='CX2FXhaxKj4QkpKcZ6ZNCF4CfTnCSQZ91CSCUUo3YE9A';
const solSwap='Dy1rNjNSqYNtdCj2YqKFLp4uytBXEUW712PGatynn74H';
const suiSwap='0x5ce1dab0abb58d703c7b03986f3b6b8cb07c6a8bbd557a657d87ebca12e9a419';
// Treasury associated token accounts for wrapped SOL, USDC and USDT on Solana mainnet.
export function jupiterCollector(mint){
  if(mint==='So11111111111111111111111111111111111111112')return 'B3HiHN6tDz2frTVYCn29fcS8n1qV1jmR3Q27PPhvqrzh';
  if(mint==='EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v')return '3jxYbKdyyVvnucTBMnUEXGiK6BCJvFHuDUcJx9qUCptA';
  if(mint==='Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB')return '8q8gzXCvY6des5nJitf44W7hNuWeWSrB7eGo9H293e2X';
}
// Additional bridge costs are denominated in the source chain's native asset.
// Keep this synchronous allowlist in step with the reviewed bridge catalogue.
const bridgeGas=new Map([
  ['evm:1',['ETH',18]],['evm:10',['ETH',18]],['evm:42161',['ETH',18]],['evm:8453',['ETH',18]],
  ['evm:56',['BNB',18]],['evm:137',['POL',18]],['evm:43114',['AVAX',18]],['solana:mainnet',['SOL',9]]
]);
const labels=new Map([['velora','Velora'],['lifi','LI.FI'],['kyber','KyberSwap'],['0x','0x'],['1inch','1inch'],['zerox','0x'],['oneinch','1inch']]);
function requireValue(value){if(!value)throw new Error('Unrecognized quote, fee terms or expiry. Check the market on Bitpont.')}
const units=n=>typeof n==='string' && /^[1-9][0-9]{0,77}$/.test(n);
// SPL, Sui and Aptos coin amounts are u64. EVM amounts use uint256.
// Validate output against the destination's bound, which can differ from the input.
export function validAtomicAmount(value,asset){
  return units(value) && BigInt(value)<(1n<<(/^(?:solana|sui|aptos):/.test(asset.chain)?64n:256n));
}
// Live LI.FI estimates must include explicit input fee terms. Historical views
// remain separate. The provider has already accounted for fees in its output.
export function isLifiInputFee(option,source,expected){
  return option.provider==='lifi' && option.feeBps===40 && option.feeBasis==='input' &&
    typeof option.feeRecipient==='string' && option.feeRecipient.toLowerCase()===evmFee &&
    typeof option.feeToken==='string' && option.feeToken.toLowerCase()===source.toLowerCase() &&
    units(expected) && option.expectedFeeBaseUnits===expected;
}
export function feeLabel(row){
  return row.name==='Velora'?'Combined fee':row.name==='Panora'?'Gross integration fee':'Bitpont fee';
}
// Both quote APIs use sell units for 0x and gross buy units for Velora.
// Fee amounts are disclosures. The quoted receive amount is already net.
export function checkVenueFee(option,a,b,expected,notes){
  const fee=option.expectedFeeBaseUnits;
  const matches=(value,asset)=>typeof value==='string' && value.toLowerCase()===asset.address.toLowerCase();
  requireValue(option.id===option.provider && option.feeBps===40 && units(fee) &&
    typeof option.feeRecipient==='string' && option.feeRecipient.toLowerCase()===evmFee);
  if(option.provider==='velora'){
    requireValue(option.feeBasis==='output' && matches(option.feeToken,b) &&
      units(option.grossOutput) && units(option.amountOut) &&
      // Net output and the fee are rounded down independently.
      BigInt(option.grossOutput)*9960n/10000n===BigInt(option.amountOut) &&
      BigInt(option.grossOutput)*40n/10000n===BigInt(fee));
    notes.push('Velora includes 0.34% for Bitpont and 0.06% for Velora in the gross output fee, subject to rounding.');
    return b;
  }
  requireValue(['zerox','0x'].includes(option.provider) && option.feeBasis==='input' &&
    matches(option.feeToken,a) && fee===expected);
  const extra=option.providerFee;
  if(extra==null){
    notes.push('0x did not report a separate provider fee. Check costs on Bitpont.');
  }else{
    const token=[a,b].find(t=>matches(extra.token,t));
    requireValue(token && (units(extra.amount)||extra.amount==='0'));
    notes.push('0x provider fee '+decimal(extra.amount,token.decimals)+' '+token.symbol+' is separate from the Bitpont fee.');
  }
  return a;
}
export function decimal(n,d) {
  requireValue((units(n)||n==='0') && Number.isInteger(d) && d>=0 && d<=18);
  if(!d)return n;
  const x=n.padStart(d+1,'0'),fraction=x.slice(-d).replace(/0+$/,'');
  return x.slice(0,-d)+(fraction?'.'+fraction:'');
}
function row(name,out,min,asset,bps,cost,feeAsset){
  requireValue(validAtomicAmount(out,asset)&&validAtomicAmount(min,asset)&&BigInt(min)<=BigInt(out));
  return {name,output:decimal(out,asset.decimals),minimum:decimal(min,asset.decimals),symbol:asset.symbol,
    rate:bps===40?'0.40%':'0%',fee:decimal(cost,feeAsset.decimals)+' '+feeAsset.symbol};
}
export function describeQuote(route,q,now=Date.now()){
  requireValue(q?.market===route.url && validAtomicAmount(q.amount,route.from) && Number.isSafeInteger(q.expiresAt) &&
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
      const gas=bridgeGas.get(a.chain);
      requireValue(gas);
      const [symbol,decimals]=gas;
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
  }else if(a.network==='sui'){
    requireValue(Array.isArray(q.routes)&&q.routes.length>0&&q.routes.length<=5);
    const seen=new Set(), expected=(BigInt(q.amount)*40n/10000n).toString();
    for(const option of q.routes){
      requireValue(typeof option.providerName==='string'&&!seen.has(option.providerName)); seen.add(option.providerName);
      requireValue(option.feeBps===40&&option.expectedFeeBaseUnits===expected&&
        option.feeRecipient===suiSwap&&units(option.amountOut)&&units(option.minOut));
      result.rows.push(row(option.providerName,option.amountOut,option.minOut,b,40,expected,a));
    }
    result.notes.push('Indicative only. Refresh on Bitpont.');
  }else{
    requireValue(Array.isArray(q.routes)&&q.routes.length>0&&q.routes.length<=5);
    const seen=new Set();
    for(const option of q.routes){
      const label=labels.get(option.provider);
      requireValue(label&&!seen.has(label));seen.add(label);
      let charged=a;
      if(label==='Velora'||label==='0x'){
        charged=checkVenueFee(option,a,b,expected,result.notes);
      }else if(option.provider==='lifi'){
        requireValue(isLifiInputFee(option,a.address,expected));
        result.notes.push('LI.FI includes the Bitpont fee in the estimated output. Other provider costs may apply.');
      }else if(option.provider==='kyber'){
        requireValue(option.feeBps===40 && option.feeRecipient?.toLowerCase()===evmFee &&
          option.expectedFeeBaseUnits===expected && units(expected));
      }else{
        requireValue(option.feeBps===0 && option.expectedFeeBaseUnits==='0' && option.feeRecipient==null);
      }
      result.rows.push(row(label,option.amountOut,option.minOut,b,option.feeBps,option.expectedFeeBaseUnits,charged));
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
     ' · '+feeLabel(r)+' '+r.rate+' ('+r.fee+')'), ...q.notes,
    (route.kind==='swap'&&route.from.network==='solana'?'Refresh by ':'Expires ')+new Date(q.expiresAt).toISOString()].join('\n');
}
