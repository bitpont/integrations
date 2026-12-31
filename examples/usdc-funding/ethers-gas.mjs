// Read-only ethers v6 adapter for a verified USDC payment with payer-funded gas.
// The app supplies the user's selected EIP-1193 wallet and a trusted source RPC.
import { BrowserProvider, Contract, ZeroAddress, getAddress } from 'ethers';
import { markets, parseFundingOrder } from './funding.mjs';
import { mountGasReview } from './source-panel.mjs';

const abi = ['function balanceOf(address) view returns (uint256)'];
const positive = s => typeof s === 'string' && /^[1-9]\d{0,77}$/.test(s) && BigInt(s) < (1n << 256n);
const events = ['accountsChanged', 'chainChanged', 'disconnect'];

// Monitor only the local checkout terms used by this review. A merchant may
// refresh an estimate in place without a change to the connected wallet.
function unchanged(record, fields) {
  const values = fields.map(key => record[key]);
  return () => fields.every((key, index) => record[key] === values[index]);
}

export function mountEthersGas(root, options) {
  const { wallet, payer, order, gas, source, mobileWallet, isCurrent: hostCurrent } = options;
  const request = { ...order };
  const terms = parseFundingOrder(request, 'gas');
  const { provider, chainId, token, amount, reserveWei, expiresAt } = source ?? {};
  const { requiredWei, expiresAt: gasDeadline } = gas ?? {};
  if (!Number.isSafeInteger(chainId)) return;
  const from = markets.find(m => m.network === 'eip155:' + chainId);
  if (!terms || from?.native !== 'ETH' || from === terms.to ||
      !['USDC', 'ETH'].includes(token) || !positive(amount) || !positive(reserveWei) ||
      gas?.paidBy !== 'payer' || gas.accountId !== terms.accountId || gas.network !== terms.to.network ||
      gas.amount !== request.amount || !positive(requiredWei) || !Number.isSafeInteger(gasDeadline) ||
      !Number.isSafeInteger(expiresAt) || !provider || typeof wallet?.request !== 'function' ||
      typeof wallet.on !== 'function' || typeof wallet.removeListener !== 'function' ||
      typeof payer !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(payer) || payer === ZeroAddress) return;

  // An older host may supply only a chain ID and ticker. Never reinterpret
  // a more specific selection as a different token or payer session.
  const { network, accountId: sourceAccount, asset, decimals, focusSourceToken } = source;
  const inputAsset = token === 'ETH' ? ZeroAddress : from.asset;
  if (network !== undefined && network !== from.network) return;
  if (sourceAccount !== undefined && sourceAccount !== terms.accountId) return;
  if (asset !== undefined && (typeof asset !== 'string' || asset.toLowerCase() !== inputAsset)) return;
  if (decimals !== undefined && decimals !== (token === 'ETH' ? 18 : 6)) return;

  const deadline = Math.min(request.expiresAt, expiresAt, gasDeadline);
  if (deadline <= Date.now()) return;
  let owner;
  try { owner = getAddress(payer); } catch { return; }
  if (gas.decimals !== undefined && gas.decimals !== 18) return;
  if (order.status !== undefined && order.status !== 'open') return;
  if (order.reviewId !== undefined && (typeof order.reviewId !== 'string' || !order.reviewId.trim())) return;
  if (gas.recipient !== undefined && (typeof gas.recipient !== 'string' ||
      !/^0x[0-9a-fA-F]{40}$/.test(gas.recipient) || gas.recipient === ZeroAddress ||
      typeof order.recipient !== 'string' || gas.recipient.toLowerCase() !== order.recipient.toLowerCase())) return;
  for (const record of [order, gas, source]) {
    if (record.payer !== undefined && (typeof record.payer !== 'string' ||
        record.payer.toLowerCase() !== owner.toLowerCase())) return;
    if (record.reviewId !== undefined && record.reviewId !== order.reviewId) return;
  }
  const { to, accountId } = terms;
  const targetId = Number(to.network.slice('eip155:'.length));
  if (gas.chainId !== undefined && gas.chainId !== targetId) return;

  const shared = ['network', 'chainId', 'amount', 'accountId', 'payer', 'reviewId', 'expiresAt'];
  const sameOrder = unchanged(order, [...shared, 'asset', 'recipient', 'status', 'decimals']);
  const sameGas = unchanged(gas, [...shared, 'paidBy', 'requiredWei', 'recipient', 'decimals']);
  const sameSource = unchanged(source, [
    ...shared, 'provider', 'token', 'asset', 'decimals', 'reserveWei', 'focusSourceToken'
  ]);
  let disposed = false;
  function isCurrent() {
    try {
      return !disposed && options.isCurrent === hostCurrent &&
        (hostCurrent === undefined || hostCurrent() === true) &&
        options.order === order && options.gas === gas && options.source === source &&
        options.wallet === wallet && options.payer === payer && options.mobileWallet === mobileWallet &&
        sameOrder() && sameGas() && sameSource();
    } catch { return false; }
  }
  if (!isCurrent()) return;

  let marketCurrent = () => false;
  let marketDeadline = 0;
  async function read(signal) {
    const started = Date.now();
    const tick = performance.now();
    let validUntil = Math.min(deadline, started + 15000);
    function fresh() {
      const now = Date.now();
      return now >= started && now < validUntil && performance.now() - tick < validUntil - started;
    }
    function check() {
      if (signal.aborted || !fresh() || !isCurrent()) throw new Error('Refresh the funding review');
    }
    function row(market, asset, value) {
      check();
      if (typeof value !== 'bigint' || value < 0n || value >= (1n << 256n)) {
        throw new Error('Invalid balance');
      }
      return { accountId, network: market.network, asset, units: String(value) };
    }
    async function verifyChain(rpc, id) {
      check();
      const chain = await rpc.send('eth_chainId', []);
      check();
      if (chain !== '0x' + id.toString(16) ||
          (await rpc.getNetwork()).chainId !== BigInt(id)) throw new Error('Check the RPC network');
      check();
    }
    async function verifyWallet() {
      await verifyChain(destination, targetId);
      check();
      const accounts = await destination.send('eth_accounts', []);
      check();
      if (!Array.isArray(accounts) || getAddress(accounts[0]) !== owner) throw new Error('Check the payer');
    }
    async function block(rpc) {
      check();
      const head = await rpc.send('eth_getBlockByNumber', ['latest', false]);
      const quantity = value => typeof value === 'string' && /^0x[1-9a-f][0-9a-f]{0,13}$/i.test(value)
        ? Number(value) : NaN;
      const height = quantity(head?.number);
      const time = quantity(head?.timestamp) * 1000;
      if (!Number.isSafeInteger(height) || !Number.isSafeInteger(time) || time > Date.now() + 5000) {
        throw new Error('Check the latest block');
      }
      validUntil = Math.min(validUntil, time + 30000);
      check();
      return height;
    }
    async function usdc(rpc, market, blockTag) {
      check();
      const contract = new Contract(market.asset, abi, rpc);
      return row(market, market.asset, await contract.balanceOf(owner, { blockTag }));
    }
    async function eth(rpc, market, blockTag, requiredWei) {
      check();
      return { ...row(market, ZeroAddress, await rpc.getBalance(owner, blockTag)), requiredWei };
    }

    check();
    const destination = new BrowserProvider(wallet, targetId, { cacheTimeout: -1 });
    try {
      await verifyWallet();
      const height = await block(destination);
      const snapshot = { usdc: await usdc(destination, to, height) };
      if (BigInt(snapshot.usdc.units) >= terms.amount) {
        snapshot.gas = await eth(destination, to, height, requiredWei);
        if (BigInt(snapshot.gas.units) < BigInt(requiredWei)) {
          await verifyWallet();
          await verifyChain(provider, chainId);
          const sourceBlock = await block(provider);
          const input = {
            network: from.network, amount, asset: inputAsset, focusSourceToken,
            gas: await eth(provider, from, sourceBlock, reserveWei)
          };
          if (token === 'USDC') input.usdc = await usdc(provider, from, sourceBlock);
          await verifyChain(provider, chainId);
          snapshot.source = input;
        }
      }
      await verifyWallet();
      check();
      marketCurrent = fresh;
      marketDeadline = validUntil;
      return { ...snapshot, validUntil };
    } finally {
      destination.destroy();
    }
  }

  // Older panels do not consult isCurrent on link activation. Capture the
  // event before navigation. A menu or drag can expose a market URL without
  // a click, even when the browser has delayed the panel's expiry timer.
  const actions = ['click', 'auxclick', 'contextmenu', 'dragstart'];
  function guard(event) {
    const link = event.target.closest?.('a');
    if (!link || link.href === 'https://www.bitpont.com/fees/') return;
    if (!isCurrent()) {
      event.preventDefault();
      panel.destroy();
    } else if (!marketCurrent()) {
      event.preventDefault();
      // The panel already shows an expiry prompt on ordinary late clicks.
      const click = event.type === 'click' || event.type === 'auxclick';
      if (!click || Date.now() < marketDeadline) panel.invalidate();
    }
  }
  function cleanup() {
    disposed = true;
    for (const action of actions) root.removeEventListener(action, guard, true);
    for (const event of events) {
      try { wallet.removeListener(event, panel.destroy); } catch { /* Continue removing the others. */ }
    }
  }
  // Expire the panel even while a wallet or source RPC is still pending.
  request.expiresAt = deadline;
  const panel = mountGasReview(root, request, read, { mobileWallet, isCurrent, onDestroy: cleanup });
  try {
    for (const action of actions) root.addEventListener(action, guard, true);
    for (const event of events) {
      wallet.on(event, panel.destroy);
      if (disposed) break;
    }
    if (isCurrent() && Date.now() < deadline) return panel;
  } catch {
    // An incomplete subscription cannot guard a visible review.
  }
  // A wallet may signal a change synchronously before attaching the handler.
  if (disposed) cleanup();
  else panel.destroy();
}
