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
  let generation = 0;
  let state = 'idle';
  const empty = state => ({ state, options: [] });
  return {
    get state() { return state; },
    cancel() {
      generation++;
      state = 'cancelled';
      return empty(state);
    },
    async check(readBalance, freshRequest) {
      if (state === 'cancelled') return empty(state);
      const current = ++generation;
      state = 'checking';
      let balance;
      try { balance = await readBalance(); } catch { balance = undefined; }
      if (current !== generation) return empty('superseded');
      // Re-read the offer as well. A previous payment request may have expired.
      let context;
      try { context = await freshRequest(); } catch { context = undefined; }
      if (current !== generation) return empty('superseded');
      const offer = context?.selectedRequirements;
      if (offer?.network !== base.network || offer.asset !== base.asset) {
        state = 'unsupported';
        return empty(state);
      }
      const result = reviewX402(context, balance, { nativeBridges: true });
      state = result.state;
      return result;
    }
  };
}
