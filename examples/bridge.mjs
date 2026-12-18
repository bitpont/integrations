// Redirect stdout to an HTML fragment. Diagnostics and the review link go to stderr.
import { networks, resolveMarket, tokensFor } from '../core/catalogue.mjs';

// Abstract and Zircuit need a new support check before we recommend a preset.
const excluded = new Set(['evm-2741', 'evm-48900']);

async function nativeAsset(network) {
  const tokens = await tokensFor('bridge', network);
  const matches = tokens.filter(token => token.native);
  if (matches.length === 1 && matches[0].reviewed && !matches[0].flagged) return matches[0];
}

async function listNetworks() {
  console.log('Network ID\tName\tToken selector');
  for (const { network, name } of networks.bridge) {
    if (excluded.has(network)) continue;
    const token = await nativeAsset(network);
    console.log([network, name, token ? 'native (' + token.symbol + ') or address' : 'address only'].join('\t'));
  }
  console.error('Offline catalogue only. Check availability on Bitpont.');
}

async function asset(network, selector) {
  if (excluded.has(network)) {
    throw Error('Confirm current support for this network before embedding a bridge.');
  }
  if (selector !== 'native') return selector;

  const token = await nativeAsset(network);
  if (!token) throw Error('No unique reviewed native asset. Supply the full token identifier.');
  return token.address;
}

async function main(args) {
  if (args.length === 1 && args[0] === '--networks') return listNetworks();
  if (args.length !== 4 || args.some(value => !value || value.includes('~'))) {
    throw Error('Usage: node examples/bridge.mjs <from-network> <address|native> <to-network> <address|native>');
  }
  const [source, input, destination, output] = args;
  const from = await asset(source, input);
  const to = await asset(destination, output);
  const pair = await resolveMarket(['b', source, from, destination, to].join('~'));
  if (pair.from.flagged || pair.to.flagged) throw Error('A token is flagged. Check it on Bitpont.');
  if (!pair.from.reviewed || !pair.to.reviewed) {
    console.error('Unreviewed token. Verify both full identifiers before publishing.');
  }

  // Only the canonical catalogue ID enters the HTML, never names or symbols.
  if (!/^b~[a-z0-9-]+~[A-Za-z0-9_:]+~[a-z0-9-]+~[A-Za-z0-9_:]+$/.test(pair.id)) {
    throw Error('Unexpected widget ID format.');
  }
  console.error('Market ID', pair.id);
  console.error('Review URL', pair.url);
  console.error('Offline catalogue only. Check availability on Bitpont.');
  console.log('<script defer src="/bitpont.js"></script>');
  console.log(`<bitpont-bridge market="${pair.id}" theme="light"></bitpont-bridge>`);
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
