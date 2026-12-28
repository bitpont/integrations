# Review USDC funding in a thirdweb wallet

A customer needs 25 USDC on Base and holds 18 USDC there. They can choose a [swap from ETH on Base](https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace) or a [bridge from Arbitrum USDC](https://www.bitpont.com/bridge/arbitrum/usdc/base/usdc/#bridgeTicket). The panel checks balances on demand and shows one matching market when there is a shortfall. Bitpont can earn a fee on eligible routes.

## Before signing

This is an optional client example for apps already using [thirdweb wallets](https://portal.thirdweb.com/references/typescript/v5/Wallet). Keep normal checkout available. Run this only for an unpaid, unexpired request with no pending authorization or transfer. Your app verifies the merchant, payer, network, token, amount and request status independently of the QR code. Confirm the customer controls the same address on both networks before offering a bridge. Do not assume a contract wallet exists at the same address elsewhere.

The request helper accepts a narrow [EIP-681](https://eips.ethereum.org/EIPS/eip-681) form. It matches an explicit EVM mainnet chain ID, a supported native USDC contract, a hexadecimal recipient and an integer base-unit amount against the trusted invoice. The optional `pay-` prefix is supported. It skips transfers with missing chains, ENS names, scientific notation, extra parameters or other methods. It does not authenticate invoices.

## Wire up the panel

Use the modules in this folder together. Pass a host-configured client, the active wallet, the verified payer address and your existing checkout data. The example uses Base as the payment network. The app supplies the user's input amount and an independently estimated source gas reserve as positive integer strings in base units. Pass Unix milliseconds for both deadlines.

```js
import { base, arbitrum } from 'thirdweb/chains';
import { getWalletBalance } from 'thirdweb/wallets';
import { erc20PaymentOrder } from './erc20-request.mjs';
import { thirdwebFundingReader } from './thirdweb.mjs';
import { mountUsdcReview } from './source-panel.mjs';

export function offerFunding(root, client, wallet, payer, invoice, uri, choice) {
  const order = erc20PaymentOrder(uri, invoice);
  if (!order || !['base-eth', 'arbitrum-usdc'].includes(choice.id)) return;

  const swap = choice.id === 'base-eth';
  const read = thirdwebFundingReader({
    client, getWalletBalance, wallet, payer, order, destination: base,
    source: {
      chain: swap ? base : arbitrum, token: swap ? 'native' : 'USDC',
      amount: choice.units, gasReserve: choice.gasUnits, expiresAt: choice.expiresAt
    }
  });
  if (!read) return;
  const panel = mountUsdcReview(root, order, read);
  const clear = () => panel.destroy();
  const unsubscribe = ['accountChanged', 'chainChanged', 'disconnect']
    .map(event => wallet.subscribe(event, clear));
  return () => {
    clear();
    unsubscribe.forEach(stop => stop());
  };
}
```

For the 25 USDC example, `invoice` has the following fields.

| Field | Value |
| --- | --- |
| `network` | `eip155:8453` |
| `asset` | `0x833589fcd6edb6e08f4c7c32d4f71b54bda02913` |
| `amount` | `'25000000'` |
| `recipient` | Independently verified merchant address |
| `accountId` | Opaque local session ID for the payer |
| `expiresAt` | Checkout deadline from the app |

Use the returned cleanup function before changing an invoice, source or wallet, on payment start and on unmount. Create a new panel after revalidation. For a checkout that already has a verified [funding order](README.md#verify-one-source-for-a-usdc-shortfall), pass that order directly to the reader and skip the URI helper.

## What the customer sees

1. **Check funding balances** uses [getWalletBalance](https://portal.thirdweb.com/references/typescript/latest/getWalletBalance) through the app’s configured client. The wallet address goes to its balance provider. No wallet address, recipient, amount or invoice goes into the Bitpont link.
2. A covered balance stops the check. For a shortfall, the reader checks the selected input and source gas. Results expire after at most 15 seconds. Only use spendable balances. If funds are reserved elsewhere or the gas estimate is uncertain, withhold the option.
3. On Bitpont.com, verify the receiving wallet, destination, [fees](https://www.bitpont.com/fees/), source costs and minimum received. In this example the minimum must cover 7 USDC. Keep ETH on Base for payment gas if needed. A market link cannot guarantee a quote or delivery.
4. On return, recheck receipt, spendable balances and invoice status. Review the original payment separately. No automatic retry or signature.

Run `node --test tests/evm-wallet-funding.test.mjs` from the repository root. Tests use synthetic balance responses with no client credentials or network calls.
