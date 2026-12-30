// Project a fresh Coinbase Business Get Checkout response on the merchant server.
// Only the projection goes to the browser. No provider URLs or credentials.
import { markets, parseFundingOrder } from './funding.mjs';
import { mountCurrentReview, mountMipdReview } from './mipd-funding.mjs';

const base = markets.find(m => m.network === 'eip155:8453');

function expiry(value) {
  // Round fractional seconds down to milliseconds. Reject rollover dates.
  if (typeof value !== 'string' || value.length > 30) return;
  const match = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,9}))?Z$/.exec(value);
  if (!match) return;
  const iso = match[1] + '.' + (match[2] ?? '').padEnd(3, '0').slice(0, 3) + 'Z';
  const ms = Date.parse(iso);
  if (Number.isFinite(ms) && new Date(ms).toISOString() === iso) return ms;
}

// Use a trusted invoice and authenticated session, never browser-supplied flags.
export function coinbaseFundingOrder(checkout, invoice, session) {
  const now = Date.now();
  const terms = parseFundingOrder(invoice, 'usdc');
  if (!terms || terms.to !== base || invoice.status !== 'open' ||
      (invoice.decimals !== undefined && invoice.decimals !== 6) ||
      (checkout?.decimals !== undefined && checkout.decimals !== 6) ||
      typeof invoice.reviewId !== 'string' || !invoice.reviewId.trim() ||
      session?.environment !== 'production' || session.paymentMethod !== 'base-usdc' ||
      session.accountId !== terms.accountId || session.reviewId !== invoice.reviewId ||
      !Number.isSafeInteger(session.requestedAt) || session.requestedAt > now) return;

  if (checkout?.status !== 'ACTIVE' || checkout.currency !== 'USDC' || checkout.network !== 'base' ||
      typeof checkout.id !== 'string' || !/^[0-9a-f]{24}$/.test(checkout.id) ||
      checkout.id !== invoice.checkoutId || typeof checkout.tokenAddress !== 'string' ||
      checkout.tokenAddress.toLowerCase() !== base.asset ||
      typeof checkout.address !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(checkout.address) ||
      /^0x0+$/.test(checkout.address) || checkout.address.toLowerCase() === base.asset ||
      typeof invoice.recipient !== 'string' || checkout.address.toLowerCase() !== invoice.recipient.toLowerCase() ||
      checkout.transactionHash != null || checkout.settlement != null ||
      checkout.refundedAmount != null || checkout.refunds != null ||
      checkout.fiatAmount != null || checkout.fiatCurrency != null) return;

  // Compare exact millionths of USDC to the merchant's independent integer.
  if (typeof checkout.amount !== 'string' || !/^(0|[1-9]\d{0,71})(\.\d{1,2})?$/.test(checkout.amount)) return;
  const [whole, fraction = ''] = checkout.amount.split('.');
  if (BigInt(whole + fraction.padEnd(6, '0')) !== terms.amount) return;
  const expiresAt = Math.min(invoice.expiresAt, expiry(checkout.expiresAt), session.requestedAt + 30000);
  if (!(expiresAt > now)) return;
  return { reviewId: invoice.reviewId, accountId: terms.accountId, network: base.network,
    asset: base.asset, amount: invoice.amount, expiresAt };
}

// Recheck the same invoice and payer before and after the wallet read.
// A later refresh must never extend the initial panel's lifetime.
export function mountCoinbaseReview(root, initial, readOrder, readBalances, options) {
  const order = { ...initial };
  if (typeof readOrder !== 'function' || typeof readBalances !== 'function' ||
      (order.decimals !== undefined && order.decimals !== 6) ||
      parseFundingOrder(order, 'usdc')?.to !== base || order.expiresAt <= Date.now() ||
      typeof order.reviewId !== 'string' || !order.reviewId.trim()) return;

  async function check(signal, isCurrent) {
    if (!isCurrent()) throw Error('Refresh checkout');
    const current = await readOrder(signal);
    if (signal.aborted || !isCurrent() || (current?.status !== undefined && current.status !== 'open') ||
        (current?.decimals !== undefined && current.decimals !== 6) ||
        !Number.isSafeInteger(current?.expiresAt) ||
        Math.min(order.expiresAt, current.expiresAt) <= Date.now() ||
        ['reviewId', 'accountId', 'network', 'asset', 'amount'].some(k => current[k] !== order[k])) {
      throw Error('Refresh checkout');
    }
    return current.expiresAt;
  }

  return mountCurrentReview(root, initial, async (signal, isCurrent) => {
    const before = await check(signal, isCurrent);
    const snapshot = await readBalances(signal);
    if (signal.aborted || !Number.isSafeInteger(snapshot?.validUntil)) return;
    const after = await check(signal, isCurrent);
    return { ...snapshot, validUntil: Math.min(before, snapshot.validUntil, after) };
  }, options);
}

// Use the original merchant terms even if wallet options contain a stale order.
export function mountCoinbaseWallet(root, initial, readOrder, wallet) {
  if (!wallet?.accountId || wallet.accountId !== initial?.accountId) return;
  return mountMipdReview(root, { ...wallet, order: initial }, (container, order, read, options) =>
    mountCoinbaseReview(container, order, readOrder, read, options), wallet);
}
