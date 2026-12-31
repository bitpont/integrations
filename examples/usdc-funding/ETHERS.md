# Review payment gas with ethers and open Bitpont in a mobile wallet

A customer has the full 25 USDC needed for a Base payment but lacks the ETH for gas. If they choose Arbitrum, they can check a [bridge from ETH](https://www.bitpont.com/bridge/arbitrum/eth/base/eth/#bridgeTicket) or [from USDC](https://www.bitpont.com/bridge/arbitrum/usdc/base/eth/#bridgeTicket). The panel checks the selected input and source reserve before showing one market. Bitpont can earn fees on eligible routes.

## Install the checkout example

Use the repository source. The Partner Kit 1.2.0 ZIP omits the ethers adapter and the EIP-681 request reader. Copy [ethers-gas.mjs](ethers-gas.mjs), [erc20-request.mjs](erc20-request.mjs), [source-panel.mjs](source-panel.mjs) and [funding.mjs](funding.mjs) from the same reviewed revision. Keep the [license](../../LICENSE) with the example.

To check the imports in a clean folder, run this from the repository root with Bash, Node.js 24 and npm. It creates a temporary copy and installs ethers there. No RPC endpoint or wallet is needed.

```bash
(
  set -eu
  demo=$(mktemp -d)
  cp examples/usdc-funding/{ethers-gas,erc20-request,source-panel,funding}.mjs LICENSE "$demo/"
  cd "$demo"
  printf '{"private":true}\n' > package.json
  npm install --ignore-scripts --no-audit --no-fund --save-exact ethers@6.18.0
  node --input-type=module -e '
    import { mountEthersGas } from "./ethers-gas.mjs";
    import { erc20PaymentReview } from "./erc20-request.mjs";
    console.log(typeof mountEthersGas, typeof erc20PaymentReview);
  '
  printf 'Example directory: %s\n' "$demo"
)
```

Expect `function function`. Save the JavaScript below beside the copied modules in your checkout app. Use a bundler that resolves the `ethers` package. Run `bash tests/ethers-gas.sh` from the repository root for the simulated wallet tests.

## Check gas before a direct transfer

Use [ethers v6](https://docs.ethers.org/v6/api/providers/) with a wallet the customer has already connected and selected. Confirm the invoice, merchant, payer and unpaid status independently. Skip pending or completed payments, sponsored gas and transfers where someone else pays the fee. Check that the payer controls the same address on both networks. A contract wallet may require a separate deployment.

```js
import { erc20PaymentReview } from './erc20-request.mjs';
import { mountEthersGas } from './ethers-gas.mjs';

export function reviewBaseGas(root, checkout) {
  const { uri, invoice, wallet, payer, estimate, arbitrumRpc, choice } = checkout;
  const review = erc20PaymentReview(uri, invoice);
  const order = review?.order;
  if (!order || order.network !== 'eip155:8453' || !choice ||
      (choice.chainId !== undefined && choice.chainId !== 42161) ||
      (choice.token !== undefined && choice.token !== 'USDC')) return;
  // Keep the original invoice and picker in sync with their local projections.
  const selected = { ...choice };
  const fields = ['chainId', 'network', 'token', 'asset', 'decimals', 'accountId', 'payer',
    'reviewId', 'usdcUnits', 'reserveWei', 'expiresAt', 'focusSourceToken', 'openInMetaMask'];
  const payment = { ...order, asset: invoice.asset, recipient: invoice.recipient, status: invoice.status,
    reviewId: invoice.reviewId, payer: invoice.payer };
  return mountEthersGas(root, {
    order: payment, wallet, payer,
    isCurrent: () => checkout.invoice === invoice && checkout.uri === uri &&
      checkout.wallet === wallet && checkout.payer === payer && checkout.estimate === estimate &&
      checkout.arbitrumRpc === arbitrumRpc && checkout.choice === choice &&
      review.isCurrent() &&
      fields.every(key => choice[key] === selected[key]),
    gas: estimate,
    source: {
      provider: arbitrumRpc,
      chainId: 42161,
      network: choice.network,
      accountId: choice.accountId,
      payer: choice.payer,
      reviewId: choice.reviewId,
      token: 'USDC',
      asset: choice.asset,
      decimals: choice.decimals,
      focusSourceToken: choice.focusSourceToken === true,
      amount: choice.usdcUnits,
      reserveWei: choice.reserveWei,
      expiresAt: choice.expiresAt
    },
    mobileWallet: choice.openInMetaMask ? 'metamask' : undefined
  });
}
```

- Use a [validated EIP-681 request](THIRDWEB.md) or an equivalent verified order. Bind its local `accountId` to the verified payer address. Pass the selected [EIP-1193 provider](https://eips.ethereum.org/EIPS/eip-1193) as `wallet`, and the host's trusted ethers JSON-RPC provider for the source chain as `arbitrumRpc`.
- Supply an independent payment estimate with `paidBy: 'payer'`, the order's `network`, `accountId` and `amount`, and the estimated `requiredWei` and `expiresAt`. Refresh it if the recipient or transaction changes. Use Unix milliseconds for every expiry.
- Pass the original source selection through unchanged. For Arbitrum USDC, expect `network` of `eip155:42161`, the verified local `accountId`, `asset` of `0xaf88d065e77c8cc2239327c5edb3a432268e5831` and numeric `decimals` of `6`. Reject USDC.e. For native ETH the asset is the zero address and the precision is 18. Older callers may omit these four fields. Any supplied mismatch stops the review before either provider is queried.
- Pass the local payer address in `payer` and an opaque checkout revision in `reviewId` when available. Any payer on the order, estimate or source must match the connected payer. A revision on the source or estimate requires the same nonempty revision on the order. A recipient on the gas estimate requires the same verified recipient on the order. When supplied, invoice `status` must be `open`, `pending` must be `false` and the numeric `chainId` must be `8453` for Base. The review rechecks the original record when the link is used.
- Use positive integer strings in atomic units. For an ETH input set `token: 'ETH'` and supply wei. USDC uses six decimals. Reserve source gas and all additional native charges in `reserveWei`. The customer chooses the input independently of the gas shortfall.
- For a small gas shortfall, compare all costs with the ETH needed. An additional source charge can exceed the gap. Keep the existing payment and cancellation controls available.
- The panel reads balances when the customer asks. Each RPC sees the payer address. The source is checked only if the USDC is available and the payment gas is short. Both balances on each network use the same block height. The example rejects blocks at least 30 seconds old or more than five seconds ahead of the local clock. The older block can shorten the 15-second review window. The earliest order, gas estimate or source expiry also stops a pending check. The supported ETH networks are Ethereum, Arbitrum, Base and Optimism.
- The optional `isCurrent` callback must synchronously return `true` while the host still accepts this checkout. Only inspect local state. Refresh merchant data outside the callback. Keep the same checkout object current or close the review when replacing it. The adapter checks for changes during balance reads and again when a link is used. It cannot revoke a copied link or an already open tab.
- Call `panel?.destroy()` on unmount or when any order, source, estimate or provider changes. Remount only after a new review. The panel removes itself on account and network changes or disconnection. The host retains ownership of its source provider.

## Open the receiving field on mobile

Set `choice.focusSourceToken` to `true` in the example, or pass `source.focusSourceToken: true` to the adapter. The [Arbitrum USDC](https://www.bitpont.com/bridge/arbitrum/usdc/base/eth/#sourceToken) and [Arbitrum ETH](https://www.bitpont.com/bridge/arbitrum/eth/base/eth/#sourceToken) bridges to ETH on Base then open at the source token. This brings the receiving address into view on small screens. Scroll down if needed to compare routes. The default and all other gas markets still open at `#bridgeTicket`.

The form receives no amount, payer, recipient or order details. Verify that the recipient is the payer’s own address on Base. Check that the current minimum ETH delivery covers the missing gas. Funding and payment require separate approvals.

## Offer an optional wallet browser

For a customer who explicitly chooses Trust Wallet, set `mobileWallet: 'trust'` in `mountEthersGas` or `mountUsdcReview`. The [Trust Wallet browser link](https://developer.trustwallet.com/developer/develop-for-trust/deeplinking) sends the encoded Bitpont market URL and the source [Wallet Core coin ID](https://github.com/trustwallet/wallet-core/blob/master/registry.json). It supports EVM funding between Base, Ethereum, Arbitrum, Optimism, Polygon and Avalanche where a market is available. The shopper must verify the connected account, network, recipient and fees in the app. A return to checkout requires a fresh balance check.

Keep the direct Bitpont link available. Enable the second link only after the customer selects their wallet. The [MetaMask browser link](https://docs.metamask.com/metamask-connect/evm/guides/metamask-exclusive/use-deeplinks/) is available for EVM markets and shares the market path. The app may show a confirmation or a download page.

For a [Solana Pay checkout](SOLANA-WALLET.md), pass the existing Wallet Standard reader to the panel. Keep its account-change listener and cleanup in place.

```js
const panel = mountUsdcReview(root, order, read, { mobileWallet: 'phantom' });
```

This enables [Phantom Browse](https://docs.phantom.com/phantom-deeplinks/other-methods/browse) for the SOL to USDC swap on an HTTPS checkout. Phantom receives the market URL and the checkout origin. Leave the option off if the hostname itself identifies the customer. No wallet link includes a payer, payment amount, checkout path, invoice ID or private return URL.

The wallet app may have a different account selected. Confirm the network, address, minimum received, gas and fees again on Bitpont. After funding, verify settlement and obtain a fresh estimate before requesting separate payment approval. Opening a link alone does not fund the wallet or pay the merchant.

Test mobile app launches separately on a device.
