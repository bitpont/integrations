// Synthetic batch and in-memory Safe host. Never connects to an account or provider.
import { mountSafePayoutReview } from '../safe-payouts.mjs';
import { markets, fundingOptions } from '../funding.mjs';
import batch from './synthetic-batch.json';
const safeAddress = '0x' + '1'.repeat(40);
const base = markets.find(m => m.network === 'eip155:8453');
const options = new Map(fundingOptions(base).map(route => [
  (route.from.name + '-' + route.inputSymbol).toLowerCase(), route
]));
// Safe has an additional, explicitly selected pegged token outside the native USDC list.
options.set('bnb-usdc', {
  kind:'bridge',label:'Bridge Binance-Peg USDC from BNB Smart Chain to Base',
  url:'https://www.bitpont.com/bridge/evm-56/usdc/base/usdc/#bridgeTicket',
  from:{name:'BNB Smart Chain',native:'BNB',network:'eip155:56',asset:'0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d'}
});
// The hosted view opens the source selector directly. The reader keeps its original URLs.
const expectedUrl = route => route?.kind==='bridge'
  ? route.url.replace(/#bridgeTicket$/, '#sourceToken') : route?.url;
const balances = new Map([['gap',20000000n], ['exact',27000000n], ['tiny',26999999n],
  ['surplus',30000000n], ['slow',20000000n]]);
const $ = id => document.getElementById(id);
const fmt = n => (n/1000000n).toString() + (n%1000000n===0n ? '' : '.' +
  (n%1000000n).toString().padStart(6,'0').replace(/0+$/,'')) + ' USDC';
const check = $('check'), source = $('source'), scenario = $('scenario'), action=$('action');
let current;
function sdkFor(kind, signal) {
  return {
    safe:{
      async getInfo(){ return {chainId:kind==='wrong' ? 1 : 8453, safeAddress}; },
      async getChainInfo(){ return {chainId:'8453'}; }
    },
    eth:{
      async getBlockByNumber(){ return {number:291, timestamp:Math.floor(Date.now()/1000)-(kind==='stale'?31:0)}; },
      async call([{to,data},block]){
        if (to!==base.asset || block!=='0x123' || data!=='0x70a08231'+safeAddress.slice(2).padStart(64,'0')) throw Error();
        if (kind==='slow') await new Promise(resolve => {
          const timer = setTimeout(resolve,3000);
          signal.addEventListener('abort',()=>{ clearTimeout(timer); resolve(); },{once:true});
        });
        if (signal.aborted || !balances.has(kind)) throw Error();
        return '0x'+balances.get(kind).toString(16).padStart(64,'0');
      }
    }
  };
}
function status(mode,tag,title,message) {
  $('state').dataset.mode = mode;
  $('state').textContent = tag;
  $('summary').textContent = title;
  $('message').textContent = message;
  $('summary').hidden=!title;
  $('message').hidden=!message;
}
function clear(title='Check again',message='Run a fresh check for the current sample and funding source.') {
  const prior=current;
  current=undefined;
  if (prior) {
    clearTimeout(prior.timer);
    prior.controller.abort();
    prior.view.destroy();
  }
  $('market').hidden=$('numbers').hidden=$('clock').hidden=true;
  $('total').textContent=$('available').textContent=$('clock').textContent=$('costs').textContent='';
  $('approval').hidden=false;
  check.textContent='Check sample balance';
  check.className='primary';
  status('ready','Ready',title,message);
}
function details() {
  const route=options.get(source.value);
  $('base').textContent=base.asset;
  $('assetTitle').textContent=source.value==='bnb-usdc'
    ? 'Source · BNB Smart Chain · Chain 56 · Binance-Peg USDC · 18 decimals'
    : route?.kind==='bridge'
    ? ('Source · '+route.from.name+' · '+(route.from.native==='SOL'?'Mainnet':'Chain '+route.from.network.split(':')[1])+' · Native USDC') :
    route ? 'Source · Native ETH on Base' : 'Choose a funding source to see its asset here.';
  $('asset').textContent=route?.kind==='bridge'?route.from.asset:'';
  $('tip').textContent=source.value==='bnb-usdc'
    ? 'Check your Binance-Peg USDC balance on BNB Smart Chain independently. The sample checks Base only.'
    : route ? 'A market appears only for a verified shortfall.' : 'For a bridge example, choose USDC on Solana.';
}
function active(s) {
  if (s!==current || s.controller.signal.aborted) return false;
  if (s.source!==source.value || s.kind!==scenario.value || document.hidden) {
    clear(); details();
    return false;
  }
  const wall=Date.now(), tick=performance.now();
  if (![wall,tick].every(Number.isFinite) || wall<s.last || tick<s.tick ||
      wall>=s.deadline || tick>=s.end) {
    clear('Check expired','Check the simulated balance again before comparing any market.');
    return false;
  }
  s.last=wall;
  s.tick=tick;
  return true;
}
function updateClock(s) {
  if (!active(s)) return;
  const left=Math.min(s.deadline-s.last,s.end-s.tick);
  $('clock').textContent='Check expires in '+Math.ceil(left/1000)+' s';
  $('clock').hidden=false;
  s.timer=setTimeout(()=>updateClock(s),Math.max(1,Math.min(left,250)));
}
function reveal() {
  if (!window.matchMedia('(max-width:760px)').matches) {
    const link=action.querySelector('a');
    if (link && link.getBoundingClientRect().bottom>innerHeight-8) $('panel').scrollIntoView({block:'nearest'});
    return;
  }
  const panel=$('panel').getBoundingClientRect();
  const top=check.getBoundingClientRect().top;
  if (panel.bottom>innerHeight-8 || panel.top<0) {
    if (panel.bottom-top+24<=innerHeight) check.scrollIntoView({block:'start'});
    else {
      $('panel').scrollIntoView({block:'start'});
      // With enlarged text, keep the full gap, recipient and fee notice with the action.
      const link=action.querySelector('a');
      if (link) {
        const bottom=link.getBoundingClientRect().bottom;
        if (bottom>innerHeight-8 && bottom-action.getBoundingClientRect().top<=innerHeight-16) {
          window.scrollBy(0,bottom+8-innerHeight);
        }
      }
    }
  }
}
async function run() {
  if (document.hidden) { clear(); return; }
  if (current?.pending) { clear('Check cancelled'); return; }
  clear(); details();
  const now=Date.now(), tick=performance.now();
  const s=current={source:source.value, kind:scenario.value, controller:new AbortController(),
    last:now, tick, deadline:now+15000,end:tick+15000,pending:true};
  status('reading','Checking','','Cancel or change a selection to discard this check.');
  check.textContent='Cancel check';
  check.className='secondary';
  const signal=s.controller.signal;
  s.view=mountSafePayoutReview(action,sdkFor(s.kind,signal));
  try {
    await s.view.check(batch,{safeAddress,reservedUnits:'2000000',source:s.source||undefined,signal});
  } catch {
    if (s===current) clear('No current result','Choose a sample and retry.');
    return;
  }
  if (!active(s)) return;
  const balance=balances.get(s.kind), route=options.get(s.source);
  s.pending=false;
  check.textContent='Check again';
  check.className='primary';
  const link=action.querySelector('a');
  if (!balance) {
    const why=s.kind==='wrong'?'The simulated Safe is on another network.':s.kind==='stale'?
      'The simulated block is too old.':'The simulated balance could not be verified.';
    clear('No current result',why+' Choose a balance and check again.');
    $('state').textContent='Unavailable';
    reveal(); return;
  }
  const short=balance<27000000n;
  // A failed read has a nonempty error message and no link, just like coverage.
  // Never label a simulated balance without a matching result from the reader.
  const expected = short ? fmt(27000000n-balance)+' needed on Base.'
    : 'Base USDC covers this batch. Review the payout separately.';
  if (action.firstChild?.textContent!==expected || (s.source && !route) || (link?.href!==(short?expectedUrl(route):undefined)) ||
      (link && (link.textContent!==route.label || link.rel!=='noopener noreferrer' || link.target!=='_blank'))) {
    clear('No current result','The payout could not be verified. Check the batch, Safe and balance again.');
    $('state').textContent='Unavailable';
    reveal();
    return;
  }
  $('total').textContent=fmt(balance);
  $('available').textContent=fmt(balance-2000000n);
  $('numbers').hidden=false;
  if (!short) {
    status('covered','Covered','','No funding is needed for this sample.');
  } else {
    status('shortfall','Shortfall','',route?
      '':
      'For an optional market, choose a source and check again.');
    if (link) {
      s.link=link;
      link.draggable=false;
      $('costs').textContent=s.source==='bnb-usdc' ? 'Keep ETH for gas on Base.' : (route.kind==='bridge'
        ? 'Use native USDC. Keep '+route.from.native+' for gas at source and ETH on Base.'
        : 'Use native ETH. Keep ETH for gas on Base.')+
        ' Check a fresh quote, approvals and extra charges.';
      $('market').hidden=false;
      $('approval').hidden=true;
    }
  }
  updateClock(s);
  reveal();
}
// A summary can be reinserted after the old review and its listeners are gone.
// This standalone document owns a single Safe review throughout its lifetime.
for (const type of ['click','auxclick','contextmenu','dragstart']) {
  document.addEventListener(type, event => {
    const link=event.target.closest?.('a[data-bitpont-safe-review]');
    if (link && (link!==current?.link || !action.contains(link))) {
      event.preventDefault();
      link.removeAttribute('href');
    }
  },true);
}
for(const type of ['click','auxclick','contextmenu'])action.addEventListener(type,e=>{
  const link=e.target.closest('a');
  if (!link) return;
  const s=current;
  if (!s || !active(s) || s.pending || link.href!==expectedUrl(options.get(s.source)) ||
      link.target!=='_blank' || link.rel!=='noopener noreferrer' ||
      link.hidden || $('market').hidden || !link.isConnected) {
    e.preventDefault(); clear();
  }
},true);
new MutationObserver(()=>{
  if (current && !action.textContent) clear('Check again','Recheck the balance before using any market. Confirm actual credit on Base before approval.');
}).observe(action,{childList:true});
check.addEventListener('click',run);
for(const el of [scenario,source])for(const event of ['input','change'])el.addEventListener(event,()=>{clear();details();});
function discard(){
  if (current) clear('Check again','The earlier check was cleared when you left. Confirm the destination credit before requesting payout approval.');
}
window.addEventListener('pagehide',discard);
window.addEventListener('pageshow',e=>{ if(e.persisted) discard(); details(); });
document.addEventListener('visibilitychange',discard);
document.addEventListener('freeze',discard);
document.addEventListener('resume',discard);
details();
