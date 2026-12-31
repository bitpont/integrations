// Reviewed Bitpont market destinations. No network, workspace or signing access in this module.
const networkTable = {
  base:['Base','evm:8453','base'], bnb:['BNB Chain','evm:56','evm-56'],
  ethereum:['Ethereum','evm:1','ethereum'], arbitrum:['Arbitrum','evm:42161','arbitrum'],
  optimism:['Optimism','evm:10','optimism'], polygon:['Polygon','evm:137','polygon'],
  avalanche:['Avalanche','evm:43114','avalanche'],
  solana:['Solana','solana:mainnet','solana'], sui:['Sui','sui:mainnet','sui']
};
const nativeETH='0x0000000000000000000000000000000000000000';
function asset(network,symbol,address,decimals) {
  const [name,chain,bridgeSlug]=networkTable[network];
  return Object.freeze({network,name,chain,bridgeSlug,symbol,address,decimals});
}
const baseUsd=asset('base','USDC','0x833589fcd6edb6e08f4c7c32d4f71b54bda02913',6);
const baseWeth=asset('base','WETH','0x4200000000000000000000000000000000000006',18);
const bnbUsdt=asset('bnb','USDT','0x55d398326f99059ff775485246999027b3197955',18);
const bnbUsdc=asset('bnb','USDC','0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d',18);
const bnbWrapped=asset('bnb','WBNB','0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c',18);
const ethUsd=asset('ethereum','USDC','0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',6);
const arbUsd=asset('arbitrum','USDC','0xaf88d065e77c8cc2239327c5edb3a432268e5831',6);
const optimismUsd=asset('optimism','USDC','0x0b2c639c533813f4aa9d7837caf62653d097ff85',6);
const polygonUsd=asset('polygon','USDC','0x3c499c542cef5e3811e1192ce70d8cc03d5c3359',6);
const avalancheUsd=asset('avalanche','USDC','0xb97ef9ef8734c71904d8002f8b6bc66dd9c48a6e',6);
const solUsd=asset('solana','USDC','EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',6);
const solUsdt=asset('solana','USDT','Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',6);
const solAsset=asset('solana','SOL','So11111111111111111111111111111111111111112',9);
const optimismNative=asset('optimism','ETH',nativeETH,18);
const polygonNative=asset('polygon','POL',nativeETH,18);
const avalancheNative=asset('avalanche','AVAX',nativeETH,18);
const suiUsd=asset('sui','USDC','0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC',6);
const suiAsset=asset('sui','SUI','0x0000000000000000000000000000000000000000000000000000000000000002::sui::SUI',9);
function market(a,b) {
  const kind=a.chain===b.chain?'swap':'bridge';
  const swapSlug=a.network==='solana'?'':a.network+'/';
  const pair=kind==='swap' ? swapSlug+a.symbol+'/'+b.symbol :
      a.bridgeSlug+'/'+a.symbol+'/'+b.bridgeSlug+'/'+b.symbol;
  const path='/'+kind+'/'+pair.toLowerCase()+'/';
  return Object.freeze({id:path.slice(1,-1).replaceAll('/','-'),kind,from:a,to:b,
    label:kind==='swap'?a.name+' · '+a.symbol+' → '+b.symbol:
        (a.network==='bnb' && ['USDC','USDT'].includes(a.symbol)?'Binance-Peg ':'')+a.symbol+' on '+a.name+' → '+b.symbol+' on '+b.name,
    url:'https://www.bitpont.com'+path});
}
const roundTrip=(a,b)=>[market(a,b),market(b,a)];
export const routes=Object.freeze([
  ...roundTrip(baseWeth,baseUsd), ...roundTrip(asset('base','ETH',nativeETH,18),baseUsd),
  ...roundTrip(bnbUsdt,bnbWrapped),
  ...roundTrip(solAsset,solUsd), ...roundTrip(asset('ethereum','ETH',nativeETH,18),ethUsd),
  ...roundTrip(asset('arbitrum','ETH',nativeETH,18),arbUsd),
  ...roundTrip(optimismNative,optimismUsd), ...roundTrip(polygonNative,polygonUsd),
  ...roundTrip(avalancheNative,avalancheUsd),
  ...roundTrip(baseUsd,ethUsd), ...roundTrip(baseUsd,solUsd), ...roundTrip(baseUsd,arbUsd),
  ...roundTrip(baseUsd,optimismUsd), ...roundTrip(baseUsd,polygonUsd), ...roundTrip(baseUsd,avalancheUsd),
  market(bnbWrapped,baseUsd),market(bnbUsdc,baseUsd),market(bnbUsdt,baseUsd),market(ethUsd,solUsd),
  ...roundTrip(solUsdt,solUsd), ...roundTrip(solUsdt,solAsset),
  ...roundTrip(suiAsset,suiUsd),
  market(bnbUsdc,solUsd),market(bnbUsdt,solUsd),market(bnbUsdt,arbUsd),
  market(arbUsd,solUsd),market(optimismUsd,solUsd),
  market(polygonUsd,solUsd),market(avalancheUsd,solUsd)
]);

