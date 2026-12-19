import { readFileSync, statSync } from 'node:fs';
import { networks, tokensFor } from '../core/catalogue.mjs';

// Compare local metadata only. Never use registry RPC endpoints or modify the kit.
const chains = new Map();
for (const [product, list] of Object.entries(networks)) {
  for (const { chain, network, name } of list) {
    if (!chain.startsWith('evm:')) continue;
    if (!chains.has(chain)) chains.set(chain, { name, products: [] });
    chains.get(chain).products.push({ product, network });
  }
}
const paused = new Set(['evm:2741', 'evm:48900']);
const label = s => typeof s === 'string' && s.length > 0 && s.length <= 160 &&
  s.trim() === s && !/[\x00-\x1f\x7f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/.test(s);

function readRegistry(file) {
  let records;
  try {
    const stat = statSync(file);
    if (!stat.isFile() || stat.size > 8 * 1024 * 1024) throw Error();
    records = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    throw Error('Expected a local JSON file up to 8 MiB.');
  }
  if (!Array.isArray(records)) throw Error('Expected the chains.json array.');
  const index = new Map();
  for (const [i, record] of records.entries()) {
    if (!Number.isSafeInteger(record?.chainId) || record.chainId < 1)
      throw Error('Invalid numeric chainId at array index ' + i);
    const id = 'evm:' + record.chainId;
    if (!index.has(id)) index.set(id, []);
    index.get(id).push(record);
  }
  return index;
}

async function compare(chain, rows) {
  const { name, products } = chains.get(chain);
  const reference = [];
  // Stable v1.2.0 gas units come from the network docs, independently of its ERC-20 listing.
  if (chain === 'evm:988') reference.push({ source: 'Stable v1.2.0', symbol: 'USDT0', decimals: 18 });
  for (const { product, network } of products) {
    for (const { native, symbol, decimals } of await tokensFor(product, network)) {
      if (native) reference.push({ source: product, symbol, decimals });
    }
  }
  const findings = new Set();
  if (paused.has(chain)) findings.add('discovery-paused');
  if (!reference.length) findings.add('native-unknown');
  let registry = null;
  if (!rows) findings.add('missing-id');
  else if (rows.length !== 1) findings.add('duplicate-id');
  else {
    const row = rows[0], { symbol, decimals } = row.nativeCurrency ?? {};
    if (!label(row.name) || !label(symbol) || !Number.isInteger(decimals) || decimals < 0 || decimals > 255) {
      findings.add('invalid-metadata');
    } else {
      registry = { name: row.name, symbol, decimals };
      if (chain === 'evm:988' && /^gusdt$/i.test(row.nativeCurrency.name)) findings.add('legacy-gas-name');
      if (/\btestnet\b/i.test(row.name)) findings.add('testnet');
      if (row.status !== undefined && row.status !== 'active') findings.add('inactive');
      if (row.redFlags !== undefined && (!Array.isArray(row.redFlags) || row.redFlags.length))
        findings.add('registry-flag');
      for (const ref of reference) {
        if (symbol !== ref.symbol) findings.add(symbol.toLowerCase() === ref.symbol.toLowerCase()
          ? 'symbol-case' : 'different-symbol');
        if (decimals !== ref.decimals) findings.add('different-decimals');
      }
    }
  }
  return { chain, name, reference, registry, findings: [...findings] };
}

try {
  const [file, ...ids] = process.argv.slice(2);
  if (!file || file.startsWith('--') || ids.some(id => !chains.has(id)) || new Set(ids).size !== ids.length)
    throw Error('Use a local chains.json file followed by distinct EVM IDs such as evm:988.');
  const index = readRegistry(file);
  const results = [];
  for (const chain of ids.length ? ids : chains.keys()) results.push(await compare(chain, index.get(chain)));
  const review = results.filter(r => r.findings.length).length;
  console.log(JSON.stringify({
    scope: 'Native currency comparison only. Confirm network identity and routes separately.',
    checked: results.length, review, results
  }, null, 2));
  if (review) process.exitCode = 2;
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
