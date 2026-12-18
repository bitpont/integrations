import { networks, tokensFor } from '../core/catalogue.mjs';

// Offline inspection of the bundled snapshot. No quotes, RPC calls or signing.
const chains = new Map();
for (const [product, list] of Object.entries(networks)) {
  for (const { chain, network, name } of list) {
    if (!chains.has(chain)) chains.set(chain, { name, products: {} });
    chains.get(chain).products[product] = network;
  }
}
const warnings = { decimals: 'precision-conflict', native: 'native-flag-conflict', symbol: 'different-labels' };
const paused = new Set(['evm:2741', 'evm:48900']);

async function records(chain) {
  const { products } = chains.get(chain);
  const items = new Map();
  for (const [product, network] of Object.entries(products)) {
    for (const { address, symbol, decimals, native, flagged } of await tokensFor(product, network)) {
      if (!items.has(address)) items.set(address, { address, listings: [] });
      items.get(address).listings.push({ product, symbol, decimals, native, flagged });
    }
  }
  for (const item of items.values()) {
    const { listings } = item;
    item.warnings = [];
    if (listings.some(row => row.flagged)) item.warnings.push('flagged');
    for (const key of ['decimals', 'native', 'symbol']) {
      if (new Set(listings.map(row => row[key])).size > 1) item.warnings.push(warnings[key]);
    }
  }
  return [...items.values()];
}

const attention = row => row.warnings.some(warning => warning !== warnings.symbol);
const scope = 'Offline catalogue snapshot only. Verify identity, precision and route independently.';

async function audit() {
  const summary = { scope, chains: chains.size, listings: 0, identities: 0, shared: 0, flagged: 0, conflicts: [] };
  for (const chain of chains.keys()) {
    for (const item of await records(chain)) {
      summary.listings += item.listings.length;
      summary.identities++;
      if (item.listings.length > 1) summary.shared++;
      if (item.warnings.includes('flagged')) summary.flagged++;
      if (item.warnings.some(w => w === warnings.decimals || w === warnings.native)) {
        summary.conflicts.push({ chain, ...item });
      }
    }
  }
  return summary;
}

async function main(args) {
  if (args.length === 1 && args[0] === '--audit') {
    const report = await audit();
    if (report.conflicts.length || report.flagged) process.exitCode = 2;
    return report;
  }
  if (args.length === 1 && args[0] === '--networks') {
    return { scope, networks: Array.from(chains, ([chain, data]) => ({
      chain, ...data, discoveryPaused: paused.has(chain)
    })) };
  }
  const [chain, option, term] = args;
  if (args.length !== 3 || !chains.has(chain) || !['--address', '--symbol'].includes(option)
      || !term || term.length > 300 || term.trim() !== term || /[\x00-\x1f\x7f]/.test(term)) {
    throw Error('Use --networks, --audit, or CHAIN (--address ID | --symbol SYMBOL). See docs/network-reference.md.');
  }
  const { name, products } = chains.get(chain);
  const address = chain.startsWith('evm:') ? term.toLowerCase() : term;
  const bySymbol = option === '--symbol';
  const matches = (await records(chain)).filter(item => bySymbol
    ? item.listings.some(row => row.symbol.toLowerCase() === term.toLowerCase())
    : item.address === address);
  let status = 'found';
  if (!matches.length) status = 'absent-from-snapshot';
  else if (bySymbol) status = 'address-required';
  else if (matches.some(attention)) status = 'review-required';
  if (paused.has(chain)) status = 'discovery-paused';
  if (status !== 'found') process.exitCode = 2;
  return { scope, chain, name, products, status, count: matches.length, matches };
}

try {
  const report = await main(process.argv.slice(2));
  // Make bidi controls in third-party token labels visible in terminals.
  console.log(JSON.stringify(report, null, 2).replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,
    char => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0')));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
