# Review USDC funding for a Solana MPP charge

Use this optional panel in a wallet or agent console when the owner has selected a one-time [Solana charge](https://mpp.dev/payment-methods/solana#charge) in a Machine Payments Protocol (MPP) response. For example, a 25 USDC charge and an 18 USDC balance leave a gap of 7 USDC. The owner can check an input they hold, compare the minimum received after fees and decide whether to fund their own wallet.

## Before the payment client runs

Use the original, unredirected HTTPS 402 response from your approved resource. The response must expose the WWW-Authenticate header to the client. Keep automatic payment and request retries off. The host authenticates the resource, checks the challenge, applies the owner's payment limits and confirms the invoice is still unpaid. The panel only compares fields. It cannot verify the merchant's identity or authorize a payment.

Use the ID of the selected challenge. Supply the resource URL, account ID, recipient, amount and expiry independently from trusted application state. The wallet session must bind that same local account ID to the selected payer. Never use a recipient or RPC supplied by the challenge for balance reads.

```js
import { mountSolanaCharge } from './solana-mpp.mjs';

// The panel receives copies. Check the original local records as well.
function unchanged(record, fields) {
  const values = fields.map(key => record[key]);
  return () => fields.every((key, index) => record[key] === values[index]);
}
const sameInvoice = unchanged(invoice, ['id', 'revision', 'reviewId', 'status', 'pending',
  'resource', 'recipient', 'payer', 'units', 'accountId', 'expiresAt', 'network', 'asset',
  'decimals', 'chainId']);
const sameChallenge = unchanged(selectedChallenge, ['id']);
const sameSession = unchanged(session, ['accountId', 'account']);
const sameChoice = unchanged(choice, ['id', 'kind', 'network', 'asset', 'chainId', 'decimals',
  'lamports', 'units', 'readBridgeInput']);
const sameEstimate = unchanged(estimate, ['paymentLamports', 'swapLamports', 'rentLamports', 'expiresAt']);

const review = new AbortController();
const panel = mountSolanaCharge(container, response, {
  status: invoice.status,                 // 'unpaid'
  pending: invoice.pending,               // false when supplied
  payer: invoice.payer,                  // verified wallet address when supplied
  challengeId: selectedChallenge.id,
  resource: invoice.resource,            // exact HTTPS URL, realm matches its host
  recipient: invoice.recipient,          // merchant public key
  network: invoice.network === undefined ? 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp' : invoice.network,
  asset: invoice.asset === undefined ? 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v' : invoice.asset,
  decimals: invoice.decimals, chainId: invoice.chainId,
  amount: invoice.units,                 // '25000000' for 25 USDC
  expiresAt: invoice.expiresAt,          // Unix milliseconds
  accountId: invoice.accountId
}, {
  accountId: session.accountId, wallet, selected: () => session.account, rpc,
  paymentReserve: estimate.paymentLamports,
  source: {
    kind: 'swap', amount: choice.lamports, swapReserve: estimate.swapLamports,
    accountRent: estimate.rentLamports, expiresAt: estimate.expiresAt
  },
  isCurrent: () => sameInvoice() && sameChallenge() && sameSession() && sameChoice() && sameEstimate(),
  signal: review.signal
});

// On navigation, replacement of any terms or account, or before starting payment
// review.abort();
```

This example assumes an explicitly selected SOL input and an independently verified Solana mainnet USDC invoice. The invoice must be `unpaid`. Skip a pending transfer even while the status still says unpaid. Any supplied `pending` must be `false`, the precision must be six and the EVM `chainId` field must be absent.

Keep the records current. For example, a discount from 25 to 18 USDC removes the gap. The panel rechecks the approved terms, original challenge header and wallet during the read and before a direct or Phantom action. The optional `isCurrent` callback must synchronously return `true`. Limit it to local checks. Fetch merchant updates separately. A failed check ends the review. Verify the new terms and mount a fresh one.

Use a dedicated empty container. Destroy any previous panel before mounting. Keep the controller and call `review.abort()` on every change listed above, including a change to the selected funding input or a pending payment. A Wallet Standard change event also closes the panel. If mounting returns nothing, keep the normal cancel and payment controls available.

## Check a Polygon USDC bridge

Suppose the owner selects 10 native USDC on Polygon to fund the 7 USDC gap on Solana. Confirm they control both wallets and can pay gas on both networks. For this choice replace the swap source with `{ kind: 'bridge', network: choice.network, asset: choice.asset, amount: choice.units, decimals: choice.decimals, expiresAt: estimate.expiresAt, readBridgeInput: choice.readBridgeInput }`.

Verify the picker supplies `eip155:137`, `0x3c499c542cef5e3811e1192ce70d8cc03d5c3359`, `'10000000'` and six decimals respectively. Return the same four fields in the fresh bridge input along with the source balances, gas reserve and expiry. A different selected network, token, precision or amount stops the offer. Earlier callers may omit the four selection fields and must verify the input themselves.

Follow the [Wallet Standard reader guide](SOLANA-WALLET.md) for bigint lamports, gas reserves, trusted RPC and an account-bound source snapshot. Explain RPC address disclosure before the user clicks. The reader runs on demand. A covered balance, an unsupported challenge, missing estimates or an unverified source produces no funding link. This example excludes split, fee-sponsored, session and subscription requests.

A link opens a fixed Bitpont market. It carries no merchant, challenge, payer, amount or resource URL. Bitpont can earn fees. Compare the minimum output, time, gas and [fees](https://www.bitpont.com/fees/) with the gap, especially for small charges. Verify the destination wallet. After returning, get a fresh challenge and recheck balances before separately approving any payment. Never treat navigation as a receipt.

## Verify locally

Use Node.js 24 and run `bash tests/solana-wallet.sh` from the repository root. The isolated fixture installs mppx 0.24.3, Solana Kit 8.6.0, Solana Token 0.19.0 and jsdom 26.1.0. It uses serialized HTTP challenges, synthetic Wallet Standard accounts and local RPC fixtures. No wallet key or paid resource is needed. The adapter is a repository example and is outside the published Partner Kit.
