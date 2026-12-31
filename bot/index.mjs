// Server-side integrations for existing bots. No registration, polling or message
// delivery starts on import. Remote market calls are read-only estimates.
import { routes, fundingRoutes, validateAmount } from '../core/routes.mjs';
import { requestQuote } from '../core/quote.mjs';
import { formatQuote, feeLabel } from '../core/display.mjs';
import { quoteMarket, quoteInput, needsWallet } from '../core/market-quote.mjs';

const BUTTON = 'Review on Bitpont';
const REVIEW = 'Re-enter the amount on Bitpont. Check the latest quote, fees and recipient before signing in your wallet.';
const PRIVACY = 'Never send wallet addresses, private keys or recovery phrases in chat.';
const NO_WALLET = 'A linked public address is required for an EVM comparison. Open the pair on Bitpont to connect your wallet.';
const UNAVAILABLE = 'No verified quote available. Check the market on Bitpont.';
const BUSY = 'Quote limit reached. Try again later.';
const validUser = id => /^[1-9]\d{0,19}$/.test(String(id));
const isEvmSwap = route => route.kind === 'swap' && route.from.chain.startsWith('evm:');

// Filter before applying Discord's per-response limit. The index contains only
// reviewed public shortcuts. Typing never triggers a quote or wallet lookup.
const shortcuts = routes.map(r => ({
  name: (r.kind === 'swap' ? 'Swap · ' : 'Bridge · ') + r.label, value: r.id
}));

function suggestMarkets(input) {
  if (typeof input !== 'string' || input.length > 100) return [];
  const query = input.trim().toLowerCase();
  const exact = shortcuts.find(c => c.value === query);
  if (exact) return [exact];
  const terms = (query.match(/[a-z0-9]+/g) ?? []).filter(t => t !== 'to');
  if (query && !terms.length) return [];
  const ordered = [], other = [];
  for (const choice of shortcuts) {
    const label = choice.name.toLowerCase().replaceAll('avalanche', 'avalanche avax');
    const words = label.split(/[^a-z0-9]+/);
    if (!terms.every(t => words.some(w => w.startsWith(t)))) continue;
    // Prefer the typed direction, but leave the reverse available for review.
    let start = 0;
    const inOrder = terms.every(t => {
      const match = words.findIndex((w, i) => i >= start && w.startsWith(t));
      start = match + 1;
      return match !== -1;
    });
    (inOrder ? ordered : other).push(choice);
  }
  return ordered.concat(other).slice(0, 25);
}

export const discordCommand = {
  name: 'bitpont', type: 1,
  description: 'Review a Bitpont swap or bridge. Include an amount to request an estimate.',
  options: [
    { name: 'market', type: 3, description: 'Search swaps and bridges by token or network, then select a direction',
      required: true, autocomplete: true, max_length: 100 },
    { name: 'amount', type: 3, description: 'Amount in source tokens, e.g. 0.1', min_length: 1, max_length: 97 },
    { name: 'bps', type: 4, description: 'Slippage in basis points, default 50 (0.50%)', min_value: 1, max_value: 300 }
  ]
};

// Full IDs may exceed the Discord choice-value limit, so use a separate free-text command.
export const discordMarketCommand = {
  ...discordCommand, name:'bitpont-market',
  options:[{ name:'market', type:3, required:true, min_length:1, max_length:800,
    description:'Paste a Widget Studio market ID or type find swap base USDC' },
    ...discordCommand.options.slice(1)]
};

const safeTicker = value => typeof value === 'string' && /^[a-zA-Z0-9._$+-]{1,28}$/.test(value) ?
  value.replaceAll('.', '·').replaceAll('_','-') : 'Token';
const addressForm = /^[A-Za-z0-9_:]{1,300}$/;
const searchHelp = 'Use find swap base USDC or find bridge ethereum USDC. Add a numeric offset to see more results.';

