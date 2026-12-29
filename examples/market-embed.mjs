// Keep HTML on stdout so callers can redirect it without including diagnostics.
import { networks, resolveMarket, tokensFor } from '../core/catalogue.mjs';

// Neither network has a widget preset. Abstract's ETH exit uses a hosted link only.
const excluded = new Set(['evm-2741', 'evm-48900']);
const offline = 'Offline catalogue only. Check availability on Bitpont.';

function nativeAsset(tokens) {
  const matches = tokens.filter(token => token.native);
  if (matches.length === 1 && matches[0].reviewed && !matches[0].flagged) return matches[0];
}

async function listNetworks(kind) {
  console.log('Network ID\tName\tToken selector');
  for (const { network, name } of networks[kind]) {
    if (excluded.has(network)) continue;
    const token = nativeAsset(await tokensFor(kind, network));
    console.log([network, name, token ? 'native (' + token.symbol + ') or address' : 'address only'].join('\t'));
  }
  console.error(offline);
}

async function find(kind, network, symbol) {
  const tokens = await tokensFor(kind, network);
  const target = symbol.trim().toLowerCase();
  const matches = tokens.filter(token => token.symbol.toLowerCase() === target);
  if (!matches.length) throw Error('No matching symbol on this network.');
  const native = nativeAsset(tokens);
  console.log('Identifier\tReview\tSelector');
  for (const token of matches) {
    const status = token.flagged ? 'flagged' : token.reviewed ? 'reviewed' : 'unreviewed';
    const selector = token.flagged ? 'blocked' : token === native ? 'native or address' : 'address only';
    console.log([token.address, status, selector].join('\t'));
  }
  console.error('Verify the full identifier with the issuer. A ticker can match multiple assets.');
}

async function asset(kind, network, selector) {
  if (selector !== 'native') return selector;
  const token = nativeAsset(await tokensFor(kind, network));
  if (!token) throw Error('No unique reviewed native asset. Supply the full token identifier.');
  return token.address;
}

async function main(kind, args) {
  const swap = kind === 'swap';
  if (args.length === 1 && args[0] === '--networks') return listNetworks(kind);
  const lookup = args[0] === '--find';
  const expected = lookup || swap ? 3 : 4;
  if (args.length !== expected || args.some(value => !value.trim() || value.includes('~'))) {
    const pair = swap ? '<network> <address|native> <address|native>'
      : '<from-network> <address|native> <to-network> <address|native>';
    throw Error(`Usage: node examples/${kind}.mjs --networks | --find <network> <symbol> | ${pair}`);
  }
  const source = lookup ? args[1] : args[0];
  const destination = lookup || swap ? source : args[2];
  if (kind === 'bridge' && !lookup && source === 'evm-2741' && destination === 'ethereum' &&
      args[1] === 'native' && args[3] === 'native') {
    console.error('Estimate only. Check availability on Bitpont before publishing.');
    console.log('<a href="https://www.bitpont.com/bridge/evm-2741/eth/ethereum/eth/" rel="noreferrer">' +
      'Estimate gas for an Abstract ETH withdrawal to Ethereum</a>');
    console.log('<p>Submit on Abstract’s native bridge and finalize on Ethereum. Both steps require wallet approval.</p>');
    return;
  }
  if (excluded.has(source) || excluded.has(destination)) {
    throw Error('Confirm current support for this network before embedding a market.');
  }
  if (lookup) return find(kind, source, args[2]);

  const from = await asset(kind, source, args[1]);
  const to = await asset(kind, destination, args.at(-1));
  const parts = swap ? ['s', source, from, to] : ['b', source, from, destination, to];
  const pair = await resolveMarket(parts.join('~'));
  if (pair.from.flagged || pair.to.flagged) throw Error('A token is flagged. Check it on Bitpont.');
  if (!pair.from.reviewed || !pair.to.reviewed) {
    console.error('Unreviewed token. Verify both full identifiers before publishing.');
  }

  // Only the canonical catalogue ID enters the HTML, never names or symbols.
  const format = swap ? /^s~[a-z0-9-]+~[A-Za-z0-9_:]+~[A-Za-z0-9_:]+$/
    : /^b~[a-z0-9-]+~[A-Za-z0-9_:]+~[a-z0-9-]+~[A-Za-z0-9_:]+$/;
  if (!format.test(pair.id)) throw Error('Unexpected widget ID format.');
  console.error('Market ID', pair.id);
  console.error('Review URL', pair.url);
  console.error(offline);
  console.log('<script defer src="/bitpont.js"></script>');
  console.log(`<bitpont-${kind} market="${pair.id}" theme="${swap ? 'dark' : 'light'}"></bitpont-${kind}>`);
}

export async function runExample(kind) {
  try {
    await main(kind, process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
