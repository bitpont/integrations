// Optional offline demonstration with @x402/core. No signer or transport.
import assert from 'node:assert/strict';
import { x402Client } from '@x402/core/client';
import { markets, reviewX402 } from './funding.mjs';

const base = markets.find(m => m.network === 'eip155:8453');
const { network, asset } = base;
const request = {
  x402Version: 2,
  resource: { url: 'https://example.invalid/report', description: 'Sample report', mimeType: 'text/plain' },
  accepts: [{
    scheme: 'exact', network, asset, amount: '250000',
    payTo: '0x1111111111111111111111111111111111111111',
    maxTimeoutSeconds: 60, extra: { name: 'USD Coin', version: '2' }
  }]
};
// The reader supplies the deadline once. Repeating a review cannot renew it.
const balance = { network, asset, units: '100000', chainId: 8453, decimals: 6, expiresAt: Date.now() + 15000 };

// Keep preview clients separate. This stub cannot produce a payment payload.
const client = new x402Client();
let attempted = false;
client.register(network, {
  scheme: 'exact',
  findDefaultAsset(id, chain) {
    if (chain === network && id === asset) return { asset, decimals: 6, symbol: 'USDC' };
  },
  async createPaymentPayload() {
    attempted = true;
    throw new Error('Unexpected payment attempt');
  }
});

let review;
client.onBeforePaymentCreation(async context => {
  const settings = {nativeBridges: true};
  const expired = {...balance, expiresAt: Date.now()};
  assert.equal(reviewX402(context, expired, settings).state, 'balance-unknown');
  review = reviewX402(context, balance, settings);
  return { abort: true, reason: 'Funding preview only' };
});

await assert.rejects(client.createPaymentPayload(request), /Funding preview only/);
assert.equal(attempted, false);
assert.equal(review.state, 'shortfall');
assert.equal(review.missingUnits, '150000');
assert.equal(review.expiresAt, balance.expiresAt);
assert.equal(review.options.length, 13);
assert.ok(review.options.some(o => o.url === 'https://www.bitpont.com/bridge/solana/sol/base/usdc/#bridgeTicket'));
console.log('Sample only. Short by 0.15 USDC on Base. Funding costs could exceed the shortfall.');
for (const option of review.options) console.log(option.label, option.url);
console.log('Review fees on https://www.bitpont.com/fees/ before choosing. No payment created.');
