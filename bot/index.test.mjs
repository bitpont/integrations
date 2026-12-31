import { fundingRoutes } from '../core/routes.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { routes } from '../core/routes.mjs';
import { createBitpontBot, discordCommand } from './index.mjs';

const bridge = 'bridge-base-usdc-ethereum-usdc', swap = 'swap-base-weth-usdc';
const evm = '0x' + '1'.repeat(40);
const url = id => routes.find(route => route.id === id).url;
const noQuote = () => { throw Error('Unexpected quote'); };
const reply = data => Response.json({data});
function fixture(body) {
  const b = JSON.parse(body);
  const expiresAt = Date.now() + 45_000;
  if (b.sourceChain) return {
    amount: b.amount, source:{ chainId:b.sourceChain, address:b.from, decimals:6, symbol:'USDC' },
    destination:{ chainId:b.destinationChain, address:b.to, decimals:6, symbol:'USDC' },
    quoteId:'test', expiresAt, provider:'debridge', submitted:false, outAmount:'98000000', minOut:'97500000',
    warning:null, additionalSourceFee:{amount:'1000000000000000', decimals:18, symbol:'ETH'},
    fee:{ basis:'source-input', referralCode:33127, chainId:b.sourceChain, sourceAsset:b.from,
      recipient:'0x780f073c511C72fd49ead763F75e89a68B3075D9', state:'quoted',
      settlementVerified:false, bps:40, expectedBaseUnits:'400000' }
  };
  return {
    ...b, id:'test', expiresAt,
    from:{chainId:'evm:8453', address:b.from, decimals:18, symbol:'WETH'},
    to:{chainId:'evm:8453', address:b.to, decimals:6, symbol:'USDC'},
    routes:[
      {provider:'lifi', id:'lifi', name:'LI.FI', feeBps:40, feeBasis:'input', feeToken:b.from,
        feeRecipient:'0x4a0f8dbdf1118dcf9c69baf1cb486599d6dbc677', expectedFeeBaseUnits:'400000000000000',
        partnerPreparation:false, amountOut:'145000000', minOut:'144275000'},
      {provider:'kyber', id:'kyber', name:'KyberSwap', feeBps:40, feeRecipient:'0x4a0f8dbdf1118dcf9c69baf1cb486599d6dbc677',
        expectedFeeBaseUnits:'400000000000000', partnerPreparation:true,
        amountOut:'144000000', minOut:'143280000'}
    ]
  };
}
function telegram(plugin) {
  let handler;
  plugin.installTelegram({command(name, fn) { assert.equal(name, 'bitpont'); handler = fn; }});
  return (args = '', userId = 1, chatType = 'private') => handler({
    from: { id:userId }, chat:{ type:chatType, id:userId },
    message:{text:'/bitpont@mybot ' + args},
    reply:async (text, options) => ({text, options, link:options?.reply_markup?.inline_keyboard[0][0].url})
  });
}
function discord(values, context=0) {
  return {
    user:{id:'1234567890123456789'}, commandName:'bitpont', context, stages:[],
    isChatInputCommand:() => true, inGuild:() => context === 0,
    options:{getString:key => values[key] ?? null, getInteger:key => values[key] ?? null},
    async deferReply(opts) { this.stages.push(opts.flags); },
    async editReply(response) { this.stages.push('edit'); this.response = response; }
  };
}

test('Telegram catalogue, filters and every review URL are available without remote calls', async () => {
  let calls = 0;
  const ask = telegram(createBitpontBot({transport:() => {calls++;}}));
  const help = (await ask()).text;
  assert.ok(help.length < 4096);
  assert.doesNotMatch((await ask('bridge')).text, /swap-base/);
  assert.doesNotMatch((await ask('swap')).text, /\nbridge-base/);
  for (const route of routes) {
    assert.ok(help.includes(route.id));
    const r = await ask(route.id);
    assert.equal(r.link, route.url);
    assert.match(r.text, /Pair link only/);
    assert.ok(r.options.link_preview_options.is_disabled);
  }
  assert.equal(calls,0);
});

