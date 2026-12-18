// Build an importable Postman v2.1 file locally. Only an API client sends requests.
import { networks } from '../core/catalogue.mjs';

const hold = new Set(['evm:2741', 'evm:48900']); // Abstract and Zircuit
const folders = new Map();

for (const kind of ['swap', 'bridge']) {
  for (const { chain, name, network } of networks[kind]) {
    if (hold.has(chain)) continue;
    // The widget uses different swap and bridge slugs on some networks.
    if (!folders.has(chain)) folders.set(chain, { name, item: [] });
    const swap = kind === 'swap';
    const endpoint = swap ? 'agent/discovery/swap-integration' : 'read/bridge.tokens';
    const key = swap ? 'network' : 'chainId';
    const value = swap ? network : chain;
    const path = ['api', 'v1', ...endpoint.split('/')];
    const raw = 'https://www.bitpont.com/' + path.join('/') + '?' + key + '=' + value;
    // Keep chain IDs literal in both fields. The importing client handles escaping.
    folders.get(chain).item.push({
      name: (swap ? 'Swap settings' : 'Bridge tokens') + ' (' + value + ')',
      request: {
        method: 'GET',
        url: { raw, protocol: 'https', host: ['www', 'bitpont', 'com'], path, query: [{ key, value }] },
        description: swap
          ? 'Inspect the example pair and token identifiers before requesting a quote. https://www.bitpont.com/developers/swap-networks/'
          : 'Check chain and token identifiers. Provider data can be partial. A token record does not guarantee a route.'
      }
    });
  }
}

const args = process.argv.slice(2);
if (args.length > 1 || (args.length === 1 && !folders.has(args[0]))) {
  console.error('Supply one listed chain ID, such as evm:5042 or solana:mainnet, or omit it for all networks.');
  process.exitCode = 1;
} else {
  const item = args.length ? [folders.get(args[0])] : [...folders.values()];
  item.sort((a, b) => a.name.localeCompare(b.name, 'en'));
  const info = {
    name: 'Bitpont network discovery' + (args.length ? ' - ' + item[0].name : ''),
    schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    description: 'Choose a network, then send one GET request. No API key, wallet or scripts. Avoid running every folder together. Respect Retry-After on HTTP 429. https://www.bitpont.com/developers/free-access/'
  };
  console.log(JSON.stringify({ info, item }, null, 2));
}
