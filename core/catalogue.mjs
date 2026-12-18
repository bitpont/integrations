import packed from './market-data.mjs';
const types=['swap','bridge'];
const freeze=Object.freeze;
export const networks=freeze(Object.fromEntries(types.map(k=>[k,freeze(packed[k].map(({chunk,...n})=>freeze(n)))])));
const cache=new Map();
function assert(value){if(!value)throw Error('Choose a listed Bitpont market by exact network and token.');}
async function inflate(kind,n){
 const {network,chain,name,count,chunk}=n;
 const raw=Uint8Array.from(atob(chunk),c=>c.charCodeAt(0));
 const reader=new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'));
 const list=JSON.parse(await new Response(reader).text());
 assert(list.length===count);
 const key=address=>chain.startsWith('evm:')?address.toLowerCase():address;
 const tokens=list.map(([address,symbol,tokenName,decimals,code,bits,peers],index)=>{
   const slug=!code?encodeURIComponent(address):code.endsWith('*')?code.slice(0,-1)+address:code;
   assert(!/[\/?#\\]/.test(slug)&&slug!=='.'&&slug!=='..'&&typeof address==='string'&&address);
   return freeze({kind,network,chain,name,address:key(address),symbol,tokenName:tokenName||symbol,decimals,slug,index,
     reviewed:!!(bits&1),flagged:!!(bits&2),native:!!(bits&4),peers:peers?freeze(peers):null});
 });
 const byAddress=new Map(tokens.map(t=>[t.address,t]));
 assert(tokens.length===byAddress.size);
 return {tokens:freeze(tokens),byAddress,key};
}
async function get(kind,network){
 assert(types.includes(kind));
 const n=packed[kind].find(t=>t.network===network);assert(n);
 if(!cache.has(n))cache.set(n,inflate(kind,n).catch(error=>{cache.delete(n);throw error;}));
 return cache.get(n);
}
export async function tokensFor(kind,network){return (await get(kind,network)).tokens;}
export function allowed(a,b){
 return !!a&&!!b&&a.kind===b.kind&&(a.kind==='swap'?
   a.chain===b.chain&&a.address!==b.address&&(!a.peers||a.peers.includes(b.index)):a.chain!==b.chain);
}
export function marketId(a,b){
 assert(allowed(a,b));return (a.kind==='swap'?['s',a.network,a.address,b.address]:['b',a.network,a.address,b.network,b.address]).join('~');
}
export async function resolveMarket(id){
 assert(typeof id==='string'&&id.length<=800);
 const [type,src,addr,tgt,other,...rest]=id.split('~');
 const swap=type==='s',kind=swap?'swap':'bridge';
 assert(rest.length===0&&src&&addr&&tgt&&(swap?other===undefined:type==='b'&&other));
 const [a,b]=await Promise.all([get(kind,src),get(kind,swap?src:tgt)]);
 const from=a.byAddress.get(a.key(addr)),to=b.byAddress.get(b.key(swap?tgt:other));
 const canonical=marketId(from,to);
 const path=swap?'/swap/'+(src==='solana'?'':src+'/')+from.slug+'/'+to.slug+'/':
  '/bridge/'+src+'/'+from.slug+'/'+tgt+'/'+to.slug+'/';
 return freeze({id:canonical,kind,from,to,url:'https://www.bitpont.com'+path,label:swap?
  from.name+' · '+from.symbol+' → '+to.symbol:from.symbol+' on '+from.name+' → '+to.symbol+' on '+to.name});
}
export async function searchTokens(kind,network,query='',offset=0,limit=30,filter){
 assert(typeof query==='string'&&query.length<=300&&Number.isSafeInteger(offset)&&offset>=0&&Number.isInteger(limit)&&limit>0&&limit<=100);
 const {tokens,byAddress,key}=await get(kind,network);
 const q=query.trim(),term=q.toLowerCase(),exact=byAddress.get(key(q));
 const buckets=[[],[],[],[],[],[],[],[]];
 const addressLike=/^0x[0-9a-f]{40,}$/i.test(q)||/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(q)||q.includes('::');
 for(const t of exact?[exact]:tokens){
   if(filter&&!filter(t))continue;
   const symbol=t.symbol.toLowerCase();
   if(term&&!exact&&(addressLike||(!symbol.includes(term)&&!t.tokenName.toLowerCase().includes(term)&&!key(t.address).startsWith(key(q)))))continue;
   const match=exact||!term||symbol===term?0:symbol.startsWith(term)?2:4;
   buckets[t.flagged?7:match+Number(!t.reviewed)].push(t);
 }
 const rows=buckets.flat();return {total:rows.length,items:rows.slice(offset,offset+limit)};
}
