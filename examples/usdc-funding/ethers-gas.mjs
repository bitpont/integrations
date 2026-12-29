// Read-only ethers v6 adapter for a verified USDC payment with payer-funded gas.
// The app supplies the user's selected EIP-1193 wallet and a trusted source RPC.
import { BrowserProvider, Contract, ZeroAddress, getAddress } from 'ethers';
import { markets, parseFundingOrder } from './funding.mjs';
import { mountGasReview } from './source-panel.mjs';

const abi = ['function balanceOf(address) view returns (uint256)'];
const positive = s => typeof s === 'string' && /^[1-9]\d{0,77}$/.test(s) && BigInt(s) < (1n << 256n);
const events = ['accountsChanged', 'chainChanged', 'disconnect'];

export function mountEthersGas(root, { wallet, payer, order, gas, source, mobileWallet }) {
  const request = { ...order };
  const terms = parseFundingOrder(request, 'gas');
  const { provider, chainId, token, amount, reserveWei, expiresAt } = source ?? {};
  const { requiredWei, expiresAt: gasDeadline } = gas ?? {};
  const from = markets.find(m => m.network === 'eip155:' + chainId);
  if (!terms || from?.native !== 'ETH' || from === terms.to || !Number.isSafeInteger(chainId) ||
      !['USDC', 'ETH'].includes(token) || !positive(amount) || !positive(reserveWei) ||
      gas?.paidBy !== 'payer' || gas.accountId !== terms.accountId || gas.network !== terms.to.network ||
      gas.amount !== request.amount || !positive(requiredWei) || !Number.isSafeInteger(gasDeadline) ||
      !Number.isSafeInteger(expiresAt) || !provider || typeof wallet?.request !== 'function' ||
      typeof wallet.on !== 'function' || typeof wallet.removeListener !== 'function' ||
      typeof payer !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(payer) || payer === ZeroAddress) return;

  const deadline = Math.min(request.expiresAt, expiresAt, gasDeadline);
  if (deadline <= Date.now()) return;
  let owner;
  try { owner = getAddress(payer); } catch { return; }
  const { to, accountId } = terms;
  const targetId = Number(to.network.slice('eip155:'.length));

  async function read(signal) {
    let validUntil = Math.min(deadline, Date.now() + 15000);
    function check() {
      if (signal.aborted || Date.now() >= validUntil) throw new Error('Refresh the funding review');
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
      if (await rpc.send('eth_chainId', []) !== '0x' + id.toString(16) ||
          (await rpc.getNetwork()).chainId !== BigInt(id)) throw new Error('Check the RPC network');
      check();
    }
    async function verifyWallet() {
      await verifyChain(destination, targetId);
      const accounts = await destination.send('eth_accounts', []);
      check();
      if (!Array.isArray(accounts) || getAddress(accounts[0]) !== owner) throw new Error('Check the payer');
    }
    async function block(rpc) {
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
      const contract = new Contract(market.asset, abi, rpc);
      return row(market, market.asset, await contract.balanceOf(owner, { blockTag }));
    }
    async function eth(rpc, market, blockTag, requiredWei) {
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
            network: from.network, amount, asset: token === 'ETH' ? ZeroAddress : from.asset,
            gas: await eth(provider, from, sourceBlock, reserveWei)
          };
          if (token === 'USDC') input.usdc = await usdc(provider, from, sourceBlock);
          await verifyChain(provider, chainId);
          snapshot.source = input;
        }
      }
      await verifyWallet();
      return { ...snapshot, validUntil };
    } finally {
      destination.destroy();
    }
  }

  function cleanup() {
    for (const event of events) wallet.removeListener(event, panel.destroy);
  }
  const panel = mountGasReview(root, request, read, { mobileWallet, onDestroy: cleanup });
  for (const event of events) wallet.on(event, panel.destroy);
  return panel;
}