test('USDC buttons show the correct source assets for each destination, without a quote or wallet', async () => {
  let calls = 0;
  const unexpected = () => { calls++; };
  const ask = telegram(createBitpontBot({transport:unexpected, evmAddress:unexpected}));
  const menu = await ask('usdc Solana');
  assert.match(menu.text, /Receive USDC on Solana\nEPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v/);
  assert.deepEqual(menu.options.reply_markup.inline_keyboard.flat().map(b => [b.text,b.url]), [
    ['Swap SOL on Solana', 'https://www.bitpont.com/swap/sol/usdc/'],
    ['Bridge USDC on Base', 'https://www.bitpont.com/bridge/base/usdc/solana/usdc/'],
    ['Bridge USDC on Ethereum', 'https://www.bitpont.com/bridge/ethereum/usdc/solana/usdc/'],
    ['Swap USDT on Solana', 'https://www.bitpont.com/swap/usdt/usdc/'],
    ['Bridge USDC on BNB Chain', 'https://www.bitpont.com/bridge/evm-56/usdc/solana/usdc/'],
    ['Bridge USDT on BNB Chain', 'https://www.bitpont.com/bridge/evm-56/usdt/solana/usdc/'],
    ...['Arbitrum','Optimism','Polygon','Avalanche'].map(name =>
      ['Bridge USDC on ' + name, 'https://www.bitpont.com/bridge/' + name.toLowerCase() + '/usdc/solana/usdc/']),
    ['Bridge BNB on BNB Chain', 'https://www.bitpont.com/bridge/evm-56/bnb/solana/usdc/']
  ]);
  for (const network of ['solana','arbitrum','ethereum']) {
    const r = await ask('usdc ' + network);
    const buttons = r.options.reply_markup.inline_keyboard.flat();
    assert.ok(buttons.length && r.options.link_preview_options.is_disabled);
    for (const {url} of buttons) {
      const {to} = fundingRoutes.find(route => route.url === url);
      assert.equal(to.network, network);
      assert.equal(to.symbol, 'USDC');
      assert.ok(r.text.includes(to.address));
    }
  }
  for (const args of ['usdc','usdc bnb','usdc solana 100','usdc '+evm,'usdc https://example.com']) {
    const r = await ask(args);
    assert.equal(r.options.reply_markup, undefined);
    assert.ok(!r.text.includes(evm));
  }
  const group = await ask('usdc solana',1,'group');
  assert.equal(group.options, undefined);
  assert.match(group.text,/private chat/);
  assert.equal(calls,0);
});

test('one Solana funding choice identifies the exact source token and destination mint', async () => {
  const {tokensFor, marketId, resolveMarket} = await import('../core/catalogue.mjs');
  let calls = 0;
  const unexpected = () => { calls++; };
  const ask = telegram(createBitpontBot({transport:unexpected, evmAddress:unexpected}));
  const mint = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
  const cases = [
    ['sol','solana','SOL'], ['solana-usdt','solana','USDT'],
    ['bnb-usdc','evm-56','USDC'], ['bnb-usdt','evm-56','USDT'],
    ...['base','ethereum','arbitrum','optimism','polygon','avalanche'].map(n => [n,n,'USDC'])
  ];
  const distinct = new Set();
  for (const [key, src, symbol] of cases) {
    const kind = src === 'solana' ? 'swap' : 'bridge';
    const match = routes.filter(r => r.from.bridgeSlug === src && r.from.symbol === symbol &&
      r.to.address === mint && r.kind === kind);
    assert.equal(match.length, 1, key);
    const from = (await tokensFor(kind, src)).find(t => t.address === match[0].from.address);
    const to = (await tokensFor(kind,'solana')).find(t => t.address === mint);
    assert.ok([from,to].every(t => t?.reviewed && !t.flagged), key);
    assert.equal(from.symbol, symbol);
    assert.equal(from.decimals, src === 'evm-56' ? 18 : symbol === 'SOL' ? 9 : 6);
    assert.equal(to.decimals, 6);
    const market = await resolveMarket(marketId(from,to));
    const r = await ask('USDC Solana ' + key.toUpperCase());
    const expected = market.url + (kind === 'swap' ? '#swap-workspace' : '#sourceToken');
    assert.deepEqual(r.options.reply_markup.inline_keyboard.flat().map(b => b.url), [expected]);
    assert.ok(r.text.includes(mint) && r.text.includes(from.address));
    assert.match(r.text, /Never send funds to either token identifier/);
    assert.match(r.text, /minimum/);
    assert.match(r.text, /Bitpont may earn/);
    assert.ok(r.options.link_preview_options.is_disabled);
    distinct.add(expected);
  }
  assert.equal(distinct.size, 10);
  assert.equal(calls, 0);
});

