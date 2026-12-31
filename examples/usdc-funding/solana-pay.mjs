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

const invoiceFields = ['id', 'revision', 'reviewId', 'recipient', 'accountId', 'payer', 'amount',
  'asset', 'decimals', 'network', 'chainId', 'expiresAt', 'status', 'pending'];

// Use the five-field order only for immediate checks. Panels need the live
// invoice too, even when two requests have the same payee and amount.
export function solanaPayOrder(uri, checkout) {
  return solanaPayReview(uri, checkout)?.order;
}

export function solanaPayReview(uri, checkout) {
  if (!checkout || typeof checkout !== 'object') return;
  let invoice, requiresReferences;
  try {
    invoice = Object.fromEntries(invoiceFields.map(key => [key, checkout[key]]));
    requiresReferences = 'references' in checkout;
  } catch {
    return;
  }
  if ((invoice.status !== undefined && invoice.status !== 'open') ||
      (invoice.pending !== undefined && invoice.pending !== false) ||
      (invoice.decimals !== undefined && invoice.decimals !== 6) ||
      invoice.chainId !== undefined) return;
  const payment = parseRequest(uri, invoice);
  if (!payment) return;

  // Compare against the bounded list parsed from the request on every check.
  // Never retain an alias to the merchant's mutable reference array.
  const { order, references } = payment;
  function sameInvoice() {
    if (invoice.expiresAt <= Date.now() ||
        !invoiceFields.every(key => checkout[key] === invoice[key]) ||
        ('references' in checkout) !== requiresReferences) return false;
    if (!requiresReferences) return true;
    const expected = checkout.references;
    return Array.isArray(expected) && expected.length === references.length &&
      references.every((key, index) => key === expected[index]);
  }
  let current = true;
  function isCurrent() {
    if (!current) return false;
    try { current = sameInvoice(); } catch { current = false; }
    return current;
  }
  if (isCurrent()) return { order, isCurrent };
}

function parseRequest(uri, checkout) {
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
  const mints = query.getAll('spl-token');
  const amounts = query.getAll('amount');
  if (mints.length !== 1 || mints[0] !== solana.asset || amounts.length !== 1) return;
  if (!/^(0|[1-9]\d{0,13})(\.\d{1,6})?$/.test(amounts[0])) return;
  const [whole, fraction = ''] = amounts[0].split('.');
  const units = BigInt(whole + fraction.padEnd(6, '0'));
  if (units.toString() !== amount) return;

  const order = { network: solana.network, asset: solana.asset, amount, accountId, expiresAt };
  if (parseFundingOrder(order, 'usdc') && expiresAt > Date.now()) return { order, references };
}
