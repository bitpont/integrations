// Local demonstration only. Both the Safe host and the balance are simulated.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readSafePayouts } from '../safe-payouts.mjs';

const markets = new Map([
  ['base-eth', ['Swap ETH to USDC on Base', 'swap/base/eth/usdc/#swap-workspace']],
  ['ethereum-usdc', ['Bridge USDC from Ethereum to Base', 'bridge/ethereum/usdc/base/usdc/#bridgeTicket']],
  ['solana-usdc', ['Bridge USDC from Solana to Base', 'bridge/solana/usdc/base/usdc/#bridgeTicket']],
  ['arbitrum-usdc', ['Bridge USDC from Arbitrum to Base', 'bridge/arbitrum/usdc/base/usdc/#bridgeTicket']],
  ['optimism-usdc', ['Bridge USDC from Optimism to Base', 'bridge/optimism/usdc/base/usdc/#bridgeTicket']],
  ['bnb-usdc', ['Bridge Binance-Peg USDC from BNB Smart Chain to Base', 'bridge/evm-56/usdc/base/usdc/#bridgeTicket']],
  ['polygon-usdc', ['Bridge USDC from Polygon to Base', 'bridge/polygon/usdc/base/usdc/#bridgeTicket']],
  ['avalanche-usdc', ['Bridge USDC from Avalanche to Base', 'bridge/avalanche/usdc/base/usdc/#bridgeTicket']]
]);
const source = process.argv[2];
if (process.argv.length > 3 || (source !== undefined && !markets.has(source))) {
  console.error('Choose one of ' + [...markets.keys()].join(', ') + '. Omit the argument for a balance check only.');
  process.exit(1);
}
const batch = JSON.parse(readFileSync(new URL('./synthetic-batch.json', import.meta.url)));
const safeAddress = '0x' + '1'.repeat(40);
const options = { safeAddress, reservedUnits: '2000000', source };
const mock = {
  safe: {
    async getInfo() { return { safeAddress, chainId: 8453 }; },
    async getChainInfo() { return { chainId: '8453' }; }
  },
  eth: {
    async getBlockByNumber() { return { number: 291, timestamp: Math.floor(Date.now() / 1000) }; },
    async call() { return '0x' + (20000000n).toString(16).padStart(64, '0'); }
  }
};
const check = () => readSafePayouts(mock, batch, options);
const first = await check();
assert.equal(first.state, 'shortfall');
assert.equal(first.missingUnits, '7000000');
const [label, path] = markets.get(source) ?? [];
assert.equal(first.label, label);
assert.equal(first.url, path ? 'https://www.bitpont.com/' + path : undefined);
console.log('Synthetic Base treasury • 20 USDC balance • 2 USDC reserved');
console.log('1. Two payouts total 25 USDC. The net gap is 7 USDC.');
console.log(first.url ? '   Preview only • ' + first.label + '\n   ' + first.url : '   No market selected.');

if (first.url) {
  console.log(source === 'base-eth'
    ? '   Swap only when the connected wallet is the intended Safe.'
    : '   Check the receiving address and confirm delivery to the intended Safe contract on Base.');
  if (source === 'bnb-usdc') {
    console.log('   Check the source balance independently. Use Binance-Peg USDC on chain 56, 18 decimals, contract 0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d.');
    console.log('   This differs from native Circle USDC. Keep BNB for approvals and gas and ETH for gas on Base.');
    console.log('   Check the minimum received after costs in a fresh quote.');
  }
  if (source === 'polygon-usdc') {
    console.log('   Use native USDC on Polygon PoS, chain 137. USDC.e is unsupported.');
    console.log('   Keep POL for gas and check for a separate source charge in POL.');
  }
  console.log('   Review the recipient, token approvals, gas and fees. Bitpont may earn a fee.');
  console.log('   Check the minimum after fees. Verify actual native USDC credit to the intended Safe on Base before separate payout approval.');
  // Two simulated minimums in millionths of USDC. These are unrelated to any live route.
  const coversGap = minimum => minimum >= BigInt(first.missingUnits);
  assert.ok(coversGap(7000000n));
  assert.ok(!coversGap(6999999n));
  console.log('   Simulated minimum after fees fell from 7 to 6.999999 USDC. It falls short. Request a fresh quote.');
}

// Deliberately omit the host abort for this race test. A real app must abort on edits.
const balance = mock.eth.call;
const waiting = Promise.withResolvers();
const resume = Promise.withResolvers();
mock.eth.call = async () => { waiting.resolve(); await resume.promise; return balance(); };
const pending = check();
await waiting.promise;
batch.transactions.pop();
resume.resolve();
assert.deepEqual(await pending, { state: 'unavailable' });
console.log('2. A payout was removed during the next check. The old result was discarded.');

mock.eth.call = balance;
const fresh = await check();
assert.equal(fresh.state, 'covered');
assert.equal(fresh.totalUnits, '12000001');
assert.equal(fresh.url, undefined);
assert.equal(fresh.label, undefined);
console.log('3. A fresh check confirms 18 USDC covers 12.000001 USDC. No funding link.');
