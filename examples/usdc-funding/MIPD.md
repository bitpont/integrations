# Check Base USDC with the selected browser wallet

When several wallets are installed, the default browser provider can belong to a different extension from the one the payer chose. Use [mipd](https://github.com/wevm/mipd) to pass the exact [EIP-6963](https://eips.ethereum.org/EIPS/eip-6963) entry from your existing picker to [mipd-funding.mjs](mipd-funding.mjs). No Wagmi or ethers adapter is required.

The payer must already have connected that wallet and confirmed the same account on Base and, for a bridge, the selected source network. Treat extension names, icons and domains as untrusted. Never identify a wallet by its name alone. Use a fresh, verified payment request and an independently confirmed payer address. Skip this example for accounts with pending spends, reserved balances or different addresses across networks.

## Check one source

Copy [mipd-funding.mjs](mipd-funding.mjs), [funding.mjs](funding.mjs) and [source-panel.mjs](source-panel.mjs) together from the same revision. Refresh cached modules together. Pass your existing mipd store and the original object the user selected from `store.getProviders()`. Explain that the wallet and the selected RPC services can see the payer address and balance requests. Mount only after the user chooses the source.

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

The selected wallet opens each bridge at the source token to keep the Base receiving address in view on phones. Smaller screens may require scrolling to compare routes. Check both networks and token identities before entering the amount.

Use the source the payer selects. Keep the independent Base balance check even if the wallet is on another network. See [Circle’s native USDC contracts](https://developers.circle.com/stablecoins/usdc-contract-addresses). A USDC.e balance cannot fund these routes.

| Wallet network | Chain ID | Source kind | Market |
| --- | --- | --- | --- |
| Ethereum | 1 | `ethereum-usdc` | [Ethereum to Base](https://www.bitpont.com/bridge/ethereum/usdc/base/usdc/#sourceToken) |
| Arbitrum One | 42161 | `arbitrum-usdc` | [Arbitrum to Base](https://www.bitpont.com/bridge/arbitrum/usdc/base/usdc/#sourceToken) |
| OP Mainnet | 10 | `optimism-usdc` | [Optimism to Base](https://www.bitpont.com/bridge/optimism/usdc/base/usdc/#sourceToken) |
| [Avalanche C-Chain](https://build.avax.network/docs/primary-network) | 43114 | `avalanche-usdc` | [Avalanche to Base](https://www.bitpont.com/bridge/avalanche/usdc/base/usdc/#sourceToken) |
| [Polygon PoS](https://docs.polygon.technology/pos/reference/rpc-endpoints) | 137 | `polygon-usdc` | [Polygon to Base](https://www.bitpont.com/bridge/polygon/usdc/base/usdc/#sourceToken) |

Replace the source in the example with the chosen route. Pass a trusted, read-only Base [EIP-1193](https://eips.ethereum.org/EIPS/eip-1193) client as `baseRpc` alongside `store`. The bridge must fund the payer's own wallet on Base. Never substitute a merchant or checkout address.

#### Ethereum, Arbitrum One and OP Mainnet

These networks use ETH for gas. Use `reserveWei` and omit `gas`. For example, a shopper on Arbitrum One can check an input of 8 USDC in millionths.

```js
const source = {
  kind: 'arbitrum-usdc', amount: '8000000',
  reserveWei: totalSourceCostWei, expiresAt: estimateExpiresAt
};
```

Supply a fresh total ETH reserve in wei as a decimal string. Include gas, approvals, network data fees and any additional source charge from the bridge. Use the earliest estimate expiry in Unix milliseconds. Check Base gas separately. If supplied, `source.network` must match the selected network in CAIP-2 form, `source.asset` must match the native USDC contract and `source.decimals` must be 6. The panel checks balances only. A fresh quote must cover the shortfall after fees.

#### Avalanche C-Chain and Polygon PoS

Use the full native USDC contract, network and decimal count on these two routes. Supply a separate gas estimate bound to the same payer and network. Omit `reserveWei`. For example, an Avalanche shopper can check 8 USDC using fresh estimates from the host.

```js
const network = 'eip155:43114';
const source = {
  kind: 'avalanche-usdc', network, decimals: 6,
  asset: '0xb97ef9ef8734c71904d8002f8b6bc66dd9c48a6e',
  amount: '8000000', expiresAt: inputExpiresAt,
  gas: { network, symbol: 'AVAX', payer, units: totalAvaxAtomic, expiresAt: gasExpiresAt }
};
```

For Polygon PoS, build a **new** estimate with `polygon-usdc`, `eip155:137`, `0x3c499c542cef5e3811e1192ce70d8cc03d5c3359` and `POL`. Use a positive integer string in 18-decimal native units for `gas.units`. Include the bridge's additional native charge, gas and approvals. Wrapped balances cannot pay gas. Check ETH on Base separately.

Use the actual input and gas deadlines in Unix milliseconds. The first deadline across those estimates and the order ends the review. Recalculate both estimates when the payer, network or input changes. Skip the offer if a cost is unknown.

### Bridge Binance-Peg USDC from BNB Smart Chain

For a payer already on chain 56, offer [Binance-Peg USDC to Base](https://www.bitpont.com/bridge/evm-56/usdc/base/usdc/#sourceToken) only when the independent Base check finds a shortfall. This [Binance-Peg token](https://bscscan.com/token/0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d) has **18 decimals**. The payment still requires **six-decimal native USDC on Base**. A 7 USDC shortfall is 7,000,000 Base units. Never copy those units into the bridge input.

For example, the payer selects 8 Binance-Peg USDC. Pass a new source object with the payer's total native BNB reserve in wei, including approvals, gas and any additional bridge charge. Omit `reserveWei`. Set both expiry times in Unix milliseconds.

```js
const network = 'eip155:56';
const source = {
  kind: 'bnb-usdc', network, decimals: 18,
  asset: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d',
  amount: '8000000000000000000', expiresAt: inputExpiresAt,
  gas: { network, symbol: 'BNB', payer, units: totalBnbWei, expiresAt: gasExpiresAt }
};
```

The adapter checks native BNB, token precision and the token balance at the same BNB Chain block. Skip the offer if estimates are unavailable. On Bitpont, verify the receiving account on Base and a fresh minimum output that covers the gap after fees. Keep enough ETH for Base gas and verify the actual credit before approving the separate payment.

### Verify the shortfall

**Check funding balances** starts the reads. The example verifies the first exposed account, checks the networks before and after the reads, and pins balances to one recent block per network. It requests no account access, network switch or signature. With 18 USDC on Base, the example shows a 7 USDC gap only if the selected source can cover the input and reserve. The market link omits the address, order and amount. Check the actual minimum received, destination and [fees](https://www.bitpont.com/fees/) before deciding. Bitpont can earn fees on eligible routes.

Call `panel?.destroy()` **before** changing the selected wallet, source or payment, when the request is no longer payable and on unmount. An account change, chain change, disconnect or removal from the store also clears the panel. On return, recheck the Base credit and payment status before requesting separate payment approval. An opened link provides no proof of delivery.

For bridges, the panel also listens for network changes and disconnects on Base readers with `on` and `removeListener`. Use a fixed Base endpoint for request-only clients. Destroy the panel before replacing the Base client.

Run `node --test tests/mipd-funding.test.mjs` from the repository root with Node.js 24. Tests use synthetic wallet, store and RPC fixtures.
