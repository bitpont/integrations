// Use the exact entry chosen in an existing mipd wallet picker. Never inspect
// window.ethereum, select by a wallet's self-reported name, or request access.
import { binancePeg, markets, parseFundingOrder, reviewUsdcSource } from './funding.mjs';
import { mountUsdcReview } from './source-panel.mjs';

const base = markets.find(m => m.network === 'eip155:8453');
// Limit the picker to reviewed networks with the same payer as Base.
const sourceChains = new Map([
  ['base-eth', 8453], ['ethereum-usdc', 1], ['arbitrum-usdc', 42161], ['optimism-usdc', 10],
  ['avalanche-usdc', 43114], ['polygon-usdc', 137], ['bnb-usdc', 56]
]);
const native = '0x' + '0'.repeat(40);
const events = ['accountsChanged', 'chainChanged', 'disconnect'];
const positive = s => typeof s === 'string' && /^[1-9]\d{0,77}$/.test(s) && BigInt(s) < 2n ** 256n;

function quantity(value) {
  if (typeof value !== 'string' || !/^0x(0|[1-9a-f][0-9a-f]{0,63})$/i.test(value)) {
    throw new Error('Invalid RPC quantity');
  }
  return BigInt(value);
}

const common = ['network', 'amount', 'asset', 'accountId', 'reviewId', 'payer', 'expiresAt'];
const orderFields = [...common, 'decimals', 'recipient', 'checkoutId', 'status'];
function unchanged(record, fields) {
  const values = fields.map(key => record[key]);
  return () => fields.every((key, index) => record[key] === values[index]);
}

// Shared by the selected wallet and the standalone Coinbase checkout.
// The host can replace an invoice without changing the connected wallet.
export function mountCurrentReview(root, initial, read, options = {}) {
  if (initial.status !== undefined && initial.status !== 'open') return;
  const sameOrder = unchanged(initial, orderFields);
  const current = options.isCurrent;
  function isCurrent() {
    try {
      return options.isCurrent === current && (current === undefined || current() === true) && sameOrder();
    } catch { return false; }
  }
  if (!isCurrent()) return;

  // Older panels ignore isCurrent. Guard the link in the capture phase.
  const actions = ['click', 'auxclick', 'contextmenu', 'dragstart'];
  let validUntil = 0;
  function guard(event) {
    const link = event.target.closest?.('a');
    if (!link || link.href === 'https://www.bitpont.com/fees/') return;
    if (Date.now() < validUntil && isCurrent()) return;
    event.preventDefault();
    panel.destroy();
  }
  const panel = mountUsdcReview(root, initial, async signal => {
    if (!isCurrent()) return;
    const result = await read(signal, isCurrent);
    if (signal.aborted || !isCurrent()) return;
    // Use the panel's own deadline, including individual balance and gas rows.
    // A superseded or aborted request must never extend an existing offer.
    validUntil = reviewUsdcSource(initial, result).validUntil ?? 0;
    return result;
  }, {
    ...options, isCurrent,
    onDestroy() {
      for (const action of actions) root.removeEventListener(action, guard, { capture: true });
      options.onDestroy?.();
    }
  });
  for (const action of actions) root.addEventListener(action, guard, { capture: true });
  return panel;
}

export function mountMipdFunding(root, options) {
  return mountMipdReview(root, options, mountCurrentReview);
}

