# Check a Solana Pay balance with Wallet Standard

A customer owes 25 USDC and has 18 USDC in the associated account that [Solana Pay uses for transfers](https://github.com/solana-foundation/pay/blob/664cfa741fcea1b35f6ad810665d55b43910b9f1/typescript/packages/solana-pay/core/src/createTransfer.ts#L139-L162). Other token accounts can make the portfolio total look sufficient. Check the paying account directly.

Use this optional example before payment with a connected [Wallet Standard](https://github.com/wallet-standard/wallet-standard) account. The customer may select a [SOL swap on Solana](https://www.bitpont.com/swap/sol/usdc/#swap-workspace) or [a bridge from Polygon USDC](https://www.bitpont.com/bridge/polygon/usdc/solana/usdc/#bridgeTicket). The panel shows one link after the check. Bitpont can earn fees on eligible routes.

## Connect the existing checkout

Use the modules in this folder with `@solana/kit` 8.6.0 and `@solana-program/token` 0.19.0. Supply your trusted mainnet Kit RPC, the already authorized wallet and a `selected()` callback that returns the current account object from `wallet.accounts`. The app must independently verify the merchant, invoice, recipient account, payment status and transfer terms. Never start a funding review for a pending or completed transfer.

Build `checkout` from the verified unpaid invoice. Supply the verified `recipient`, Solana mainnet `network` (`solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp`), USDC mint `asset` (`EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`), `amount` in base units (`'25000000'` for 25 USDC), local `accountId` and `expiresAt` in Unix milliseconds.

Two invoices can share the same recipient and amount. Set `checkout.references` to the ordered Base58 strings from the trusted invoice, for example `[invoice.paymentReference]`. Use `[]` if no references are allowed. Omitting the field checks only the encoding of scanned references. Never take the expected list from the QR code. Clear the previous panel before every scan. If the references differ, ask the customer to check the invoice before trying again.

```js
import { solanaPayReview } from './solana-pay.mjs';
import { solanaWalletReader } from './solana-wallet.mjs';
import { mountUsdcReview } from './source-panel.mjs';

export function offerFunding(root, { uri, checkout, wallet, selected, rpc, paymentReserve, source }) {
  const review = solanaPayReview(uri, checkout);
  if (!review) return;
  const { order, isCurrent } = review;
  const events = wallet.features['standard:events'];
  if (!events || !selected()) return;
  const read = solanaWalletReader({ order, wallet, selected, rpc, paymentReserve, source, isCurrent });
  if (!read) return;
  const panel = mountUsdcReview(root, order, read, { isCurrent });
  const unsubscribe = events.on('change', () => panel.destroy());
  return () => {
    unsubscribe();
    panel.destroy();
  };
}
```

Keep the original invoice current. If provided, `status` must be `'open'`, `pending` must be `false` and `decimals` must be `6`. Use `network` alone for Solana and omit the EVM `chainId` field. The merchant must still verify that payment is due if status is absent.

The reader and panel call `isCurrent` locally. A 7 USDC discount on the example invoice removes the gap. A changed reference, pending payment or discount invalidates the old review at its next check, including a link click. Refresh merchant data outside this callback. Once a check fails, verify the new request and start over.

Call the returned cleanup function before changing the selected account, invoice, wallet, input or network, on payment start and on unmount. Mount a fresh panel after checking the new terms.

## Choose a funding source

Always pass `paymentReserve` as a positive bigint in lamports for the final payment, including any required account costs. Use independently estimated costs and spendable funds. Withhold funding help if funds are reserved elsewhere or fees are unknown.

- For a swap, use `{ kind: 'swap', amount, swapReserve, expiresAt }`. Both `amount` and `swapReserve` are positive bigints in lamports. The SOL balance must cover the selected input and both reserves. Use `swapReserve` for swap costs excluding associated account rent. To offer a first swap when a confirmed read shows the USDC account does not exist, also pass `accountRent` as a positive bigint in lamports. Use a current rent estimate for the exact USDC token account. The reader reserves it only for a first swap.
- For a bridge, use `{ kind: 'bridge', readBridgeInput, expiresAt }`. Confirm that the customer controls the EVM source wallet and the receiving Solana wallet. The app supplies an abortable `readBridgeInput(signal)` that returns the [source object](#bridge-binance-peg-usdc-to-solana) with a fresh `expiresAt`, the shared local account ID on each balance, the selected token and enough source gas. The reader calls it only after confirming a USDC shortfall.

Deadlines are Unix milliseconds. The panel expires results after at most 15 seconds. The selected wallet and mainnet genesis are checked before and after the [batched balance read](https://solana.com/docs/rpc/http/getmultipleaccounts), and again after reading a bridge source. A network change or cancellation during these checks invalidates the result. An unavailable balance response or a frozen or mismatched USDC account stops the review. A confirmed absent account can qualify for the SOL swap with the extra rent reserve. A bridge still requires an existing account. On Bitpont, check whether the fresh route can deliver to your wallet and review any account creation cost. After return, check that the associated account exists and that its spendable balance covers the invoice.

Balance reads use your RPC. The hosted link omits the payer, merchant, amount and invoice details. Check the destination, minimum output and [current costs](https://www.bitpont.com/fees/) on Bitpont. For the example above, the minimum needs to cover 7 USDC. Fund the customer's own wallet. Refresh balances and invoice status before separately approving the original payment.

## Bridge Binance-Peg USDC to Solana

For a Solana USDC payment only, the customer can choose [Binance-Peg USDC on BNB Smart Chain](https://www.bitpont.com/bridge/evm-56/usdc/solana/usdc/#bridgeTicket) as the bridge input. This token has **18 decimals**. The invoice and the USDC received on Solana use **6 decimals**. Keep the two unit scales separate. Never send the pegged token directly to the merchant.

Return a snapshot like this from `readBridgeInput` after checking the chain, account, token contract and decimals. Supply fresh balances, the selected amount and the full BNB budget for any approvals and bridge costs. Use decimal strings for atomic units and the same local `accountId` for both balances.

```js
const token = {
  network: 'eip155:56',
  asset: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d',
  decimals: 18
};
return {
  ...token, amount: inputUnits, expiresAt,
  usdc: { ...token, accountId, units: spendableTokenUnits },
  gas: {
    network: token.network, asset: '0x' + '0'.repeat(40), accountId,
    units: spendableBnbWei, requiredUnits: requiredBnbWei
  }
};
```

The check only establishes that the selected input and estimated gas are available. Compare the minimum received with the shortfall on Bitpont. Verify your Solana address, fees and remaining SOL before proceeding. Recheck the invoice and balance after the bridge settles.

## Test without a wallet

From the extracted Partner Kit or the repository root, run `node --test tests/solana-pay.test.mjs` with Node.js 24 to check the transfer parser and funding decisions offline. For additional Wallet Standard checks, run `bash tests/solana-wallet.sh` from the source repository with Node.js 24 and npm. The script installs the SDKs in a temporary directory and uses synthetic token account data and simulated RPC responses. No RPC credentials, wallet connection or transaction are required.
