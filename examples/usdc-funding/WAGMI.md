# Review USDC funding with Wagmi Core and viem

A shopper needs 25 USDC on Base and has 18. If they select ETH on Base, the panel can open a [swap](https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace). If they choose USDC on Arbitrum, it can open a [bridge to Base](https://www.bitpont.com/bridge/arbitrum/usdc/base/usdc/#bridgeTicket). The panel shows one market after checking the selected funds and gas. Bitpont can earn a fee on eligible routes.

## Attach to an existing checkout

Use a dedicated empty element and the app’s existing [Wagmi connection](https://wagmi.sh/core/api/actions/getConnection). Confirm the customer wants to check balances. Verify that the request is unpaid, unexpired and has no pending transfer or approval. Independently validate the merchant, payer and payment terms. For a bridge, confirm the payer controls the same address on both networks, including any contract wallet deployment.

```js
import { erc20PaymentOrder } from './erc20-request.mjs';
import { mountWagmiFunding } from './wagmi.mjs';

export function offerBridge(root, config, payer, verifiedUri, invoice, choice) {
  const order = erc20PaymentOrder(verifiedUri, invoice);
  if (!order || order.network !== 'eip155:8453' || !choice ||
      (choice.chainId !== undefined && choice.chainId !== 42161) ||
      (choice.token !== undefined && choice.token !== 'USDC')) return;

  // The URI helper and the source mapping make copies of the original terms.
  const payment = { ...order, asset: invoice.asset, recipient: invoice.recipient,
    payer: invoice.payer, decimals: invoice.decimals, reviewId: invoice.reviewId, status: invoice.status };
  const fields = ['chainId', 'token', 'network', 'asset', 'decimals', 'accountId', 'payer',
    'reviewId', 'usdcUnits', 'sourceReserveWei', 'estimateExpiresAt', 'openInMetaMask'];
  const selected = fields.map(key => choice[key]);
  return mountWagmiFunding(root, {
    config, payer, order: payment,
    isCurrent: () => Object.keys(payment).every(key => invoice[key] === payment[key]) &&
      fields.every((key, index) => choice[key] === selected[index]),
    mobileWallet: choice.openInMetaMask === true ? 'metamask' : undefined,
    source: {
      chainId: 42161,
      token: 'USDC',
      accountId: choice.accountId, payer: choice.payer, reviewId: choice.reviewId,
      network: choice.network, asset: choice.asset, decimals: choice.decimals,
      amount: choice.usdcUnits,
      gasReserve: choice.sourceReserveWei,
      expiresAt: choice.estimateExpiresAt
    }
  });
}
```

See the [EIP-681 request requirements](THIRDWEB.md) for the invoice fields. A checkout can also supply its own verified order with `network`, `asset`, `amount`, `accountId` and `expiresAt`. Bind the local account ID to the verified payer. For a Base swap use `chainId: 8453`, `token: 'native'` and the selected ETH input in wei.

When a coupon drops a 25 USDC invoice to 18 USDC and the shopper already holds 18 USDC, remove the old funding offer. Recheck the new invoice before showing any link. Supply `status: 'open'` for an unpaid order. The adapter rejects other explicit statuses. If supplied, the payer must match the connected account and the quote's `reviewId` must match the invoice's nonempty local string.

The adapter rechecks the order and estimate during balance reads and on direct or wallet link activation. When passing copies, use a synchronous `isCurrent` callback that returns exactly `true` only for the current checkout. The example detects edits in place. Destroy the panel before replacing the original objects, starting a payment or changing the method.

Amounts and reserves are positive integer strings in atomic units. Use six decimals for native USDC, 18 for Binance-Peg USDC and 18 for EVM gas tokens. The host supplies a fresh reserve for gas and any additional native source charges. Include payment gas for a local swap and verify destination gas separately for a bridge. Both deadlines are Unix milliseconds.

- Use trusted public RPC transports. The selected providers see the payer address. The hosted link omits the address, invoice and amount.
- The panel checks each RPC network before and after reading balances at one block on that network. A covered balance skips source reads. A network mismatch, failed read or expired estimate suppresses the link. A block must have a timestamp less than 30 seconds old and at most five seconds ahead of the local clock. The older block limits how long the review is displayed.
- A [connection change](https://wagmi.sh/core/api/actions/watchConnection) removes the panel, including pending results. Call `panel?.destroy()` on unmount or whenever the order, payer, provider configuration, funding choice or estimate changes. Revalidate before mounting again.
- A balance check does not guarantee spendability or output. Check the recipient, live minimum, fees and gas on Bitpont. After funding, verify settlement and balances again before requesting separate payment approval. Keep the original checkout available.

## Review from the source network

By default the connected wallet must be on the payment network. If the payer has native USDC on Arbitrum One and an unpaid Base invoice, the app can also offer a review while the wallet is still on Arbitrum. Confirm the payer controls the same address on both networks. Ask which source to use. Check both RPC configurations independently.

```js
// After the payer chooses native Arbitrum USDC for an existing Base order.
const fields = ['chainId', 'token', 'network', 'asset', 'decimals', 'accountId', 'payer',
  'reviewId', 'usdcUnits', 'sourceReserveWei', 'estimateExpiresAt'];
const selected = fields.map(key => choice[key]);
const panel = mountWagmiFunding(root, {
  config, payer, order, allowSourceChain: true,
  isCurrent: () => (choice.chainId === undefined || choice.chainId === 42161) &&
    (choice.token === undefined || choice.token === 'USDC') &&
    fields.every((key, index) => choice[key] === selected[index]),
  source: {
    chainId: 42161, token: 'USDC',
    accountId: choice.accountId, payer: choice.payer, reviewId: choice.reviewId,
    network: choice.network,
    decimals: choice.decimals === undefined ? 6 : choice.decimals,
    asset: choice.asset === undefined ? '0xaf88d065e77c8cc2239327c5edb3a432268e5831' : choice.asset,
    amount: choice.usdcUnits, gasReserve: choice.sourceReserveWei,
    expiresAt: choice.estimateExpiresAt
  }
});
```

For Arbitrum, a source connection requires the exact [native USDC contract](https://developers.circle.com/stablecoins/usdc-contract-addresses) and six decimals. USDC.e and native gas inputs are excluded from this mode. With the wallet on the payment network, metadata remains optional for native USDC and gas tokens. Any supplied contract and decimals must match the selected input. For native gas inputs the asset marker is the zero address and the decimal count is 18. Rebuild the source estimate when the selection changes.

**Check funding balances** reads the destination from the verified order first. For example, 18 USDC against 25 on Base leaves 7 USDC to cover. Check the [Arbitrum to Base bridge](https://www.bitpont.com/bridge/arbitrum/usdc/base/usdc/#bridgeTicket) only if the selected source covers the input and reserve. Recheck the live minimum against the gap. Fund the payer's own wallet and verify credit before a separate checkout. The adapter never requests a network change or a signature. A connection change clears the review even when the new network is Base.

## Bridge Binance-Peg USDC to Base

If the payer is on BNB Smart Chain, keep their connected network selected. Offer [the Base bridge](https://www.bitpont.com/bridge/evm-56/usdc/base/usdc/#sourceToken) only after they choose [Binance-Peg USDC](https://bscscan.com/token/0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d). Configure the Wagmi client with both `bsc` and `base` from `viem/chains` and trusted public transports. Keep `wagmi.mjs`, `funding.mjs` and `source-panel.mjs` from the same checkout.

For example, a 25.01 USDC order and 18.01 USDC available on Base leave a 7 USDC gap. A selected input of 8 Binance-Peg USDC uses `'8000000000000000000'` atomic units. A 7 USDC gap uses `'7000000'` units on Base. Do not copy the destination shortfall into the source amount.

```js
import { mountWagmiFunding } from './wagmi.mjs';

// The host verifies the open order and reads the payer's explicit choice.
export function offerBnbBridge(root, config, payer, checkout) {
  const { order, source, mobileWallet } = checkout;
  if (order?.status !== 'open' || order.network !== 'eip155:8453' ||
      source?.chainId !== 56 || source.token !== 'USDC') return;
  return mountWagmiFunding(root, {
    config, payer, order, source, mobileWallet, allowSourceChain: true,
    isCurrent: () => checkout.order === order && checkout.source === source &&
      checkout.mobileWallet === mobileWallet && checkout.pending === false
  });
}
```

Pass a live checkout object. Set `pending` to `false` only after ruling out pending approvals and payments. Destroy the panel before changing the payment method or replacing the checkout. The selected `source` must include all of these fields.

| Field | Value |
| --- | --- |
| `chainId`, `token` | `56`, `'USDC'` |
| `asset`, `decimals` | `'0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d'`, `18` |
| `amount` | The chosen token input as an integer string in 18-decimal units |
| `gasReserve` | A fresh BNB budget in wei as an integer string, including applicable approvals |
| `expiresAt` | Earliest estimate deadline in Unix milliseconds |

The adapter checks the Base balance first. If funding is needed it checks BNB gas, the contract’s `decimals()` and the token balance at one BNB Chain block. A covered order skips BNB Chain reads. Both contract and precision are required even when connected on Base. BNB Smart Chain is a funding source only. The invoice must require [native USDC on Base](https://developers.circle.com/stablecoins/usdc-contract-addresses).

On Bitpont, replace any preset with the chosen input. Verify the payer’s own Base address, quote expiry, [fees](https://www.bitpont.com/fees/), gas and minimum received. In the example the minimum after fees must cover 7 USDC. Wait for actual credit and check ETH for the Base payment before a separate approval. Neither opening the market nor returning to checkout confirms a transfer.

## Offer the same market in Trust Wallet or MetaMask

Leave `mobileWallet` unset by default. When mounting the panel, use `mobileWallet: 'trust'` for a shopper who selects Trust Wallet or `mobileWallet: 'metamask'` for MetaMask. Keep that choice local to the checkout. Do not infer consent from the connected wallet or an invoice field.

The direct Bitpont link stays available. A second [wallet browser link](ETHERS.md#offer-an-optional-wallet-browser) opens the same fixed market in the selected app. Trust Wallet also receives the source network. For example, an Arbitrum USDC to Base USDC bridge opens on Arbitrum. For Binance-Peg USDC, the [Wallet Core registry](https://github.com/trustwallet/wallet-core/blob/master/registry.json) identifies BNB Smart Chain as `smartchain` with coin ID `20000714`. Both links expire together. Confirm the account and network again in the wallet app. On return, recheck balances before offering a separate payment approval.

## Preview an x402 v2 payment

To check a selected `exact` payment, start with the dedicated [offline preview client](x402-preview.mjs). Replace its preview hook with the following code. Keep the signer and payment transport out of this client. Use a fresh preview for each request.

```js
import { wagmiX402Order } from './wagmi.mjs';

let selectedOrder;
client.onBeforePaymentCreation(async context => {
  selectedOrder = wagmiX402Order(context, invoice);
  return { abort: true, reason: 'Funding preview only' };
});
```

Supply the verified invoice fields above plus `recipient` and the exact HTTPS `resourceUrl`. The app must independently authenticate the resource and approve its terms. A match checks the original offer in `accepts`, its network, native USDC contract, amount, recipient and resource. It does not authorize payment.

Keep the client’s spend controls enabled. The isolated test previews 0.25 USDC against 0.10 USDC available. It also checks that the default client rejects a 25 USDC request before the preview runs.

Only after the expected preview abort, use a matching `selectedOrder` as `order` in the same panel. Keep checking the original invoice, selected resource and offer through `isCurrent`. Discard it on errors or changes. For a small payment the funding costs could exceed the shortfall. Let the customer cancel. Never replay a payment or retry the resource automatically.

Run `bash tests/wagmi-funding.sh` for the isolated Wagmi Core 3 and viem 2 example. The tests use a mock connector, simulated RPC and a local DOM. No private key, real wallet or public chain endpoint is needed.