async function findTokens(args) {
  const [,kind,slug,query,offset='0'] = args;
  if (args.length < 4 || args.length > 5 || !['swap','bridge'].includes(kind) ||
      !/^[a-z0-9-]{1,48}$/.test(slug) || !/^[a-z0-9_$+.:-]{1,300}$/i.test(query) ||
      !/^\d{1,6}$/.test(offset)) return {text:searchHelp};
  const {searchTokens} = await import('../core/catalogue.mjs');
  const start = Number(offset);
  const {items, total} = await searchTokens(kind, slug, query, start, 5);
  const lines = [kind + ' · ' + slug + ' · ' + Number(total) + ' matches'];
  for (const token of items.slice(0,5)) {
    if (typeof token.address !== 'string' || !addressForm.test(token.address)) continue;
    lines.push((token.flagged ? 'Flagged · ' : '') + safeTicker(token.symbol) + '  ' + token.address);
  }
  if (lines.length < 2) lines.push('No tokens on this page. Check the network and spelling.');
  if (start + 5 < total) lines.push('Next offset ' + (start + 5));
  lines.push(kind==='swap' ? 'ID format s~network~input~output' : 'ID format b~source~input~destination~output');
  return {text:lines.join('\n')};
}

function safePair(route, id) {
  const url = new URL(route.url);
  if (route.id !== id || !['swap','bridge'].includes(route.kind) || url.origin !== 'https://www.bitpont.com' ||
      url.username || url.password || url.search || url.hash || !url.pathname.startsWith('/'+route.kind+'/')) throw Error();
  const clean = asset => {
    if (typeof asset.address !== 'string' || !addressForm.test(asset.address)) throw Error();
    return {...asset, symbol:safeTicker(asset.symbol)};
  };
  const from = clean(route.from), to = clean(route.to);
  const label = a => a.symbol + ' on ' + safeTicker(a.network) + ' (' + a.address.slice(0,6) + '…' + a.address.slice(-4) + ')';
  const caution = from.flagged || to.flagged ? 'Flagged token. Verify both assets before continuing.\n' : '';
  return {...route, from, to, label:caution + label(from) + ' → ' + label(to)};
}

function summaryOf(route, view) {
  if (view.market !== route.url || view.expiresAt <= Date.now()) throw Error();
  const notes = view.notes.map(line => line.replace(/(Additional source fee [0-9.]+ )([a-zA-Z0-9._-]+)\.$/,
    (_, prefix, symbol) => prefix + safeTicker(symbol) + '.'));
  return ['Estimate for '+view.quantity+' '+route.from.symbol,
    ...view.rows.map(r => r.name+' · '+r.output+' '+r.symbol+' · minimum '+r.minimum+' '+r.symbol+
      ' · '+feeLabel(r)+' '+r.rate+' ('+r.fee+')'), ...notes,
    'Refresh by '+new Date(view.expiresAt).toISOString()].join('\n');
}

// Keep the help and error prompts in sync with the installed shortcuts.
const usdcDestinations = [...new Set(routes.filter(r => r.to.symbol === 'USDC')
  .map(r => r.to.network))].join(', ');

function catalogue(kind) {
  const lines = [
    'Bitpont markets',
    'Get USDC: /bitpont usdc solana',
    'USDC destinations: ' + usdcDestinations,
    'One Base route: /bitpont usdc base polygon',
    'One Solana route: /bitpont usdc solana arbitrum',
    '/bitpont MARKET AMOUNT [BPS]',
    'Use a Widget Studio ID or one of the shortcuts below.',
    '/bitpont find swap base USDC',
    'Example: /bitpont bridge-base-usdc-ethereum-usdc 100',
    'Default slippage 50 bps (0.50%). Omit amount to open a pair without a quote.',
    PRIVACY
  ];
  for (const k of ['swap','bridge']) {
    if (kind && kind !== k) continue;
    lines.push('', k === 'swap' ? 'Swaps' : 'Bridges');
    for (const r of routes) if (r.kind === k) lines.push(r.id + ' · ' + r.label);
  }
  return { text: lines.join('\n') };
}

