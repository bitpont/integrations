import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createBitpont,openAITools,mcpTools,claudeTools,geminiTools} from './tools.mjs';
import {createSession} from './mcp.mjs';
import {routes} from '../core/routes.mjs';

const hostedUrl='https://www.bitpont.com/api/v1/mcp?catalog=full';
const readExample=path=>readFileSync(new URL(path,import.meta.url),'utf8');

test('the default MCP example contains only the hosted Bitpont URL',()=>{
  const example=readExample('./mcp.example.json');
  const expected={mcpServers:{bitpont:{url:hostedUrl}}};
  assert.deepEqual(JSON.parse(example),expected);
  // A second key with the same name can disappear when parsed.
  assert.equal(example,JSON.stringify(expected,null,2)+'\n');
});

test('both the source and packaged setup guides point to hosted discovery',()=>{
  for(const path of ['./README.md','../README.md']){
    const guide=readExample(path);
    assert.ok(guide.includes(hostedUrl));
    assert.ok(guide.includes('bitpont_bridgeQuote'));
    assert.ok(guide.includes('https://www.bitpont.com/api/v1/mcp?catalog=compact'));
    assert.ok(guide.includes('bitpont_searchTools'));
  }
});

const modern='2026-07-28';
const _meta={'io.modelcontextprotocol/protocolVersion':modern,'io.modelcontextprotocol/clientCapabilities':{}};
const rpc=(id,method,params={})=>({jsonrpc:'2.0',id,method,params:{_meta,...params}});
const legacyInit=v=>({jsonrpc:'2.0',id:1,method:'initialize',
  params:{protocolVersion:v,capabilities:{},clientInfo:{name:'local-tests',version:'1.0'}}});
const notify={jsonrpc:'2.0',method:'notifications/initialized'};
const filters={kind:'bridge',fromNetwork:'base',fromToken:'USDC',toNetwork:'ethereum',toToken:'any'};
const bridge={market:'bridge-base-usdc-ethereum-usdc',amount:'100',slippageBps:50};
const evm={market:'swap-base-weth-usdc',amount:'0.1',slippageBps:50};
const address='0x'+'1'.repeat(40);
const response=data=>({ok:true,json:async()=>({data})});
test('USDC discovery keeps the two BNB contracts separate and reviews them without a wallet',async()=>{
  let calls=0;
  const unexpected=()=>{calls++};
  const {execute}=createBitpont({transport:unexpected,publicAddressFor:unexpected});
  const result=await execute('bitpont_markets',{kind:'bridge',fromNetwork:'bnb',fromToken:'any',
    toNetwork:'solana',toToken:'USDC'});
  const expected=[
    ['usdc','0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d'],
    ['usdt','0x55d398326f99059ff775485246999027b3197955']
  ];
  assert.deepEqual(result.markets.map(r=>r.market),expected.map(([s])=>'bridge-evm-56-'+s+'-solana-usdc'));
  for(const [symbol,address] of expected){
    const review=await execute('bitpont_review',{market:'bridge-evm-56-'+symbol+'-solana-usdc'});
    assert.equal(review.from.assetId,address);
    assert.equal(review.from.decimals,18);
    assert.equal(review.to.assetId,'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v');
    assert.equal(review.to.decimals,6);
    assert.equal(review.reviewUrl,'https://www.bitpont.com/bridge/evm-56/'+symbol+'/solana/usdc/');
  }
  assert.equal(calls,0);
});

