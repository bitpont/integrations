// Optional adapter for a wallet-validated EIP-681 transfer and independent
// checkout terms. No QR scanning, network calls or transaction construction.
import { parseFundingOrder } from './funding.mjs';

export function erc20PaymentOrder(uri, checkout) {
  if (typeof uri !== 'string' || uri.length > 512 || /[\x00-\x20\x7f#]/.test(uri)) return;
  const terms = parseFundingOrder(checkout, 'usdc');
  if (!terms || !terms.to.network.startsWith('eip155:') || checkout.expiresAt <= Date.now()) return;

  // Explicit chain and canonical integer units only. No ETH value, extra
  // arguments, alternate methods, redirects or name resolution.
  const match = /^ethereum:(?:pay-)?(0x[0-9a-fA-F]{40})@([1-9]\d*)\/transfer\?(.+)$/.exec(uri);
  if (!match || match[1].toLowerCase() !== terms.to.asset ||
      'eip155:' + match[2] !== terms.to.network) return;
  const args = match[3].split('&');
  if (args.length !== 2) return;
  const { recipient, amount, accountId, expiresAt } = checkout;
  if (typeof recipient !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(recipient) ||
      /^0x0+$/.test(recipient) || !args.includes('uint256=' + amount)) return;
  const payee = args.find(arg => /^address=0x[0-9a-fA-F]{40}$/.test(arg));
  if (payee?.slice(8).toLowerCase() !== recipient.toLowerCase()) return;
  return { network: terms.to.network, asset: terms.to.asset, amount, accountId, expiresAt };
}
