// Only browser navigation. No wallet address, recipient list, signature or amount in a link.
const ROOT = 'https://www.bitpont.com';
const SOURCE = 'https://github.com/bitpont/integrations/tree/main/examples/wallet-actions';

const markets = new Map([
  ['solana', {
    name: 'Solana', wallet: 'Phantom', native: 'SOL', review: 'SOL or SPL · Check the mint and token accounts',
    buy: '/swap/sol/usdc/', sell: '/swap/usdc/sol/', batch: '/treasury/solana-workspace/',
  }],
  ['base', {
    name: 'Base', wallet: 'Rainbow', native: 'ETH', review: 'Local USDC draft · Use the Base Safe workspace to sign',
    buy: '/swap/base/eth/usdc/', sell: '/swap/base/usdc/eth/', batch: '/treasury/base/bulk-payments/',
  }],
  ['bnb', {
    name: 'BNB Chain', wallet: 'Rainbow', native: 'BNB', review: 'Local bridged USDC draft · No transfers on this page',
    buy: '/swap/bnb/bnb/usdc/', sell: '/swap/bnb/usdc/bnb/', batch: '/treasury/bnb/bulk-payments/',
  }],
]);

export const networks = Object.freeze([...markets.keys()]);
export const actions = Object.freeze(['buy', 'sell', 'batch']);
const solanaPairs = new Map([
  ['usdt-usdc', ['USDT', 'USDC']], ['usdc-usdt', ['USDC', 'USDT']],
  ['sol-usdt', ['SOL', 'USDT']], ['usdt-sol', ['USDT', 'SOL']],
]);
const solanaBrowsers = new Map([
  ['Phantom', 'https://phantom.com/ul/browse/'],
  ['Solflare', 'https://solflare.com/ul/v1/browse/'],
  ['Backpack', 'https://backpack.app/ul/v1/browse/'],
]);

export function actionsFor(network) {
  if (!markets.has(network)) throw new RangeError('Unsupported network');
  return network === 'solana' ? ['buy', 'sell', ...solanaPairs.keys(), 'batch'] : [...actions];
}

export function walletsFor(network) {
  if (!markets.has(network)) throw new RangeError('Unsupported network');
  return network === 'solana' ? [...solanaBrowsers.keys()] : [markets.get(network).wallet];
}

/** Present both links and let the user choose. For another host, replace SOURCE with its public origin. */
export function walletAction(network, action, wallet = markets.get(network)?.wallet) {
  const market = markets.get(network);
  if (!actionsFor(network).includes(action) || !walletsFor(network).includes(wallet)) {
    throw new RangeError('Unsupported action or wallet');
  }
  const {name, native, review} = market;
  const pair = solanaPairs.get(action);
  const url = ROOT + (pair ? '/swap/' + pair.join('/').toLowerCase() + '/' : market[action]);
  const encoded = encodeURIComponent(url);
  const mobile = network === 'solana'
    ? solanaBrowsers.get(wallet) + encoded + '?ref=' + encodeURIComponent(SOURCE)
    : 'https://rainbow.me/dapp?url=' + encoded;
  const title = pair ? pair.join(' → ') : action === 'batch' ? (network === 'solana' ? 'Mass send' : 'Payment draft') : action === 'buy' ? native + ' → USDC' : 'USDC → ' + native;
  return {network, name, action, title, wallet, mobile, url, review};
}
