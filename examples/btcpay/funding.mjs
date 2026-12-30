// Optional Bitpont funding help for a BTCPay USDC invoice.
// The merchant server must project a trusted BTCPay invoice into the small
// shape documented in README.md. This module never calls BTCPay or Bitpont,
// signs, submits, or places an address or amount in a hosted URL.

const EVM_LIMIT = 1n << 256n;
const SPL_LIMIT = 1n << 64n;
const BASE_USDC = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';

export const destination = Object.freeze({
  id: 'base-usdc', network: 'base', asset: BASE_USDC, decimals: 6, symbol: 'USDC'
});

export const sources = Object.freeze([
  Object.freeze({ id: 'base-eth', network: 'base', chainId: 8453, decimals: 18,
    asset: 'native', symbol: 'ETH',
    label: 'Swap ETH for USDC on Base', url: 'https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace' }),
  Object.freeze({ id: 'ethereum-usdc', network: 'ethereum', chainId: 1, decimals: 6,
    asset: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48', symbol: 'USDC',
    label: 'Bridge USDC from Ethereum to Base', url: 'https://www.bitpont.com/bridge/ethereum/usdc/base/usdc/#bridgeTicket' }),
  Object.freeze({ id: 'arbitrum-usdc', network: 'arbitrum', chainId: 42161, decimals: 6,
    asset: '0xaf88d065e77c8cc2239327c5edb3a432268e5831', symbol: 'USDC',
    label: 'Bridge USDC from Arbitrum to Base', url: 'https://www.bitpont.com/bridge/arbitrum/usdc/base/usdc/#bridgeTicket' }),
  Object.freeze({ id: 'optimism-usdc', network: 'optimism', chainId: 10, decimals: 6,
    asset: '0x0b2c639c533813f4aa9d7837caf62653d097ff85', symbol: 'USDC',
    label: 'Bridge USDC from Optimism to Base', url: 'https://www.bitpont.com/bridge/optimism/usdc/base/usdc/#bridgeTicket' }),
  Object.freeze({ id: 'polygon-usdc', network: 'polygon', chainId: 137, decimals: 6,
    asset: '0x3c499c542cef5e3811e1192ce70d8cc03d5c3359', symbol: 'USDC',
    label: 'Bridge USDC from Polygon to Base', url: 'https://www.bitpont.com/bridge/polygon/usdc/base/usdc/#bridgeTicket' }),
  Object.freeze({ id: 'solana-usdc', network: 'solana', decimals: 6,
    asset: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', symbol: 'USDC',
    label: 'Bridge USDC from Solana to Base', url: 'https://www.bitpont.com/bridge/solana/usdc/base/usdc/#bridgeTicket' }),
  Object.freeze({ id: 'avalanche-usdc', network: 'avalanche', chainId: 43114, decimals: 6,
    asset: '0xb97ef9ef8734c71904d8002f8b6bc66dd9c48a6e', symbol: 'USDC',
    label: 'Bridge USDC from Avalanche C-Chain to Base', url: 'https://www.bitpont.com/bridge/avalanche/usdc/base/usdc/#bridgeTicket' }),
  Object.freeze({ id: 'bnb-usdc', network: 'evm-56', chainId: 56, decimals: 18,
    asset: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d', symbol: 'Binance-Peg USDC',
    label: 'Bridge Binance-Peg USDC from BNB Smart Chain to Base',
    url: 'https://www.bitpont.com/bridge/evm-56/usdc/base/usdc/#bridgeTicket' })
]);

function sameAsset(a, b) {
  return typeof a === 'string' && typeof b === 'string' &&
    (a.startsWith('0x') ? a.toLowerCase() === b.toLowerCase() : a === b);
}

function atomic(value) {
  if (typeof value !== 'string' || value.length > 78) return;
  const match = /^(0|[1-9]\d*)(?:\.(\d{1,6}))?$/.exec(value);
  if (!match) return;
  const result = BigInt(match[1]) * 1000000n + BigInt((match[2] ?? '').padEnd(6, '0'));
  return result > 0n && result < EVM_LIMIT ? result : undefined;
}

function integer(value) { return Number.isSafeInteger(value) ? value : undefined; }
function fresh(value, now) { return integer(value) !== undefined && value > now; }

