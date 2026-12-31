/** Standalone USDC preflight for a Zynd x402 client. Node 22+. No keys or signing.
 * Supply one already vetted x402 v2 offer, the effective signer address
 * (including any custom override), and the configured cap in micro-USDC.
 * Only "funded" permits continuing to normal SDK checks. On a funding stop,
 * verify recipient and net output manually, then request a new offer.
 * Example: node zynd.mjs --test
 */
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
const token='0x833589fcd6edb6e08f4c7c32d4f71b54bda02913'
const route='https://www.bitpont.com/bridge/polygon/usdc/base/usdc/'
export async function check({offer,payer,cap,source,rpc},request=fetch){
  const stop={state:'stop'}
  if(offer?.network!=='eip155:8453'||offer.scheme!=='exact'||
    typeof offer.asset!=='string'||offer.asset.toLowerCase()!==token||
    typeof offer.amount!=='string'||!/^[1-9][0-9]{0,77}$/.test(offer.amount)||
    typeof cap!=='bigint'||BigInt(offer.amount)>cap||BigInt(offer.amount)>=2n**256n||
    typeof payer!=='string'||!/^0x[0-9a-f]{40}$/i.test(payer)||BigInt(payer)===0n)return stop
  try{
    if(new URL(rpc).protocol!=='https:')return stop
    async function read(id,method,params){
      const res=await request(rpc,{method:'POST',redirect:'error',signal:AbortSignal.timeout(6000),
        headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id,method,params})})
      if(!res.ok)throw Error()
      const j=await res.json()
      if(j.id!==id||j.jsonrpc!=='2.0'||j.error||typeof j.result!=='string')throw Error()
      return j.result
    }
    if(await read(1,'eth_chainId',[])!=='0x2105')return stop
    const data='0x70a08231'+payer.slice(2).padStart(64,'0')
    const raw=await read(2,'eth_call',[{to:token,data},'latest'])
    if(!/^0x[0-9a-f]{64}$/i.test(raw))return stop
    const deficit=BigInt(offer.amount)-BigInt(raw)
    if(deficit<=0n)return {state:'funded'}
    return {state:'short',missingMicroUSDC:String(deficit),...(source==='polygon'?{manualReview:route}:{})}
  }catch{return stop}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href&&process.argv[2]==='--test'){
  const offer={asset:token,network:'eip155:8453',scheme:'exact',amount:'50000'}
  const args={offer,payer:'0x'+'ab'.repeat(20),cap:100000n,rpc:'https://example.invalid',source:'polygon'}
  const mock=(balance,chain='0x2105')=>async(_,opts)=>{
    const {id,method,params}=JSON.parse(opts.body)
    assert.equal(method,id===1?'eth_chainId':'eth_call')
    if(id===2)assert.equal(params[0].data,'0x70a08231'+'0'.repeat(24)+args.payer.slice(2))
    return {ok:true,json:async()=>({jsonrpc:'2.0',id,result:id===1?chain:balance})}
  }
  const word=n=>'0x'+n.toString(16).padStart(64,'0')
  assert.deepEqual(await check(args,mock(word(20000))),{state:'short',missingMicroUSDC:'30000',manualReview:route})
  assert.equal((await check(args,mock(word(50000)))).state,'funded')
  assert.equal((await check({...args,source:null},mock(word(0)))).manualReview,undefined)
  for(const change of [{network:'eip155:84532'},{asset:'unknown'},{amount:'100001'},{amount:'-1'}])
    assert.deepEqual(await check({...args,offer:{...offer,...change}},mock(word(0))),{state:'stop'})
  for(const fn of [mock('0x'),mock(word(0),'0x1'),async()=>{throw Error()}])
    assert.deepEqual(await check(args,fn),{state:'stop'})
  console.log('10 offline checks passed')
}
