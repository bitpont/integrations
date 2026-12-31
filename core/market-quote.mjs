// Public estimates only. The caller resolves the pair against Bitpont's catalogue first.
import {isLifiInputFee,jupiterCollector,checkVenueFee,validAtomicAmount} from './display.mjs';
const origin='https://www.bitpont.com';
const evm=/^evm:[1-9]\d{0,9}$/;
const addr=/^0x[\da-fA-F]{40}$/;
const move=/^0x[\da-fA-F]{1,64}$/;
const mint=/^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const sol='solana:mainnet';
const standard='0x4a0f8dbdf1118dcf9c69baf1cb486599d6dbc677';
const dedicated='0xf0ecb82c638ca3da3fbdaa8908694adc0b9e16ca';
const zeroFee=new Set(['evm:4326','evm:42793']);
const special=new Set(['evm:1329','evm:5042','evm:143','evm:9745','evm:999','evm:80094']);
const labels=new Map([['velora','Velora'],['kyber','KyberSwap'],['lifi','LI.FI'],['zerox','0x'],['0x','0x'],
  ['oneinch','1inch'],['1inch','1inch'],['dragonswap','DragonSwap'],['elk','Elk Finance']]);
const wrapped={
  'evm:1329':['WSEI','0xe30fedd158a2e3b13e9badaeabafc5516e95e8c7'],
  'evm:25':['WCRO','0x5c7f8a570d578ed84e63fdfa7b1ee72deae1ae23']
};
const nonEvmChains={
  solana:sol,aptos:'aptos:1',sui:'sui:mainnet',tron:'tron:728126428',
  eclipse:'solana:EAQLJCV2mh23BsK2P9oYpV5CHVLDNHTx','sonic-svm':'solana:9qoRTAHGWBZHYzMJGkt62wBbFRASj6H7'
};
const ops={solana:'solQuote',sui:'suiQuote',tron:'tronQuote',aptos:'aptosQuote',
  eclipse:'eclipseQuote','sonic-svm':'sonicSvmQuote'};
function check(ok,message='Quote terms do not match this market. Refresh on Bitpont.'){
  if(!ok)throw Error(message);
}
function uint(value,allowZero=false){
  check(typeof value==='string' && /^(0|[1-9]\d{0,77})$/.test(value) &&
    (allowZero||value!=='0') && BigInt(value)<(1n<<256n));
  return BigInt(value);
}
function decimal(units,d){
  check(Number.isInteger(d)&&d>=0&&d<=255);
  const s=uint(units,true).toString().padStart(d+1,'0');
  if(!d)return s;
  const fraction=s.slice(-d).replace(/0+$/,'');
  return s.slice(0,-d)+(fraction?'.'+fraction:'');
}
function amountIn(a,quantity){
  check(typeof quantity==='string'&&quantity.length<=96&&/^(0|[1-9]\d*)(\.\d+)?$/.test(quantity),
    'Enter a positive amount as a decimal string.');
  const [whole,fraction='']=quantity.split('.');
  check(Number.isInteger(a.decimals)&&a.decimals>=0&&a.decimals<=255&&fraction.length<=a.decimals,
    'Amount exceeds this token’s precision.');
  const value=BigInt(whole+fraction.padEnd(a.decimals,'0'));
  check(value>0n&&value<(1n<<(/^(?:solana|sui|aptos):/.test(a.chain)?64n:256n)),
    'Amount outside token limits.');
  return value.toString();
}
// The partner relay sends formatted rows. Check the displayed LI.FI amount
// independently of the raw input terms verified inside the relay.
export function checkLifiRow(route,quantity,row){
  const a=route.from;
  check(route.kind==='swap'&&evm.test(a.chain)&&row.rate==='0.40%');
  const units=BigInt(amountIn(a,quantity))*40n/10000n;
  check(units>0n&&row.fee===decimal(String(units),a.decimals)+' '+a.symbol);
}
const eq=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.toLowerCase()===b.toLowerCase();
const same=(a,id)=>evm.test(a.chain)?eq(a.address,id):a.address===id;
const account=(a,b)=>typeof a==='string'&&typeof b==='string'&&move.test(a)&&move.test(b)&&BigInt(a)===BigInt(b);
// Older bridge snapshots used zero decimals for these Ethereum contracts.
// Check both sides before converting an amount, including cached routes.
const ethereum18=new Set([
  '0x14a5f2872396802c3cc8942a39ab3e4118ee5038', // bTSLA
  '0xac28c9178acc8ba4a11a29e013a3a2627086e422', // bMSTR
  '0xa34c5e0abe843e10461e2c9586ea03e55dbcc495'  // bNVDA
]);
const requires18=a=>a.chain==='evm:1'&&ethereum18.has(a.address.toLowerCase());
function identity(a,t,optional=false){
  check(t&&t.chainId===a.chain&&same(a,t.address)&&
    (t.decimals===a.decimals||(optional&&t.decimals===undefined&&!requires18(a))));
}
export const needsWallet=route=>route.kind==='swap'&&route.from.network==='aptos';
export const acceptsWallet=route=>needsWallet(route)||(route.kind==='swap'&&evm.test(route.from.chain));

