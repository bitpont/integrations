// Only browser navigation. No wallet address, recipient list, signature or amount in a link.
const ROOT = 'https://www.bitpont.com';
const SOURCE = 'https://github.com/bitpont/integrations/tree/main/examples/wallet-actions';

const markets = new Map([
  ['solana', {
    name: 'Solana', wallet: 'Phantom', native: 'SOL', review: 'SOL or SPL · Check the mint and token accounts',
    buy: '/swap/sol/usdc/', sell: '/swap/usdc/sol/', batch: '/treasury/solana-bulk-payments/',
  }],
  ['base', {
    name: 'Base', wallet: 'Rainbow', native: 'ETH', review: 'USDC · Requires a Base Safe',
    buy: '/swap/base/eth/usdc/', sell: '/swap/base/usdc/eth/', batch: '/treasury/base/bulk-payments/',
  }],
  ['bnb', {
    name: 'BNB Chain', wallet: 'Rainbow', native: 'BNB', review: 'Bridged USDC · Review each wallet call',
    buy: '/swap/bnb/bnb/usdc/', sell: '/swap/bnb/usdc/bnb/', batch: '/treasury/bnb/bulk-payments/',
  }],
]);

export const networks = Object.freeze([...markets.keys()]);
export const actions = Object.freeze(['buy', 'sell', 'batch']);

/** Present both links and let the user choose. For another host, replace SOURCE with its public origin. */
export function walletAction(network, action) {
  const market = markets.get(network);
  if (!market || !actions.includes(action)) throw new RangeError('Unsupported network or action');
  const {name, wallet, native, review} = market;
  const url = ROOT + market[action];
  const encoded = encodeURIComponent(url);
  const mobile = wallet === 'Phantom'
    ? 'https://phantom.com/ul/browse/' + encoded + '?ref=' + encodeURIComponent(SOURCE)
    : 'https://rainbow.me/dapp?url=' + encoded;
  const title = action === 'batch' ? 'Mass send' : action === 'buy' ? native + ' → USDC' : 'USDC → ' + native;
  return {network, name, action, title, wallet, mobile, url, review};
}
