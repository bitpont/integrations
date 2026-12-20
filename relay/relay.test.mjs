import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {createServer, request} from 'node:http';
import {once} from 'node:events';
import {createRelay} from './index.mjs';
import {preview} from './server.mjs';

const origin = 'https://partner.example';
const payload = {id:'bridge-base-usdc-ethereum-usdc', quantity:'100', slippageBps:50};
const wallet = '0x'+'1'.repeat(40);
const headers = {origin,host:'partner.example','content-type':'application/json'};
const bad = async () => { throw Error('upstream detail'); };

async function fixture(t, transport=bad, studio=false) {
  const options = {origin,transport};
  const server = studio ? preview(options) : createServer(createRelay(options));
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  return ({method='POST',path='/bitpont/quote',body=payload,h={},chunked=false}={}) =>
    new Promise((resolve,reject) => {
      const r = request({hostname:'127.0.0.1',port:server.address().port,agent:false,
        path, method, headers:{...headers,...h}}, async response => {
        let data = '';
        for await (const chunk of response) data += chunk;
        resolve({code:response.statusCode, h:response.headers, data});
      });
      r.on('error',reject);
      const content = Buffer.isBuffer(body) || typeof body==='string' ? body : JSON.stringify(body);
      if (chunked) r.write(content);
      r.end(chunked ? undefined : content);
    });
}

function example(input) {
  const {amount,sourceChain,destinationChain,from,to,slippageBps} = JSON.parse(input.body);
  return Response.json({data:{
    provider:'debridge',submitted:false,warning:null,additionalSourceFee:null,amount,slippageBps,
    source:{chainId:sourceChain,address:from,decimals:6},
    destination:{chainId:destinationChain,address:to,decimals:6},
    minOut:'97500000',outAmount:'98000000',expiresAt:Date.now()+60_000,
    fee:{basis:'source-input',referralCode:33127,
      recipient:'0x780f073c511C72fd49ead763F75e89a68B3075D9',sourceAsset:from,
      chainId:sourceChain,state:'quoted',settlementVerified:false,
      bps:40,expectedBaseUnits:'400000'}, workspace:'ignored'
  }});
}

test('relay requires the canonical HTTPS origin or local HTTP', () => {
  for (const o of ['http://partner.example', 'https://partner.example/', 'https://abc@partner.example',
    'https://partner.example/quote','null','*','file:///tmp/site']) assert.throws(()=>createRelay({origin:o}));
  assert.equal(typeof createRelay({origin:'http://127.0.0.1:8787'}),'function');
});

test('relay serves one explicit POST route, one origin, one content type', async t => {
  let calls = 0;
  const call = await fixture(t, async () => {calls++;throw Error()});
  for (const [options, code] of [
    [{path:'/bitpont/quote?wallet=anything'},404], [{path:'/bitpont/order'},404],
    [{method:'OPTIONS'},405], [{method:'GET',body:''},405],
    [{h:{origin:'null'}},403], [{h:{origin:'https://other.example'}},403],
    [{h:{host:'other.example'}},403], [{h:{'sec-fetch-site':'cross-site'}},403],
    [{h:{'content-type':'application/x-www-form-urlencoded'}},415],
    [{h:{'content-encoding':'gzip'}},415],
    [{body:'a'.repeat(2049)},413], [{body:'a'.repeat(2050),chunked:true},413]
  ]) {
    const response = await call(options);
    assert.equal(response.code,code);
    assert.equal(response.h['cache-control'],'no-store');
    assert.equal(response.h['access-control-allow-origin'],undefined);
  }
  assert.equal(calls,0);
});

test('relay rejects unknown fields, wrong units, duplicate keys and wallet misuse before transport', async t => {
  let calls = 0;
  const call = await fixture(t, async () => {calls++;throw Error()});
  for (const body of [
    'null', '[]', '{', Buffer.from([255]), {...payload,amount:42}, {...payload,wallet},
    {...payload,id:'swap-base-usdc-weth'}, {...payload,id:'swap-sol-usdc',wallet},
    {...payload,id:'swap-base-usdc-weth',wallet:'0x'+'1'.repeat(64)},
    {...payload,quantity:100},{...payload,quantity:'100.0000001'},{...payload,quantity:'0'},
    {...payload,slippageBps:'50'}, {...payload,slippageBps:0},
    {...payload,slippageBps:301}, {...payload,id:'https://other.example/'},
    '{"id":"other","id":"bridge-base-usdc-ethereum-usdc","quantity":"100","slippageBps":50}'
  ]) assert.equal((await call({body})).code,400);
  assert.equal(calls,0);
});

