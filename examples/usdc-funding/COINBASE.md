# Check a Coinbase Business checkout for a Base USDC shortfall

Offer this on the merchant's own page **before** redirecting to Coinbase, only when the payer chooses to use their own Base USDC wallet. Other payment methods may be available. Keep the usual checkout available if the payer skips the review or any check fails.

This independent example uses an existing [Coinbase Business Get Checkout](https://docs.cdp.coinbase.com/api-reference/business-api/rest-api/checkouts/get-checkout) read. It does not directly call Coinbase, create a checkout, use the x402 authorization URL or initiate payment. For a WordPress store using the classic gateway, see the [WooCommerce example](https://github.com/bitpont/integrations/blob/main/examples/wordpress/coinbase/README.md).

## On the merchant server

Use the [adapter](coinbase-checkout.mjs) with an authenticated, uncached response from your existing production integration. Load the open invoice for the signed-in payer from your own records. Pin the checkout ID and receiving address when associating the checkout with that invoice. Never use the receiving address as the wallet to fund.

Provide the following local fields independently of the response.

* `invoice` has `status: 'open'`, `checkoutId`, `recipient`, `network: 'eip155:8453'`, `asset` (the native Base USDC contract), `amount` (a decimal string in millionths of USDC), and `expiresAt` (Unix milliseconds).
* Both `invoice` and `session` contain the same opaque local `accountId` for the payer's selected wallet and a non-secret `reviewId` unique to this checkout version. Rotate the review ID on replacement or changed terms, even if the amount stays the same. Neither ID grants access.
* Derive `session.environment` from your API configuration and `session.paymentMethod` from a verified payer selection. Only `production` and `base-usdc` qualify. Record `requestedAt` just before the provider read. Never accept these assertions from a URL or browser payload.

```js
import { coinbaseFundingOrder } from './coinbase-checkout.mjs';

// Host callbacks use the current authorized order and a bounded read timeout.
async function fundingTerms(invoice, session, getCheckout) {
  const requestedAt = Date.now();
  const checkout = await getCheckout(invoice.checkoutId);
  return coinbaseFundingOrder(checkout, invoice, { ...session, requestedAt }) ?? null;
}
```

Return only the projection or `null` to the authorized payer with `Cache-Control: no-store`. On errors, withhold the offer. Keep the provider response, credentials, addresses and metadata server-side. This example requires `ACTIVE`, the Base USDC token address and a UTC `expiresAt` ending in `Z`, even where those fields are optional. Fiat conversions, settlement data and refunds are unsupported. The earliest of the local expiry, checkout expiry and 30 seconds from the read controls the review.

## With a selected browser wallet

Keep [mipd-funding.mjs](mipd-funding.mjs), [funding.mjs](funding.mjs) and [source-panel.mjs](source-panel.mjs) next to the adapter. Copy all four modules from the same revision and refresh cached scripts together. The adapter now imports `mountCurrentReview` from the wallet module. Use the [selected wallet setup](MIPD.md) when the customer has already connected a wallet and chosen the funding source. Obtain the payer address and opaque account ID together from the connected session, independently of the invoice. The address must be the same on both networks for a bridge.

```js
import { mountCoinbaseWallet } from './coinbase-checkout.mjs';

// Capture the original selection before the first merchant read.
const { invoice, source } = checkout;
const { reviewId, amount, expiresAt } = invoice;
const input = { ...source };
const gas = { ...source.gas };
const matches = (record, saved) => Object.keys(saved).every(key => record[key] === saved[key]);
const initial = await readOrder();
const isCurrent = () => checkout.invoice === invoice && checkout.source === source &&
  checkout.selected === selected && checkout.payer === payer && checkout.accountId === accountId &&
  checkout.paymentMethod === 'base-usdc' && invoice.status === 'open' &&
  invoice.expiresAt === expiresAt && expiresAt > Date.now() &&
  invoice.reviewId === reviewId && invoice.accountId === accountId && invoice.amount === amount &&
  initial?.reviewId === reviewId && initial.accountId === accountId && initial.amount === amount &&
  matches(source, input) && matches(source.gas, gas);
const review = mountCoinbaseWallet(container, initial, readOrder, {
  store, selected, payer, accountId, source, baseRpc, isCurrent
});
```

Use a stable local `checkout` object that always points to the host's current invoice and selection. Keep the payer's `accountId` independent of the invoice. The optional synchronous `isCurrent` callback must return exactly `true` for the same checkout. Replace the source object for each new estimate and rotate the review ID whenever a term changes.

Here `readOrder(signal)` fetches only the current projection from the merchant. Provide the original picker entry and a fresh source estimate with a gas reserve. For a bridge, use the [matching source kind](MIPD.md#bridge-native-usdc-to-base) and a trusted, read-only Base provider. Include any additional bridge charge in the source reserve. Use ETH on Ethereum, Arbitrum One and OP Mainnet. On Avalanche C-Chain and Polygon PoS, [pass the payer's AVAX or POL estimate](MIPD.md#avalanche-c-chain-and-polygon-pos) together with the exact native USDC contract. Never reuse an ETH estimate. Explain which wallet and RPC services will receive the address before the shopper selects **Check funding balances**.

For a payer already on BNB Smart Chain, use the [Binance-Peg USDC example](MIPD.md#bridge-binance-peg-usdc-from-bnb-smart-chain) with a fresh BNB reserve. Keep the invoice and every refresh in six-decimal native Base USDC. The 18-decimal token is only a funding source. Recheck the active checkout and the new Base balance before redirecting. A bridge does not settle the invoice.

## With a custom balance reader

```js
import { mountCoinbaseReview } from './coinbase-checkout.mjs';

// readOrder returns fresh server projections for this particular checkout.
const initial = await readOrder();
const review = mountCoinbaseReview(container, initial, readOrder, readBalances);
```

If this panel also uses copies of local terms, pass `{ isCurrent }` as a fifth argument to check the host's current selection as above. Implement both callbacks with the supplied abort signal. For `readBalances`, use the [account-bound USDC and gas snapshot in the checkout tests](../../tests/coinbase-checkout.test.mjs) for the payer's chosen input. Keep wallet reads in the client.

## Refresh and test

Choose one panel. Both recheck the order before and after the wallet read. Destroy the panel with `review?.destroy()` before replacing the source, order or wallet, on a status change, when starting payment and on unmount. Cancel outstanding reads on navigation and discard any initial result if the selected account or order changed while waiting. Mount again only from a new authorized read.

Run `node --test tests/coinbase-checkout.test.mjs tests/mipd-funding.test.mjs` from the repository root. One synthetic case needs 25.01 USDC and has 18.01 USDC. For a 7 USDC gap, the payer can review a [Base ETH swap](https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace) or a USDC bridge from [Ethereum](https://www.bitpont.com/bridge/ethereum/usdc/base/usdc/#bridgeTicket), [Arbitrum One](https://www.bitpont.com/bridge/arbitrum/usdc/base/usdc/#bridgeTicket), [OP Mainnet](https://www.bitpont.com/bridge/optimism/usdc/base/usdc/#bridgeTicket), [Avalanche C-Chain](https://www.bitpont.com/bridge/avalanche/usdc/base/usdc/#sourceToken), [Polygon PoS](https://www.bitpont.com/bridge/polygon/usdc/base/usdc/#sourceToken) or [Binance-Peg USDC from BNB Smart Chain](https://www.bitpont.com/bridge/evm-56/usdc/base/usdc/#sourceToken). The link carries no checkout or wallet details. Check the receiving wallet, minimum output, gas, timing and [fees](https://www.bitpont.com/fees/). Bitpont may earn fees on eligible routes.

After returning, confirm the wallet credit and refresh the checkout. Funding and payment require separate approvals. Leave fulfillment to the merchant's normal Coinbase settlement verification. A redirect, a funded wallet or a `PROCESSING` status cannot establish payment.