function bridgeData(body) {
  return {source:{chainId:'evm:8453',address:body.from},destination:{chainId:'evm:1',address:body.to},
    submitted:false,provider:'debridge',warning:null,additionalSourceFee:null,
    amount:body.amount,minOut:'97500000',outAmount:'98000000',
    expiresAt:Date.now()+60000,fee:{basis:'source-input',referralCode:33127,
    recipient:'0x780f073c511C72fd49ead763F75e89a68B3075D9',sourceAsset:body.from,chainId:'evm:8453',
    state:'quoted',settlementVerified:false,bps:40,expectedBaseUnits:'400000'},workspace:'untrusted workspace text'};
}
function evmData(body){
  return {...body,id:'test',expiresAt:Date.now()+60000,
    from:{chainId:'evm:8453',address:body.from,decimals:18},
    to:{chainId:'evm:8453',address:body.to,decimals:6},routes:[
      {provider:'kyber',amountOut:'143121497',minOut:'142405888',feeBps:40,expectedFeeBaseUnits:'400000000000000',
        feeRecipient:'0x4a0f8dbdf1118dcf9c69baf1cb486599d6dbc677',partnerPreparation:true},
      {provider:'lifi',amountOut:'143556422',minOut:'142838640',feeBps:40,expectedFeeBaseUnits:'400000000000000',
        feeBasis:'input',feeToken:body.from,feeRecipient:'0x4a0f8dbdf1118dcf9c69baf1cb486599d6dbc677',partnerPreparation:false}]};
}
test('tool surfaces agree and forbid unrecognized parameters or action tools',()=>{
  assert.deepEqual(openAITools.map(t=>t.name),['bitpont_markets','bitpont_quote','bitpont_review','bitpont_networks','bitpont_tokens','bitpont_pair']);
  for(const [index,t] of openAITools.entries()){
    assert.equal(t.strict,true);assert.equal(t.parameters.additionalProperties,false);
    assert.deepEqual(t.parameters.required,Object.keys(t.parameters.properties));
    assert.deepEqual(t.parameters,mcpTools[index].inputSchema);
    const live=t.name==='bitpont_quote';
    assert.deepEqual(mcpTools[index].annotations,{
      readOnlyHint:!live,destructiveHint:false,idempotentHint:!live,openWorldHint:live
    });
    assert.deepEqual(t.parameters,claudeTools[index].input_schema);
    assert.deepEqual(t.parameters.properties,geminiTools[index].parameters.properties);
  }
});
test('direction filters are exact and handoff works offline for every market',async()=>{
  let sends=0;
  const {execute}=createBitpont({transport:async()=>{++sends;}});
  const result=await execute('bitpont_markets',filters);
  assert.deepEqual(result.markets.map(r=>r.market),[bridge.market]);
  assert.equal((await execute('bitpont_markets',{...filters,toToken:'WETH'})).markets.length,0);
  for(const r of routes){
    const handoff=await execute('bitpont_review',{market:r.id});
    assert.equal(handoff.reviewUrl,r.url);
    assert.equal(handoff.from.assetId,r.from.address);
    assert.equal(handoff.to.assetId,r.to.address);
    assert.equal(new URL(handoff.reviewUrl).origin,'https://www.bitpont.com');
  }
  assert.equal(sends,0);
});
test('reject malformed values, extra properties and arbitrary markets without requests',async()=>{
  let sent=0;
  const agent=createBitpont({transport:async()=>{++sent;}});
  for(const invalid of [{wallet:address},{amount:100},{amount:'1e2'},{amount:'0'},{amount:'1.0000001'},
    {slippageBps:0},{slippageBps:301},{slippageBps:'50'},{market:'https://example.org'}]){
    const result=await agent.execute('bitpont_quote',{...bridge,...invalid});
    assert.equal(result.ok,false);assert.equal(JSON.stringify(result).includes(address),false);
  }
  assert.equal((await agent.execute('execute_swap',{})).code,'UNKNOWN_TOOL');
  assert.equal(sent,0);
});
test('bridge sends exact base units with no wallet and exposes a minimal estimate',async()=>{
  let posted;
  const agent=createBitpont({publicAddressFor:()=>assert.fail('Address read on bridge'),transport:async(url,options)=>{
    const body=JSON.parse(options.body);posted={url,body};
    return response(bridgeData(body));
  }});
  const result=await agent.execute('bitpont_quote',bridge);
  assert.equal(posted.url,'https://www.bitpont.com/api/v1/agent/bridge/quote');
  assert.equal('wallet' in posted.body,false);
  assert.equal(posted.body.amount,'100000000');
  assert.equal(result.status,'estimate');assert.equal(result.settlementVerified,false);
  assert.match(result.summary,/97\.5/);assert.match(result.summary,/98/);
  assert.equal(result.rows[0].minimum,'97.5');assert.equal(result.rows[0].output,'98');
  assert.equal(result.rows[0].fee,'0.4 USDC');assert.equal(result.rows[0].rate,'0.40%');
  assert.ok(Date.parse(result.expiresAt)>Date.now());
  assert.doesNotMatch(JSON.stringify(result),/untrusted workspace/);
});
test('EVM quote omits identity by default. Only host opt-in enables address-specific results',async()=>{
  let sent=0,body;
  const transport=async(url,options)=>{
    sent++;body=JSON.parse(options.body);
    if(body.wallet===''){
      assert.equal(url,'https://www.bitpont.com/api/evm-swap/quote');
      assert.equal(body.amount,'100000000000000000');
      return {ok:true,json:async()=>evmData(body)};
    }
    assert.equal(url,'https://www.bitpont.com/api/v1/agent/swap/network-quote');
    assert.equal(body.amount,'0.1');
    return response({workspace:'/swap/base/weth/usdc/',operation:'swapQuote',network:'base',
      amountBaseUnits:'100000000000000000',quote:evmData({...body,amount:'100000000000000000'})});
  };
  for(const publicAddressFor of [undefined,()=>undefined]){
    const result=await createBitpont({transport,publicAddressFor}).execute('bitpont_quote',evm);
    assert.equal(result.ok,true);assert.equal(body.wallet,'');
    assert.ok(result.notes.some(x=>x.includes('public address')));
  }
  for(const bad of ['0x'+'1'.repeat(64),'0x'+'0'.repeat(40),'bad']){
    assert.equal((await createBitpont({transport,publicAddressFor:()=>bad}).execute('bitpont_quote',evm)).code,'CONSENT');
  }
  const opted=createBitpont({transport,publicAddressFor:({route})=>route.id===evm.market?address:undefined});
  const result=await opted.execute('bitpont_quote',evm);
  assert.equal(sent,3);assert.equal(body.wallet,address);assert.equal(result.ok,true);
  assert.match(result.summary,/kyber/i);assert.match(result.summary,/li\.?fi/i);
  assert.equal(JSON.stringify(result).includes(address),false);
});
test('redacts transport errors and observes Retry-After without retries',async()=>{
  let sent=0;
  const {execute}=createBitpont({transport:async()=>{sent++;throw Object.assign(Error('sensitive '+address),{retryAfter:'90'});}});
  const error=await execute('bitpont_quote',bridge);
  assert.equal(error.code,'UNAVAILABLE');assert.equal(JSON.stringify(error).includes(address),false);
  const retry=await execute('bitpont_quote',bridge);
  assert.equal(retry.code,'WAIT');assert.ok(retry.retryAfterSeconds>0);
  assert.equal(sent,1);
});
test('six quote starts per minute per instance, local review always available',async()=>{
  let sent=0;
  const {execute}=createBitpont({transport:async()=>{sent++;return {ok:false,status:503};}});
  for(let n=0;n<6;n++)await execute('bitpont_quote',bridge);
  assert.equal((await execute('bitpont_quote',bridge)).code,'WAIT');
  assert.equal(sent,6);
  assert.equal((await execute('bitpont_review',{market:bridge.market})).ok,true);
});
test('Responses API tool output preserves call correlation and handles malformed JSON',async()=>{
  const {runFunctionCall}=createBitpont();
  const item={type:'function_call',name:'bitpont_markets',call_id:'abc-123',arguments:JSON.stringify(filters)};
  const result=await runFunctionCall(item);
  assert.equal(result.call_id,item.call_id);assert.equal(result.type,'function_call_output');
  assert.equal(JSON.parse(result.output).markets[0].market,bridge.market);
  assert.equal(JSON.parse((await runFunctionCall({...item,arguments:'{'})).output).ok,false);
});
test('MCP modern discovery, tools and error distinctions are stateless',async()=>{
  const {handle}=createSession();
  const list=await handle(rpc(1,'tools/list'));
  assert.equal(list.result.resultType,'complete');assert.equal(list.result.tools.length,6);
  const discovery=await handle(rpc(2,'server/discover'));
  assert.ok(discovery.result.supportedVersions.includes(modern));
  assert.equal(discovery.result._meta['io.modelcontextprotocol/serverInfo'].name,'bitpont-markets');
  const valid=await handle(rpc(3,'tools/call',{name:'bitpont_markets',arguments:filters}));
  assert.deepEqual(valid.result.structuredContent,JSON.parse(valid.result.content[0].text));
  const invalid=await handle(rpc(4,'tools/call',{name:'bitpont_quote',arguments:{}}));
  assert.equal(invalid.result.isError,true);
  assert.equal((await handle(rpc(5,'tools/call',{name:'trade'}))).error.code,-32602);
  assert.equal((await handle(rpc(6,'unknown'))).error.code,-32601);
  const version=await handle(rpc(7,'tools/list',{_meta:{..._meta,'io.modelcontextprotocol/protocolVersion':'2099-12-31'}}));
  assert.equal(version.error.code,-32022);
  assert.equal((await handle(rpc(8,'tools/list',{_meta:{}}))).error.code,-32602);
});
test('only the live quote needs network access and a separate approval in MCP listings',async()=>{
  for(const revision of [modern,'2025-11-25','2025-06-18','2025-03-26','2024-11-05']){
    const {handle}=createSession();
    if(revision!==modern){
      await handle(legacyInit(revision));
      await handle(notify);
    }
    const list=await handle(revision===modern?rpc(2,'tools/list'):{jsonrpc:'2.0',id:2,method:'tools/list'});
    const tools=list.result.tools;
    assert.equal(tools.length,6);
    if(revision==='2024-11-05'){
      assert.ok(tools.every(t=>!Object.hasOwn(t,'annotations')));
      continue;
    }
    assert.deepEqual(tools.filter(t=>!t.annotations.readOnlyHint).map(t=>t.name),['bitpont_quote']);
    assert.deepEqual(tools.filter(t=>t.annotations.openWorldHint).map(t=>t.name),['bitpont_quote']);
  }
});
test('MCP legacy handshake negotiates supported revisions and rejects calls before initialized',async()=>{
  for(const revision of ['2025-11-25','2025-06-18','2025-03-26','2024-11-05','unknown']){
    const {handle}=createSession();
    const init=await handle(legacyInit(revision));
    assert.equal(init.result.protocolVersion,revision==='unknown'?'2025-11-25':revision);
    const list={jsonrpc:'2.0',id:2,method:'tools/list'};
    assert.equal((await handle(list)).error.code,-32602);
    assert.equal(await handle(notify),undefined);
    assert.equal((await handle(list)).result.tools.length,6);
  }
});
test('MCP cancellation aborts the HTTP request and suppresses further replies',async()=>{
  let observed;
  const agent=createBitpont({transport:async(url,{signal})=>new Promise((resolve,reject)=>{
    observed=signal;signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true});
  })});
  const {handle}=createSession(agent);
  const pending=handle(rpc('q','tools/call',{name:'bitpont_quote',arguments:bridge}));
  assert.equal((await agent.execute('bitpont_quote',bridge)).code,'BUSY');
  assert.equal(await handle({jsonrpc:'2.0',method:'notifications/cancelled',params:{requestId:'q'}}),undefined);
  assert.equal(observed.aborted,true);assert.equal(await pending,undefined);
});
test('real stdio subprocess accepts CRLF, rejects oversized and malformed input, and keeps stdout clean',()=>{
  const script=fileURLToPath(new URL('./mcp.mjs',import.meta.url));
  const frames=['{','x'.repeat(66000),legacyInit('2025-11-25'),notify,
    {jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'bitpont_markets',arguments:filters}},
    rpc(3,'server/discover')];
  const input=frames.map(x=>typeof x==='string'?x:JSON.stringify(x)).join('\r\n')+'\n';
  const proc=spawnSync(process.execPath,[script],{input,encoding:'utf8',timeout:5000});
  assert.equal(proc.status,0);assert.equal(proc.stderr,'');
  const lines=proc.stdout.trim().split('\n').map(s=>JSON.parse(s));
  assert.equal(lines.length,5);assert.equal(lines[0].error.code,-32700);assert.equal(lines[1].error.code,-32600);
  assert.equal(lines.find(m=>m.id===2).result.structuredContent.markets[0].market,bridge.market);
});

