// Read-only glue for thirdweb/wallets getWalletBalance and mountUsdcReview.
// The host supplies its configured client, trusted chains and verified payer.
import { markets, parseFundingOrder } from './funding.mjs';
import { mountUsdcReview } from './source-panel.mjs';

const native = '0x' + '0'.repeat(40);
const sdkNative = '0x' + 'e'.repeat(40);
const positive = s => typeof s === 'string' && /^[1-9]\d{0,77}$/.test(s) && BigInt(s) < (1n << 256n);

function prepare({ wallet, client, getWalletBalance, payer, order, destination, source, allowSourceChain }) {
  const terms = parseFundingOrder(order, 'usdc');
  const { chain, token, amount, gasReserve, expiresAt } = source ?? {};
  const from = markets.find(m => m.network === 'eip155:' + chain?.id);
  const targetId = destination?.id;
  const sourceId = chain?.id;
  if (!terms || !from || !Number.isSafeInteger(targetId) || !Number.isSafeInteger(sourceId) ||
      terms.to.network !== 'eip155:' + targetId || !Number.isSafeInteger(expiresAt) ||
      typeof payer !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(payer) || payer === native ||
      !positive(amount) || !positive(gasReserve) ||
      !(token === 'native' || (token === 'USDC' && from !== terms.to))) return;

  // The invoice selects the payment network even when the wallet is on the source.
  const { asset, decimals, network, accountId: sourceAccount, payer: sourcePayer } = source;
  if (sourceAccount !== undefined && sourceAccount !== terms.accountId) return;
  if (sourcePayer !== undefined && (typeof sourcePayer !== 'string' ||
      sourcePayer.toLowerCase() !== payer.toLowerCase())) return;
  const expected = token === 'USDC' ? from.asset : native;
  if (network !== undefined && network !== from.network) return;
  if (asset !== undefined && (typeof asset !== 'string' || asset.toLowerCase() !== expected)) return;
  if (decimals !== undefined && decimals !== (token === 'USDC' ? 6 : 18)) return;
  const connectedId = wallet?.getChain?.()?.id;
  if (connectedId !== targetId && (allowSourceChain !== true || connectedId !== sourceId ||
      token !== 'USDC' || asset === undefined || decimals === undefined)) return;

  const deadline = Math.min(order.expiresAt, expiresAt);
  const { accountId, to } = terms;
  function current() {
    return order.accountId === accountId && source.accountId === sourceAccount && source.payer === sourcePayer &&
      destination.id === targetId && chain.id === sourceId &&
      wallet.getChain()?.id === connectedId &&
      wallet.getAccount()?.address?.toLowerCase() === payer.toLowerCase();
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
      if (result.chainId !== network.id || result.decimals !== (asset === native ? 18 : 6) ||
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
    if (token === 'USDC') input.usdc = await balance(chain, from, from.asset);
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
  function onDestroy() {
    disposed = true;
    for (const stop of stops.splice(0)) {
      try { stop(); } catch { /* Continue removing the other listeners. */ }
    }
  }
  const order = { ...options.order, expiresAt: session.deadline };
  const panel = mountUsdcReview(root, order, session.read, {
    mobileWallet: mobileWallet === 'metamask' || mobileWallet === 'trust' ? mobileWallet : undefined,
    isCurrent: session.current,
    onDestroy
  });
  try {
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
