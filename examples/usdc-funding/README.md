# Get USDC on the network your app needs

If a checkout needs USDC on Base, a customer with ETH on Base can [review a swap on Bitpont](https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace). Someone funding from Solana can start with [SOL](https://www.bitpont.com/bridge/solana/sol/base/usdc/#bridgeTicket) or [USDC](https://www.bitpont.com/bridge/solana/usdc/base/usdc/#bridgeTicket). Skip funding if the customer already has enough USDC on Base.

Use the **funding panel** on a deposit screen or [check an x402 shortfall](#check-an-x402-shortfall) before showing any link. Both use the same seven mainnets. The user chooses whether to leave your app. No API key, wallet connection or relay is needed to show the options.

## Simulate a Base checkout

From the repository root, run `python3 -m http.server 8080 --bind 127.0.0.1 --directory examples/usdc-funding` and open [the simulator](http://127.0.0.1:8080/checkout.html). The balance and merchant request are synthetic. The optional market links open live Bitpont pages. Leave them unopened for a fully local test.

1. With 18 USDC available for a 25 USDC order, check the 7 USDC shortfall. No input amount is prefilled.
2. Select a missing balance or another network and recheck. Both cases hide all funding links.
3. Select 25 USDC on Base and recheck. The balance covers the order. The demo stops before payment.
4. Keep 25 USDC and select **No ETH on Base**. Recheck to see six incoming ETH markets. Change the ETH balance to **0.0001 ETH available** and recheck. The routes disappear. The gas reserve is synthetic.
5. The links expire after one minute. Cancel to discard the result. Reload to start again.

Starting another check or cancelling the [checkout](checkout.mjs) immediately releases the previous check with `state: "superseded"` and no links. The host may still finish its read. The example ignores that result. Both the offer and the balance must identify Base USDC. Hexadecimal address casing may differ. In production, bind the refreshed balance to the correct payer and chain, validate a new merchant request, and obtain separate approval for payment. Run `node --test tests/checkout.test.mjs` for offline regression tests.

## Add the funding panel

Serve [funding.mjs](funding.mjs) and [element.mjs](element.mjs) together as JavaScript under `/bitpont/` on your origin. Keep the [integration license](../../LICENSE) with your copy. Load the module once. Put the panel next to your existing **Get USDC on Base** action.

```html
<script type="module" src="/bitpont/element.mjs"></script>
<bitpont-usdc-funding native-bridges
  network="eip155:8453"
  asset="0x833589fcd6edb6e08f4c7c32d4f71b54bda02913">
</bitpont-usdc-funding>
```

For another destination, serve this example folder locally and open `http://127.0.0.1:8080/`. Choose the destination, test the source selector, then use **Copy HTML**.

```sh
cd examples/usdc-funding
python3 -m http.server 8080 --bind 127.0.0.1
```

The destination stays fixed in your app. Each network has one local swap and six incoming USDC bridges. The optional `native-bridges` attribute adds six ways to start with another network's native asset. Omit the attribute for the original seven choices. These links open markets. The user must check availability, minimum received and fees for the actual amount. Leave enough of the source network's native asset for gas and any separate source charges.

Check the [USDC contract or mint with Circle](https://developers.circle.com/stablecoins/usdc-contract-addresses) before deploying.

| Receive USDC on | Local swap on Bitpont | Example incoming bridge |
| --- | --- | --- |
| Base | [ETH → USDC](https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace) | [From Ethereum](https://www.bitpont.com/bridge/ethereum/usdc/base/usdc/#bridgeTicket) |
| Solana | [SOL → USDC](https://www.bitpont.com/swap/sol/usdc/#swap-workspace) | [From Base](https://www.bitpont.com/bridge/base/usdc/solana/usdc/#bridgeTicket) |
| Ethereum | [ETH → USDC](https://www.bitpont.com/swap/ethereum/eth/usdc/#swap-workspace) | [From Arbitrum](https://www.bitpont.com/bridge/arbitrum/usdc/ethereum/usdc/#bridgeTicket) |
| Arbitrum | [ETH → USDC](https://www.bitpont.com/swap/arbitrum/eth/usdc/#swap-workspace) | [From Base](https://www.bitpont.com/bridge/base/usdc/arbitrum/usdc/#bridgeTicket) |
| Avalanche | [AVAX → USDC](https://www.bitpont.com/swap/avalanche/avax/usdc/#swap-workspace) | [From Ethereum](https://www.bitpont.com/bridge/ethereum/usdc/avalanche/usdc/#bridgeTicket) |
| Polygon | [POL → USDC](https://www.bitpont.com/swap/polygon/pol/usdc/#swap-workspace) | [From Base](https://www.bitpont.com/bridge/base/usdc/polygon/usdc/#bridgeTicket) |
| Optimism | [ETH → USDC](https://www.bitpont.com/swap/optimism/eth/usdc/#swap-workspace) | [From Arbitrum](https://www.bitpont.com/bridge/arbitrum/usdc/optimism/usdc/#bridgeTicket) |

## Show a single link in a wallet or bot

Use the destination USDC contract or mint and the user's chosen source. For example, a wallet with SOL on Solana can offer a link to fund a Base deposit.

```js
import { fundingOptions } from './funding.mjs';

const destination = {
  network: 'eip155:8453',
  asset: '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913'
};
const options = fundingOptions(destination, {nativeBridges: true});
const route = options.find(o =>
  o.from.network === 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp' && o.inputSymbol === 'SOL'
);
if (route) console.log(route.label, route.url);
```

Use `inputSymbol` for the display label. The `asset` field on each market always identifies its USDC issuance, even when the user starts with a native asset. Verify the actual holding independently of its symbol. An unknown destination returns an empty list. Show the link only on request with `rel="noopener noreferrer"`. None of the URLs contains a balance, address, payee, callback or invoice identifier.

## Check an x402 shortfall

Suppose the selected payment requires 0.25 USDC and the payer has 0.10 USDC on the same network. The gap is 150,000 atomic units, or 0.15 USDC. **The cost to fund the wallet could exceed the gap.** Give the user a way to cancel.

Run [the offline client example](x402-preview.mjs) with Node.js 24 and `@x402/core` 2.35.0. From this folder, use a temporary directory to keep the repository dependencies unchanged.

```sh
demo=$(mktemp -d)
cp funding.mjs x402-preview.mjs "$demo/"
cd "$demo"
npm install --ignore-scripts --no-save @x402/core@2.35.0
node x402-preview.mjs
```

The example uses a synthetic [x402 v2 request](https://github.com/x402-foundation/x402/blob/main/specs/x402-specification-v2.md) and a client with no signer or transport. Its preview hook always aborts before payment creation. The assertions check the shortfall and confirm that the payment handler never ran.

In your app, use the original `onBeforePaymentCreation` context. Supply a fresh spendable balance for the payer as `{network, asset, units}`, with units as an unsigned decimal string. One USDC is `"1000000"`. Keep your existing request validation, recipient review, spending limits and user approval.

| Result from `reviewX402(context, balance)` | What your app should do |
| --- | --- |
| `shortfall` | Pause payment. Show `missingUnits` and let the user choose from `options` or cancel. |
| `covered` | Hide funding links. Check gas and payment terms separately. |
| `balance-unknown` | Refresh the payer's balance on the selected network. Never substitute zero. |
| `unsupported` | Skip the panel. Check the selected offer and asset. Only v2 `exact` with a listed USDC issuance is supported. |

To include native bridge inputs, call `reviewX402(context, balance, {nativeBridges: true})` as in the preview. Only a confirmed shortfall returns links. Use the option selected by the client. The helper checks that the original object is present in `accepts` and rejects detached copies. It checks funding fields only. It cannot verify a merchant or authorize payment.

## Check native gas separately

A wallet can hold enough USDC and still lack the native asset for network fees. For a payment where the payer covers gas, use the wallet’s current native fee estimate and a fresh spendable balance for the same payer. Skip this step when gas is sponsored. This optional helper is in the repository example.

```js
import { reviewGas } from './funding.mjs';

// Synthetic Base snapshots in wei. Supply independent expiries from the host.
const identity = {network: 'eip155:8453', asset: '0x' + '0'.repeat(40), accountId: 'local-session'};
const estimate = {...identity, units: '100000000000000', expiresAt: Date.now() + 30000};
const available = {...identity, units: '0', expiresAt: Date.now() + 15000};
const gas = reviewGas(estimate, available);
if (gas.state === 'shortfall') console.log(gas.missingUnits, gas.options);
```

Supply an opaque local account identifier. Use decimal strings for atomic units and Unix milliseconds for expiry. For the six supported EVM networks the native bridge identifier is the zero address. For Solana use `11111111111111111111111111111111` and lamports. Wrapped tokens, tickers and USDC addresses do not identify native balances. A missing, expired or mismatched balance returns `balance-unknown`. Invalid or expired estimates return `unsupported`. A sufficient balance returns `covered`. All three results have no links.

On a confirmed shortfall, offer only incoming bridges from another network. A local swap can itself require gas. Check source gas, minimum output, any destination claim requirements and [fees](https://www.bitpont.com/fees/) before proceeding. A directory entry cannot guarantee a quote or delivery without destination gas. Costs may exceed the shortfall. No payer, balance or order data goes into the links.

Discard the options at `gas.expiresAt` or earlier on an account, network or order change, cancellation or return from a route. Recheck both balances, the gas estimate and payment terms before a separate wallet approval. Never resubmit the original payment automatically. Run `node --test tests/gas-funding.test.mjs` to check the native asset identities and 42 paths against the bundled catalogue.

## When the user returns

1. On Bitpont, review a fresh quote, the destination wallet, minimum received, gas and [Bitpont and provider fees](https://www.bitpont.com/fees/). Availability can change. A shortfall is an output target, never a suggested swap input.
2. Wait for the credit in the payer's wallet. Refresh the actual balance on the required network. A click, return to the tab or source transaction alone cannot establish receipt.
3. If the customer still wants to pay, obtain a fresh request and review it separately. Never retry a payment automatically after funding.
