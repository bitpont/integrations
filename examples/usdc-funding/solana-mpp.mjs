// Review one explicitly selected Solana MPP charge before entering the payment client.
// The caller authenticates the resource and supplies independent, approved terms.
import { Challenge } from 'mppx';
import { getAddressDecoder, isAddress } from '@solana/kit';
import { TOKEN_PROGRAM_ADDRESS } from '@solana-program/token';
import { parseFundingOrder } from './funding.mjs';
import { solanaWalletReader } from './solana-wallet.mjs';
import { mountUsdcReview } from './source-panel.mjs';

export function solanaChargeOrder(response, approved) {
  try {
    const terms = parseFundingOrder(approved, 'usdc');
    if (terms?.to.native !== 'SOL' || approved.status !== 'unpaid' ||
        (approved.pending !== undefined && approved.pending !== false) ||
        approved.chainId !== undefined || response?.status !== 402 ||
        response.redirected !== false || response.url !== approved.resource ||
        typeof approved.challengeId !== 'string' || !approved.challengeId.trim() ||
        typeof approved.recipient !== 'string' || !isAddress(approved.recipient) ||
        ['1'.repeat(32), TOKEN_PROGRAM_ADDRESS, terms.to.asset].includes(approved.recipient)) return;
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

function unchanged(record, fields) {
  const values = fields.map(key => record[key]);
  return () => fields.every((key, index) => record[key] === values[index]);
}

// An otherwise funded EVM account can belong to a different picker choice.
// Compare the selected input before the shared balance and gas checks.
function matchesBridge(source, input) {
  if (!input || (source.network !== undefined && source.network !== input.network) ||
      (source.amount !== undefined && source.amount !== input.amount) ||
      (source.decimals !== undefined && source.decimals !== input.decimals)) return false;
  if (source.asset !== undefined && (typeof source.asset !== 'string' ||
      typeof input.asset !== 'string' || source.asset.toLowerCase() !== input.asset.toLowerCase())) return false;
  return [source, input, input.gas, input.usdc].every(row => row?.chainId === undefined ||
    (Number.isSafeInteger(row.chainId) && 'eip155:' + row.chainId === input.network));
}

// Keep the host abort signal for immediate removal. Recheck the live records
// locally too, including the interval before the host delivers a change event.
function prepare(response, approved, options) {
  const order = solanaChargeOrder(response, approved);
  const { signal, accountId, wallet, selected, mobileWallet, source, isCurrent: hostCurrent } = options ?? {};
  const events = wallet?.features?.['standard:events'];
  if (!order || accountId !== order.accountId || signal?.aborted !== false ||
      typeof signal.addEventListener !== 'function' || typeof signal.removeEventListener !== 'function' ||
      typeof events?.on !== 'function' || !Array.isArray(wallet.accounts) ||
      typeof selected !== 'function' || !Number.isSafeInteger(source?.expiresAt)) return;

  const header = response.headers.get('www-authenticate');
  const sameCharge = unchanged(approved, ['id', 'revision', 'reviewId', 'challengeId', 'resource',
    'recipient', 'payer', 'accountId', 'status', 'pending', 'network', 'asset', 'decimals',
    'chainId', 'amount', 'expiresAt']);
  const sameOptions = unchanged(options, ['signal', 'accountId', 'wallet', 'selected', 'mobileWallet',
    'source', 'rpc', 'paymentReserve', 'isCurrent']);
  const sameSource = unchanged(source, ['kind', 'network', 'asset', 'decimals', 'chainId',
    'amount', 'swapReserve', 'accountRent', 'readBridgeInput', 'expiresAt']);
  const account = selected();
  const address = account?.address;
  if (!address || address === approved.recipient ||
      (approved.payer !== undefined && approved.payer !== address)) return;
  order.expiresAt = Math.min(order.expiresAt, source.expiresAt);
  let current = true;
  function isCurrent() {
    if (!current) return false;
    try {
      current = !signal.aborted && Date.now() < order.expiresAt &&
        (hostCurrent === undefined || hostCurrent() === true) &&
        selected() === account && wallet.accounts.includes(account) && account.address === address &&
        account.chains.includes('solana:mainnet') && account.publicKey.length === 32 &&
        getAddressDecoder().decode(account.publicKey) === address &&
        sameCharge() && sameOptions() && sameSource() &&
        response.status === 402 && response.redirected === false && response.url === approved.resource &&
        response.headers.get('www-authenticate') === header;
    } catch {
      current = false;
    }
    return current;
  }
  if (!isCurrent()) return;

  // The reader checks selected() around RPC and bridge reads. Withhold the
  // account as soon as the charge changes, even with an older reader.
  let input = source;
  if (source.kind === 'bridge') {
    const { readBridgeInput } = source;
    if (typeof readBridgeInput !== 'function') return;
    input = { ...source, async readBridgeInput(abort) {
      if (abort.aborted || !isCurrent()) return;
      const result = await readBridgeInput(abort);
      if (!abort.aborted && isCurrent() && matchesBridge(source, result)) return result;
    } };
  }
  const read = solanaWalletReader({ order, wallet, source: input, rpc: options.rpc,
    paymentReserve: options.paymentReserve, selected: () => isCurrent() ? account : undefined });
  if (read && isCurrent()) return { order, read, isCurrent, signal, events, mobileWallet };
}

export function mountSolanaCharge(root, response, approved, options) {
  let review;
  try {
    review = prepare(response, approved, options);
  } catch {
    // The host may be replacing the active account or fee estimate.
    return;
  }
  if (!review) return;
  const { order, read, isCurrent, signal, events, mobileWallet } = review;
  let unsubscribe, destroyed = false;
  const panel = mountUsdcReview(root, order, read, {
    isCurrent,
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
    if (!isCurrent()) return panel.destroy();
  } catch {
    panel.destroy();
    return;
  }
  return panel;
}