// Use a separate export so an older adapter cannot silently ignore a
// checkout's invoice checks when a host updates only some example files.
export function mountMipdReview(root, options, mountReview, connection = options) {
  const { store, selected, payer, accountId: connectedId, order, source, baseRpc } = options;
  const request = { ...order };
  const terms = parseFundingOrder(request, 'usdc');
  const { kind, amount, gas, reserveWei, expiresAt } = source ?? {};
  const chain = sourceChains.get(kind);
  if (chain === undefined) return;
  const from = chain === 56 ? binancePeg : markets.find(m => m.network === 'eip155:' + chain);
  if (!from) return;
  const bridge = from !== base;
  // A previous USDC estimate can survive a switch to an ETH swap.
  // Validate supplied metadata before subscribing or reading either provider.
  const { network, decimals, asset } = source;
  const expectedAsset = bridge ? from.asset : native;
  if (network !== undefined && network !== from.network) return;
  if (request.decimals !== undefined && request.decimals !== 6) return;
  if (decimals !== undefined && decimals !== (bridge && from !== binancePeg ? 6 : 18)) return;
  if (asset !== undefined && (typeof asset !== 'string' || asset.toLowerCase() !== expectedAsset)) return;
  // The same address can be used across sessions or successive invoices.
  // Never relabel a previous selection or gas estimate with the current order.
  if (connectedId !== undefined && connectedId !== request.accountId) return;
  for (const estimate of [source, gas]) {
    if (estimate?.accountId !== undefined && estimate.accountId !== request.accountId) return;
    if (estimate?.reviewId !== undefined && (typeof request.reviewId !== 'string' ||
        !request.reviewId.trim() || estimate.reviewId !== request.reviewId)) return;
  }
  const wallet = selected?.provider;
  const destination = bridge ? baseRpc : wallet;
  if (terms?.to !== base || (request.status !== undefined && request.status !== 'open') ||
      typeof payer !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(payer) || payer === native ||
      !positive(amount) || !Number.isSafeInteger(expiresAt) ||
      typeof store?.getProviders !== 'function' || typeof store.subscribe !== 'function' ||
      !store.getProviders().includes(selected) || typeof wallet?.request !== 'function' ||
      typeof wallet.on !== 'function' || typeof wallet.removeListener !== 'function' ||
      typeof destination?.request !== 'function' || (bridge && destination === wallet)) return;

  const owner = payer.toLowerCase();
  for (const record of [order, source]) {
    if (record.payer !== undefined && (typeof record.payer !== 'string' || record.payer.toLowerCase() !== owner)) return;
  }
  let deadline = Math.min(request.expiresAt, expiresAt);
  let requiredUnits = reserveWei;
  if (from.native === 'ETH') {
    if (gas !== undefined) return;
  } else {
    // An ETH estimate cannot price an AVAX, POL or BNB reserve. Require a new
    // estimate for this payer and network, plus complete token metadata.
    if (reserveWei !== undefined || network === undefined || asset === undefined || decimals === undefined ||
        gas?.network !== from.network || gas.symbol !== from.native ||
        (gas.decimals !== undefined && gas.decimals !== 18) ||
        (gas.asset !== undefined && gas.asset !== native) ||
        typeof gas.payer !== 'string' || gas.payer.toLowerCase() !== owner ||
        !Number.isSafeInteger(gas.expiresAt)) return;
    requiredUnits = gas.units;
    deadline = Math.min(deadline, gas.expiresAt);
  }
  if (!positive(requiredUnits) || deadline <= Date.now()) return;
  request.expiresAt = deadline;
  const { accountId } = terms;

  // A checkout may be replaced while a merchant or provider read is pending.
  const sameOrder = unchanged(order, orderFields);
  const sameSource = unchanged(source, [...common, 'kind', 'decimals', 'reserveWei', 'gas']);
  const sameGas = gas && unchanged(gas, [...common, 'symbol', 'units', 'decimals']);
  const current = connection.isCurrent;
  // Coinbase may pass a separate, authoritative projection instead of wallet.order.
  const usesInitial = connection.order === order;
  function isCurrent() {
    return connection.isCurrent === current && (current === undefined || current() === true) &&
      options.order === order && (!usesInitial || connection.order === order) &&
      connection.selected === selected && connection.store === store &&
      selected.provider === wallet && store.getProviders().includes(selected) &&
      (!bridge || connection.baseRpc === baseRpc) &&
      connection.accountId === connectedId && connection.payer === payer &&
      connection.source === source && sameOrder() && sameSource() && (!sameGas || sameGas());
  }

  async function read(signal) {
    let validUntil = Math.min(deadline, Date.now() + 15000);
    function check() {
      if (signal.aborted || Date.now() >= validUntil || !isCurrent()) throw new Error('Refresh the wallet selection');
    }
    async function rpc(provider, method, params = []) {
      check();
      const result = await provider.request({ method, params });
      check();
      return result;
    }
    async function verify() {
      const accounts = await rpc(wallet, 'eth_accounts');
      if (!Array.isArray(accounts) || typeof accounts[0] !== 'string' || accounts[0].toLowerCase() !== owner ||
          quantity(await rpc(wallet, 'eth_chainId')) !== BigInt(chain) ||
          (bridge && await rpc(destination, 'eth_chainId') !== '0x2105')) {
        throw new Error('Check the payer and networks');
      }
    }
    async function block(provider) {
      const head = await rpc(provider, 'eth_getBlockByNumber', ['latest', false]);
      const time = Number(quantity(head.timestamp)) * 1000;
      if (!quantity(head.number) || !Number.isSafeInteger(time) || time > Date.now() + 5000) {
        throw new Error('Invalid block');
      }
      validUntil = Math.min(validUntil, time + 30000);
      check();
      return head.number;
    }
    async function usdc(provider, market, height) {
      if (market === binancePeg) {
        // Binance-Peg USDC uses 18 decimals. Read decimals() at the same block as balanceOf.
        const precision = await rpc(provider, 'eth_call', [{ to: market.asset, data: '0x313ce567' }, height]);
        if (precision !== '0x' + '12'.padStart(64, '0')) throw new Error('Invalid Binance-Peg USDC precision');
      }
      const data = '0x70a08231' + owner.slice(2).padStart(64, '0'); // balanceOf(address)
      const value = await rpc(provider, 'eth_call', [{ to: market.asset, data }, height]);
      if (typeof value !== 'string' || !/^0x[0-9a-f]{64}$/i.test(value)) throw new Error('Invalid USDC result');
      return { accountId, network: market.network, asset: market.asset, units: String(BigInt(value)) };
    }

    await verify();
    const height = await block(destination);
    const snapshot = { usdc: await usdc(destination, base, height) };
    if (BigInt(snapshot.usdc.units) < terms.amount) {
      const tag = bridge ? await block(wallet) : height;
      const balance = quantity(await rpc(wallet, 'eth_getBalance', [owner, tag]));
      snapshot.source = {
        network: from.network, asset: expectedAsset, amount,
        focusSourceToken: from.native !== 'ETH',
        gas: { accountId, network: from.network, asset: native, units: String(balance), requiredUnits }
      };
      if (bridge) snapshot.source.usdc = await usdc(wallet, from, tag);
      if (from === binancePeg) {
        snapshot.source.decimals = decimals;
        snapshot.source.usdc.decimals = decimals;
      }
    }
    await verify();
    return { ...snapshot, validUntil };
  }

  let unsubscribe, disposed = false;
  const attached = [];
  const panel = mountReview(root, request, read, {
    isCurrent,
    onDestroy() {
      disposed = true;
      try { unsubscribe?.(); } catch { /* Continue removing provider listeners. */ }
      for (const [provider, event] of attached) {
        try { provider.removeListener(event, panel.destroy); } catch { /* Continue cleanup. */ }
      }
    }
  });
  if (!panel) return;
  try {
    unsubscribe = store.subscribe(entries => {
      if (!entries.includes(selected) || selected.provider !== wallet) panel.destroy();
    });
    // A wallet or picker can invalidate the selection during registration.
    // Wait for on() to finish before removing the listener it may just have added.
    if (disposed) {
      unsubscribe();
      return;
    }
    if (typeof unsubscribe !== 'function') return panel.destroy();
    function watch(provider, event) {
      if (disposed) return;
      try {
        provider.on(event, panel.destroy);
      } finally {
        if (disposed) provider.removeListener(event, panel.destroy);
        else attached.push([provider, event]);
      }
    }
    for (const event of events) watch(wallet, event);
    if (bridge && typeof destination.on === 'function' && typeof destination.removeListener === 'function') {
      watch(destination, 'chainChanged');
      watch(destination, 'disconnect');
    }
  } catch {
    panel.destroy();
    return;
  }
  if (!disposed) return panel;
}
