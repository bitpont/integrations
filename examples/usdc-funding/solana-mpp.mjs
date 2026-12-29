// Review one explicitly selected Solana MPP charge before entering the payment client.
// The caller authenticates the resource and supplies independent, approved terms.
import { Challenge } from 'mppx';
import { isAddress } from '@solana/kit';
import { TOKEN_PROGRAM_ADDRESS } from '@solana-program/token';
import { parseFundingOrder } from './funding.mjs';
import { solanaWalletReader } from './solana-wallet.mjs';
import { mountUsdcReview } from './source-panel.mjs';

export function solanaChargeOrder(response, approved) {
  const terms = parseFundingOrder(approved, 'usdc');
  if (terms?.to.native !== 'SOL' || approved.status !== 'unpaid' || response?.status !== 402 ||
      response.redirected !== false || response.url !== approved.resource ||
      typeof approved.challengeId !== 'string' || !approved.challengeId.trim() ||
      typeof approved.recipient !== 'string' || !isAddress(approved.recipient) ||
      ['1'.repeat(32), TOKEN_PROGRAM_ADDRESS, terms.to.asset].includes(approved.recipient)) return;
  try {
    const url = new URL(response.url);
    if (url.protocol !== 'https:' || url.username || url.password || url.hash ||
        response.headers.get('www-authenticate')?.length > 16384) return;
    const matches = Challenge.fromResponseList(response).filter(c => c.id === approved.challengeId);
    if (matches.length !== 1) return;
    const [charge] = matches;
    const request = charge.request;
    const details = request.methodDetails;
    if (charge.method !== 'solana' || charge.intent !== 'charge' || charge.realm !== url.host ||
        request.currency !== terms.to.asset || request.amount !== approved.amount ||
        request.recipient !== approved.recipient || details?.network !== 'mainnet' ||
        details.decimals !== 6 || (details.tokenProgram !== undefined &&
          details.tokenProgram !== TOKEN_PROGRAM_ADDRESS) ||
        details.splits !== undefined || details.feePayerKey !== undefined ||
        (details.feePayer !== undefined && details.feePayer !== false)) return;
    const expiresAt = Math.min(approved.expiresAt, Date.parse(charge.expires));
    if (!(expiresAt > Date.now())) return;
    const { network, asset, accountId, amount } = approved;
    return { network, asset, amount, accountId, expiresAt };
  } catch {
    // Invalid or unavailable challenges never reach the wallet reader.
    return;
  }
}

// Abort on any change to the selected challenge, account, funding source or payment status.
export function mountSolanaCharge(root, response, approved, options) {
  const order = solanaChargeOrder(response, approved);
  const { signal, accountId, wallet, selected, mobileWallet } = options ?? {};
  const events = wallet?.features?.['standard:events'];
  if (!order || accountId !== order.accountId || signal?.aborted !== false ||
      typeof signal.addEventListener !== 'function' || typeof signal.removeEventListener !== 'function' ||
      typeof events?.on !== 'function' || !Array.isArray(wallet.accounts) ||
      typeof selected !== 'function') return;
  const account = selected();
  if (!account || !wallet.accounts.includes(account) || account.address === approved.recipient) return;
  const read = solanaWalletReader({ ...options, order });
  if (!read) return;

  let unsubscribe, destroyed = false;
  const panel = mountUsdcReview(root, order, async abort => {
    if (selected() !== account || signal.aborted) return;
    const snapshot = await read(abort);
    if (selected() === account && !signal.aborted) return snapshot;
  }, {
    mobileWallet: mobileWallet === 'phantom' ? mobileWallet : undefined,
    onDestroy() {
      destroyed = true;
      signal.removeEventListener('abort', panel.destroy);
      unsubscribe?.();
    }
  });
  signal.addEventListener('abort', panel.destroy, { once: true });
  try {
    const off = events.on('change', panel.destroy);
    if (typeof off !== 'function') return panel.destroy();
    if (destroyed) {
      off();
      return;
    }
    unsubscribe = off;
    if (signal.aborted || selected() !== account) return panel.destroy();
  } catch {
    panel.destroy();
    return;
  }
  return panel;
}
