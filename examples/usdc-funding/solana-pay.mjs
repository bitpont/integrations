// Wallet-side example for an already validated Solana Pay transfer request.
// The app supplies trusted checkout terms independently of the QR code.
import { markets, parseFundingOrder } from './funding.mjs';

const solana = markets.find(m => m.native === 'SOL');
const fields = new Set(['amount', 'spl-token', 'reference', 'label', 'message', 'memo']);

// Check the public key encoding locally. The wallet still verifies the payee.
function publicKey(value) {
  if (typeof value !== 'string' || value.length < 32 || value.length > 44) return false;
  const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  let n = 0n;
  for (const char of value) {
    const digit = alphabet.indexOf(char);
    if (digit < 0) return false;
    n = n * 58n + BigInt(digit);
  }
  // Each leading one is a zero byte. References may contain any 32 bytes.
  const zeros = value.length - value.replace(/^1+/, '').length;
  return zeros + (n === 0n ? 0 : Math.ceil(n.toString(16).length / 2)) === 32;
}

export function solanaPayOrder(uri, checkout) {
  if (typeof uri !== 'string' || uri.length > 4096 || /[\x00-\x20\x7f#]/.test(uri) ||
      checkout?.network !== solana.network || checkout.asset !== solana.asset) return;
  const { recipient, amount, accountId, expiresAt } = checkout;
  if (!publicKey(recipient) || recipient === solana.asset || recipient === '1'.repeat(32) ||
      recipient === 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' ||
      !uri.startsWith('solana:' + recipient + '?')) return;

  // Ignore merchant metadata. Reject duplicate funding fields, even encoded ones.
  const query = new URL(uri).searchParams;
  for (const key of query.keys()) if (!fields.has(key)) return;
  const references = query.getAll('reference');
  if (!references.every(publicKey)) return;
  // Two invoices can have the same payee and amount. Compare the full list
  // when the app has independent references, including an explicit empty list.
  if ('references' in checkout) {
    const expected = checkout.references;
    if (!Array.isArray(expected) || expected.length !== references.length ||
        references.some((key, index) => key !== expected[index])) return;
  }
  const mints = query.getAll('spl-token');
  const amounts = query.getAll('amount');
  if (mints.length !== 1 || mints[0] !== solana.asset || amounts.length !== 1) return;
  if (!/^(0|[1-9]\d{0,13})(\.\d{1,6})?$/.test(amounts[0])) return;
  const [whole, fraction = ''] = amounts[0].split('.');
  const units = BigInt(whole + fraction.padEnd(6, '0'));
  if (units.toString() !== amount) return;

  const order = { network: solana.network, asset: solana.asset, amount, accountId, expiresAt };
  if (parseFundingOrder(order, 'usdc') && expiresAt > Date.now()) return order;
}
