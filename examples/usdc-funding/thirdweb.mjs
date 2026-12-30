// Read-only glue for thirdweb/wallets getWalletBalance and mountUsdcReview.
// The host supplies its configured client, trusted chains and verified payer.
import { binancePeg, markets, parseFundingOrder } from './funding.mjs';
import { mountUsdcReview } from './source-panel.mjs';

const native = '0x' + '0'.repeat(40);
const sdkNative = '0x' + 'e'.repeat(40);
const positive = s => typeof s === 'string' && /^[1-9]\d{0,77}$/.test(s) && BigInt(s) < (1n << 256n);

// A checkout can change while the payer stays in the same wallet session.
function unchanged(record, fields) {
  const values = fields.map(key => record[key]);
  return () => fields.every((key, index) => record[key] === values[index]);
}

function prepare(options) {
  const { wallet, client, getWalletBalance, payer, order, destination, source, allowSourceChain,
    isCurrent: hostCurrent } = options;
  const terms = parseFundingOrder(order, 'usdc');
  const { chain, token, amount, gasReserve, expiresAt } = source ?? {};
  const targetId = destination?.id;
  const sourceId = chain?.id;
  const pegged = sourceId === 56;
  const from = pegged ? binancePeg : markets.find(m => m.network === 'eip155:' + sourceId);
  if (!terms || !from || !Number.isSafeInteger(targetId) || !Number.isSafeInteger(sourceId) ||
      terms.to.network !== 'eip155:' + targetId || !Number.isSafeInteger(expiresAt) ||
      typeof payer !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(payer) || payer === native ||
      !positive(amount) || !positive(gasReserve) ||
      !(token === 'native' || (token === 'USDC' && from !== terms.to))) return;

  // The invoice selects the payment network even when the wallet is on the source.
  const { asset, decimals, network, accountId: sourceAccount } = source;
  // The payer can hold the pegged input on BNB Smart Chain, never as the payment asset.
  if (pegged && (targetId !== 8453 || token !== 'USDC' || asset === undefined || decimals !== 18)) return;
  if (order.decimals !== undefined && order.decimals !== 6) return;
  if (order.status !== undefined && order.status !== 'open') return;
  if (order.reviewId !== undefined && (typeof order.reviewId !== 'string' || !order.reviewId.trim())) return;
  if (source.reviewId !== undefined && source.reviewId !== order.reviewId) return;
  if (sourceAccount !== undefined && sourceAccount !== terms.accountId) return;
  for (const owner of [order.payer, source.payer]) {
    if (owner !== undefined && (typeof owner !== 'string' || owner.toLowerCase() !== payer.toLowerCase())) return;
  }
  const expected = token === 'USDC' ? from.asset : native;
  if (network !== undefined && network !== from.network) return;
  if (asset !== undefined && (typeof asset !== 'string' || asset.toLowerCase() !== expected)) return;
  const inputDecimals = token === 'native' || pegged ? 18 : 6;
  if (decimals !== undefined && decimals !== inputDecimals) return;
  const connectedId = wallet?.getChain?.()?.id;
  if (connectedId !== targetId && (allowSourceChain !== true || connectedId !== sourceId ||
      token !== 'USDC' || asset === undefined || decimals === undefined)) return;

  const deadline = Math.min(order.expiresAt, expiresAt);
  const { accountId, to } = terms;
  const sameOptions = unchanged(options, ['wallet', 'payer', 'order', 'source', 'destination', 'client',
    'getWalletBalance', 'allowSourceChain', 'mobileWallet', 'isCurrent']);
  const shared = ['accountId', 'payer', 'reviewId', 'network', 'asset', 'amount', 'expiresAt'];
  const sameOrder = unchanged(order, [...shared, 'recipient', 'status', 'decimals']);
  const sameSource = unchanged(source, [...shared, 'chain', 'token', 'gasReserve', 'decimals']);
  function current() {
    try {
      return (hostCurrent === undefined || hostCurrent() === true) &&
        sameOptions() && sameOrder() && sameSource() &&
        destination.id === targetId && chain.id === sourceId &&
        wallet.getChain()?.id === connectedId &&
        wallet.getAccount()?.address?.toLowerCase() === payer.toLowerCase();
    } catch { return false; }
  }

  async function read(signal) {
    const validUntil = Math.min(deadline, Date.now() + 15000);
    function check() {
      if (signal?.aborted || Date.now() >= validUntil || !current()) {
        throw new Error('Refresh the wallet and checkout');
      }
    }

    async function balance(network, market, asset) {
      check();
      const request = { client, chain: network, address: payer };
      if (asset !== native) request.tokenAddress = asset;
      const result = await getWalletBalance(request);
      check();
      const sourceBnb = market === binancePeg;
      const expectedDecimals = asset === native || sourceBnb ? 18 : 6;
      if (result.chainId !== network.id || result.decimals !== expectedDecimals ||
          (sourceBnb && result.symbol !== undefined && result.symbol !== (asset === native ? 'BNB' : 'USDC')) ||
          result.tokenAddress?.toLowerCase() !== (asset === native ? sdkNative : asset) ||
          typeof result.value !== 'bigint' || result.value < 0n || result.value >= (1n << 256n)) {
        throw new Error('Unexpected wallet balance');
      }
      return { accountId, network: market.network, asset, units: result.value.toString() };
    }

    const usdc = await balance(destination, to, to.asset);
    check();
    if (BigInt(usdc.units) >= terms.amount) return { validUntil, usdc };
    const gas = await balance(chain, from, native);
    const input = {
      network: from.network, amount, asset: expected,
      gas: { ...gas, requiredUnits: gasReserve }
    };
    if (token === 'USDC') {
      input.usdc = await balance(chain, from, from.asset);
      input.focusSourceToken = true;
      if (pegged) {
        input.decimals = decimals;
        input.usdc.decimals = decimals;
      }
    }
    check();
    return { validUntil, usdc, source: input };
  }
  return { read, deadline, current };
}