export function quoteInput(route,quantity,slippageBps,wallet){
  const {kind,from:a,to:b}=route;
  check(Number.isInteger(slippageBps)&&slippageBps>=1&&slippageBps<=300,
    'Choose slippage between 1 and 300 basis points.');
  for(const asset of [a,b]){
    check(Number.isInteger(asset.decimals)&&asset.decimals>=0&&asset.decimals<=255,
      'Token precision unavailable. Review this pair on Bitpont.');
    check(typeof asset.address==='string'&&asset.address.length>0&&asset.address.length<=300&&
      (!evm.test(asset.chain)||addr.test(asset.address)));
    check(!requires18(asset)||asset.decimals===18,
      'Token precision mismatch. Update the market catalogue before requesting a quote.');
  }
  const amount=amountIn(a,quantity);
  if(kind==='bridge'){
    check(a.chain!==b.chain&&[a,b].every(t=>evm.test(t.chain)||(t.chain===sol&&mint.test(t.address))));
    return {endpoint:origin+'/api/v1/agent/bridge/quote',body:{sourceChain:a.chain,from:a.address,
      destinationChain:b.chain,to:b.address,amount,slippageBps}};
  }
  check(kind==='swap'&&a.chain===b.chain&&a.network===b.network&&!same(a,b.address));
  const pair={network:a.network,from:a.address,to:b.address,slippageBps};
  if(evm.test(a.chain)){
    if(wallet==null||wallet===''){
      return {endpoint:origin+'/api/evm-swap/quote',body:{...pair,amount,wallet:''}};
    }
    check(typeof wallet==='string'&&addr.test(wallet)&&BigInt(wallet)>0n,'Use a public EVM address.');
    pair.wallet=wallet;
  }else{
    check(Object.hasOwn(ops,a.network)&&a.chain===nonEvmChains[a.network]);
    if(needsWallet(route)){
      check(typeof wallet==='string'&&move.test(wallet)&&BigInt(wallet)>0n,'Use a public Aptos address.');
      pair.wallet=wallet;
    }
  }
  return {endpoint:origin+'/api/v1/agent/swap/network-quote',body:{...pair,amount:quantity}};
}

