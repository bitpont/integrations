// Read-only glue for thirdweb/wallets getWalletBalance and mountUsdcReview.
// The host supplies its configured client, trusted chains and verified payer.
import { markets, parseFundingOrder } from './funding.mjs';

const native = '0x' + '0'.repeat(40);
const sdkNative = '0x' + 'e'.repeat(40);
const positive = s => typeof s === 'string' && /^[1-9]\d{0,77}$/.test(s) && BigInt(s) < (1n << 256n);

export function thirdwebFundingReader({ wallet, client, getWalletBalance, payer, order, destination, source }) {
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

  const deadline = Math.min(order.expiresAt, expiresAt);
  const { accountId, to } = terms;
  return async function read(signal) {
    const validUntil = Math.min(deadline, Date.now() + 15000);
    function check() {
      if (signal?.aborted || Date.now() >= validUntil || destination.id !== targetId ||
          chain.id !== sourceId || wallet.getChain()?.id !== targetId ||
          wallet.getAccount()?.address?.toLowerCase() !== payer.toLowerCase()) {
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
      network: from.network, amount, asset: token === 'native' ? native : from.asset,
      gas: { ...gas, requiredUnits: gasReserve }
    };
    if (token === 'USDC') input.usdc = await balance(chain, from, from.asset);
    check();
    return { validUntil, usdc, source: input };
  };
}