test('Claude custom tool blocks preserve correlation and report validation failures',async()=>{
  const {runClaudeToolUse}=createBitpont();
  const block={type:'tool_use',id:'toolu_123',name:'bitpont_markets',input:filters};
  const result=await runClaudeToolUse(block);
  assert.equal(result.type,'tool_result');assert.equal(result.tool_use_id,block.id);
  assert.equal(JSON.parse(result.content).markets[0].market,bridge.market);
  assert.equal(result.is_error,false);
  assert.equal((await runClaudeToolUse({...block,input:{wallet:address}})).is_error,true);
  await assert.rejects(runClaudeToolUse({...block,toolset_name:'browser'}));
});
test('Gemini Interactions produces a correlated function_result with text content',async()=>{
  const {runGeminiCall}=createBitpont();
  const step={type:'function_call',name:'bitpont_review',arguments:{market:bridge.market},id:'call_123'};
  const result=await runGeminiCall(step);
  assert.equal(result.type,'function_result');assert.equal(result.call_id,step.id);
  assert.equal(result.name,step.name);assert.equal(result.result[0].type,'text');
  assert.equal(JSON.parse(result.result[0].text).market,bridge.market);
  await assert.rejects(runGeminiCall({...step,name:'external_tool'}));
});
test('Jupiter quotes expose a short refresh limit and withhold non-ready fees',async()=>{
  let ready=true;
  const agent=createBitpont({transport:async(url,{body})=>{
    const ask=JSON.parse(body);
    return response({workspace:'/swap/sol/usdc/',operation:'solQuote',network:'solana',
      amountBaseUnits:'1000000000',quote:{inputMint:ask.from,outputMint:ask.to,amount:'1000000000',
      slippageBps:ask.slippageBps,submitted:false,feeReady:ready,outAmount:'39840000',minOut:'39800000',
      fee:{side:'output',mint:ask.to,feeBps:40,bps:40,amount:'160000',amountSource:'provider',
        account:'3jxYbKdyyVvnucTBMnUEXGiK6BCJvFHuDUcJx9qUCptA',collectionAccountState:'ready',
        recipient:'Dy1rNjNSqYNtdCj2YqKFLp4uytBXEUW712PGatynn74H'}}});
  }});
  const args={market:'swap-sol-usdc',amount:'1',slippageBps:50};
  const valid=await agent.execute('bitpont_quote',args);
  assert.equal(valid.ok,true);
  assert.ok(Date.parse(valid.refreshBy)<=Date.now()+20000);
  assert.equal('expiresAt' in valid,false);
  assert.equal(valid.rows[0].fee,'0.16 USDC');
  ready=false;
  assert.equal((await agent.execute('bitpont_quote',args)).code,'UNAVAILABLE');
});
test('unverified fee recipients and stale amounts cannot reach a model',async()=>{
  for(const mode of ['recipient','expired','amount','revision']){
    const agent=createBitpont({transport:async(url,{body})=>{
      const data=bridgeData(JSON.parse(body));
      if(mode==='recipient')data.fee.recipient=address;
      if(mode==='expired')data.expiresAt=Date.now()-1;
      if(mode==='amount')data.amount='9';
      const reply=response(data);
      if(mode==='revision')reply.headers=new Headers({'x-bitpont-api-revision':'unsupported'});
      return reply;
    }});
    const result=await agent.execute('bitpont_quote',bridge);
    assert.equal(result.code,'UNAVAILABLE');assert.equal('rows' in result,false);
    assert.equal(JSON.stringify(result).includes(address),false);
  }
});
test('rate-limit response without a Retry-After header starts a local cooldown',async()=>{
  let requests=0;
  const {execute}=createBitpont({transport:async()=>{requests++;return {ok:false,status:429};}});
  const error=await execute('bitpont_quote',bridge);
  assert.equal(error.code,'UNAVAILABLE');assert.equal(error.retryAfterSeconds,60);
  assert.equal((await execute('bitpont_quote',bridge)).code,'WAIT');assert.equal(requests,1);
});