export function checkQuoteRevision(response){
  const revision=response.headers?.get('x-bitpont-api-revision');
  // The public EVM endpoint may omit this header.
  check(revision==null||revision==='1.36.0'||revision==='1.37.0',
    'Bitpont API version changed. Check this market directly.');
}
export function safeState(d){
  check(d&&typeof d==='object'&&d.submitted!==true&&d.executable!==true&&d.error==null&&d.expired!==true&&
    d.degraded!==true&&d.stale!==true&&d.partial!==true&&d.isPartial!==true&&d.available!==false&&
    !['degraded','partial','stale','expired','unavailable','error','pending'].some(s=>s===d.freshness||s===d.status)&&
    (d.state===undefined||d.state==='available'));
}
export function checkSwapMinimum(out,min,slippageBps,network){
  const minimum=uint(min),output=uint(out);
  // Jupiter rounds down once. Other venues can round a gross-output fee separately.
  const tolerance=network==='solana'?0n:1n;
  check(minimum<=output&&minimum+tolerance>=output*BigInt(10000-slippageBps)/10000n,
    'The quoted minimum is outside the requested slippage limit.');
}
// The hosted bridge quote requires both fields, even when their value is null.
export function checkBridgeDisclosures({warning,additionalSourceFee}){
  check(warning===null||typeof warning==='string');
  check(additionalSourceFee===null||(additionalSourceFee&&typeof additionalSourceFee==='object'&&!Array.isArray(additionalSourceFee)));
}
// A wrapper may shorten a quote, but it cannot supply a missing venue deadline.
export function limitExpiry(expiresAt,...layers){
  check(Number.isSafeInteger(expiresAt));
  for(const layer of layers){
    if(layer.expiresAt==null)continue;
    check(Number.isSafeInteger(layer.expiresAt));
    expiresAt=Math.min(expiresAt,layer.expiresAt);
  }
  return expiresAt;
}
const jupiterWindow=20000;
export function jupiterExpiry(started,servedAt,expiresAt){
  check((servedAt==null||Number.isSafeInteger(servedAt))&&
    (expiresAt==null||Number.isSafeInteger(expiresAt)));
  return Math.min(started+jupiterWindow,(servedAt??started)+jupiterWindow,expiresAt??Infinity);
}
function checkJupiterOutput(cost,output){
  const diff=cost-output*40n/9960n;
  check(diff>=-1n&&diff<=1n);
}
export function checkJupiterFee(f,outAmount,inputFee){
  const output=uint(outAmount);
  check(output<(1n<<64n)&&['input','output'].includes(f.side)&&
    (f.amountSource==='provider'||f.amountSource===f.side+'-estimate'));
  if(f.side==='input')check(f.amount===inputFee);
  else checkJupiterOutput(uint(f.amount),output);
}
// A partner relay returns formatted strings. Verify them before displaying a live estimate.
function displayUnits(value,decimals){
  check(typeof value==='string'&&value.length<360&&/^\d+(?:\.\d+)?$/.test(value));
  const [whole,fraction='']=value.split('.');
  check(Number.isInteger(decimals)&&decimals>=fraction.length&&decimals<=255);
  const units=BigInt(whole+fraction.padEnd(decimals,'0')).toString();
  check(decimal(units,decimals)===value);
  return uint(units);
}
function checkDisplayFee(route,quantity,row,output,inputFee,index,count){
  const {from:a,to:b}=route,{name,rate,fee}=row;
  check(typeof fee==='string'&&typeof name==='string');
  const fromInput=()=>check(rate==='0.40%'&&inputFee!=='0'&&fee===decimal(inputFee,a.decimals)+' '+a.symbol);
  const fromOutput=symbol=>{
    check(rate==='0.40%'&&fee.endsWith(' '+symbol));
    const cost=displayUnits(fee.slice(0,-symbol.length-1),b.decimals);
    // Velora floors net output and fee independently. Each 250 gross units
    // yields 249 net units and one fee unit, with at most 248 extra net units.
    if(name==='Velora')check(output*40n/9960n===cost);
    else check((output+cost)*40n/10000n===cost);
  };
  if(route.kind==='bridge'){
    check(count===1&&name==='deBridge');
    return fromInput();
  }
  if(evm.test(a.chain)){
    check(count<=5);
    if(Object.hasOwn(wrapped,a.chain)){
      check(count===1&&name===(a.chain==='evm:1329'?'DragonSwap':'Elk Finance'));
      return fromOutput(/^0x(?:0{40}|e{40})$/i.test(b.address)?wrapped[a.chain][0]:b.symbol);
    }
    if(name==='Velora')return fromOutput(b.symbol);
    if(name==='0x')return fromInput();
    if(name==='LI.FI')return checkLifiRow(route,quantity,row);
    if(name==='KyberSwap'&&!zeroFee.has(a.chain))return fromInput();
    check(['1inch','KyberSwap'].includes(name)&&rate==='0%'&&fee==='0 '+a.symbol);
    return;
  }
  check(rate==='0.40%');
  if(a.network==='sui'){
    check(name===(count===1?'Cetus':'Cetus '+(index+1)));
    return fromInput();
  }
  check(count===1);
  if(a.network==='sonic-svm'||a.network==='eclipse'){
    check(name===(a.network==='eclipse'?'Orca':'SEGA'));
    return fromInput();
  }
  if(a.network==='tron'){
    check(name==='SunSwap V3');
    return fromOutput(b.address==='T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb'?'WTRX':b.symbol);
  }
  const split=fee.indexOf(' '),cost=fee.slice(0,split),symbol=fee.slice(split+1);
  check(split>0);
  if(a.network==='solana'){
    check(name==='Jupiter'&&output<(1n<<64n));
    if(symbol===a.symbol&&inputFee!=='0'&&cost===decimal(inputFee,a.decimals))return;
    check(symbol===b.symbol);
    return checkJupiterOutput(displayUnits(cost,b.decimals),output);
  }
  // Panora reports a gross fee in either asset. The relay verifies the token address.
  check(a.network==='aptos'&&name==='Panora');
  const tokens=[a,b].filter(t=>t.symbol===symbol);
  check(tokens.length>0);
  check(output<(1n<<64n)&&displayUnits(cost,Math.max(...tokens.map(t=>t.decimals)))<(1n<<64n));
}
export function checkMarketView(view,route,quantity,slippageBps){
  safeState(view);
  check(Number.isInteger(slippageBps)&&slippageBps>=1&&slippageBps<=300);
  const now=Date.now(),amount=amountIn(route.from,quantity);
  const maxAge=route.kind==='swap'&&route.from.network==='solana'?jupiterWindow:300000;
  check(view.market===route.url&&view.quantity===decimal(amount,route.from.decimals)&&
    Number.isSafeInteger(view.expiresAt)&&view.expiresAt>now&&view.expiresAt<=now+maxAge&&
    Array.isArray(view.rows)&&view.rows.length>0&&view.rows.length<=12&&
    Array.isArray(view.notes)&&view.notes.every(note=>typeof note==='string'));
  const inputFee=String(BigInt(amount)*40n/10000n),names=new Set();
  for(const [index,row] of view.rows.entries()){
    safeState(row);
    check(row.symbol===route.to.symbol&&!names.has(row.name));
    names.add(row.name);
    const output=displayUnits(row.output,route.to.decimals);
    const minimum=displayUnits(row.minimum,route.to.decimals);
    check(validAtomicAmount(String(output),route.to)&&validAtomicAmount(String(minimum),route.to));
    if(route.kind==='swap')checkSwapMinimum(String(output),String(minimum),slippageBps,route.from.network);
    else check(route.kind==='bridge'&&minimum<=output);
    checkDisplayFee(route,quantity,row,output,inputFee,index,view.rows.length);
  }
  return view;
}

