// Wallet-side example for an already validated Solana Pay transfer request.
// The app supplies trusted checkout terms independently of the QR code.
import { markets, parseFundingOrder } from './funding.mjs';

const solana = markets.find(m => m.native === 'SOL');
const fields = new Set(['amount', 'spl-token', 'reference', 'label', 'message', 'memo']);

export function solanaPayOrder(uri, checkout) {
  if (typeof uri !== 'string' || uri.length > 4096 || /[\x00-\x20\x7f#]/.test(uri) ||
      checkout?.network !== solana.network || checkout.asset !== solana.asset) return;
  const { recipient, amount, accountId, expiresAt } = checkout;
  if (typeof recipient !== 'string' || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(recipient) ||
      !uri.startsWith('solana:' + recipient + '?')) return;

  // Ignore merchant metadata. Reject duplicate funding fields, even encoded ones.
  const query = new URL(uri).searchParams;
  for (const key of query.keys()) if (!fields.has(key)) return;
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
