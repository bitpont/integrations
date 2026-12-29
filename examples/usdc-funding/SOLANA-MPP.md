# Review USDC funding for a Solana MPP charge

Use this optional panel in a wallet or agent console when the owner has selected a one-time [Solana charge](https://mpp.dev/payment-methods/solana#charge) in a Machine Payments Protocol (MPP) response. For example, a 25 USDC charge and an 18 USDC balance leave a gap of 7 USDC. The owner can check an input they hold, compare the minimum received after fees and decide whether to fund their own wallet.

## Before the payment client runs

Use the original, unredirected HTTPS 402 response from your approved resource. The response must expose the WWW-Authenticate header to the client. Keep automatic payment and request retries off. The host authenticates the resource, checks the challenge, applies the owner's payment limits and confirms the invoice is still unpaid. The panel only compares fields. It cannot verify the merchant's identity or authorize a payment.

Use the ID of the selected challenge. Supply the resource URL, account ID, recipient, amount and expiry independently from trusted application state. The wallet session must bind that same local account ID to the selected payer. Never use a recipient or RPC supplied by the challenge for balance reads.

```js
import { mountSolanaCharge } from './solana-mpp.mjs';

const review = new AbortController();
const panel = mountSolanaCharge(container, response, {
  status: invoice.status,                 // 'unpaid'
  challengeId: selectedChallenge.id,
  resource: invoice.resource,            // exact HTTPS URL, realm matches its host
  recipient: invoice.recipient,          // merchant public key
  network: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp',
  asset: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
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
  signal: review.signal
});

// On navigation, replacement of any terms or account, or before starting payment
// review.abort();
```

Use a dedicated empty container. Destroy any previous panel before mounting. Keep the controller and call `review.abort()` on every change listed above, including a change to the selected funding input or a pending payment. A Wallet Standard change event also closes the panel. If mounting returns nothing, keep the normal cancel and payment controls available.

For an incoming bridge, replace `source` with `{ kind: 'bridge', expiresAt, readBridgeInput }`. Follow the [Wallet Standard reader guide](SOLANA-WALLET.md) for bigint lamports, gas reserves, trusted RPC and an account-bound source snapshot. Explain RPC address disclosure before the user clicks. The reader runs on demand. A covered balance, an unsupported challenge, missing estimates or an unverified source produces no funding link. This example excludes split, fee-sponsored, session and subscription requests.

A link opens a fixed Bitpont market. It carries no merchant, challenge, payer, amount or resource URL. Bitpont can earn fees. Compare the minimum output, time, gas and [fees](https://www.bitpont.com/fees/) with the gap, especially for small charges. Verify the destination wallet. After returning, get a fresh challenge and recheck balances before separately approving any payment. Never treat navigation as a receipt.

## Verify locally

Use Node.js 24 and run `bash tests/solana-wallet.sh` from the repository root. The isolated fixture installs mppx 0.24.3, Solana Kit 8.6.0, Solana Token 0.19.0 and jsdom 26.1.0. It uses serialized HTTP challenges, synthetic Wallet Standard accounts and local RPC fixtures. No wallet key or paid resource is needed. The adapter is a repository example and is outside the published Partner Kit.