export function thirdwebFundingReader(options) {
  return prepare(options)?.read;
}

// Use a dedicated slot. The host destroys it before replacing the order or wallet.
export function mountThirdwebFunding(root, options) {
  const { wallet, mobileWallet } = options;
  const session = prepare(options);
  if (!session || session.deadline <= Date.now() || !session.current() ||
      typeof wallet.subscribe !== 'function') return;

  const stops = [];
  let disposed = false;

  // Older panels do not call isCurrent on activation. Guard direct and
  // wallet links before the event reaches the link, without another RPC.
  const actions = ['click', 'auxclick', 'contextmenu', 'dragstart'];
  const capture = { capture: true };
  let validUntil = 0;
  async function read(signal) {
    const result = await session.read(signal);
    if (!signal.aborted) validUntil = result.validUntil;
    return result;
  }
  function guard(event) {
    const link = event.target.closest?.('a');
    if (!link || link.href === 'https://www.bitpont.com/fees/') return;
    if (!disposed && Date.now() < validUntil && session.current()) return;
    event.preventDefault();
    panel.destroy();
  }
  function onDestroy() {
    disposed = true;
    for (const action of actions) root.removeEventListener(action, guard, capture);
    for (const stop of stops.splice(0)) {
      try { stop(); } catch { /* Continue removing the other listeners. */ }
    }
  }
  const order = { ...options.order, expiresAt: session.deadline };
  const panel = mountUsdcReview(root, order, read, {
    mobileWallet: mobileWallet === 'metamask' || mobileWallet === 'trust' ? mobileWallet : undefined,
    isCurrent: session.current,
    onDestroy
  });
  try {
    for (const action of actions) root.addEventListener(action, guard, capture);
    for (const event of ['accountChanged', 'accountsChanged', 'chainChanged', 'disconnect']) {
      const stop = wallet.subscribe(event, panel.destroy);
      if (typeof stop !== 'function') return panel.destroy();
      // A wallet may emit synchronously while registering the listener.
      if (disposed) {
        stop();
        return;
      }
      stops.push(stop);
    }
    if (session.current() && session.deadline > Date.now()) return panel;
  } catch {
    // An incomplete subscription cannot guard a visible review.
  }
  panel.destroy();
}