const selection = id=>{
  const {kind,from,to}=routes.find(r=>r.id===id);
  return {kind,fromNetwork:from.network,fromAssetId:from.address,toNetwork:to.network,toAssetId:to.address};
};
test('catalogue discovery, page boundaries and exact address searches stay offline',async()=>{
  let sends=0;
  const {execute}=createBitpont({transport:async()=>{++sends;}});
  for(const kind of ['swap','bridge']){
    const list=await execute('bitpont_networks',{kind});
    assert.ok(list.networks.some(n=>n.network==='base'&&n.chain==='evm:8453'&&n.count>=2));
    const input={kind,network:'base',query:'',offset:0,limit:1};
    const first=await execute('bitpont_tokens',input);
    assert.equal(first.nextOffset,1);
    const second=await execute('bitpont_tokens',{...input,offset:first.nextOffset});
    assert.notEqual(first.tokens[0].assetId,second.tokens[0].assetId);
    const asset=selection(bridge.market).fromAssetId;
    const exact=await execute('bitpont_tokens',{...input,query:asset});
    assert.equal(exact.tokens[0].assetId,asset);
    assert.equal(exact.tokens[0].decimals,6);
    assert.equal(exact.nextOffset,null);
    assert.deepEqual(Object.keys(exact.tokens[0]),['network','chain','symbol','assetId','decimals']);
    for(const bad of [{limit:31},{offset:-1},{query:'a'.repeat(301)},{wallet:address},{network:'../base'}])
      assert.equal((await execute('bitpont_tokens',{...input,...bad})).ok,false);
  }
  assert.equal(sends,0);
});
test('exact catalogue IDs round-trip through Claude, Gemini, Responses and MCP',async()=>{
  const agent=createBitpont({transport:()=>assert.fail('offline')});
  const args=selection(bridge.market);
  const pair=await agent.runClaudeToolUse({type:'tool_use',id:'a',name:'bitpont_pair',input:args});
  const {market,reviewUrl}=JSON.parse(pair.content);
  assert.equal(market,['b','base',args.fromAssetId,'ethereum',args.toAssetId].join('~'));
  assert.equal(reviewUrl,'https://www.bitpont.com/bridge/base/usdc/ethereum/usdc/');
  const review={name:'bitpont_review',arguments:{market}};
  const gemini=await agent.runGeminiCall({...review,type:'function_call',id:'b'});
  const openai=await agent.runFunctionCall({...review,type:'function_call',call_id:'c',arguments:JSON.stringify({market})});
  const mcp=await createSession(agent).handle(rpc(4,'tools/call',review));
  assert.equal(mcp.result.structuredContent.reviewUrl,reviewUrl);
  assert.deepEqual(JSON.parse(gemini.result[0].text),mcp.result.structuredContent);
  assert.deepEqual(JSON.parse(openai.output),mcp.result.structuredContent);
});
test('dynamic IDs use the same validated quote path and cooldown as shortcuts',async()=>{
  let sends=0;
  const agent=createBitpont({transport:async(url,{body})=>{
    const ask=JSON.parse(body);
    ++sends;
    if(sends===1)return {ok:true,json:async()=>evmData(ask)};
    if(sends===2)return response(bridgeData(ask));
    return {ok:false,status:429};
  }});
  for(const a of [evm,bridge]){
    const pair=await agent.execute('bitpont_pair',selection(a.market));
    assert.equal(pair.ok,true);
    const q=await agent.execute('bitpont_quote',{...a,market:pair.market});
    assert.equal(q.ok,true);
    assert.equal(q.reviewUrl,pair.reviewUrl);
    assert.equal(q.market,pair.market);
    assert.equal(q.rows[0].rate,'0.40%');
  }
  assert.equal((await agent.execute('bitpont_quote',bridge)).code,'UNAVAILABLE');
  const pair=await agent.execute('bitpont_pair',selection(evm.market));
  assert.equal((await agent.execute('bitpont_quote',{...evm,market:pair.market})).code,'WAIT');
  assert.equal(sends,3);
});
test('ambiguous, malformed, mismatched and unknown pairs cannot reach the network',async()=>{
  let calls=0;
  const {execute}=createBitpont({publicAddressFor:()=>++calls,transport:async()=>++calls});
  const args=selection(evm.market);
  for(const bad of [{toAssetId:'USDC'},{toNetwork:'ethereum'},{kind:'bridge'},{fromAssetId:address},
    {fromAssetId:args.toAssetId},{toAssetId:'~ethereum~'},{fromNetwork:'__proto__'},{toAssetId:'https://example.org'}]){
    assert.equal((await execute('bitpont_pair',{...args,...bad})).ok,false);
  }
  for(const market of ['s~base~WETH~USDC','b~base~USDC~ethereum~USDC','s~base~'+address+'~'+args.toAssetId])
    assert.equal((await execute('bitpont_quote',{...evm,market})).ok,false);
  assert.equal(calls,0);
});
test('catalogue symbols are filtered and flagged assets retain their warnings',async()=>{
  const {execute}=createBitpont();
  const args={kind:'swap',network:'base',query:'0xff0c532fdb8cd566ae169c1cb157ff2bdc83e105',offset:0,limit:1};
  const page=await execute('bitpont_tokens',args);
  assert.equal(page.tokens[0].symbol,'TOKEN');
  assert.doesNotMatch(JSON.stringify(page),/Fren Pet/);
  const mint='XsUShG8vjDVvpduyiY3jDbVif8ivGeAu3dB6RtmXJZ3';
  const warning=await execute('bitpont_tokens',{...args,network:'solana',query:mint});
  assert.equal(warning.tokens[0].flagged,true);
  const pair=await execute('bitpont_pair',{...selection('swap-sol-usdc'),fromAssetId:mint});
  assert.ok(pair.warning);assert.ok(pair.from.flagged);
});
test('Aptos returns a direct review without consulting an EVM address or quote provider',async()=>{
  let calls=0;
  const {execute}=createBitpont({publicAddressFor:()=>++calls,transport:async()=>++calls});
  const args={kind:'swap',fromNetwork:'aptos',toNetwork:'aptos',fromAssetId:'0xa',
    toAssetId:'0xbae207659db88bea0cbead6da0ed00aac12edcdda169e591cd41c94180b46f3b'};
  const pair=await execute('bitpont_pair',args);
  assert.equal(pair.requiresPublicAddress,true);
  const q=await execute('bitpont_quote',{market:pair.market,amount:'1',slippageBps:50});
  assert.equal(q.code,'CONSENT');assert.equal(q.reviewUrl,pair.reviewUrl);assert.equal(calls,0);
});
