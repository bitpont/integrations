# Optional funding in a wallet

[Compare bridge routes on Bitpont](https://www.bitpont.com/bridge/) · [Swap on one network](https://www.bitpont.com/swap/) · [Wallet integration guide](https://www.bitpont.com/business/wallets/)

Show a route only after checking the active network, asset identifier and current request. Let users skip funding and transfer existing funds directly. Open Bitpont in a separate tab without sending a wallet address, invoice, balance or order ID. Check the recipient, gas, minimum received and [fees](https://www.bitpont.com/fees/) there. Bitpont can earn fees. Refresh the balance and invoice when the user returns.

These are developer examples. The app names identify the interfaces used to design them. A sample here does not indicate that the app ships it.

| Host or flow | How to use the example |
| --- | --- |
| [BridgeWise](bridgewise/externalUSDC.ts) | Show a [Base to Arbitrum USDC comparison](https://www.bitpont.com/bridge/base/usdc/arbitrum/usdc/) only for a current, successful empty quote result with verified native USDC. Run `node bridgewise/check.mjs` with Node.js 24. |
| [MetaMask bridge controller](metamask/bitpont-quote.ts) | Supply the current form and the completed `GenericQuoteRequest`. See the [Jest cases](metamask/bitpont-quote.test.ts) for amount, account and slippage changes that hide the option. |
| [Celo receive flow](celo/usdc-deposit.ts) | Use the built-in Celo mainnet config and instantiate your token reader with `celoUSDC`. The balance type uses `bignumber.js`. Check the [Base route](https://www.bitpont.com/bridge/base/usdc/evm-42220/usdc/) before presenting it. |
| [Hive Keychain](hive/eth-bridge.utils.ts) | Map trusted network flags to `getDestination`. The local fee calculation illustrates a 40 basis point assumption. Replace it with current terms for any real estimate. |
| [Mycelium](mycelium-disabled.json) | Review the two disabled remote configuration entries. Validate currency filters and disclosure copy on a test build. |
| [OnChain Wallet](onchain/bridge_estimate.dart) | Use Dart 3 with `package:http`. After `BridgeAsset.match`, call `fetchMinimums` with a timeout. It compares a fixed 100 USDC input from Solana. Discard expired offers and close the HTTP client. |
| [SOL for a mint fee payer](sol-funding/app/api/sol-funding/route.ts) | Copy the [source definitions](sol-funding/lib/solFunding.ts) and route into the same relative paths in a Next.js project. Run the [Jest checks](sol-funding/app/api/sol-funding/route.test.ts). After an explicit click, GET `/api/sol-funding?from=base` for a 25 USDC preview. Hide unavailable or expired results. Never infer the payer from the asset owner. |
| [Checkout route picker](checkout-routes.mjs) | Use a validated mainnet shortfall in a BEpusdt, Frak or Tari style interface. The rows below cover the supported cases. |

## Direct market choices

| Required asset | Example choices |
| --- | --- |
| USDC on Solana | [Swap USDT](https://www.bitpont.com/swap/usdt/usdc/) or [bridge USDC from Polygon](https://www.bitpont.com/bridge/polygon/usdc/solana/usdc/) |
| USDC on Arbitrum | [Swap ETH](https://www.bitpont.com/swap/arbitrum/eth/usdc/), [bridge USDC from Solana](https://www.bitpont.com/bridge/solana/usdc/arbitrum/usdc/) or [bridge USDT from BNB Smart Chain](https://www.bitpont.com/bridge/evm-56/usdt/arbitrum/usdc/) |
| ETH on Ethereum | [Swap USDC](https://www.bitpont.com/swap/ethereum/usdc/eth/) or [bridge USDC from Base](https://www.bitpont.com/bridge/base/usdc/ethereum/eth/) |
| USDC on Ethereum | [Swap ETH](https://www.bitpont.com/swap/ethereum/eth/usdc/) or [bridge USDC from Base](https://www.bitpont.com/bridge/base/usdc/ethereum/usdc/) |

Use [the checkout examples on GitHub](https://github.com/bitpont/integrations/tree/main/examples/usdc-funding) for invoice, expiry and balance checks. A click or a source transaction alone cannot confirm payment.
