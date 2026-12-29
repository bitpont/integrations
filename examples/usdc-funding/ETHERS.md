# Review payment gas with ethers and open Bitpont in a mobile wallet

A customer has the full 25 USDC needed for a Base payment but lacks the ETH for gas. If they choose Arbitrum, they can check a [bridge from ETH](https://www.bitpont.com/bridge/arbitrum/eth/base/eth/#bridgeTicket) or [from USDC](https://www.bitpont.com/bridge/arbitrum/usdc/base/eth/#bridgeTicket). The panel checks the selected input and source reserve before showing one market. Bitpont can earn fees on eligible routes.

## Check gas before a direct transfer

Use [ethers v6](https://docs.ethers.org/v6/api/providers/) with a wallet the customer has already connected and selected. Confirm the invoice, merchant, payer and unpaid status independently. Skip pending or completed payments, sponsored gas and transfers where someone else pays the fee. Check that the payer controls the same address on both networks. A contract wallet may require a separate deployment.

```js
import { erc20PaymentOrder } from './erc20-request.mjs';
import { mountEthersGas } from './ethers-gas.mjs';

export function reviewBaseGas(root, { uri, invoice, wallet, payer, estimate, arbitrumRpc, choice }) {
  const order = erc20PaymentOrder(uri, invoice);
  if (!order || order.network !== 'eip155:8453') return;
  return mountEthersGas(root, {
    order, wallet, payer,
    gas: estimate,
    source: {
      provider: arbitrumRpc,
      chainId: 42161,
      token: 'USDC',
      amount: choice.usdcUnits,
      reserveWei: choice.reserveWei,
      expiresAt: choice.expiresAt
    },
    mobileWallet: choice.openInMetaMask ? 'metamask' : undefined
  });
}
```

- Use a [validated EIP-681 request](THIRDWEB.md) or an equivalent verified order. Bind its local `accountId` to the verified payer address. Pass the selected [EIP-1193 provider](https://eips.ethereum.org/EIPS/eip-1193) as `wallet`, and the host's trusted ethers JSON-RPC provider for the source chain as `arbitrumRpc`.
- Supply an independent payment estimate with `paidBy: 'payer'`, the order's `network`, `accountId` and `amount`, and the estimated `requiredWei` and `expiresAt`. Refresh it if the recipient or transaction changes. Both expiries use Unix milliseconds.
- Use positive integer strings in atomic units. For an ETH input set `token: 'ETH'` and supply wei. USDC uses six decimals. Reserve source gas and all additional native charges in `reserveWei`. The customer chooses the input independently of the gas shortfall.
- The panel reads balances when the customer asks. Each RPC sees the payer address. The source is checked only if the USDC is available and the payment gas is short. Both balances on each network use the same block height. The example rejects blocks at least 30 seconds old or more than five seconds ahead of the local clock. The older block can shorten the 15-second review window. The supported ETH networks are Ethereum, Arbitrum, Base and Optimism.
- Call `panel?.destroy()` on unmount or when any order, source, estimate or provider changes. Remount only after a new review. The panel removes itself on account and network changes or disconnection. The host retains ownership of its source provider.

## Offer an optional wallet browser

For a customer who explicitly chooses Trust Wallet, set `mobileWallet: 'trust'` in `mountEthersGas` or `mountUsdcReview`. The [Trust Wallet browser link](https://developer.trustwallet.com/developer/develop-for-trust/deeplinking) sends the encoded Bitpont market URL and the source [Wallet Core coin ID](https://github.com/trustwallet/wallet-core/blob/master/registry.json). It supports EVM funding between Base, Ethereum, Arbitrum, Optimism, Polygon and Avalanche where a market is available. The shopper must verify the connected account, network, recipient and fees in the app. A return to checkout requires a fresh balance check.

Keep the direct Bitpont link available. Enable the second link only after the customer selects their wallet. The [MetaMask browser link](https://docs.metamask.com/metamask-connect/evm/guides/metamask-exclusive/use-deeplinks/) is available for EVM markets and shares the market path. The app may show a confirmation or a download page.

For a [Solana Pay checkout](SOLANA-WALLET.md), pass the existing Wallet Standard reader to the panel. Keep its account-change listener and cleanup in place.

```js
const panel = mountUsdcReview(root, order, read, { mobileWallet: 'phantom' });
```

This enables [Phantom Browse](https://docs.phantom.com/phantom-deeplinks/other-methods/browse) for the SOL to USDC swap on an HTTPS checkout. Phantom receives the market URL and the checkout origin. Leave the option off if the hostname itself identifies the customer. No wallet link includes a payer, payment amount, checkout path, invoice ID or private return URL.

The wallet app may have a different account selected. Confirm the network, address, minimum received, gas and fees again on Bitpont. After funding, verify settlement and obtain a fresh estimate before requesting separate payment approval. Opening a link alone does not fund the wallet or pay the merchant.

Run `bash tests/ethers-gas.sh` to exercise the SDK, mock RPC and browser markup without connecting a real wallet. Test mobile app launches separately on a device.