// Fill gaps in the local catalogue without adding quote or Discord shortcuts.
// Enter at the source token so the recipient and Compare routes fit on mobile.
const extraBaseBridges = [
  ['Avalanche', 'evm:43114', '0xb97ef9ef8734c71904d8002f8b6bc66dd9c48a6e'],
  ['Polygon', 'evm:137', '0x3c499c542cef5e3811e1192ce70d8cc03d5c3359'],
  ['Optimism', 'evm:10', '0x0b2c639c533813f4aa9d7837caf62653d097ff85']
];

function baseUsdcMenu(options, source) {
  const choices = options.map(({kind, from, url}) => {
    const pegged = from.network === 'bnb' && ['USDC','USDT'].includes(from.symbol);
    const nativeEth = kind === 'swap' && from.network === 'base' && from.symbol === 'ETH' &&
      from.address === '0x0000000000000000000000000000000000000000';
    const symbol = (pegged ? 'Binance-Peg ' : '') + from.symbol;
    return {
      key:from.symbol === 'BNB' ? 'native-bnb' : pegged ? 'bnb-' + from.symbol.toLowerCase() : from.symbol === 'USDC' ? from.network : from.symbol.toLowerCase(),
      text:(kind === 'swap' ? 'Swap ' + symbol + ' on ' : 'Bridge ' + symbol + ' from ') + from.name,
      asset:from.symbol === 'BNB' ? 'Native BNB' : nativeEth ? 'Native ETH' : from.address,
      url:url + (kind === 'swap' ? '#swap-workspace' : '#sourceToken')
    };
  });
  // A newer catalogue may already contain some or all of these bridges.
  // Never offer two buttons for one source or substitute a different token.
  const conflict = { text:'Check the Base USDC catalogue before continuing. ' + PRIVACY };
  const target = options[0].to;
  if (target.chain !== 'evm:8453' || target.decimals !== 6 ||
      target.address !== '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913') return conflict;
  for (const [name, chain, asset] of extraBaseBridges) {
    const key = name.toLowerCase();
    const url = 'https://www.bitpont.com/bridge/' + key + '/usdc/base/usdc/';
    const listed = options.find(r => r.from.network === key && r.from.symbol === 'USDC');
    if (listed) {
      if (listed.kind !== 'bridge' || listed.from.chain !== chain || listed.from.address !== asset ||
          listed.from.decimals !== 6 || listed.url !== url) return conflict;
      continue;
    }
    choices.push({ key, text:'Bridge USDC from ' + name, asset, url:url + '#sourceToken' });
  }
  if (new Set(choices.map(c => c.key)).size !== choices.length ||
      new Set(choices.map(c => c.url)).size !== choices.length) return conflict;
  const selected = source === undefined ? choices : choices.filter(c => c.key === source.toLowerCase());
  if (!selected.length || (source !== undefined && selected.length !== 1)) {
    return { text:'Choose a source with /bitpont usdc base. ' + PRIVACY };
  }
  const intro = source === undefined
    ? 'Choose what you have. For one route, try /bitpont usdc base polygon.'
    : selected[0].text + '\n' + selected[0].asset;
  let caution = 'Match the exact source token. BNB Chain stablecoin choices are Binance-Peg. USDC.e is unsupported. ';
  if (source !== undefined) {
    const key = selected[0].key;
    if (key === 'polygon') caution = 'Use native USDC. Check POL for gas and any extra source charge. ';
    if (key === 'eth' || key === 'weth') caution = 'Keep enough native ETH on Base for gas. ';
    if (key === 'bnb-usdc' || key === 'bnb-usdt') caution = 'Check that you hold the named 18-decimal Binance-Peg token and have BNB for gas. ';
    if (key === 'native-bnb') caution = 'Keep enough native BNB for gas.';
    if (key === 'wbnb') caution = 'Check that you hold wrapped BNB and have BNB for gas. ';
  }
  return {
    text:'Receive USDC on Base\n' + options[0].to.address + '\n\n' + intro +
      '\n' + caution +
      'Check the recipient, gas, fees and fresh minimum received. Bitpont may earn a fee. ' +
      'Confirm USDC arrived on Base before paying separately.\n' + PRIVACY,
    keyboard:selected.map(({text, url}) => [{text, url}])
  };
}

