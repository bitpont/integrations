# Check Base USDC with the selected browser wallet

When several wallets are installed, the default browser provider can belong to a different extension from the one the payer chose. Use [mipd](https://github.com/wevm/mipd) to pass the exact [EIP-6963](https://eips.ethereum.org/EIPS/eip-6963) entry from your existing picker to [mipd-funding.mjs](mipd-funding.mjs). No Wagmi or ethers adapter is required.

The payer must already have connected that wallet and confirmed the same account on Base and, for a bridge, the selected source network. Treat extension names, icons and domains as untrusted. Never identify a wallet by its name alone. Use a fresh, verified payment request and an independently confirmed payer address. Skip this example for accounts with pending spends, reserved balances or different addresses across networks.

## Check one source

Keep the adapter beside [funding.mjs](funding.mjs) and [source-panel.mjs](source-panel.mjs). Pass your existing mipd store and the original object the user selected from `store.getProviders()`. Explain that the wallet and the selected RPC services can see the payer address and balance requests. Mount only after the user chooses the source.

```js
import { mountMipdFunding } from './mipd-funding.mjs';

// Synthetic terms for a 25 USDC balance target on Base.
const panel = mountMipdFunding(container, {
  store, selected, payer,
  order: {
    network: 'eip155:8453', asset: '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913',
    accountId: 'local-session', amount: '25000000', expiresAt: Date.now() + 60000
  },
  source: {
    kind: 'base-eth', amount: '3000000000000000',
    reserveWei: '100000000000000', expiresAt: Date.now() + 30000
  }
});
```

For [ETH to USDC on Base](https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace), the wallet must be on Base. The ETH input and gas reserve are in wei. Supply a current reserve that covers both the swap and any later payment.

When a shopper changes sources, discard the previous estimate and obtain a fresh one. Updating only `kind` can leave a USDC amount in a field that expects wei. For a Base ETH swap, any supplied `source.network`, `source.asset` and `source.decimals` must match `eip155:8453`, the native ETH marker `0x0000000000000000000000000000000000000000` and the number `18`, respectively. The adapter rejects conflicting metadata before reading a wallet. With those fields omitted it cannot detect an amount copied from a different asset.

### Bridge native USDC to Base

Use the source the payer selects. Keep the independent Base balance check even if the wallet is on another network. See [Circle’s native USDC contracts](https://developers.circle.com/stablecoins/usdc-contract-addresses). A USDC.e balance cannot fund these routes.

| Wallet network | Chain ID | Source kind | Market |
| --- | --- | --- | --- |
| Ethereum | 1 | `ethereum-usdc` | [Ethereum to Base](https://www.bitpont.com/bridge/ethereum/usdc/base/usdc/#bridgeTicket) |
| Arbitrum One | 42161 | `arbitrum-usdc` | [Arbitrum to Base](https://www.bitpont.com/bridge/arbitrum/usdc/base/usdc/#bridgeTicket) |
| OP Mainnet | 10 | `optimism-usdc` | [Optimism to Base](https://www.bitpont.com/bridge/optimism/usdc/base/usdc/#bridgeTicket) |

Replace the source in the example with the chosen route. Pass a trusted, read-only Base [EIP-1193](https://eips.ethereum.org/EIPS/eip-1193) client as `baseRpc` alongside `store`. For example, a shopper on Arbitrum One can check an input of 8 USDC in millionths.

```js
const source = {
  kind: 'arbitrum-usdc', amount: '8000000',
  reserveWei: totalSourceCostWei, expiresAt: estimateExpiresAt
};
```

Supply a fresh total ETH reserve in wei as a decimal string. Include gas, approvals, network data fees and any additional source charge from the bridge. Use the earliest estimate expiry in Unix milliseconds. Check Base gas separately. If supplied, `source.network` must match the selected network in CAIP-2 form, `source.asset` must match the native USDC contract and `source.decimals` must be 6. The panel checks balances only. A fresh quote must cover the shortfall after fees.

**Check funding balances** starts the reads. The example verifies the first exposed account, checks the networks before and after the reads, and pins balances to one recent block per network. It requests no account access, network switch or signature. With 18 USDC on Base, the example shows a 7 USDC gap only if the selected source can cover the input and reserve. The market link omits the address, order and amount. Check the actual minimum received, destination and [fees](https://www.bitpont.com/fees/) before deciding. Bitpont can earn fees on eligible routes.

Call `panel?.destroy()` **before** changing the selected wallet, source or payment, when the request is no longer payable and on unmount. An account change, chain change, disconnect or removal from the store also clears the panel. On return, recheck the Base credit and payment status before requesting separate payment approval. An opened link provides no proof of delivery.

For bridges, the panel also listens for network changes and disconnects on Base readers with `on` and `removeListener`. Use a fixed Base endpoint for request-only clients. Destroy the panel before replacing the Base client.

Run `node --test tests/mipd-funding.test.mjs` from the repository root with Node.js 24. Tests use synthetic wallet, store and RPC fixtures.