function baseUsdc(value) {
  return value.network === destination.network && sameAsset(value.asset, destination.asset) &&
    (value.chainId === undefined || value.chainId === 8453) &&
    (value.decimals === undefined || value.decimals === destination.decimals);
}

// The merchant server supplies only trusted, normalized invoice terms.
export function projectBtcpayUsdcInvoice(invoice, now = Date.now()) {
  if (!Number.isSafeInteger(now) || now < 0) return;
  if (!invoice || invoice.status !== 'open' || invoice.currency !== 'USDC' || !baseUsdc(invoice)) return;
  const amount = atomic(invoice.amount);
  const expiresAt = integer(invoice.expiresAt);
  if (!amount || expiresAt === undefined || expiresAt <= now ||
      typeof invoice.accountId !== 'string' || !invoice.accountId.trim()) return;
  return Object.freeze({ accountId: invoice.accountId, amount, expiresAt });
}

function sourceOption({ id, label }) { return { id, label }; }

function validUnits(value, limit = EVM_LIMIT) {
  return typeof value === 'string' && value.length <= 78 &&
    /^(0|[1-9]\d*)$/.test(value) && BigInt(value) < limit;
}

function hasSourceUnits(source, balance) {
  if (!validUnits(balance.units, source.network === 'solana' ? SPL_LIMIT : EVM_LIMIT) || balance.units === '0') return false;
  // Legacy reads may omit these fields. A supplied value must agree with the
  // selected asset. A Solana mint never has an EVM chain ID.
  if (source.id !== 'bnb-usdc') {
    return (balance.chainId === undefined || balance.chainId === source.chainId) &&
      (balance.decimals === undefined || balance.decimals === source.decimals);
  }
  // Reject dust below one millionth of a source token. Never add 18-decimal
  // source units to a six-decimal invoice or assume a bridge exchange rate.
  return balance.chainId === source.chainId && balance.decimals === source.decimals &&
    BigInt(balance.units) >= 10n ** 12n;
}

// snapshot.destination and snapshot.source come from the merchant's trusted
// balance provider and are bound to the same accountId as the invoice.
export function reviewBtcpayFunding(invoice, snapshot, sourceId, now = Date.now()) {
  const order = projectBtcpayUsdcInvoice(invoice, now);
  if (!order) return { state: 'unsupported' };
  const destinationBalance = snapshot?.destination;
  if (!destinationBalance || destinationBalance.accountId !== order.accountId ||
      !baseUsdc(destinationBalance) || !validUnits(destinationBalance.units)) {
    return { state: 'balance-unknown' };
  }
  if (!fresh(destinationBalance.expiresAt, now)) return { state: 'balance-unknown' };
  if (BigInt(destinationBalance.units) >= order.amount) return { state: 'covered' };

  // A verified zero balance is different from a missing response.
  const validUntil = Math.min(order.expiresAt, destinationBalance.expiresAt);
  const missingUnits = String(order.amount - BigInt(destinationBalance.units));
  const options = sources.map(sourceOption);
  if (sourceId === undefined || sourceId === '') {
    return { state: 'shortfall', missingUnits, validUntil, options };
  }
  const source = sources.find(item => item.id === sourceId);
  const sourceBalance = snapshot?.source;
  if (!source || !sourceBalance || sourceBalance.accountId !== order.accountId ||
      sourceBalance.network !== source.network || !sameAsset(sourceBalance.asset, source.asset) ||
      !hasSourceUnits(source, sourceBalance) || sourceBalance.gasReady !== true ||
      !fresh(sourceBalance.expiresAt, now)) {
    return { state: 'check-source', missingUnits, validUntil, options: [] };
  }
  return { state: 'shortfall', missingUnits,
    validUntil: Math.min(validUntil, sourceBalance.expiresAt),
    label: source.label, url: source.url, options };
}

// Call on the merchant server after reading the current invoice and balances.
// The browser receives a time budget without supplying a timestamp or account.
export function reviewBtcpayCheckout(invoice, snapshot, sourceId) {
  const checkedAt = Date.now();
  const result = reviewBtcpayFunding(invoice, snapshot, sourceId, checkedAt);
  if (result.state === 'covered') {
    result.validUntil = Math.min(invoice.expiresAt, snapshot.destination.expiresAt);
  }
  return { checkedAt, result };
}
