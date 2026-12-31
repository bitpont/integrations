// Public balances only. The checkout already knows the payer and has verified
// the request. Never request accounts, change networks or start a payment here.
import { getConnection, getPublicClient, watchConnection } from '@wagmi/core';
import { erc20Abi } from 'viem';
import { binancePeg, markets, parseFundingOrder, reviewX402 } from './funding.mjs';
import { mountUsdcReview } from './source-panel.mjs';

const maxBlockAgeMs = 30_000;
const maxFutureBlockMs = 5_000;
const native = '0x' + '0'.repeat(40);
const positive = s => typeof s === 'string' && /^[1-9]\d{0,77}$/.test(s) && BigInt(s) < (1n << 256n);

// A preview-only x402 v2 client supplies its original, selected offer. The
// checkout independently verifies the resource, recipient and payment terms.
export function wagmiX402Order(context, invoice) {
  const terms = parseFundingOrder(invoice, 'usdc');
  if (!terms || !terms.to.network.startsWith('eip155:') || invoice.expiresAt <= Date.now()) return;
  if (invoice.decimals !== undefined && invoice.decimals !== 6) return;
  if (invoice.status !== undefined && invoice.status !== 'open') return;
  const { resourceUrl, recipient, amount, accountId, expiresAt } = invoice;
  if (typeof resourceUrl !== 'string' || resourceUrl !== context?.paymentRequired?.resource?.url ||
      !URL.canParse(resourceUrl) || typeof recipient !== 'string' ||
      !/^0x[0-9a-fA-F]{40}$/.test(recipient) || recipient === native) return;
  const url = new URL(resourceUrl);
  if (url.protocol !== 'https:' || url.username || url.password || url.hash) return;

  // Without a balance, reviewX402 validates the original offer and returns
  // its market only. Actual balances come from the connected wallet below.
  const { market } = reviewX402(context);
  const selected = context.selectedRequirements;
  if (market !== terms.to || selected.amount !== amount ||
      selected.payTo.toLowerCase() !== recipient.toLowerCase()) return;
  return { network: market.network, asset: market.asset, amount, accountId, expiresAt };
}

