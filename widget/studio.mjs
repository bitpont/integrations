import logo from './bitpont.png';

const find=id=>document.getElementById(id);
const theme=find('theme'),mode=find('mode'),mount=find('mount');
const samples=globalThis.BITPONT_RECORDED;
const tabs=[...document.querySelectorAll('.tabs button')];
const selected={
  swap:'s~base~0x833589fcd6edb6e08f4c7c32d4f71b54bda02913~0x4200000000000000000000000000000000000006',
  bridge:'b~base~0x833589fcd6edb6e08f4c7c32d4f71b54bda02913~ethereum~0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48'
};
let kind='swap';
find('brand').src=logo;
find('download').hidden=Boolean(samples)||location.protocol==='file:';

// The preview emits an already resolved market ID. No second catalogue or price request.
function validId(id){
  if(typeof id!=='string'||id.length>800)return false;
  return kind==='swap'?/^s~[a-z0-9-]+~[A-Za-z0-9_:]+~[A-Za-z0-9_:]+$/.test(id):
    /^b~[a-z0-9-]+~[A-Za-z0-9_:]+~[a-z0-9-]+~[A-Za-z0-9_:]+$/.test(id);
}
function copyAction(button,source){
  const label=button.querySelector('span'),initial=label.textContent;
  let timeout,revision=0;
  function reset(){
    revision++;clearTimeout(timeout);label.textContent=initial;
  }
  button.addEventListener('click',async()=>{
    reset();
    const current=revision;
    try{
      await navigator.clipboard.writeText(source.textContent);
      if(current!==revision)return;
      label.textContent='Copied';
    }catch{
      if(current!==revision)return;
      const selection=window.getSelection(),range=document.createRange();
      source.focus();
      range.selectNodeContents(source);selection.removeAllRanges();selection.addRange(range);
      label.textContent='Copy selection';
    }
    timeout=setTimeout(reset,2400);
  });
  return reset;
}
const resetCode=copyAction(find('copy'),find('snippet'));
const resetID=copyAction(find('copy-id'),find('market-id'));
function snippet(){
  const tag='bitpont-'+kind,id=selected[kind];
  const code=find('snippet');
  const colored=(type,text)=>{
    const span=document.createElement('span');
    span.className=type;span.textContent=text;code.append(span);
  };
  code.replaceChildren();
  colored('tag','<script');code.append(' defer src=');colored('str','"/bitpont.js"');
  colored('tag','></script>\n<'+tag);
  for(const [key,value] of [['market',id],['theme',theme.value],['quotes',mode.value]]){
    if(key==='quotes'&&value!=='relay')continue;
    code.append('\n  '+key+'=');colored('str','"'+value+'"');
  }
  colored('tag','\n></'+tag+'>');
  if(find('market-id').textContent!==id){
    find('market-id').textContent=id;
    resetID();
  }
  resetCode();
}
function render(){
  const live=mode.value==='relay';
  const widget=document.createElement('bitpont-'+kind);
  for(const tab of tabs)tab.setAttribute('aria-pressed',String(tab.value===kind));
  widget.setAttribute('theme',theme.value);
  widget.setAttribute('market',selected[kind]);
  if(live){
    widget.setAttribute('quotes',samples?'recorded':'relay');
    if(samples)widget.samples=samples;
  }
  widget.addEventListener('bitpont-event',event=>{
    const d=event.detail;
    if(widget!==mount.firstElementChild||d?.phase!=='market'||d.kind!==kind||!validId(d.market))return;
    if(d.market===selected[kind])return;
    selected[kind]=d.market;snippet();
  });
  find('relayStep').hidden=!live;
  find('hint').textContent=live?'Live quotes require the Partner Kit relay on your site.':
    'Open the selected pair on Bitpont using just the widget script.';
  find('caption').textContent=live?(samples?'Recorded examples':'Live quotes'):'Market links';
  find('message').textContent=live&&samples?
    'Offline preview. Historical quotes are expired and may reflect earlier fees.':
    'Users review the '+kind+' and sign with their wallet on Bitpont.';
  snippet();
  mount.replaceChildren(widget);
}
for(const button of tabs)button.addEventListener('click',()=>{
  if(button.value!==kind){kind=button.value;render();}
});
theme.addEventListener('change',()=>{
  mount.firstElementChild?.setAttribute('theme',theme.value);
  snippet();
});
mode.addEventListener('change',render);
render();
