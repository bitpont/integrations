import test from 'node:test';
import assert from 'node:assert/strict';
import { destination, sources, projectBtcpayUsdcInvoice, reviewBtcpayFunding } from '../examples/btcpay/funding.mjs';

const now = 1798624800000;
const invoice = Object.freeze({ status: 'open', currency: 'USDC', network: 'base',
  asset: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', amount: '25.00',
  accountId: 'merchant-account-123', expiresAt: now + 30000 });
const destinationBalance = { accountId: invoice.accountId, network: destination.network,
  asset: destination.asset, units: '18000000', expiresAt: now + 10000 };
const arbitrumSource = { accountId: invoice.accountId, network: 'arbitrum',
  asset: sources.find(source => source.id === 'arbitrum-usdc').asset,
  units: '10000000', gasReady: true, expiresAt: now + 20000 };

test('projects a trusted invoice and preserves exact amount', () => {
  const order = projectBtcpayUsdcInvoice(invoice, now);
  assert.equal(order.amount, 25000000n);
  assert.equal(order.accountId, invoice.accountId);
  assert.equal(projectBtcpayUsdcInvoice({ ...invoice, asset: '0x' + '1'.repeat(40) }, now), undefined);
});

test('reports the net shortfall and selected Arbitrum market without invoice data', () => {
  const result = reviewBtcpayFunding(invoice, { destination: destinationBalance, source: arbitrumSource }, 'arbitrum-usdc', now);
  assert.equal(result.state, 'shortfall');
  assert.equal(result.missingUnits, '7000000');
  assert.equal(result.validUntil, now + 10000);
  assert.equal(result.url, 'https://www.bitpont.com/bridge/arbitrum/usdc/base/usdc/#bridgeTicket');
  assert.equal(result.url.includes(invoice.accountId), false);
  assert.equal(result.url.includes(invoice.amount), false);
});

test('does not show a route before a source is selected or when destination is covered', () => {
  const pending = reviewBtcpayFunding(invoice, { destination: destinationBalance }, undefined, now);
  assert.equal(pending.state, 'shortfall');
  assert.equal(pending.url, undefined);
  const covered = reviewBtcpayFunding(invoice, { destination: { ...destinationBalance, units: '25000000' } }, 'arbitrum-usdc', now);
  assert.deepEqual(covered, { state: 'covered' });
});

test('rejects stale, mismatched and unready balances', () => {
  assert.equal(projectBtcpayUsdcInvoice({ ...invoice, expiresAt: now }, now), undefined);
  const mismatch = reviewBtcpayFunding(invoice, { destination: { ...destinationBalance, asset: '0x' + '2'.repeat(40) }, source: arbitrumSource }, 'arbitrum-usdc', now);
  assert.equal(mismatch.state, 'balance-unknown');
  const unready = reviewBtcpayFunding(invoice, { destination: destinationBalance, source: { ...arbitrumSource, gasReady: false } }, 'arbitrum-usdc', now);
  assert.equal(unready.state, 'check-source');
  const stale = reviewBtcpayFunding(invoice, { destination: { ...destinationBalance, expiresAt: now }, source: arbitrumSource }, 'arbitrum-usdc', now);
  assert.equal(stale.state, 'balance-unknown');
});