// The same ticker can mean a local swap or a different asset on BNB Chain.
function solanaUsdcChoice(options, source) {
  const choices = options.filter(({from}) => {
    if (from.symbol === 'BNB') return source === 'native-bnb';
    if (from.network === 'bnb') return source === 'bnb-' + from.symbol.toLowerCase();
    if (from.network === 'solana') return (source === 'sol' && from.symbol === 'SOL') ||
      (source === 'solana-usdt' && from.symbol === 'USDT');
    return from.symbol === 'USDC' && from.decimals === 6 && from.network === source;
  });
  if (choices.length !== 1) {
    return {text:'Choose a source with /bitpont usdc solana. For USDT specify solana-usdt or bnb-usdt. ' + PRIVACY};
  }
  const [{from, to, kind, url}] = choices;
  const swap = kind === 'swap';
  const asset = (from.network === 'bnb' && from.symbol !== 'BNB' ? 'Binance-Peg ' : '') + from.symbol;
  const label = (swap ? 'Swap ' : 'Bridge ') + asset + (swap ? ' on ' : ' from ') + from.name;
  return {
    text: 'Receive USDC on Solana\nUSDC mint\n' + to.address + '\n\n' + label +
      (from.symbol === 'BNB' ? '\nUse native BNB and reserve gas.' : '\nSource token ID\n' + from.address + '\nNever send funds to either token identifier.') +
      '\nCheck the source token, recipient, fees, gas and fresh minimum. Bitpont may earn a fee. ' +
      'Confirm USDC arrived on Solana before paying separately.\n' + PRIVACY,
    keyboard: [[{text:label, url:url + (swap ? '#swap-workspace' : '#sourceToken')}]]
  };
}

// Show only reviewed shortcuts. Building the menu never contacts a quote or wallet service.
function usdcMenu(args) {
  const destination = args[1]?.toLowerCase();
  const options = fundingRoutes.filter(r => r.to.network === destination && r.to.symbol === 'USDC');
  const validLength = args.length === 2 || (['base','solana'].includes(destination) && args.length === 3);
  if (!validLength || !options.length || options.some(r => r.to !== options[0].to)) {
    return { text: 'Choose where to receive USDC. Use /bitpont usdc followed by one of these networks: ' +
      usdcDestinations + '. ' + PRIVACY };
  }
  if (destination === 'base') return baseUsdcMenu(options, args[2]);
  if (destination === 'solana' && args[2]) return solanaUsdcChoice(options, args[2].toLowerCase());
  const target = options[0].to;
  return {
    text: 'Receive USDC on ' + target.name + '\n' + target.address +
      (destination === 'solana' ? '\nThis is the token mint. Never use it as a payment address.' +
        '\nFor one route, try /bitpont usdc solana polygon. ' +
        'Use native-bnb for BNB, solana-usdt for a local swap or bnb-usdt for a bridge from BNB Chain.' : '') +
      '\n\nBNB Chain stablecoins are Binance-Peg. Reserve gas on the source network. Choose the asset you have. Each button opens Bitpont for a fresh quote. ' +
      'Check the token, recipient, fees and minimum before signing.\n' + PRIVACY,
    keyboard: options.map(({kind, from, url}) => [{
      text: (kind === 'swap' ? 'Swap ' : 'Bridge ') + from.symbol + ' on ' + from.name,
      url
    }])
  };
}

function waitUntil(value) {
  if (typeof value !== 'string' || value.length > 64) return 0;
  if (/^\d+$/.test(value)) return Date.now() + Number(value) * 1000;
  return Date.parse(value) || 0;
}