// Hosted funding links do not imply a live quote or a recorded simulation.
const nativeBnb=asset('bnb','BNB',nativeETH,18);
const destinations=[baseUsd,ethUsd,arbUsd,optimismUsd,polygonUsd,avalancheUsd,solUsd];
const listed=new Set(routes.map(r=>r.id));
export const fundingRoutes=Object.freeze([
  ...routes.filter(r=>r.to.symbol==='USDC'),
  ...destinations.flatMap(to =>
    [...destinations,bnbUsdc,bnbUsdt,nativeBnb]
      .filter(from=>from.chain!==to.chain)
      .map(from=>market(from,to))
      .filter(r=>!listed.has(r.id)))
]);

// Only a confirmed single credit on the same chain, token contract and precision can suggest a market.
// A receipt is never an instruction to trade. No amount is copied into a link.
export function nextMarkets(result) {
  if (result?.state!=='observed' || result.vsMinimum==='below') return [];
  const c=result.context;
  if (!c || !Number.isSafeInteger(c.chainId) || c.chainId!==c.receiptChainId ||
      typeof c.token!=='string' || !/^0x[0-9a-f]{40}$/i.test(c.token) || !BigInt(c.token)) return [];
  return routes.filter(r=>r.from.chain==='evm:'+c.chainId && r.from.decimals===c.decimals &&
    r.from.address===c.token.toLowerCase());
}
export function validateAmount(route,quantity) {
  const a=route.from;
  if (typeof quantity!=='string' || !/^(?:0|[1-9][0-9]{0,77})(?:\.[0-9]{1,18})?$/.test(quantity))
    throw Error('Enter a positive token quantity as a decimal string.');
  const [whole,fraction='']=quantity.split('.');
  if (fraction.length>a.decimals) throw Error(a.symbol+' supports '+a.decimals+' decimal places.');
  const units=BigInt(whole+fraction.padEnd(a.decimals,'0'));
  if (!units || units>=(1n<<(a.network==='solana'||a.network==='sui'?64n:256n))) throw Error('Amount outside source token bounds.');
  return units.toString();
}
export function makeQuote(id,quantity,slippageBps,wallet) {
  const route=routes.find(r=>r.id===id);
  if (!route) throw Error('Unknown market. Use a market from the catalogue.');
  const {from:a,to:b}=route;
  const units=validateAmount(route,quantity);
  if (!Number.isInteger(slippageBps) || slippageBps<1 || slippageBps>300)
    throw Error('Choose a slippage limit of 1 through 300 basis points.');
  const limits={amount:units.toString(),slippageBps};
  let op,body;
  if (route.kind==='bridge') {
    op='bridge/quote';
    body={sourceChain:a.chain,from:a.address,destinationChain:b.chain,to:b.address,...limits};
  } else if (a.network==='solana') {
    op='swap/solana/quote';
    body={inputMint:a.address,outputMint:b.address,...limits};
  } else if (a.network==='sui') {
    op='swap/sui/quote';
    body={from:a.symbol.toLowerCase(),to:b.symbol.toLowerCase(),...limits};
  } else {
    if (typeof wallet!=='string' || !/^0x[0-9a-fA-F]{40}$/.test(wallet) || !BigInt(wallet))
      throw Error('EVM comparisons require the intended public wallet address.');
    op='swap/quote';
    body={network:a.network,from:a.address,to:b.address,wallet,...limits};
  }
  return {endpoint:'https://www.bitpont.com/api/v1/agent/'+op,body,market:route.url};
}
