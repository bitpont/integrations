import {routes} from '../core/routes.mjs';
import {networks,tokensFor,resolveMarket,marketId,allowed,searchTokens} from '../core/catalogue.mjs';
import {acceptsWallet,needsWallet,quoteInput,quoteMarket,checkLifiRow} from '../core/market-quote.mjs';
import logo from './bitpont.png';
import css from './widget.css';
import {icon} from './marks.mjs';

const origin='https://www.bitpont.com';
const titles={swap:'Swap',bridge:'Bridge'};
const defaults={swap:'swap-base-usdc-weth',bridge:'bridge-base-usdc-ethereum-usdc'};
const svg=path=>'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="'+path+'"/></svg>';
const external=svg('M6 18 18 6M6 6h12v12');
const caret=svg('M6 9l6 6 6-6');
const el=(tag,text,cls='')=>{const x=document.createElement(tag);x.textContent=text;x.className=cls;return x;};
const legacyId=r=>r.kind==='swap'?['s',r.from.network,r.from.address,r.to.address].join('~'):
  ['b',r.from.bridgeSlug,r.from.address,r.to.bridgeSlug,r.to.address].join('~');
const clean=text=>String(text).replace(/[\x00-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g,'').trim();
const num=s=>s.includes('.')?s.replace(/0+$/,'').replace(/\.$/,''):s;
function badge(asset){
  const symbol=clean(asset.symbol);
  const mark=el('span',symbol.charAt(0).toUpperCase()||'•','coin');
  if(asset.reviewed&&['ETH','WETH','WBNB','SOL','USDC','USDT'].includes(symbol))mark.innerHTML=icon(symbol);
  return mark;
}
function period(value){
  if(!value)return 0;
  if(/^\d{1,9}$/.test(value))return Date.now()+1000*Number(value);
  return Date.parse(value)||0;
}
async function request(r,quantity,slippageBps,wallet,signal){
  const transport=(url,opt)=>fetch(url,{...opt,signal});
  if(location.origin===origin)return quoteMarket(r,quantity,slippageBps,wallet,transport);
  if(location.protocol!=='https:'&&!['127.0.0.1','localhost','[::1]'].includes(location.hostname))throw Error();
  const body={id:r.id,quantity,slippageBps,...(wallet?{wallet}:{})};
  const res=await transport(location.origin+'/bitpont/quote',{method:'POST',credentials:'omit',
    redirect:'error',referrerPolicy:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  if(!res.ok)throw Object.assign(Error(),{retryAfter:res.headers.get('Retry-After'),status:res.status});
  const data=await res.json();
  if(data.id!==r.id||data.quantity!==quantity||data.slippageBps!==slippageBps)throw Error();
  return data.view;
}
function safe(view,r,quantity){
  const now=Date.now();
  if(view?.market!==r.url||view.quantity!==num(quantity)||!Number.isSafeInteger(view.expiresAt)||
     view.expiresAt<=now||view.expiresAt>now+300000||!Array.isArray(view.rows)||!view.rows.length||
     view.rows.length>12||!Array.isArray(view.notes))throw Error();
  for(const row of view.rows){
    if(row.name==='LI.FI')checkLifiRow(r,quantity,row);
    if(row.symbol!==r.to.symbol||!['0%','0.40%'].includes(row.rate)||typeof row.fee!=='string'||
       typeof row.name!=='string'||![row.minimum,row.output].every(v=>typeof v==='string'&&/^\d+(?:\.\d+)?$/.test(v)&&v.length<360&&/[1-9]/.test(v)))throw Error();
  }
  return view;
}
const coin='<span class="badge"></span><span class="asset"></span>'+caret;
const arrow=svg('M6 4v15m-4-4 4 4 4-4M18 20V5m-4 4 4-4 4 4');
const sliders=svg('M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0M18 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0');
const close=svg('M6 6l12 12M6 18 18 6');
const markup='<section class="card"><div id="main">'+
  '<header><h2></h2><button id="options" class="round" type="button" aria-label="Quote settings" aria-expanded="false">'+sliders+'</button></header>'+
  '<div id="settings" hidden><label>Max slippage<select id="slip"><option value="10">0.10%</option><option value="30">0.30%</option><option value="50" selected>0.50%</option><option value="100">1.00%</option><option value="200">2.00%</option><option value="300">3.00%</option></select></label>'+
  '<div id="address"><label for="wallet" id="wallet-label"></label><input id="wallet" autocomplete="off" spellcheck="false" maxlength="66" placeholder="0x…"><small>Your public address goes to this site and Bitpont when you request a quote. Never enter private keys.</small></div></div>'+
  '<div class="box"><label for="amount">You send</label><div class="money"><input id="amount" type="text" inputmode="decimal" maxlength="96" autocomplete="off" placeholder="0.00" spellcheck="false"><button class="pill" id="from" type="button">'+coin+'</button></div></div>'+
  '<button class="round" id="reverse" type="button" aria-label="Reverse direction">'+arrow+'</button>'+
  '<div class="box"><span>You receive</span><div class="money"><output id="out" aria-label="Estimated output"></output><button class="pill" id="to" type="button">'+coin+'</button></div></div>'+
  '<div id="warning" hidden></div><div id="info" role="status"><span id="cost"></span><span id="timer"></span></div>'+
  '<details id="details"><summary>Details</summary><div id="breakdown"></div><div id="ids"></div></details>'+
  '<button id="price" class="cta" type="button">Get quote</button>'+
  '<a id="open" class="cta" target="_blank" rel="noopener noreferrer">Review on Bitpont '+external+'</a>'+
  '<footer><a class="brand" href="https://www.bitpont.com/" target="_blank" rel="noopener noreferrer"><img alt="">bitpont</a><button type="button" id="copy">Copy amount</button></footer></div>'+
  '<div id="picker" hidden><header><h2>Select token</h2><button type="button" class="round" id="close" aria-label="Close picker">'+close+'</button></header>'+
  '<select id="network" aria-label="Network"></select><input id="query" type="search" placeholder="Token name or address" maxlength="300" aria-label="Find token" autocomplete="off" spellcheck="false">'+
  '<div id="total" role="status"></div><div id="results"></div></div></section>';

export class BitpontWidget extends HTMLElement {
  static observedAttributes=['market','route','amount','quotes'];
  constructor(){super();this.attachShadow({mode:'open'});this.seq=0;this.blocked=0;this.find=id=>this.shadowRoot.getElementById(id);}
  connectedCallback(){this.mount();}
  attributeChangedCallback(){if(this.isConnected)this.mount();}
  disconnectedCallback(){this.clear();this.searchSeq++;}
  clear(){
    this.seq++;this.pending?.abort();clearInterval(this.clock);clearTimeout(this.copied);clearTimeout(this.unlock);
  }
  event(phase){
    this.dispatchEvent(new CustomEvent('bitpont-event',{bubbles:true,composed:true,
      detail:Object.freeze({phase,market:this.route.id,kind:this.route.kind})}));
  }
  async mount(){
    this.clear();this.searchSeq=0;
    const seq=this.seq,kind=this.localName==='bitpont-swap'?'swap':'bridge',root=this.shadowRoot;
    this.mode=this.getAttribute('quotes');
    const id=this.getAttribute('market')??this.getAttribute('route')??defaults[kind];
    const old=routes.find(x=>x.id===id&&x.kind===kind);
    root.replaceChildren(el('style',css),el('span','Loading market…','loading'));
    try{
      const r=await resolveMarket(old?legacyId(old):id);
      if(seq!==this.seq)return;
      if(r.kind!==kind)throw Error();
      const f=this.find;
      root.lastChild.remove();
      const box=document.createElement('template');box.innerHTML=markup;
      root.append(box.content.cloneNode(true));
      root.querySelector('img').src=logo;root.querySelector('h2').textContent=titles[kind];
      f('options').onclick=()=>this.settings(f('settings').hidden);
      for(const side of ['from','to'])f(side).onclick=()=>this.pick(side);
      f('reverse').onclick=()=>this.change(this.route.to,this.route.from);
      f('close').onclick=()=>this.close();
      f('picker').onkeydown=e=>{if(e.key==='Escape')this.close();};
      f('query').oninput=()=>this.search();
      f('network').onchange=()=>{f('query').value='';this.search();f('query').focus();};
      for(const field of ['wallet','amount','slip'])f(field).oninput=()=>this.reset();
      f('amount').onkeydown=e=>{if(e.key==='Enter'&&!f('price').hidden){e.preventDefault();f('price').click();}};
      f('price').onclick=()=>this.price();
      f('copy').onclick=async()=>{
        const seq=this.seq;
        try{await navigator.clipboard.writeText(f('amount').value);if(seq===this.seq)f('copy').textContent='Copied';}
        catch{if(seq===this.seq){f('amount').select();f('copy').textContent='Select & copy';}}
        if(seq===this.seq)this.copied=setTimeout(()=>{f('copy').textContent='Copy amount';},1800);
      };
      f('open').onclick=()=>this.event('handoff');
      this.render(r,true);
    }catch{if(seq===this.seq)root.replaceChildren(el('span','Choose a valid Bitpont '+kind+' market.'));}
  }
  settings(show){
    this.find('settings').hidden=!show;
    this.find('options').setAttribute('aria-expanded',String(show));
  }
  render(r,initial=false){
    const f=this.find,old=this.route;this.route=r;
    f('open').href=r.url;
    f('ids').replaceChildren();
    for(const side of ['from','to']){
      const a=r[side],pill=f(side);
      pill.setAttribute('aria-label',(side==='from'?'Send ':'Receive ')+clean(a.symbol)+' on '+a.name+'. Select token');
      pill.querySelector('.badge').replaceChildren(badge(a));
      pill.querySelector('.asset').replaceChildren(el('b',clean(a.symbol)),el('small',a.name));
      f('ids').append(el('b',clean(a.symbol)+' · '+a.name),el('code',a.address));
    }
    f('reverse').disabled=!allowed(r.to,r.from);
    const example=routes.find(t=>legacyId(t)===r.id);
    this.sample=this.mode==='recorded'&&example?this.samples?.[example.id]:null;
    const manual=[r.from,r.to].some(a=>!Number.isInteger(a.decimals)||a.flagged);
    this.live=this.mode==='relay'&&!manual;
    f('options').hidden=!this.live;
    f('address').hidden=!acceptsWallet(r);
    f('wallet-label').textContent=needsWallet(r)?'Public Aptos address':'Public EVM address for more quotes (optional)';
    f('wallet').value='';this.settings(this.live&&needsWallet(r));f('details').open=false;
    const amount=f('amount');
    amount.value=(initial?this.getAttribute('amount'):null)??this.sample?.quantity??
      (old?.from.chain===r.from.chain&&old?.from.address===r.from.address?amount.value:'');
    amount.readOnly=!this.live;
    if(!this.sample&&!this.live&&(!initial||!this.hasAttribute('amount')))amount.value='';
    amount.placeholder=this.live?'0.00':'—';
    const caution=[r.from,r.to].filter(t=>t.flagged||!t.reviewed);
    f('warning').hidden=!caution.length&&!manual;
    f('warning').textContent=manual?'Review this token directly on Bitpont.':
       'Unverified token. Check its address in Details.';
    this.status={hidden:f('warning').hidden,text:f('warning').textContent};
    if(caution.length||manual)f('details').open=true;
    this.reset();this.event('market');
  }
  reset(){
    this.clear();
    const f=this.find;
    if(this.status){f('warning').hidden=this.status.hidden;f('warning').textContent=this.status.text;}
    f('out').textContent='—';f('out').className='empty';f('out').title='';
    f('timer').textContent='';f('breakdown').replaceChildren();
    f('amount').className=f('amount').value.length>10?'long':'';
    f('copy').hidden=!this.live||!f('amount').value;f('copy').textContent='Copy amount';
    f('open').hidden=this.live;
    f('price').hidden=!this.live;f('price').textContent='Get quote';f('price').disabled=false;
    f('cost').textContent=this.live?'':this.mode==='recorded'?'Open Bitpont for a fresh quote.':'Choose an amount on Bitpont.';
    if(this.live&&this.blocked>Date.now())this.cooldown();
    if(this.sample&&f('amount').value===this.sample.quantity){
      const rows=this.sample.view.rows;
      if(rows.length)this.show({...this.sample.view,rows},true);
    }
  }
  show(view,recorded){
    const f=this.find,top=view.rows[0];
    const out=f('out');out.title=top.output;
    const [whole,fraction='']=top.output.split('.');
    const places=whole==='0'?fraction.search(/[1-9]/)+6:Math.max(0,7-whole.length);
    const compact=fraction.length>places?num(whole+'.'+fraction.slice(0,places)):top.output;
    out.textContent=compact!==top.output?'≈'+compact:top.output;
    out.className=out.textContent.length>8?'long':'';
    f('cost').textContent='Bitpont fee  '+top.rate;
    if(view.notes.some(n=>/warning|exceed/i.test(n))){ f('warning').hidden=false;f('warning').textContent='Review the warnings in Details before continuing.';f('details').open=true; }
    const details=f('breakdown');
    details.replaceChildren();
    for(const row of view.rows){
      const item=el('div','','quote');
      item.append(el('b',row.name),el('span',row.output+' '+clean(row.symbol)),
        el('small','Minimum '+row.minimum+' '+clean(row.symbol)),el('small','Bitpont fee '+row.fee+' ('+row.rate+')'));
      details.append(item);
    }
    for(const note of view.notes)details.append(el('small',note));
    if(recorded){
      f('timer').textContent='Expired example';
      details.append(el('small','Recorded '+this.sample.stamp+'.'));
    }else{
      const tick=()=>{
        const left=Math.ceil((view.expiresAt-Date.now())/1000);
        if(left<=0){this.reset();f('price').textContent='Refresh quote';f('cost').textContent='Quote expired';return;}
        f('timer').textContent=left+'s';
      };
      f('price').hidden=true;f('open').hidden=false;
      details.append(el('small','Enter the amount again on Bitpont and check fresh terms before signing.'));
      this.clock=setInterval(tick,500);tick();this.event('quote');
    }
  }
  cooldown(){
    const f=this.find;f('price').disabled=true;f('price').textContent='Please wait';
    f('open').hidden=false;f('cost').textContent='Retry after '+new Date(this.blocked).toLocaleTimeString()+'.';
    this.unlock=setTimeout(()=>this.reset(),Math.min(2147483647,Math.max(1,this.blocked-Date.now()+1)));
  }
  async price(){
    const f=this.find,r=this.route;if(!this.live||this.blocked>Date.now())return;
    const wallet=f('wallet').value.trim(),quantity=f('amount').value.trim(),slippage=Number(f('slip').value);
    this.reset();
    try{quoteInput(r,quantity,slippage,wallet);}
    catch(err){f('cost').textContent=err.message;if(/address/i.test(err.message))this.settings(true);return;}
    const seq=this.seq,ctrl=this.pending=new AbortController();
    const timer=setTimeout(()=>ctrl.abort(),28000);
    f('price').disabled=true;f('price').textContent='Getting quote…';
    try{
      const view=await request(r,quantity,slippage,wallet,ctrl.signal);
      if(seq!==this.seq||!this.isConnected)return;
      this.show(safe(view,r,quantity),false);
    }catch(e){
      if(seq!==this.seq||!this.isConnected)return;
      this.blocked=period(e.retryAfter)||(e.status===429?Date.now()+30000:0);
      if(this.blocked>Date.now())this.cooldown();
      else{
        f('price').disabled=false;f('price').textContent='Try again';f('open').hidden=false;
        f('cost').textContent='Quote unavailable. Check this pair on Bitpont.';
      }
    }finally{clearTimeout(timer);}
  }
  pick(side){
    const f=this.find,r=this.route;this.side=side;
    f('network').replaceChildren(...networks[r.kind].map(n=>{
      const o=new Option(n.name,n.network);o.disabled=r.kind==='bridge'&&side==='to'&&n.chain===r.from.chain;return o;
    }));
    f('network').value=r[side].network;
    f('query').value='';f('main').hidden=true;f('picker').hidden=false;
    this.search();f('query').focus({preventScroll:true});
  }
  close(){
    const f=this.find;this.searchSeq++;
    f('main').hidden=false;f('picker').hidden=true;f(this.side).focus({preventScroll:true});
  }
  async search(offset=0){
    const n=++this.searchSeq,f=this.find,r=this.route,side=this.side,network=f('network').value;
    const box=f('results'),other=r[side==='from'?'to':'from'];
    if(!offset){box.replaceChildren();box.scrollTop=0;f('total').textContent='Loading…';}
    try{
      const {items,total}=await searchTokens(r.kind,network,f('query').value,offset,35,t=>
        r.kind==='bridge'||side==='from'||other.chain!==t.chain||allowed(other,t));
      if(n!==this.searchSeq)return;
      f('total').textContent=total?total.toLocaleString('en-US')+(total===1?' token':' tokens'):'No matching tokens';
      for(const t of items){
        const row=el('button','','token');row.type='button';
        const label=el('span','','tokenLabel');
        label.append(el('b',clean(t.symbol)),el('small',clean(t.tokenName)),el('code',t.address));
        if(t.flagged||!t.reviewed)label.append(el('small',t.flagged?'Check token warning on Bitpont':'Unverified','attention'));
        row.append(badge(t),label);row.onclick=()=>this.choose(t);
        box.append(row);
      }
      if(offset+items.length<total){
        const more=el('button','Load more','more');more.type='button';
        more.onclick=()=>{more.remove();this.search(offset+items.length);};box.append(more);
      }
    }catch{if(n===this.searchSeq)f('total').textContent='Could not load these tokens.';}
  }
  async choose(asset){
    const r=this.route,n=++this.searchSeq,isFrom=this.side==='from';
    let a=isFrom?asset:r.from,b=isFrom?r.to:asset;
    try{
      if(!allowed(a,b)&&r.kind==='swap'&&isFrom&&asset===r.to&&allowed(r.to,r.from))b=r.from;
      if(!allowed(a,b)){
        const network=r.kind==='swap'?asset.network:(asset.network==='ethereum'?'base':'ethereum');
        const choices=await tokensFor(r.kind,network);
        const ok=t=>!t.flagged&&(isFrom?allowed(a,t):allowed(t,b));
        const other=choices.find(t=>ok(t)&&t.reviewed&&t.symbol==='USDC')||choices.find(t=>ok(t)&&t.reviewed)||choices.find(ok)||choices.find(t=>isFrom?allowed(a,t):allowed(t,b));
        if(isFrom)b=other;else a=other;
      }
      if(n===this.searchSeq)await this.change(a,b);
    }catch{if(n===this.searchSeq)this.find('total').textContent='Select a different token.';}
  }
  async change(a,b){
    const n=++this.searchSeq;
    try{
      const r=await resolveMarket(marketId(a,b));
      if(n!==this.searchSeq||!this.isConnected)return;
      if(!this.find('picker').hidden)this.close();
      this.render(r);
    }catch{if(n===this.searchSeq)this.find('total').textContent='This pair is unavailable.';}
  }
}
for(const type of ['swap','bridge']){
  const name='bitpont-'+type;
  if(!customElements.get(name))customElements.define(name,class extends BitpontWidget{});
}