export function mountWagmiFunding(root, options) {
  const { config, payer, order, source, mobileWallet, allowSourceChain, isCurrent: hostCurrent } = options;
  const request = { ...order };
  const terms = parseFundingOrder(request, 'usdc');
  const { chainId, token, amount, gasReserve, expiresAt } = source ?? {};
  const pegged = chainId === 56;
  const from = pegged ? binancePeg : markets.find(m => m.network === 'eip155:' + chainId);
  const wallet = getConnection(config);
  // The invoice selects the destination even when the wallet is on the source.
  const targetId = Number(terms?.to.network.split(':')[1]);
  const connectedId = wallet.chainId;
  const uid = wallet.connector?.uid;
  if (!terms || !from || !Number.isSafeInteger(chainId) || !Number.isSafeInteger(targetId) ||
      terms.to.network !== 'eip155:' + targetId || !Number.isSafeInteger(expiresAt) ||
      !positive(amount) || !positive(gasReserve) || !uid ||
      typeof payer !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(payer) || payer === native ||
      !(token === 'native' || (token === 'USDC' && from !== terms.to))) return;

  // Check metadata even after the shopper switches back to the payment network.
  const { asset, decimals } = source;
  // A pegged input needs explicit source metadata even when connected to Base.
  // Never treat it as a payment asset or the BNB gas balance as a swap input.
  if (pegged && (targetId !== 8453 || token !== 'USDC' || asset === undefined || decimals !== 18)) return;
  if (order.decimals !== undefined && order.decimals !== 6) return;
  if (order.status !== undefined && order.status !== 'open') return;
  if (order.reviewId !== undefined && (typeof order.reviewId !== 'string' || !order.reviewId.trim())) return;
  if (source.reviewId !== undefined && source.reviewId !== order.reviewId) return;
  for (const owner of [order.payer, source.payer]) {
    if (owner !== undefined && (typeof owner !== 'string' || owner.toLowerCase() !== payer.toLowerCase())) return;
  }
  if (source.network !== undefined && source.network !== from.network) return;
  if (source.accountId !== undefined && source.accountId !== terms.accountId) return;
  const expected = token === 'USDC' ? from.asset : native;
  if (asset !== undefined && (typeof asset !== 'string' || asset.toLowerCase() !== expected)) return;
  const inputDecimals = token === 'native' || pegged ? 18 : 6;
  if (decimals !== undefined && decimals !== inputDecimals) return;
  if (connectedId !== targetId && (allowSourceChain !== true || connectedId !== chainId ||
      token !== 'USDC' || asset === undefined || decimals === undefined)) return;

  const { to, accountId } = terms;
  const deadline = Math.min(request.expiresAt, expiresAt);
  request.expiresAt = deadline;
  function matches(current) {
    return current.status === 'connected' && current.connector?.uid === uid &&
      current.chainId === connectedId && current.address?.toLowerCase() === payer.toLowerCase();
  }
  if (!matches(wallet) || deadline <= Date.now() ||
      !config.chains.some(c => c.id === chainId) || !config.chains.some(c => c.id === targetId)) return;

  // A checkout can refresh an estimate or invoice without a connection event.
  function unchanged(record, fields) {
    const values = fields.map(key => record[key]);
    return () => fields.every((key, index) => record[key] === values[index]);
  }
  const sameOptions = unchanged(options, [
    'config', 'payer', 'order', 'source', 'mobileWallet', 'allowSourceChain', 'isCurrent'
  ]);
  const shared = ['network', 'chainId', 'asset', 'amount', 'accountId', 'expiresAt', 'reviewId', 'payer'];
  const sameOrder = unchanged(order, [...shared, 'recipient', 'resourceUrl', 'status', 'decimals']);
  const sameSource = unchanged(source, [...shared, 'token', 'gasReserve', 'decimals']);
  let disposed = false;
  function isCurrent() {
    try {
      return !disposed && (hostCurrent === undefined || hostCurrent() === true) &&
        sameOptions() && sameOrder() && sameSource() && matches(getConnection(config));
    } catch { return false; }
  }
  if (!isCurrent()) return;

  let marketDeadline = 0;
  async function read(signal) {
    let validUntil = Math.min(deadline, Date.now() + 15000);
    function check() {
      if (signal.aborted || Date.now() >= validUntil || !isCurrent()) {
        throw new Error('Refresh the wallet and checkout');
      }
    }

    // One block per network, including both balances for a local swap.
    async function atBlock(id, market) {
      check();
      const client = getPublicClient(config, { chainId: id });
      // The public RPC can change networks without a wallet connection event.
      async function verifyChain() {
        check();
        if (client?.chain?.id !== id || await client.getChainId() !== id) {
          throw new Error('Incorrect RPC network');
        }
        check();
      }
      await verifyChain();
      const { number: blockNumber, timestamp } = await client.getBlock({ blockTag: 'latest' });
      const blockTime = typeof timestamp === 'bigint' ? Number(timestamp * 1000n) : NaN;
      if (typeof blockNumber !== 'bigint' || blockNumber <= 0n ||
          !Number.isSafeInteger(blockTime) || blockTime <= 0 || blockTime > Date.now() + maxFutureBlockMs) {
        throw new Error('Invalid public block');
      }
      validUntil = Math.min(validUntil, blockTime + maxBlockAgeMs);
      check();
      async function balance(asset) {
        check();
        if (market === binancePeg && asset === market.asset) {
          const precision = await client.readContract({
            address: market.asset, abi: erc20Abi, functionName: 'decimals', blockNumber
          });
          check();
          if (precision !== 18) throw new Error('Unexpected Binance-Peg USDC precision');
        }
        const value = asset === native
          ? await client.getBalance({ address: payer, blockNumber })
          : await client.readContract({
              address: market.asset, abi: erc20Abi, functionName: 'balanceOf', args: [payer], blockNumber
            });
        check();
        if (typeof value !== 'bigint' || value < 0n || value >= (1n << 256n)) {
          throw new Error('Unexpected balance');
        }
        return { accountId, network: market.network, asset, units: String(value) };
      }
      return { balance, verifyChain };
    }

    const destination = await atBlock(targetId, to);
    const usdc = await destination.balance(to.asset);
    const covered = BigInt(usdc.units) >= terms.amount;
    if (covered || from !== to) await destination.verifyChain();
    if (covered) return { validUntil, usdc };
    const sourceBlock = from === to ? destination : await atBlock(chainId, from);
    const gas = await sourceBlock.balance(native);
    const input = {
      network: from.network, amount, asset: token === 'native' ? native : from.asset,
      gas: { ...gas, requiredUnits: gasReserve }
    };
    if (token === 'USDC') {
      input.usdc = await sourceBlock.balance(from.asset);
      input.focusSourceToken = true;
      if (pegged) {
        input.decimals = decimals;
        input.usdc.decimals = decimals;
      }
    }
    await sourceBlock.verifyChain();
    check();
    marketDeadline = validUntil;
    return { validUntil, usdc, source: input };
  }

  // The standalone panel predates isCurrent. Recheck both the direct and
  // wallet links even when background timers or connection events are late.
  const actions = ['click', 'auxclick', 'contextmenu', 'dragstart'];
  const capture = { capture: true };
  function guard(event) {
    const link = event.target.closest?.('a');
    if (!link || link.href === 'https://www.bitpont.com/fees/') return;
    if (isCurrent()) {
      // Both panel versions handle expiry on click and show a refresh prompt.
      // A context menu or a drag can expose a destination without a click.
      if (event.type === 'click' || event.type === 'auxclick' || Date.now() < marketDeadline) return;
    }
    event.preventDefault();
    panel.destroy();
  }
  let unwatch;
  const panel = mountUsdcReview(root, request, read, {
    mobileWallet: mobileWallet === 'metamask' || mobileWallet === 'trust' ? mobileWallet : undefined,
    isCurrent,
    onDestroy() {
      disposed = true;
      for (const action of actions) root.removeEventListener(action, guard, capture);
      unwatch?.();
    }
  });
  try {
    for (const action of actions) root.addEventListener(action, guard, capture);
    const stop = watchConnection(config, { onChange: panel.destroy });
    if (typeof stop !== 'function') return panel.destroy();
    if (disposed) {
      stop();
      return;
    }
    unwatch = stop;
    if (isCurrent()) return { destroy: panel.destroy };
  } catch {
    // An incomplete subscription cannot protect an active offer.
  }
  panel.destroy();
}
