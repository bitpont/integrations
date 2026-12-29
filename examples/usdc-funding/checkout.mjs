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

async function invoiceSnapshot(readInvoice) {
  try {
    const { id, status } = await readInvoice();
    if (typeof id === 'string' && id.trim() && ['open', 'pending', 'settled'].includes(status)) {
      return { id, status };
    }
  } catch { /* A missing record or failed read cannot establish eligibility. */ }
  return { status: 'unknown' };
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
    try { balance = await readBalance(); } catch { balance = undefined; }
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
    }
    // Restrict the demo to Base. reviewX402 checks the exact USDC contract
    // using the same EVM address rules as the funding panel.
    return context?.selectedRequirements?.network === base.network
      ? reviewX402(context, balance, { nativeBridges: true })
      : empty('unsupported');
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