test('relay returns only requested fields plus the verified quote, without forwarding visitor headers', async t => {
  let seen;
  const call = await fixture(t, async (url,input) => {seen={url,input};return example(input)});
  const res = await call({h:{cookie:'secret', authorization:'secret', 'content-type':'application/json; charset=utf-8'}});
  assert.equal(seen.url,'https://www.bitpont.com/api/v1/agent/bridge/quote');
  assert.equal(seen.input.credentials,'omit');
  assert.equal(seen.input.redirect,'error');
  assert.equal(new Headers(seen.input.headers).has('cookie'),false);
  assert.equal(new Headers(seen.input.headers).has('authorization'),false);
  assert.ok(seen.input.signal instanceof AbortSignal);
  assert.equal(res.code,200);
  assert.equal(res.h['cache-control'],'no-store');
  const {quote,...echo} = JSON.parse(res.data);
  assert.deepEqual(echo,payload);
  assert.equal(quote.amount,'100000000');
  assert.equal(quote.market,'https://www.bitpont.com/bridge/base/usdc/ethereum/usdc/');
  assert.ok(!res.data.includes('ignored'));
});

test('relay does not leak wallet or exception on a failed EVM comparison', async t => {
  let sent;
  const call = await fixture(t, async (_url, input) => {
    sent=JSON.parse(input.body).wallet;
    throw Error('internal '+sent);
  });
  const result = await call({body:{...payload,id:'swap-base-usdc-weth',wallet}});
  assert.equal(sent,wallet);
  assert.equal(result.code,502);
  assert.deepEqual(JSON.parse(result.data),{error:'quote_unavailable'});
});

test('relay honors Retry-After across subsequent clients without upstream retries', async t => {
  let calls=0;
  const call=await fixture(t, async () => {
    calls++;
    return new Response('private upstream error',{status:503,headers:{'Retry-After':'60'}});
  });
  const first=await call();
  assert.equal(first.code,502);
  assert.equal(first.h['retry-after'],'60');
  assert.equal((await call()).code,429);
  assert.equal(calls,1);
});

test('relay limits simultaneous upstream requests to two', async t => {
  let active=0, release, ready;
  const start = new Promise(resolve=>{ready=resolve});
  const gate = new Promise(resolve=>{release=resolve});
  const call = await fixture(t, async () => {
    if (++active===2) ready();
    await gate;
    return new Response(null,{status:503});
  });
  const running = [call(),call()];
  await start;
  try { assert.equal((await call()).code,429); }
  finally { release(); await Promise.all(running); }
  assert.equal(active,2);
});

test('relay enforces a rolling limit even on transport failures', async t => {
  const call = await fixture(t);
  for (let i=0;i<20;i++) assert.equal((await call()).code,502);
  const last = await call();
  assert.equal(last.code,429);
  assert.ok(Number(last.h['retry-after'])>0);
});

test('preview never serves application source or arbitrary files', async t => {
  const call = await fixture(t,bad,true);
  for (const path of ['/../core/routes.mjs','/%2e%2e/core/quote.mjs','/studio.js/..','/server.mjs','/bitpont.js?x'])
    assert.equal((await call({method:'GET',path,body:''})).code,404);
  assert.equal((await call({method:'GET',path:'/',body:'',h:{host:'rogue.example'}})).code,403);
  assert.equal((await call({method:'POST',path:'/studio.js'})).code,405);
});

test('relay passes the upstream rate limit and defaults to a one minute cooldown', async t => {
  let count=0;
  const call = await fixture(t, async () => {
    count++;
    return new Response(null,{status:429});
  });
  const first = await call();
  assert.equal(first.code,429);
  assert.equal(first.h['retry-after'],'60');
  assert.equal((await call()).code,429);
  assert.equal(count,1);
});

test('relay rejects expired results and maps upstream timeouts without disclosing details', async t => {
  let first = true;
  const call = await fixture(t, async (_url, init) => {
    if (first) {
      first=false;
      const response=await example(init).json();
      response.data.expiresAt=Date.now()-1;
      return Response.json(response);
    }
    throw new DOMException('private upstream timeout','TimeoutError');
  });
  const stale = await call();
  assert.equal(stale.code,502);
  assert.ok(!stale.data.includes('expiresAt'));
  const timeout = await call();
  assert.equal(timeout.code,504);
  assert.deepEqual(JSON.parse(timeout.data), {error:'quote_timeout'});
});