test('ambiguous Solana sources and non-private requests never open a market', async () => {
  const ask = telegram(createBitpontBot({transport:noQuote, evmAddress:noQuote}));
  for (const src of ['usdt','usdc','bnb','usdc.e','polygon 100','solana','sol?to=x',evm]) {
    const result = await ask('usdc solana ' + src);
    assert.equal(result.options.reply_markup, undefined);
    assert.doesNotMatch(result.text, /https?:|0x[0-9a-f]{40}/i);
  }
  assert.equal((await ask('usdc solana base',1,'group')).options, undefined);
});

test('Base USDC offers the exact swap or bridge for each source and verifies both assets offline', async () => {
  const { tokensFor, marketId, resolveMarket } = await import('../core/catalogue.mjs');
  const target = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
  const choices = [
    ['eth', 'Swap ETH on Base', 'base', 'eth', '0x0000000000000000000000000000000000000000'],
    ['weth', 'Swap WETH on Base', 'base', 'weth', '0x4200000000000000000000000000000000000006'],
    ['native-bnb', 'Bridge BNB from BNB Chain', 'evm-56', 'bnb', '0x0000000000000000000000000000000000000000'],
    ['wbnb', 'Bridge WBNB from BNB Chain', 'evm-56', 'wbnb', '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c'],
    ['bnb-usdc', 'Bridge Binance-Peg USDC from BNB Chain', 'evm-56', 'usdc', '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d'],
    ['bnb-usdt', 'Bridge Binance-Peg USDT from BNB Chain', 'evm-56', 'usdt', '0x55d398326f99059ff775485246999027b3197955'],
    ['ethereum', 'Bridge USDC from Ethereum', 'ethereum', 'usdc', '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48'],
    ['solana', 'Bridge USDC from Solana', 'solana', 'usdc', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'],
    ['arbitrum', 'Bridge USDC from Arbitrum', 'arbitrum', 'usdc', '0xaf88d065e77c8cc2239327c5edb3a432268e5831'],
    ['avalanche', 'Bridge USDC from Avalanche', 'avalanche', 'usdc', '0xb97ef9ef8734c71904d8002f8b6bc66dd9c48a6e'],
    ['polygon', 'Bridge USDC from Polygon', 'polygon', 'usdc', '0x3c499c542cef5e3811e1192ce70d8cc03d5c3359'],
    ['optimism', 'Bridge USDC from Optimism', 'optimism', 'usdc', '0x0b2c639c533813f4aa9d7837caf62653d097ff85']
  ];
  let calls = 0;
  const unexpected = () => { calls++; };
  const ask = telegram(createBitpontBot({transport:unexpected, evmAddress:unexpected}));
  const menu = await ask('usdc Base');
  assert.equal(menu.options.link_preview_options.is_disabled, true);
  assert.ok(menu.text.includes(target));
  const buttons = menu.options.reply_markup.inline_keyboard.flat();
  assert.equal(buttons.length, choices.length);
  for (const [key, text, src, symbol, address] of choices) {
    const kind = src === 'base' ? 'swap' : 'bridge';
    const from = (await tokensFor(kind, src)).find(t => t.address === address);
    const to = (await tokensFor(kind, 'base')).find(t => t.address === target);
    assert.ok([from, to].every(t => t?.reviewed && !t.flagged));
    assert.equal(from.symbol.toLowerCase(), symbol);
    assert.equal(from.decimals, src === 'evm-56' || symbol !== 'usdc' ? 18 : 6);
    assert.equal(to.chain, 'evm:8453');
    assert.equal(to.decimals, 6);
    const market = await resolveMarket(marketId(from, to));
    const url = market.url + (kind === 'swap' ? '#swap-workspace' : '#sourceToken');
    assert.ok(buttons.some(b => b.text === text && b.url === url), key);
    const one = await ask('USDC BASE ' + key.toUpperCase());
    assert.deepEqual(one.options.reply_markup.inline_keyboard, [[{text, url}]]);
    assert.ok(one.options.link_preview_options.is_disabled && one.text.includes(target));
    assert.ok(one.text.includes(key === 'eth' ? 'Native ETH' : key === 'native-bnb' ? 'Native BNB' : address));
    if (key === 'polygon') assert.match(one.text, /POL.*extra source charge/);
    if (key.startsWith('bnb-')) assert.match(one.text, /18-decimal Binance-Peg token.*BNB for gas/);
    assert.match(one.text, /minimum/i);
    assert.match(one.text, /Bitpont may earn/i);
  }
  assert.equal(calls, 0);
});

test('an invalid or non-private Base funding request never falls back to another market', async () => {
  let calls = 0;
  const unexpected = () => { calls++; };
  const ask = telegram(createBitpontBot({transport:unexpected, evmAddress:unexpected}));
  for (const arg of ['bnb', 'usdc.e', 'polygon 5', 'sol', 'base', 'polygon?to=x', 'constructor',
    '__proto__', 'https://example.com', evm]) {
    const r = await ask('usdc base ' + arg);
    assert.equal(r.options.reply_markup, undefined);
    assert.doesNotMatch(r.text, /https?:|0x[0-9a-f]{40}/i);
  }
  assert.equal((await ask('usdc base polygon', 1, 'group')).options, undefined);
  assert.equal((await ask('usdc solana eth')).options.reply_markup, undefined);
  assert.equal(calls, 0);
});

test('Telegram group and malformed commands never resolve, forward or echo addresses', async () => {
  let calls = 0;
  const ask = telegram(createBitpontBot({transport:() => {calls++;}, evmAddress:() => {calls++;}}));
  for (const type of ['group', 'supergroup', 'channel']) {
    const r = await ask(swap+' 0.1',1,type);
    assert.match(r.text,/private chat/);
    assert.equal(r.link, undefined);
  }
  for (const args of [evm, swap+' '+evm, swap+' 0.1 '+evm, swap+' 1 50 '+evm, swap+' 1e4',
    swap+' -1', swap+' 0', swap+' 1 301', bridge+' 0.0000001', 'swap-sol-usdc 18446744074']) {
    const r = await ask(args);
    assert.equal(r.link, undefined);
    assert.ok(!r.text.includes(evm));
  }
  assert.equal(calls, 0);
});

test('Telegram bridge estimate has a fresh minimum, fee and a canonical review link', async () => {
  let sent;
  const ask = telegram(createBitpontBot({evmAddress: noQuote, transport:async (endpoint, opts) => {
    sent = {endpoint, body:JSON.parse(opts.body)};
    return reply(fixture(opts.body));
  }}));
  const r = await ask(bridge+' 100 25');
  assert.equal(sent.endpoint, 'https://www.bitpont.com/api/v1/agent/bridge/quote');
  assert.equal(sent.body.amount, '100000000');
  assert.equal(sent.body.slippageBps, 25);
  assert.ok(!('wallet' in sent.body));
  assert.equal(r.link, url(bridge));
  assert.match(r.text,/97\.5/);
  assert.match(r.text,/0\.4|40 bps/);
  assert.match(r.text,/0\.001 ETH/);
  assert.match(r.text,/Re-enter/);
});

test('EVM lookup is opt-in. Failed, invalid and absent resolvers produce a link only', async () => {
  let calls = 0;
  for (const evmAddress of [undefined, () => undefined, () => '0x'+'0'.repeat(40), () => '0x'+'a'.repeat(64),
    () => {throw Error(evm);}]) {
    const ask = telegram(createBitpontBot({evmAddress, transport:() => {calls++;}}));
    const r = await ask(swap+' 0.1');
    assert.equal(r.link, url(swap));
    assert.match(r.text,/linked public address/);
    assert.ok(!r.text.includes(evm));
  }
  assert.equal(calls, 0);
});

test('A direct Telegram quote uses a consented address and shows both provider outputs', async () => {
  let identity, sent;
  const ask = telegram(createBitpontBot({
    evmAddress: async arg => { identity = arg; return evm; },
    transport: async (_, opts) => { sent = JSON.parse(opts.body); return reply(fixture(opts.body)); }
  }));
  const r = await ask(swap+' 0.1');
  assert.equal(identity.platform,'telegram');
  assert.equal(identity.chain,'evm:8453');
  assert.equal(identity.userId,'1');
  assert.equal(sent.wallet, evm);
  assert.equal(sent.slippageBps,50);
  assert.ok(!JSON.stringify(r).includes(evm));
  assert.match(r.text,/145/);
  assert.match(r.text,/144/);
  assert.equal(r.link,url(swap));
});

test('An expired quote or upstream error never leaks details or shows a stale estimate', async () => {
  for (const transport of [async () => { throw Error(evm); },
    async (_,opts) => reply({...fixture(opts.body),expiresAt:1})]) {
    const ask = telegram(createBitpontBot({transport}));
    const r = await ask(bridge+' 100');
    assert.equal(r.link,url(bridge));
    assert.match(r.text,/No verified quote/);
    assert.ok(!r.text.includes(evm));
    assert.doesNotMatch(r.text,/97\.5/);
  }
});

test('Retry-After blocks both adapters, independent of user and without a retry', async () => {
  for (const wait of [null,'60',new Date(Date.now()+60_000).toUTCString()]) {
    let calls = 0;
    const plugin = createBitpontBot({transport:async () => {
      calls++;
      return new Response(null,{status:429,headers:wait ? {'retry-after':wait} : {}});
    }});
    const r = await telegram(plugin)(bridge+' 100');
    const i = discord({market:bridge, amount:'100'});
    await plugin.handleDiscord(i);
    assert.match(r.text,/paused/);
    assert.match(i.response.content,/paused/);
    assert.equal(calls,1);
  }
});

test('Single in-flight request per user, two per bot, and five-second user cooldown', async () => {
  const waiting = [];
  const ask = telegram(createBitpontBot({transport:() => new Promise(resolve => waiting.push(resolve))}));
  const first = ask(bridge+' 100',1);
  assert.match((await ask(bridge+' 100',1)).text,/limit reached/);
  const second = ask(bridge+' 100',2);
  assert.match((await ask(bridge+' 100',3)).text,/limit reached/);
  assert.equal(waiting.length,2);
  for (const finish of waiting) finish(new Response(null,{status:503}));
  await Promise.all([first,second]);
  assert.match((await ask(bridge+' 100',1)).text,/limit reached/);
});

test('Ten attempts per rolling minute leave offline links available', async () => {
  let calls = 0;
  const ask = telegram(createBitpontBot({transport:async () => {calls++; return new Response(null,{status:503});}}));
  for (let id=1; id<=10; id++) await ask(bridge+' 100',id);
  assert.match((await ask(bridge+' 100',11)).text,/limit reached/);
  assert.match((await ask(bridge,11)).text,/Pair link only/);
  assert.equal(calls,10);
});

test('Discord can discover every shortcut locally and open the selected direction', async () => {
  const calls = [];
  const plugin = createBitpontBot({evmAddress:() => calls.push('wallet'), transport:() => calls.push('quote')});
  async function suggestions(value) {
    const replies = [];
    const i = { ...discord({}, 1), isAutocomplete:() => true, isChatInputCommand:() => false,
      options:{getFocused:full => full ? {name:'market', value} : value},
      respond:async options => replies.push(options) };
    assert.equal(await plugin.handleDiscord(i), true);
    assert.deepEqual(i.stages, []);
    assert.equal(replies.length, 1);
    const [choices] = replies;
    assert.ok(choices.length <= 25);
    assert.ok(choices.every(c => c.name.length <= 100 && c.value.length <= 100));
    return choices.map(c => c.value);
  }
  assert.deepEqual(await suggestions(''), routes.slice(0,25).map(r => r.id));
  for (const kind of ['swap','bridge']) {
    const ids = await suggestions(kind);
    assert.deepEqual(ids, routes.filter(r => r.kind === kind).map(r => r.id));
    for (const market of ids) {
      assert.deepEqual(await suggestions(market), [market]);
      const i = discord({market}, 1);
      await plugin.handleDiscord(i);
      assert.equal(i.response.components[0].components[0].url, url(market));
    }
  }
  assert.equal((await suggestions('PoLyGoN to BaSe'))[0], 'bridge-polygon-usdc-base-usdc');
  assert.equal((await suggestions('bridge base avax'))[0], 'bridge-base-usdc-avalanche-usdc');
  assert.equal((await suggestions('Avalanche → Base'))[0], 'bridge-avalanche-usdc-base-usdc');
  assert.deepEqual(await suggestions('ETHEREUM solana'), ['bridge-ethereum-usdc-solana-usdc']);
  assert.deepEqual(await suggestions('@everyone https://example.invalid'), []);
  assert.deepEqual(calls, []);
});

test('Discord autocomplete handles only the shortcut field and never trusts free text as a selection', async () => {
  const calls = [];
  const plugin = createBitpontBot({evmAddress:() => calls.push('wallet'), transport:() => calls.push('quote')});
  const auto = {...discord({}), isAutocomplete:() => true, isChatInputCommand:() => false,
    options:{getFocused:() => ({name:'market', value:'USDC'})}, respond:() => calls.push('autocomplete')};
  for (const patch of [{commandName:'other'}, {commandName:'bitpont-market'}, {user:{id:'1',bot:true}},
    {options:{getFocused:() => ({name:'amount',value:'1'})}}])
    assert.equal(await plugin.handleDiscord({...auto,...patch}), false);
  for (const market of ['polygon', 'find swap base USDC', 'https://example.invalid']) {
    const i = discord({market,amount:'1'}, 1);
    assert.equal(await plugin.handleDiscord(i), true);
    assert.deepEqual(i.stages, [64, 'edit']);
    assert.deepEqual(i.response.components, []);
    assert.match(i.response.content, /select/i);
  }
  assert.deepEqual(calls, []);
});

test('Discord defers privately, disables mentions and skips unrelated commands', async () => {
  assert.equal(discordCommand.options[0].autocomplete, true);
  assert.equal(discordCommand.options[0].choices, undefined);
  const i = discord({market:bridge, amount:'100'});
  const plugin = createBitpontBot({transport:async (_,opts) => {
    assert.deepEqual(i.stages,[64]);
    return reply(fixture(opts.body));
  }});
  assert.equal(await plugin.handleDiscord({...i, commandName:'other'}), false);
  assert.equal(await plugin.handleDiscord(i), true);
  assert.deepEqual(i.stages,[64,'edit']);
  assert.deepEqual(i.response.allowedMentions.parse,[]);
  assert.equal(i.response.components[0].components[0].url,url(bridge));
  assert.match(i.response.content,/97\.5/);
  assert.ok(i.response.content.length < 2000);
});

test('Discord only resolves an EVM address in a verified bot DM, never in guilds or group DMs', async () => {
  const lookups = [];
  const plugin = createBitpontBot({evmAddress:arg => {lookups.push(arg); return evm;},
    transport:async (_,opts) => reply(fixture(opts.body))});
  for (const context of [0,2,null,1]) {
    const i = discord({market:swap, amount:'0.1'},context);
    await plugin.handleDiscord(i);
    assert.equal(lookups.length,context===1 ? 1 : 0);
    assert.ok(!JSON.stringify(i.response).includes(evm));
    assert.equal(i.response.components[0].components[0].url,url(swap));
  }
  assert.equal(lookups[0].platform,'discord');
  assert.equal(lookups[0].userId,'1234567890123456789');
});

test('Provider mismatches or changed fee recipients suppress the entire comparison', async () => {
  for (const patch of [{feeRecipient:evm},{provider:'https://example.invalid'},{expectedFeeBaseUnits:'1'}]) {
    const ask = telegram(createBitpontBot({evmAddress:() => evm, transport:async (_,opts) => {
      const data = fixture(opts.body);
      Object.assign(data.routes[1],patch);
      return reply(data);
    }}));
    const r = await ask(swap+' 0.1');
    assert.match(r.text,/No verified quote/);
    assert.doesNotMatch(r.text,/example|145|144/);
    assert.equal(r.link,url(swap));
  }
});

test('Solana requests omit wallets and retain the output-token fee and refresh requirement', async () => {
  let payload;
  const ask = telegram(createBitpontBot({evmAddress:noQuote, transport:async (_,opts) => {
    payload = JSON.parse(opts.body);
    return Response.json({state:'available',servedAt:Date.now(),data:{
      ...payload, outAmount:'55805164', minOut:'55526139', feeReady:true, submitted:false,
      fee:{mint:payload.outputMint, account:'3jxYbKdyyVvnucTBMnUEXGiK6BCJvFHuDUcJx9qUCptA',
        collectionAccountState:'ready',recipient:'Dy1rNjNSqYNtdCj2YqKFLp4uytBXEUW712PGatynn74H',
        feeBps:40,bps:40,amount:'224117',amountSource:'provider',side:'output'}
    }});
  }}));
  const r = await ask('swap-sol-usdc 1');
  assert.ok(!('wallet' in payload));
  assert.equal(payload.amount,'1000000000');
  assert.match(r.text,/0\.224117 USDC/);
  assert.match(r.text,/Refresh/);
  assert.equal(r.link,url('swap-sol-usdc'));
});

test('an output fee for USDT must use its own collection account', async () => {
  for (const valid of [true,false]) {
    const ask = telegram(createBitpontBot({transport:async (_,opts) => {
      const payload = JSON.parse(opts.body);
      assert.equal(payload.inputMint, 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v');
      assert.equal(payload.outputMint, 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB');
      return Response.json({state:'available',servedAt:Date.now(),data:{
        ...payload, outAmount:'249219812', minOut:'247973713', feeReady:true, submitted:false,
        fee:{mint:payload.outputMint, account:valid ? '8q8gzXCvY6des5nJitf44W7hNuWeWSrB7eGo9H293e2X' :
          '3jxYbKdyyVvnucTBMnUEXGiK6BCJvFHuDUcJx9qUCptA',
          collectionAccountState:'ready',recipient:'Dy1rNjNSqYNtdCj2YqKFLp4uytBXEUW712PGatynn74H',
          feeBps:40,bps:40,amount:'1000882',amountSource:'provider',side:'output'}
      }});
    }}));
    const r = await ask('swap-usdc-usdt 250');
    assert.equal(r.link,url('swap-usdc-usdt'));
    assert.match(r.text,valid ? /1\.000882 USDT/ : /No verified quote/);
  }
});

const dynamicSwap = ['s','base','0x4200000000000000000000000000000000000006',
  '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913'].join('~');
const dynamicBridge = ['b','base','0x833589fcd6edb6e08f4c7c32d4f71b54bda02913',
  'ethereum','0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48'].join('~');

test('Studio IDs and token search share Telegram quote limits without collecting user addresses', async () => {
  let calls = 0;
  const ask = telegram(createBitpontBot({transport:async (_,opts) => {
    calls++;
    return reply(fixture(opts.body));
  }}));
  const result = await ask('find bridge base USDC');
  assert.match(result.text,/0x833589fcd6edb6e08f4c7c32d4f71b54bda02913/i);
  assert.match((await ask(bridge+' 100')).text,/limit reached/);
  const review = await ask(dynamicBridge + ' 100',2);
  assert.match(review.text,/97\.5/);
  assert.equal(review.link,url(bridge));
  assert.equal(calls,1);
});

test('Discord provides full-ID comparisons without account lookup in a guild', async () => {
  const {discordMarketCommand} = await import('./index.mjs');
  let calls=0, lookups=0, sent;
  const plugin = createBitpontBot({
    evmAddress:() => { lookups++; return evm; },
    transport:async (endpoint,opts) => {
      calls++;
      sent={endpoint,...JSON.parse(opts.body)};
      return Response.json(fixture(opts.body));
    }
  });
  const i = discord({market:dynamicSwap,amount:'0.1'});
  i.commandName = discordMarketCommand.name;
  await plugin.handleDiscord(i);
  assert.deepEqual(i.stages,[64,'edit']);
  assert.equal(lookups,0);
  assert.equal(calls,1);
  assert.equal(sent.wallet,'');
  assert.equal(sent.endpoint,'https://www.bitpont.com/api/evm-swap/quote');
  assert.match(i.response.content,/145 USDC/);
  assert.equal(i.response.components[0].components[0].url,url(swap));
});

test('No echo or network requests for malformed Studio commands, groups or invalid searches', async () => {
  let calls = 0;
  const ask = telegram(createBitpontBot({transport:() => { calls++; },evmAddress:() => { calls++; }}));
  for (const raw of [dynamicSwap+' @everyone','find swap base https://example.invalid','s~base~@everyone~x 1',
    'find swap base USDC 2 extraneous','s~base~unknown~token 1']) {
    const message = await ask(raw);
    assert.doesNotMatch(message.text, /@everyone|example.invalid/);
    assert.equal(message.link,undefined);
  }
  assert.match((await ask('find swap base USDC',1,'group')).text,/private chat/);
  assert.equal(calls,0);
});

test('Token search preserves the local Solana risk flag and never requests a quote', async () => {
  const {tokensFor} = await import('../core/catalogue.mjs');
  const flagged = (await tokensFor('swap','solana')).find(t => t.flagged);
  if (!flagged) return;
  let calls = 0;
  const ask = telegram(createBitpontBot({transport:() => {calls++;}}));
  const result = await ask('find swap solana '+flagged.address);
  assert.match(result.text,/Flagged/);
  assert.ok(result.text.includes(flagged.address));
  assert.equal(calls,0);
});

test('all seven USDC menus offer unique bridges with distinct BNB assets', async () => {
  const ask = telegram(createBitpontBot({transport:() => assert.fail('unexpected quote')}));
  const networks = ['base','arbitrum','ethereum','polygon','optimism','avalanche','solana'];
  for (const dest of networks) {
    const menu = await ask('usdc ' + dest);
    const urls = menu.options.reply_markup.inline_keyboard.flat().map(b => b.url.split('#')[0]);
    assert.equal(new Set(urls).size, urls.length);
    for (const src of networks.filter(n => n !== dest).map(n => n + '/usdc')
      .concat(['evm-56/bnb','evm-56/usdc','evm-56/usdt'])) {
      assert.ok(urls.includes('https://www.bitpont.com/bridge/' + src + '/' + dest + '/usdc/'));
    }
  }
  const native = await ask('usdc solana native-bnb');
  assert.match(native.text, /native BNB/);
  assert.doesNotMatch(native.text, /Binance-Peg|0x0000/);
});
