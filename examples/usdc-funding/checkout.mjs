// A simulated checkout. The host owns authentication, freshness of balance reads,
// merchant verification and payment approval. This module has no payment handler.
import { markets, reviewX402 } from './funding.mjs';

export const base = markets.find(m => m.network === 'eip155:8453');

export function sampleRequest(amount = '25000000') {
  const offer = { network: base.network, asset: base.asset, scheme: 'exact',
    amount, payTo: '0x1111111111111111111111111111111111111111', maxTimeoutSeconds: 60 };
  return { selectedRequirements: offer, paymentRequired: { x402Version: 2, accepts: [offer] } };
}

// Keep the balance-only example available for hosts without an invoice.
export function checkout() {
  return createCheckout();
}

// The merchant supplies the invoice independently of the x402 offer.
// This gate controls funding links only. It never authorizes a payment.
export function invoiceCheckout(readInvoice) {
  if (typeof readInvoice !== 'function') throw new TypeError('An invoice reader is required');
  return createCheckout(readInvoice);
}

function address(value) {
  if (typeof value === 'string' && /^0x[0-9a-fA-F]{40}$/.test(value) && !/^0x0{40}$/.test(value)) {
    return value.toLowerCase();
  }
}

// Copy primitives before awaiting any more host reads. The merchant may
// update the same record in place, even when its ID and status are unchanged.
async function invoiceSnapshot(readInvoice) {
  try {
    const record = await readInvoice();
    const { id, status } = record;
    if (typeof id === 'string' && id.trim() && ['open', 'pending', 'settled'].includes(status)) {
      if (status !== 'open' || !('terms' in record)) return { id, status };
      const { network, asset, amount, payTo, revision, expiresAt } = record.terms;
      const recipient = address(payTo);
      if (network === base.network && address(asset) === base.asset && recipient && recipient !== base.asset &&
          typeof amount === 'string' && /^[1-9][0-9]{0,77}$/.test(amount) && BigInt(amount) < (1n << 256n) &&
          typeof revision === 'string' && revision.trim() &&
          Number.isSafeInteger(expiresAt) && expiresAt > Date.now()) {
        return { id, status, terms: { amount, recipient, revision, expiresAt } };
      }
    }
  } catch { /* A missing record or failed read cannot establish eligibility. */ }
  return { status: 'unknown' };
}

function unchanged(before, after, offer) {
  if (!before || !after) return before === after;
  return before.revision === after.revision && before.expiresAt === after.expiresAt &&
    after.expiresAt > Date.now() && before.amount === after.amount && before.recipient === after.recipient &&
    offer?.amount === after.amount && address(offer.payTo) === after.recipient;
}

// A host may reuse a balance object while the offer and invoice are loading.
// Snapshot only funding fields. Reject changes, including a moved deadline.
function balanceSnapshot(row) {
  const { network, asset, units, chainId, decimals, expiresAt } = row;
  if ((chainId !== undefined && chainId !== 8453) || (decimals !== undefined && decimals !== 6) ||
      (expiresAt !== undefined && (!Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()))) return;
  return {
    network, asset, units, expiresAt,
    current() {
      try {
        return row.network === network && row.asset === asset && row.units === units &&
          row.chainId === chainId && row.decimals === decimals && row.expiresAt === expiresAt &&
          (expiresAt === undefined || expiresAt > Date.now());
      } catch { return false; }
    }
  };
}

// Ignore superseded results, including reads still pending when the user cancels.
// A click, a tab focus event or a source receipt must never mark the order paid.
function createCheckout(readInvoice) {
  let active;
  let state = 'idle';
  const empty = state => ({ state, options: [] });

  async function review(current, readBalance, freshRequest) {
    let initial;
    if (readInvoice) {
      initial = await invoiceSnapshot(readInvoice);
      if (active !== current) return empty('superseded');
      if (initial.status !== 'open') return empty('invoice-' + initial.status);
    }
    let balance;
    try { balance = balanceSnapshot(await readBalance()); } catch { balance = undefined; }
    if (active !== current) return empty('superseded');
    // Re-read the offer as well. A previous payment request may have expired.
    let context;
    try { context = await freshRequest(); } catch { context = undefined; }
    if (active !== current) return empty('superseded');
    if (readInvoice) {
      const latest = await invoiceSnapshot(readInvoice);
      if (active !== current) return empty('superseded');
      if (latest.id !== initial.id) return empty('invoice-unknown');
      if (latest.status !== 'open') return empty('invoice-' + latest.status);
      if (!unchanged(initial.terms, latest.terms, context?.selectedRequirements)) return empty('invoice-unknown');
    }
    // Restrict the demo to Base. reviewX402 checks the exact USDC contract
    // using the same EVM address rules as the funding panel.
    const result = context?.selectedRequirements?.network === base.network
      ? reviewX402(context, balance?.current() ? balance : undefined, { nativeBridges: true })
      : empty('unsupported');
    if (result.state === 'shortfall' || result.state === 'covered') {
      const expiresAt = Math.min(initial?.terms?.expiresAt ?? Infinity, balance.expiresAt ?? Infinity);
      if (Number.isFinite(expiresAt)) return { ...result, expiresAt };
    }
    return result;
  }

  return {
    get state() { return state; },
    cancel() {
      active?.();
      active = undefined;
      state = 'cancelled';
      return empty(state);
    },
    async check(readBalance, freshRequest) {
      if (state === 'cancelled') return empty(state);
      active?.();
      state = 'checking';
      // Release the caller even when the host never settles a pending read.
      const superseded = new Promise(resolve => {
        active = () => resolve(empty('superseded'));
      });
      const current = active;
      try {
        const result = await Promise.race([review(current, readBalance, freshRequest), superseded]);
        if (active !== current) return empty('superseded');
        state = result.state;
        return result;
      } finally {
        if (active === current) active = undefined;
      }
    }
  };
}