test('closing the request releases its pending provider fetch', {timeout:3000}, async t => {
  let ready, cancelled;
  const pending = new Promise(resolve=>{ready=resolve});
  const stopped = new Promise(resolve=>{cancelled=resolve});
  const transport = async (_url, opts) => new Promise((_resolve,reject) => {
    opts.signal.addEventListener('abort', () => {cancelled();reject(opts.signal.reason);},{once:true});
    ready();
  });
  const server = createServer(createRelay({origin,transport}));
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const client = request({hostname:'127.0.0.1',port:server.address().port,agent:false,
    path:'/bitpont/quote',method:'POST',headers});
  client.on('error',()=>{});
  client.end(JSON.stringify(payload));
  await pending;
  client.destroy();
  await stopped;
});

const baseUsdc='0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
const ethUsdc='0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
const baseWeth='0x4200000000000000000000000000000000000006';
const crossChain={...payload, id:['b','base',baseUsdc,'ethereum',ethUsdc].join('~')};
const sameChain={...payload, id:['s','base',baseUsdc,baseWeth].join('~')};

test('catalogue bridge returns a view and forwards only the resolved token pair', async t => {
  let sent;
  const call = await fixture(t, async (url,input) => {
    sent={url,body:JSON.parse(input.body)};
    const {data}=await example(input).json();
    return Response.json({state:'available', data, servedAt:Date.now()});
  });
  const result=await call({body:crossChain});
  assert.equal(result.code,200);
  assert.equal(sent.url,'https://www.bitpont.com/api/v1/agent/bridge/quote');
  assert.equal(sent.body.from,baseUsdc);
  assert.equal(sent.body.to,ethUsdc);
  assert.equal(sent.body.amount,'100000000');
  assert.ok(!('wallet' in sent.body));
  const {view,...echo}=JSON.parse(result.data);
  assert.deepEqual(echo,crossChain);
  assert.ok(view && typeof view==='object');
  assert.ok(!result.data.includes('ignored'));
  assert.equal(result.h['cache-control'],'no-store');
});

test('catalogue EVM swaps accept disconnected and public-address requests', async t => {
  const calls=[];
  const call=await fixture(t, async (url,input)=>{
    calls.push({url,body:JSON.parse(input.body)});
    return new Response(null,{status:503});
  });
  for (const body of [sameChain,{...sameChain,wallet}]) {
    const res=await call({body});
    assert.equal(res.code,502);
    assert.deepEqual(JSON.parse(res.data),{error:'quote_unavailable'});
  }
  assert.equal(calls.length,2);
  assert.ok(!calls[0].body.wallet);
  assert.equal(calls[1].body.wallet,wallet);
  assert.ok(calls.every(c => new URL(c.url).origin==='https://www.bitpont.com'));
});

test('catalogue rejects invalid pairs, case changes, slippage, precision and forbidden wallets', async t => {
  let calls=0;
  const call=await fixture(t, async ()=>{calls++; throw Error()});
  for (const body of [
    {...crossChain,wallet}, {...sameChain,wallet:null}, {...sameChain,wallet:''},
    {...sameChain,wallet:'0x'+'1'.repeat(64)}, {...sameChain,slippageBps:0},
    {...sameChain,quantity:'100.0000001'}, {...sameChain,id:'s~base~USDC~WETH'},
    {...sameChain,id:sameChain.id.replace(baseUsdc,baseUsdc.replace('f','F'))},
    {...sameChain,id:sameChain.id+'~other'}, {...sameChain,id:'b~base~x~ethereum~'},
    {...sameChain,id:'s~solana~So11111111111111111111111111111111111111112~EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',wallet},
    {...sameChain,amount:'1'}
  ]) assert.equal((await call({body})).code,400);
  assert.equal(calls,0);
});

test('catalogue lookups share their rate budget with legacy routes even for unknown IDs', async t => {
  let calls=0;
  const call=await fixture(t, async ()=>{calls++; throw Error()});
  const body={...sameChain,id:'s~base~unknown~token'};
  for(let n=0;n<20;n++) assert.equal((await call({body})).code,400);
  assert.equal((await call({body})).code,429);
  assert.equal((await call({body:payload})).code,429);
  assert.equal(calls,0);
});

test('studio serves widget JavaScript and keeps distribution archives separate',async t=>{
  const call=await fixture(t,bad,true);
  const get=path=>call({method:'GET',path,body:''});
  const page=await get('/');
  assert.equal(page.code,200);
  assert.match(page.data,/href="[.]\/bitpont[.]js" download="bitpont[.]js"/);
  assert.equal((await get('/studio.html')).data,page.data);
  const response=await call({method:'HEAD',path:'/bitpont.js',body:''});
  assert.equal(response.code,200);
  assert.match(response.h['content-type'],/javascript/);
  assert.equal(response.data,'');
  for(const path of ['/partner.zip','/partner.zip?download','/package.json','/.env','/deploy.sh'])
    assert.equal((await get(path)).code,404);
});
