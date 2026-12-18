import test from 'node:test';
import assert from 'node:assert/strict';
import {routes} from '../core/routes.mjs';
import {tokensFor,networks,allowed,marketId,resolveMarket,searchTokens} from '../core/catalogue.mjs';
test('all listings, exact address index and restricted swap counts',async()=>{
  for(const kind of ['swap','bridge']){
    const swap=kind==='swap';
    const list=networks[kind];
    const total=list.reduce((n,x)=>n+x.count,0);
    assert.equal(list.length,swap?26:54);
    assert.equal(total,swap?31595:38826);
    assert.equal(new Set(list.map(n=>n.chain)).size,list.length);
    let directions=0,unknown=0;
    for(const n of list){
      const tokens=await tokensFor(kind,n.network);
      assert.equal(tokens.length,n.count);
      assert.equal(new Set(tokens.map(a=>a.address)).size,tokens.length);
      const target=swap?tokens:await tokensFor(kind,n.network==='base'?'ethereum':'base');
      for(const a of tokens){
        assert.match(a.address,/^[A-Za-z0-9_:]+$/);
        assert.equal(a.network,n.network);
        if(!Number.isInteger(a.decimals))unknown++;
        if(swap&&a.peers){
          assert.equal(new Set(a.peers).size,a.peers.length);
          for(const j of a.peers)assert.ok(j!==a.index&&allowed(a,tokens[j]));
        }
        directions+=swap?(a.peers?.length??tokens.length-1):total-tokens.length;
        const b=swap?target[a.peers?.[0]??(a.index===0?1:0)]:target[0];
        const r=await resolveMarket(marketId(a,b));
        assert.equal(r.from,a);assert.equal(r.to,b);
        const u=new URL(r.url);assert.equal(u.origin,'https://www.bitpont.com');
        assert.equal(u.search+u.hash,'');
        assert.equal(u.pathname.split('/').filter(Boolean).length,swap?(n.network==='solana'?3:4):5);
      }
      const exact=await searchTokens(kind,n.network,tokens.at(-1).address);
      assert.equal(exact.total,1);
      assert.equal(exact.items[0],tokens.at(-1));
    }
    assert.equal(directions,swap?114676594:1236884114);
    assert.equal(unknown,0);
  }
});
test('all existing pair shortcuts go to the same official review page',async()=>{
  for(const r of routes){
    const a=r.from,b=r.to,id=r.kind==='swap'?['s',a.network,a.address,b.address]:
      ['b',a.bridgeSlug,a.address,b.bridgeSlug,b.address];
    const t=await resolveMarket(id.join('~'));
    assert.equal(t.url,r.url);
  }
});
test('reject invalid directions, unknown addresses and wrong network identities',async()=>{
  const base=(await tokensFor('swap','base'))[0];
  const eth=(await tokensFor('swap','ethereum'))[1];
  assert.throws(()=>marketId(base,eth));
  assert.throws(()=>marketId(base,base));
  const bridge=await tokensFor('bridge','base');
  assert.throws(()=>marketId(bridge[0],bridge[1]));
  const tron=await tokensFor('swap','tron');
  assert.throws(()=>marketId(tron.find(t=>t.symbol==='TRX'),tron.find(t=>t.symbol==='WTRX')));
  await assert.rejects(resolveMarket('s~base~Fake~Assets'));
  await assert.rejects(resolveMarket('b~base~fake~../test~asset'));
  assert.equal((await searchTokens('swap','solana','So11111111111111111111111111111111111111112'.toLowerCase())).total,0);
});
test('missing precision supplemented from exact finalized Solana mints',async()=>{
  const {readFileSync}=await import('node:fs');
  const source=JSON.parse(readFileSync(new URL('./mint-precision.json',import.meta.url)));
  assert.equal(source.commitment,'finalized');assert.equal(source.entries.length,14);
  for(const entry of source.entries){
    const row=await searchTokens('swap','solana',entry.mint);
    assert.equal(row.items[0].address,entry.mint);assert.equal(row.items[0].decimals,entry.decimals);
  }
});
