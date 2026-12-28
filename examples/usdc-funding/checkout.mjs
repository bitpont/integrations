// A simulated checkout. The host owns authentication, freshness of balance reads,
// merchant verification and payment approval. This module has no payment handler.
import { markets, reviewX402 } from './funding.mjs';

export const base = markets.find(m => m.network === 'eip155:8453');

export function sampleRequest(amount = '25000000') {
  const offer = { network: base.network, asset: base.asset, scheme: 'exact',
    amount, payTo: '0x1111111111111111111111111111111111111111', maxTimeoutSeconds: 60 };
  return { selectedRequirements: offer, paymentRequired: { x402Version: 2, accepts: [offer] } };
}

// Ignore superseded results, including reads still pending when the user cancels.
// A click, a tab focus event or a source receipt must never mark the order paid.
export function checkout() {
  let active;
  let state = 'idle';
  const empty = state => ({ state, options: [] });

  async function review(current, readBalance, freshRequest) {
    let balance;
    try { balance = await readBalance(); } catch { balance = undefined; }
    if (active !== current) return empty('superseded');
    // Re-read the offer as well. A previous payment request may have expired.
    let context;
    try { context = await freshRequest(); } catch { context = undefined; }
    if (active !== current) return empty('superseded');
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
