# Review USDC funding in a thirdweb wallet

A customer needs 25 USDC on Base and holds 18 USDC there. They can choose a [swap from ETH on Base](https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace) or a [bridge from Arbitrum USDC](https://www.bitpont.com/bridge/arbitrum/usdc/base/usdc/#sourceToken). The panel checks balances on demand and shows one matching market when there is a shortfall. Bitpont can earn a fee on eligible routes.

## Before signing

This is an optional client example for apps already using [thirdweb wallets](https://portal.thirdweb.com/references/typescript/v5/Wallet). Keep normal checkout available. Run this only for an unpaid, unexpired request with no pending authorization or transfer. Your app verifies the merchant, payer, network, token, amount and request status independently of the QR code. Confirm the customer controls the same address on both networks before offering a bridge. Do not assume a contract wallet exists at the same address elsewhere.

The request helper accepts a narrow [EIP-681](https://eips.ethereum.org/EIPS/eip-681) form. It matches an explicit EVM mainnet chain ID, a supported native USDC contract, a hexadecimal recipient and an integer base-unit amount against the trusted invoice. The optional `pay-` prefix is supported. It skips transfers with missing chains, ENS names, scientific notation, extra parameters or other methods. It does not authenticate invoices.

Use `erc20PaymentReview(uri, invoice)` with the original merchant record. When present, `status` must be `'open'`, `pending` must be `false` and the numeric `chainId` must match the payment network. If these fields are absent your app still has to verify the payment state. Never derive it from a QR code.

Pass the review’s `isCurrent` callback to the panel. It checks expiry and local edits to the invoice, including scalar `id`, `revision` and `reviewId`. Once a check fails, start a fresh review. Refresh merchant data outside the callback and destroy the panel before replacing the record or starting payment. The older `erc20PaymentOrder` returns only a snapshot for immediate use.

## Review from the source network

By default the wallet must be on the payment network. If the payer explicitly chooses Arbitrum USDC, the app can set `allowSourceChain: true` to let them stay on Arbitrum. The invoice still selects Base. For Arbitrum this requires the exact source contract and six decimals. For [BNB Smart Chain](#bridge-from-bnb-smart-chain) use the separate 18-decimal input below. A different connected network, USDC.e, a missing contract or a stale estimate prevents the review. The adapter never asks the wallet to switch chains.

In an app using thirdweb v5, copy `thirdweb.mjs`, `erc20-request.mjs`, `source-panel.mjs` and `funding.mjs` together from the same reviewed repository revision. Retain the [license notice](../../LICENSE). The Partner Kit 1.2.0 ZIP omits the thirdweb adapter.

Use a dedicated empty slot in an optional checkout component. Keep the payment controls independent so a missing module or an older cached reader cannot interrupt normal checkout.

```js
import { base, arbitrum, bsc } from 'thirdweb/chains';
import { getWalletBalance } from 'thirdweb/wallets';
import { erc20PaymentReview } from './erc20-request.mjs';
import * as thirdweb from './thirdweb.mjs';

export function offerFunding(root, client, wallet, payer, invoice, uri, choice) {
  const review = erc20PaymentReview(uri, invoice);
  const order = review?.order;
  if (!order || order.network !== 'eip155:8453' ||
      typeof thirdweb.mountThirdwebFunding !== 'function') return;
  const swap = choice?.id === 'base-eth';
  const pegged = choice?.id === 'bnb-usdc';
  if (!swap && !pegged && choice?.id !== 'arbitrum-usdc') return;
  const chain = swap ? base : pegged ? bsc : arbitrum;
  if (choice.network !== 'eip155:' + chain.id ||
      !choice.asset || choice.decimals === undefined) return;

  // The URI helper and the source mapping both make copies. Keep checking
  // the original merchant invoice and the payer's selection as well.
  const payment = { ...order, asset: invoice.asset, recipient: invoice.recipient,
    payer: invoice.payer, decimals: invoice.decimals, reviewId: invoice.reviewId, status: invoice.status };
  const fields = ['id', 'network', 'asset', 'decimals', 'units', 'gasUnits', 'expiresAt',
    'accountId', 'payer', 'reviewId', 'reviewOnSource', 'mobileWallet'];
  const selected = fields.map(key => choice[key]);
  const panel = thirdweb.mountThirdwebFunding(root, {
    client, getWalletBalance, wallet, payer, order: payment, destination: base,
    isCurrent: () => review.isCurrent() &&
      fields.every((key, index) => choice[key] === selected[index]),
    mobileWallet: choice.mobileWallet,
    allowSourceChain: !swap && choice.reviewOnSource === true,
    source: {
      accountId: choice.accountId, payer: choice.payer, reviewId: choice.reviewId,
      chain, network: choice.network, token: swap ? 'native' : 'USDC',
      asset: choice.asset, decimals: choice.decimals, amount: choice.units,
      gasReserve: choice.gasUnits, expiresAt: choice.expiresAt
    }
  });
  if (panel) return () => panel.destroy();
}
```

Pass the original metadata from the payer's current selection and cost estimate. Keep the local `accountId` and `payer` address with the selection. The adapter checks these against the order and payer before subscribing or reading balances. Earlier callers may omit them. Discard a saved selection when the session changes, even if the wallet address is unchanged. Never relabel a previous estimate after changing networks or tokens.

| Choice | Network | Input asset | Decimals |
| --- | --- | --- | --- |
| `arbitrum-usdc` | `eip155:42161` | [Native USDC](https://developers.circle.com/stablecoins/usdc-contract-addresses) at `0xaf88d065e77c8cc2239327c5edb3a432268e5831` | 6 |
| `bnb-usdc` | `eip155:56` | [Binance-Peg USDC](https://bscscan.com/token/0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d) at `0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d` | 18 |
| `base-eth` | `eip155:8453` | Native ETH, represented by `0x0000000000000000000000000000000000000000` | 18 |

Use positive integer strings for `units` in the input's smallest unit and `gasUnits` in wei. Reserve BNB on BNB Smart Chain or ETH on Base and Arbitrum for source gas, approval costs and any additional native fees. Set `reviewOnSource` only after confirming the payer controls both addresses. Use Unix milliseconds for the estimate and invoice deadlines.

Use distinct, trusted RPC endpoints for the two chains. Verify each provider's network and freshness independently. The SDK's balance response reports the requested chain and has no block timestamp. Withhold the option if a balance may be stale or committed elsewhere.

For the 25 USDC example, `invoice` has the following fields.

| Field | Value |
| --- | --- |
| `network` | `eip155:8453` |
| `asset` | `0x833589fcd6edb6e08f4c7c32d4f71b54bda02913` |
| `amount` | `'25000000'` |
| `recipient` | Independently verified merchant address |
| `accountId` | Opaque local session ID for the payer |
| `expiresAt` | Checkout deadline from the app |

If a discount takes the example invoice from 25 to 18 USDC while the payer has 18 USDC, the old 7 USDC shortfall no longer applies. Discard that review and recheck the new invoice. If supplied, `status` must be `'open'`, `payer` must match the connected account and the selection's `reviewId` must match the invoice's nonempty local string. Keep these values out of the market URL.

The adapter checks the current order and source before and after balance requests and when a link is used. Use a synchronous `isCurrent` callback when the adapter receives copies. Return exactly `true` only while the host still accepts this review. The example detects edits in place. If the host replaces the invoice or picker object, dispose of the old panel before replacement.

Call the returned cleanup function if present before changing an invoice, estimate, payment method or wallet, on payment start and on unmount. Cancel, account changes, network changes and disconnects remove the panel and wallet subscriptions. Create a new panel only after revalidation. For a checkout that already has a verified [funding order](README.md#verify-one-source-for-a-usdc-shortfall), pass it directly to the panel and skip the URI helper. Custom interfaces using `thirdwebFundingReader` must manage their own subscriptions and clear stale results.

## Bridge from BNB Smart Chain

When the payer chooses Binance-Peg USDC, use [thirdweb’s bsc chain](https://portal.thirdweb.com/references/typescript/v5/bsc) and the `bnb-usdc` row above. Keep the order in six-decimal native USDC on Base. Require the exact 18-decimal input contract even if the wallet is already on Base. A BNB balance covers gas only.

For the 25 USDC invoice above, a payer holding 18 USDC on Base needs another 7 USDC. If they choose 8 Binance-Peg USDC, pass `'8000000000000000000'` as `choice.units` along with the actual BNB reserve and its deadline. Set `choice.reviewOnSource` to `true` only if they opt to check from BNB Smart Chain. A covered invoice skips both BNB Smart Chain reads.

The SDK must return the expected chain ID, token address, decimals and an integer balance in `value`. Treat formatted display strings as text only. Verify provider freshness separately. On the [Bitpont bridge](https://www.bitpont.com/bridge/evm-56/usdc/base/usdc/#sourceToken), confirm the selected input, the payer’s own Base wallet and a minimum of at least 7 USDC after fees for this example. Wait for the Base credit and check ETH for payment gas before asking for separate approval.

## Offer an optional wallet browser

Keep the direct market link. If the customer explicitly selects an app, set `choice.mobileWallet` to `'metamask'` or `'trust'` before mounting. Leave it unset otherwise. Changing this choice requires a new review. Do not select an app based on the connected network or the browser.

The [MetaMask browser link](https://docs.metamask.io/metamask-connect/evm/guides/metamask-exclusive/use-deeplinks/) shares the market path. The [Trust Wallet link](https://github.com/trustwallet/tw-agent-skills/blob/main/skills/sdk/references/trust-developer.md) shares the source coin ID and market URL. BNB Smart Chain uses the [Wallet Core](https://github.com/trustwallet/wallet-core/blob/master/registry.json) `smartchain` identifier `20000714`. Neither receives the invoice, local session, payer, recipient or amount in the link. Verify the app's account and network again. If the app does not open the expected market, return to checkout and use the direct link after rechecking balances. Test app launches on the target device before enabling them.

## What the customer sees

1. **Check funding balances** uses [getWalletBalance](https://portal.thirdweb.com/references/typescript/latest/getWalletBalance) through the app’s configured client. The wallet address goes to its balance provider. No wallet address, recipient, amount or invoice goes into the Bitpont link.
2. A covered balance stops the check. For a shortfall, the reader checks the selected input and source gas. Results expire after at most 15 seconds. Only use spendable balances. If funds are reserved elsewhere or the gas estimate is uncertain, withhold the option.
3. On Bitpont.com, verify the receiving wallet, destination, [fees](https://www.bitpont.com/fees/), source costs and minimum received. Send bridge funds only to the payer’s verified receiving wallet. In this example the minimum must cover 7 USDC after fees. Keep ETH on Base for payment gas if needed. A market link cannot guarantee a quote or delivery.
4. On return, recheck receipt, spendable balances and invoice status. Review the original payment separately. No automatic retry or signature.

Run `node --test tests/evm-wallet-funding.test.mjs` from the repository root. Tests use synthetic balance responses with no client credentials or network calls.