// A faulty account lookup cannot block the entire quote pool indefinitely.
async function lookup(resolveAddress, identity) {
  const controller = new AbortController();
  let timer;
  try {
    return await Promise.race([
      new Promise(resolve => {
        timer = setTimeout(() => { controller.abort(); resolve(undefined); }, 3000);
      }),
      Promise.resolve().then(() => resolveAddress({ ...identity, signal: controller.signal }))
    ]);
  } catch {
    return undefined;
  } finally { clearTimeout(timer); }
}

export function createBitpontBot({ evmAddress, transport = fetch } = {}) {
  if (typeof transport !== 'function' || (evmAddress !== undefined && typeof evmAddress !== 'function')) {
    throw new TypeError('Expected function for bot transport or address lookup.');
  }
  const pending = new Set(), recent = new Set(), starts = [];
  let pausedUntil = 0;
  const paused = () => pausedUntil > Date.now();
  const pauseMessage = () => 'Quotes paused. Retry in ' + Math.max(1, Math.ceil((pausedUntil - Date.now()) / 1000)) + ' s.';

  async function respond({ platform, userId, direct, market, amount, bps, search }) {
    let route = routes.find(r => r.id === market);
    const dynamic = !route;
    const pair = msg => route ? {url:route.url,text:route.label+'\n'+msg+'\n\n'+REVIEW} : {text:msg};
    const linkOnly = amount === undefined && bps === undefined;
    const limit = bps ?? 50;
    if (search && !linkOnly) return {text:searchHelp};
    if (!search && dynamic && (typeof market !== 'string' || market.length > 800 || !/^[sb]~[a-zA-Z0-9_~:-]+$/.test(market)))
      return {text:'Unknown market. Select a Bitpont pair. '+PRIVACY};
    if (!Number.isInteger(limit) || limit < 1 || limit > 300) return { text: 'Use 1 through 300 whole basis points.' };
    if (!dynamic) {
      if (linkOnly) return pair('Pair link only. No quote requested.');
      try { validateAmount(route, amount); } catch {
        return { text: 'Use a positive decimal amount in ' + route.from.symbol + ' with up to ' + route.from.decimals + ' decimal places.' };
      }
      if (isEvmSwap(route) && (!direct || !evmAddress)) return pair(NO_WALLET);
    }
    const key = platform + '/' + userId;
    if (paused()) return pair(pauseMessage());
    const now = Date.now();
    while (starts.length && starts[0] <= now - 60_000) starts.shift();
    if (pending.size >= 2 || pending.has(key) || recent.has(key) || starts.length >= 10) return pair(BUSY);
    pending.add(key);
    starts.push(now);
    try {
      if (search) return await findTokens(search);
      if (dynamic) {
        const {resolveMarket} = await import('../core/catalogue.mjs');
        route = safePair(await resolveMarket(market), market);
        if (linkOnly) return pair('Pair link only. No quote requested.');
        if (needsWallet(route)) return pair('This pair requires a wallet on Bitpont.');
        // Validate amounts and networks before consulting a private account service.
        try { quoteInput(route,amount,limit); } catch { return {text:'Check the amount and token precision.'}; }
      }
      let wallet;
      if (direct && evmAddress && isEvmSwap(route)) {
        wallet = await lookup(evmAddress, { platform, userId, chain: route.from.chain });
        if (typeof wallet !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(wallet) || !BigInt(wallet)) {
          if (!dynamic) return pair(NO_WALLET);
          wallet = undefined;
        }
      }
      if (paused()) return pair(pauseMessage());
      const summary = dynamic ?
        summaryOf(route, await quoteMarket(route,amount,limit,wallet,transport)) :
        formatQuote(route,await requestQuote(route.id,amount,limit,wallet,transport));
      // Avoid unsafe message content, accidental user-address disclosure and partial fee summaries.
      if (typeof summary !== 'string' || !summary.trim() || summary.length > 1500 ||
        /(?:https?:|www\.|@|[\u0000-\u0009\u000b-\u001f\u202a-\u202e\u2066-\u2069])/i.test(summary) ||
        (wallet && summary.toLowerCase().includes(wallet.toLowerCase()))) return pair(UNAVAILABLE);
      return pair(summary + '\nRequested slippage ' + limit + ' bps.');
    } catch (error) {
      const retryAt = waitUntil(error?.retryAfter);
      const fallback = error?.status === 429 && retryAt <= Date.now() ? Date.now() + 60_000 : 0;
      pausedUntil = Math.max(pausedUntil, retryAt, fallback);
      return pair(paused() ? pauseMessage() : route ? UNAVAILABLE : 'Catalogue lookup failed. Check the network and market ID.');
    } finally {
      pending.delete(key);
      recent.add(key);
      setTimeout(() => recent.delete(key), 5000).unref();
    }
  }

  async function telegram(ctx) {
    if (!ctx.message || ctx.from?.is_bot || !validUser(ctx.from?.id)) return;
    if (ctx.chat?.type !== 'private' || String(ctx.chat.id) !== String(ctx.from.id)) {
      return ctx.reply('Use /bitpont in a private chat with this bot. ' + PRIVACY);
    }
    const args = String(ctx.message.text ?? '').trim().split(/\s+/).slice(1);
    let response;
    if (!args.length || (args.length === 1 && ['swap','bridge','help'].includes(args[0]))) {
      response = catalogue(args[0] === 'help' ? undefined : args[0]);
    } else if (args[0].toLowerCase() === 'usdc') {
      response = usdcMenu(args);
    } else if (args[0] === 'find') {
      response = await respond({platform:'telegram',userId:String(ctx.from.id),direct:true,search:args});
    } else if (args.length > 3 || (args.length === 3 && !/^[1-9]\d{0,2}$/.test(args[2]))) {
      response = { text: 'Use /bitpont MARKET AMOUNT [BPS]. ' + PRIVACY };
    } else {
      response = await respond({ platform: 'telegram', userId: String(ctx.from.id), direct: true,
        market: args[0], amount: args[1], bps: args[2] === undefined ? undefined : Number(args[2]) });
    }
    const options = { link_preview_options: { is_disabled: true } };
    if (response.keyboard) options.reply_markup = { inline_keyboard: response.keyboard };
    if (response.url) options.reply_markup = { inline_keyboard: [[{ text: BUTTON, url: response.url }]] };
    return ctx.reply(response.text, options);
  }

  function installTelegram(bot) {
    bot.command('bitpont', telegram);
    return bot;
  }

  async function handleDiscord(interaction) {
    if (!['bitpont','bitpont-market'].includes(interaction.commandName) ||
        interaction.user?.bot || !validUser(interaction.user?.id)) return false;
    if (interaction.isAutocomplete?.()) {
      if (interaction.commandName !== 'bitpont') return false;
      const focused = interaction.options.getFocused(true);
      if (focused.name !== 'market') return false;
      await interaction.respond(suggestMarkets(focused.value));
      return true;
    }
    if (!interaction.isChatInputCommand()) return false;
    await interaction.deferReply({ flags: 64 }); // MessageFlags.Ephemeral
    const market = interaction.options.getString('market', true).trim();
    // Discord also accepts typed text. Require a reviewed shortcut before resolving a quote.
    const response = interaction.commandName === 'bitpont' && !routes.some(r => r.id === market)
      ? {text:'Select a market from the suggestions. For full IDs and token search, use /bitpont-market.'}
      : await respond({
          platform: 'discord', userId: String(interaction.user.id),
          direct: !interaction.inGuild() && interaction.context === 1, // BOT_DM only
          market, search:/^find(?:\s|$)/.test(market) ? market.split(/\s+/) : undefined,
          amount: interaction.options.getString('amount') ?? undefined,
          bps: interaction.options.getInteger('bps') ?? undefined
        });
    await interaction.editReply({ content: response.text, allowedMentions: { parse: [] },
      components: response.url ? [{ type: 1, components: [
        { type: 2, style: 5, label: BUTTON, url: response.url }
      ] }] : [] });
    return true;
  }
  return { installTelegram, handleDiscord };
}