async function normalize(route,body,payload,amount,started){
  const a=route.from,b=route.to,rows=[],notes=[],network=a.network,now=Date.now();
  const disconnected=body.wallet==='';
  const path=new URL(route.url);
  check(path.origin===origin&&path.pathname.startsWith('/'+route.kind+'/'));
  const matchesPath=value=>value===path.pathname||value===origin+path.pathname;
  safeState(payload);
  const d=disconnected?payload:payload.data;
  safeState(d);
  let q=d;
  if(route.kind==='swap'&&!disconnected){
    const op=evm.test(a.chain)?'swapQuote':ops[network];
    check(d.network===network&&d.amountBaseUnits===amount&&matchesPath(d.workspace)&&
      d.operation===op&&(!d.steps||d.steps.quote===op));
    q=d.quote;safeState(q);
  }
  check(q.slippageBps===undefined||q.slippageBps===body.slippageBps);
  if(q.network!==undefined&&route.kind==='swap')check(q.network===network);
  const inputFee=String(BigInt(amount)*40n/10000n);
  let expiresAt=Infinity;
  function expiry(ts){
    check(Number.isSafeInteger(ts)&&ts>now&&ts<=now+300000,'This quote has expired or has no valid expiry.');
    expiresAt=Math.min(expiresAt,ts);
  }
  function row(name,out,min,feeToken,cost,bps=40){
    check(name&&[0,40].includes(bps));
    check(validAtomicAmount(out,b)&&validAtomicAmount(min,b));
    if(route.kind==='swap')checkSwapMinimum(out,min,body.slippageBps,network);
    else check(uint(min)<=uint(out));
    check(bps?uint(cost)>0n:cost==='0');
    rows.push({name,output:decimal(out,b.decimals),minimum:decimal(min,b.decimals),symbol:b.symbol,
      rate:bps===0?'0%':'0.40%',fee:decimal(cost,feeToken.decimals)+' '+feeToken.symbol});
  }
  if(route.kind==='bridge'){
    expiry(q.expiresAt);
    checkBridgeDisclosures(q);
    check(q.provider==='debridge'&&q.submitted===false&&q.amount===amount&&
      (q.reviewUrl==null||matchesPath(q.reviewUrl)));
    identity(a,q.source,true);identity(b,q.destination,true);
    const f=q.fee;
    check(f?.basis==='source-input'&&f.bps===40&&f.state==='quoted'&&f.settlementVerified===false&&
      f.chainId===a.chain&&same(a,f.sourceAsset)&&f.expectedBaseUnits===inputFee&&f.referralCode===33127&&
      (a.chain===sol?f.recipient==='CX2FXhaxKj4QkpKcZ6ZNCF4CfTnCSQZ91CSCUUo3YE9A':
        eq(f.recipient,'0x780f073c511C72fd49ead763F75e89a68B3075D9')));
    row('deBridge',q.outAmount,q.minOut,a,inputFee);
    if(q.additionalSourceFee!=null){
      const x=q.additionalSourceFee;
      check(typeof x.symbol==='string'&&/^[a-zA-Z0-9._-]{1,20}$/.test(x.symbol)&&x.decimals<=36);
      // A bridge's native gas token can share a ticker with a different ERC-20.
      // Compare only with explicit native records, never with the token being bridged.
      const {tokensFor}=await import('./catalogue.mjs');
      const gas=(await tokensFor('bridge',a.bridgeSlug??a.network)).filter(t=>t.native);
      check(gas.length===1&&gas[0].chain===a.chain&&
        gas[0].symbol===x.symbol&&gas[0].decimals===x.decimals,
        'Source fee currency or precision unavailable. Verify this route on Bitpont.');
      notes.push('Additional source fee '+decimal(x.amount,x.decimals)+' '+x.symbol+'.');
    }
    if(q.warning)notes.push('This route has a provider warning. Review it on Bitpont.');
  }else if(evm.test(a.chain)){
    expiry(q.expiresAt);
    check(q.id&&q.network===network&&q.amount===amount&&q.slippageBps===body.slippageBps&&
      eq(q.wallet,body.wallet)&&Array.isArray(q.routes)&&q.routes.length>0&&q.routes.length<=5);
    identity(a,q.from);identity(b,q.to);
    const seen=new Set(),recipient=special.has(a.chain)?dedicated:standard;
    for(const option of q.routes){
      safeState(option);
      const p=option.provider,name=labels.get(p),fee=option.expectedFeeBaseUnits;
      check(name&&!seen.has(name));seen.add(name);
      const local=a.chain==='evm:1329'?'dragonswap':a.chain==='evm:25'?'elk':null;
      check(local?local===p:p!=='dragonswap'&&p!=='elk');
      let charged=a;
      if(local){
        const [symbol,id]=wrapped[a.chain];
        const native=/^0x(?:0{40}|e{40})$/i.test(b.address);
        check(option.feeBps===40&&eq(option.feeRecipient,recipient)&&option.feeBasis==='output'&&
          eq(option.feeToken,native?id:b.address)&&
          (uint(option.amountOut)+uint(fee))*40n/10000n===uint(fee));
        charged=native?{symbol,decimals:b.decimals}:b;
      }else if(name==='Velora'||name==='0x'){
        charged=checkVenueFee(option,a,b,inputFee,notes);
      }else if(p==='lifi'){
        check(isLifiInputFee(option,a.address,inputFee));
        notes.push('LI.FI includes the Bitpont fee in the estimated output. Other provider costs may apply.');
      }else if(p==='kyber'&&!zeroFee.has(a.chain)){
        check(option.feeBps===40&&eq(option.feeRecipient,recipient)&&fee===inputFee);
      }else{
        check(option.feeBps===0&&fee==='0'&&option.feeRecipient==null);
      }
      row(name,option.amountOut,option.minOut,charged,fee,option.feeBps);
      if(option.gasExceedsInput)notes.push(name+' gas may exceed the input.');
    }
    if(disconnected&&!zeroFee.has(a.chain)&&!special.has(a.chain)&&a.chain!=='evm:25')
      notes.push('A public address may unlock more quotes.');
  }else if(network==='sui'){
    check(Array.isArray(q.routes)&&q.routes.length>0&&q.routes.length<=12);
    for(const [index,r] of q.routes.entries()){
      safeState(r);identity(a,r.from);identity(b,r.to);expiry(r.expiresAt);
      check(r.id&&r.amount===amount&&r.slippageBps===body.slippageBps&&r.feeBps===40&&
        r.feeRecipient==='0x5ce1dab0abb58d703c7b03986f3b6b8cb07c6a8bbd557a657d87ebca12e9a419'&&
        r.feeAmount===inputFee&&uint(r.netInput)+uint(r.feeAmount)===BigInt(amount));
      row(q.routes.length===1?'Cetus':'Cetus '+(index+1),r.output,r.minimum,a,r.feeAmount);
    }
    if(Number(q.failures)>0)notes.push('Some Sui pools returned no quote.');
  }else if(network==='solana'){
    const f=q.fee;
    check(q.inputMint===a.address&&q.outputMint===b.address&&q.amount===amount&&
      q.slippageBps===body.slippageBps&&q.feeReady===true&&q.submitted===false&&
      f?.recipient==='Dy1rNjNSqYNtdCj2YqKFLp4uytBXEUW712PGatynn74H'&&f.collectionAccountState==='ready'&&
      f.feeBps===40&&f.bps===40&&typeof f.account==='string'&&mint.test(f.account)&&['input','output'].includes(f.side));
    const token=f.side==='input'?a:b;
    check(f.mint===token.address);
    const collector=jupiterCollector(f.mint);
    if(collector)check(f.account===collector);
    checkJupiterFee(f,q.outAmount,inputFee);
    expiry(jupiterExpiry(started,payload.servedAt,q.expiresAt));
    row('Jupiter',q.outAmount,q.minOut,token,f.amount);
    notes.push('Refresh this estimate on Bitpont.');
  }else{
    expiry(q.expiresAt);
    const f=q.fee;
    check(q.quoteId&&q.amountIn===amount&&f?.bps===40);
    if(network==='aptos'){
      check(account(q.owner,body.wallet)&&account(q.from,a.address)&&account(q.to,b.address)&&
        (q.chainId===undefined||q.chainId===1)&&f.state==='requested'&&f.receivedBaseUnits===null&&
        account(f.recipient,'0xd87a1cdc968859c85dfc92f0c0fad00cdaf2dd6a0c86185e9b1977c9fd145301'));
      const token=[a,b].find(t=>account(t.address,f.providerFeeToken));
      check(token&&uint(q.amountOut)<(1n<<64n)&&uint(f.providerFeeBaseUnits)<(1n<<64n));
      row('Panora',q.amountOut,q.minimumOut,token,f.providerFeeBaseUnits);
      notes.push('Panora shares this gross integration fee with Bitpont.');
    }else if(network==='tron'){
      const wrap='TNUC9Qb1rRpS5CbWLmNMxXBjyFoydXjWFR';
      const native=b.address==='T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb';
      check(q.from===a.address&&q.to===b.address&&q.slippageBps===body.slippageBps&&
        f.side==='output'&&f.token===(native?wrap:b.address)&&f.recipient==='TTHn31VoqZKjyCDQJnR1NmBn1pdCZFjF7h'&&
        q.route?.version==='v3'&&uint(q.grossAmountOut)===uint(q.amountOut)+uint(f.expectedBaseUnits)&&
        uint(q.grossAmountOut)*40n/10000n===uint(f.expectedBaseUnits));
      row('SunSwap V3',q.amountOut,q.minimumOut,native?{symbol:'WTRX',decimals:b.decimals}:b,f.expectedBaseUnits);
    }else{
      check(['sonic-svm','eclipse'].includes(network)&&q.chainId===a.chain&&q.from===a.address&&
        q.to===b.address&&q.slippageBps===body.slippageBps&&f.basis==='input'&&f.token===a.address&&
        f.recipient==='AX36bWw5gAT4T2EZ2C4woe2X4e3sk7BVyjRYddzUAi3N'&&
        f.expectedBaseUnits===inputFee&&uint(q.netAmountIn)+uint(inputFee)===BigInt(amount));
      row(network==='eclipse'?'Orca':'SEGA',q.amountOut,q.minimumOut,a,inputFee);
    }
  }
  expiresAt=limitExpiry(expiresAt,payload,d);
  check(rows.length&&expiresAt>Date.now());
  notes.push('Network and approval costs may be extra.');
  return {market:route.url,quantity:decimal(amount,a.decimals),expiresAt,rows,notes};
}

export async function quoteMarket(route,quantity,slippageBps,wallet,transport=fetch){
  const {endpoint,body}=quoteInput(route,quantity,slippageBps,wallet);
  const amount=amountIn(route.from,quantity),started=Date.now();
  const response=await transport(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(body),credentials:'omit',cache:'no-store',redirect:'error',
    referrerPolicy:'same-origin',signal:AbortSignal.timeout(26000)});
  if(!response.ok||response.status===206){
    const err=Error('Quote unavailable. HTTP '+response.status);
    err.status=response.status;err.retryAfter=response.headers?.get('retry-after')??null;
    throw err;
  }
  checkQuoteRevision(response);
  return normalize(route,body,await response.json(),amount,started);
}
