# Get USDC on the network your app needs

## Review funding on Bitpont

Suppose a customer needs 25 USDC on Base and has 18 USDC there. The gap is 7 USDC **on Base**. Check whether the quoted minimum covers that gap after fees. Show a link only after checking the balance and asking which asset the customer wants to use.

| Customer has | Open on Bitpont.com |
| --- | --- |
| ETH on Base | [Swap ETH for USDC on Base](https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace) |
| SOL on Solana | [Bridge SOL to USDC on Base](https://www.bitpont.com/bridge/solana/sol/base/usdc/#bridgeTicket) |
| USDC on Solana | [Bridge USDC to Base](https://www.bitpont.com/bridge/solana/usdc/base/usdc/#bridgeTicket) |

These links open the market without a local installation. Leave the wallet address, order ID and amount out of the URL. Ask the customer to check the destination, minimum received, gas and [fees](https://www.bitpont.com/fees/) in a fresh quote.

If the balance is unknown, refresh it first. If the USDC is already there, skip the USDC offer. For a transfer where the sender pays gas, check ETH separately. A customer who needs ETH on Base can [review an ETH bridge from Arbitrum](https://www.bitpont.com/bridge/arbitrum/eth/base/eth/#bridgeTicket) if they have enough ETH there for the input and source gas.

**After funding**, recheck the balance on Base and request separate payment approval. Opening a link or seeing a source transaction does not confirm delivery. If your app needs to verify delivery to a merchant, see [Bitpont’s wallet integration guide](https://www.bitpont.com/business/wallets/).

For a balance-aware interface on seven mainnets, use the [funding panel](#add-the-funding-panel), [fund a Solana Pay transfer](#fund-a-solana-pay-transfer) or [check an x402 shortfall](#check-an-x402-shortfall).

Using Wagmi Core and viem? [Check the connected payer and selected source at a fixed block per network](WAGMI.md).

For a browser with multiple extensions, [check the wallet chosen in a mipd picker](MIPD.md) before offering a Base ETH swap or a native USDC bridge from Ethereum, Arbitrum One, OP Mainnet, Avalanche C-Chain or Polygon PoS. For the last two, [check the payer's AVAX or POL reserve](MIPD.md#avalanche-c-chain-and-polygon-pos).

For a Coinbase Business checkout, [recheck the invoice before and after the wallet read](COINBASE.md) to suppress funding once payment starts. [Try the wallet checkout offline](#try-the-wallet-checkout-offline) with a Base ETH swap or one of six bridges, including [Binance-Peg USDC from BNB Smart Chain](MIPD.md#bridge-binance-peg-usdc-from-bnb-smart-chain).

For the Stripe Payment Element, [offer Base or Solana USDC markets after a shopper selects crypto](STRIPE.md).

Using a thirdweb wallet or an EIP-681 payment request? [Check the invoice and selected wallet balances](THIRDWEB.md) before offering a hosted market.

## Try the wallet checkout offline

A shopper has 18.01 USDC on Base for a 25.01 USDC order. Start with **Binance-Peg USDC on BNB** and choose **Check funding balances**. The example checks an 8-token input and a separate BNB reserve before showing an optional [bridge to Base](https://www.bitpont.com/bridge/evm-56/usdc/base/usdc/#sourceToken) for the 7 USDC gap. Choose **ETH on Base** to review a [swap](https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace) instead. Try a covered order, an account change during the read or **Payment pending**. Each should remove the offer.

From the repository root, use Node.js 24 and Python 3 to build the [standalone example](package_wallet.py) with the repository’s pinned esbuild dependency.

```sh
npm ci --ignore-scripts
python3 -I -B examples/usdc-funding/package_wallet.py Bitpont-Wallet-Checkout-Example.zip
```

Choose a new ZIP name for each build. Extract it and open **Bitpont-Wallet-Checkout/checkout.html** directly in a modern browser. No server, extension, wallet, API key or package installation is needed to run it. The balances and invoice are simulated. Market and fee links open external pages. Keep them closed when testing offline.

Use the [wallet picker guide](MIPD.md) or [Coinbase Business guide](COINBASE.md) to integrate your own checkout. Keep the [simulated provider](wallet-checkout.mjs) out of production. Confirm the receiving wallet, live minimum after fees, expiry and actual credit separately from payment approval. The ZIP includes the license, source modules, a checksum list and tests. Run these from the extracted folder with Node.js 24.

```sh
node --test tests/coinbase-checkout.test.mjs tests/mipd-funding.test.mjs
```

When you check a shortfall, the example brings the minimum, funding link, fee warning and **Cancel** into view together when they fit. On shorter screens, scroll down from the minimum. **Cancel** clears the offer and returns focus to **Refresh terms**. Press Enter to start a fresh review.

To test touch and keyboard behavior against the packaged HTML, run the optional browser test from the repository root with Node.js Playwright and Chromium installed. Set `CHROMIUM_PATH` to use an existing browser executable. The test uses an offline browser context and never opens a market.

```sh
BITPONT_WALLET_BROWSER=1 node --test tests/wallet-package.test.mjs
```

## Check a Safe payout batch on Base

For a treasury preparing vendor payments, compare a proposed [Safe Transaction Builder](https://help.safe.global/articles/4180673514-transaction-builder) JSON export with spendable USDC before asking signers to review. Two transfers of 12.000001 and 12.999999 USDC require 25 USDC. A balance of 20 USDC with 2 reserved for another obligation leaves a 7 USDC gap.

Use [safe-payouts.mjs](safe-payouts.mjs) beside [funding.mjs](funding.mjs). In an existing Safe App with a trusted parent, pass its [Safe Apps SDK](https://github.com/safe-global/safe-apps-sdk) instance. Restrict allowed domains to the exact trusted origin, such as `/^https:\/\/app\.safe\.global$/`. Read only after the user requests a check. Obtain the expected Safe address from an independent treasury record. Treat the parsed batch and reservations as an immutable snapshot.

### Try the payout review without a wallet

Open the [offline Safe example](safe-demo/README.md) for a synthetic batch,
a standalone browser simulator and optional command-line checks. On a
successful **Safe payout preview** run in this repository, sign in to GitHub
and download **Bitpont-Safe-Review.zip** from the run summary within seven
days. Extract it and open **Bitpont-Safe-Simulator.html** in a browser.
Use the build instructions in the example when the download has expired.

Select **USDC on Solana** and check the sample balance to see a bridge
for the 7 USDC shortfall. Leave the external link closed. Select **27 USDC**
and check again to see the action disappear. The simulator checks a mock
destination balance only. Confirm the beneficiary Safe, actual destination
credit and payout approval separately in a real integration.

### Show a shortfall inside a Safe App

Use a dedicated empty element with `aria-live="polite"` for the result. The host supplies the SDK, a button with `type="button"`, and a picker with an empty default and the optional source values below. The check runs only on request.

```js
import { mountSafePayoutReview } from './safe-payouts.mjs';

const review = mountSafePayoutReview(output, sdk);
checkButton.onclick = () => review.check(batch, {
  safeAddress: treasuryAddress,
  reservedUnits: '2000000',  // other obligations, in millionths of USDC
  source: sourcePicker.value
});
sourcePicker.onchange = review.invalidate;
```

Call `review.invalidate()` on any edit or change of batch, reservation, account or network. Call `review.destroy()` on unmount and remove your own handlers. Both cancel pending reads and clear the result. A new check supersedes the last one. The view clears when the page becomes hidden, freezes or navigates away. After returning, ask for a new check.

For the sample shortfall the view shows **7 USDC needed on Base**. This is the net gap. Choose the input amount using a fresh quote. Only a recognized source adds a link. A covered balance, invalid batch or failed read offers no funding action. The view checks expiry again on activation and when opening the link menu. An already opened menu or copied URL cannot be recalled.

**Check the destination before funding.** The Base swap has no separate receiving address. Use it only when the connected wallet is the intended Safe. For a bridge, check the receiving address on Base against the independently verified Safe address. The browser view opens at the source token so the receiving field is easier to find on a phone. No address is inserted into the link.

### Use the balance reader with a custom UI

```js
import { readSafePayouts } from './safe-payouts.mjs';

const controller = new AbortController();
const result = await readSafePayouts(sdk, batch, {
  safeAddress: treasuryAddress,
  reservedUnits: '2000000',  // other obligations, in millionths of USDC
  source: selectedSource,    // selected by the user, optional
  signal: controller.signal
});

if (!controller.signal.aborted && result.state === 'shortfall' && result.url && Date.now() < result.validUntil) {
  // Render result.label and result.url with rel="noopener noreferrer".
  // Show result.missingUnits as the net gap, never as the input amount.
}
```

Choose a source you control. Use `base-eth` for a [Base swap](https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace). To bridge native USDC to Base, choose `ethereum-usdc`, `solana-usdc`, [`arbitrum-usdc`](https://www.bitpont.com/bridge/arbitrum/usdc/base/usdc/#bridgeTicket), [`optimism-usdc`](https://www.bitpont.com/bridge/optimism/usdc/base/usdc/#bridgeTicket), [`avalanche-usdc`](https://www.bitpont.com/bridge/avalanche/usdc/base/usdc/#bridgeTicket) or [`polygon-usdc`](https://www.bitpont.com/bridge/polygon/usdc/base/usdc/#bridgeTicket). Without a choice there is no link. The review does not check the source balance or request a quote.

On Polygon PoS, confirm [Circle's native USDC contracts](https://developers.circle.com/stablecoins/usdc-contract-addresses) on both chains. USDC.e is unsupported. Budget for [POL gas](https://docs.polygon.technology/pos/concepts/tokens/pol), any token approval and any separate POL charge shown in the quote. Verify the destination Safe and compare the fresh minimum received with the shortfall. Confirm the actual Base credit before reviewing the payout separately.

For a treasury that holds **Binance-Peg USDC on BNB Smart Chain**, add an optional `bnb-usdc` choice for the [bridge to Base](https://www.bitpont.com/bridge/evm-56/usdc/base/usdc/#sourceToken). Verify the [Binance-Peg contract](https://bscscan.com/token/0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d) on chain 56 and its 18 decimals. This asset differs from Circle’s native USDC. The payout batch still requires native USDC on Base, chain 8453, with six decimals. Check the source balance independently and keep BNB for approvals, gas and any extra provider charge.

For the sample 7 USDC gap, verify that a fresh quote delivers at least 7 USDC after all costs. The planner cannot confirm that a provider supports the receiving Safe contract. Check that the route accepts smart contract recipients and match the receiving address to the intended Safe on Base. Skip the route if either check fails. Verify the actual credit with a fresh Base balance check before asking signers to approve the payout separately.

Bitpont is optional. Fees may apply and Bitpont may earn a fee. Check fresh route availability and all costs before deciding. Only the market appears in the URL. No batch, address or amount goes to Bitpont. The SDK asks the Safe host for account and chain details, the current block and the Safe's USDC balance at that block.

Clear previous output before each read. Call `controller.abort()` and discard pending results on edits, account or network changes, navigation and unmount. The helper rechecks the supplied batch and options after the SDK replies. If the ordered recipients, amounts, Safe, network, reservations, source or signal differ, or the clock moves backwards between checks, it returns `unavailable`. Ask the user to check again. Always abort when replacing a batch or options object in your app. The helper only sees the objects passed to it.

The reader allows up to 15 seconds for the SDK and rejects a block at 30 seconds old. It uses both wall time and elapsed time. Treat `validUntil` as an upper bound in Unix milliseconds. Clear both the funding link and any coverage message on expiry, `pagehide`, `freeze` or loss of visibility. Abort the pending read too. Recheck on return because timers and clocks may pause during device sleep.

An unknown balance, invalid reserve, unsupported batch or covered amount must leave no funding action. For local planning, `reviewPayouts(batch, { safeAddress, balanceUnits, source })` accepts an independently checked spendable balance after reservations. This offline calculation cannot establish freshness.

The supported subset is 1–500 direct transfers of [Base USDC](https://developers.circle.com/stablecoins/usdc-contract-addresses) in a version 1.0 export with chain ID string 8453 and matching Safe origin. Each transaction must carry zero native value and specify an ERC-20 transfer using raw data, decoded address and uint256 fields, or both. Safe’s [Custom data view](https://github.com/safe-global/safe-react-apps/blob/be715a554110b76302ebd056b063b877b04b9783/apps/tx-builder/src/components/forms/SolidityForm.tsx#L199-L236) can retain both forms. The check counts that row once if the recipient and amount agree and rejects the whole batch if they disagree. Mixed assets, approvals, nested calls, self-transfers and ambiguous rows invalidate the whole review. Repeated payments count separately. Verify duplicates, beneficiaries, batch authenticity, checksum, pending obligations and approvals independently.

The review neither proposes nor signs a transaction. The person opening a market may control a different account from the Safe. Verify the destination Safe can receive the asset through that route. Skip any route that cannot deliver to the intended account. Compare the minimum with the gap after fees, allow for gas and confirm the actual Base credit before initiating the separate payout review.

Run `node --test tests/safe-payouts.test.mjs` from the repository root. Tests use synthetic batches and simulated reads.

## Simulate a Base checkout

From the repository root, run `python3 -m http.server 8080 --bind 127.0.0.1 --directory examples/usdc-funding` and open [the simulator](http://127.0.0.1:8080/checkout.html). The balance and merchant request are synthetic. The optional market links open live Bitpont pages. Leave them unopened for a fully local test.

1. With **Open for payment** and 18 USDC available for a 25 USDC order, check the 7 USDC shortfall. The link carries no amount. Replace any preset on Bitpont before requesting a quote. On a phone, selecting **Check balance and terms** brings the result into view. Pick a source token and network to see the full market on the link.
   Select **Discounted to 18 USDC** with the same balance. Recheck to confirm the shortfall disappears. With **No ETH on Base**, only gas routes should remain. Restore the original order and gas balance before continuing.
2. Select **Payment pending**, **Already paid** or **Status unavailable**. The market choices disappear even if the customer also lacks ETH. Switching back to **Open for payment** requires another check.
3. Select a missing balance or another network and recheck. Both cases hide all funding links.
   Try **18 USDC expired** and **25 USDC expired**. Both show **Unable to verify**, even with no ETH for gas. Select **18 USDC valid for 3 seconds**, check again and wait for **Check again**. Repeat with the discount to see the coverage message expire too.
4. Select 25 USDC on Base and recheck. The balance covers the order. The demo stops before payment.
5. Keep 25 USDC and select **No ETH on Base**. Recheck to see six incoming ETH markets. Change the ETH balance to **0.0001 ETH available** and recheck. The routes disappear. The gas reserve is synthetic.
6. With the original sample balances, choose the [Solana USDC bridge to Base](https://www.bitpont.com/bridge/solana/usdc/base/usdc/#sourceToken). Check again. The same bridge should appear after the new review. Switch tabs and return. The action stays hidden until you recheck. You can test all of this without opening a market.
7. Right-click a fresh link and dismiss the menu. The route stays selected. The page checks the invoice, balances and one-minute deadline when the browser sends a menu event. It cannot revoke a saved URL or an already open menu.
8. Select **Explore all seven destinations**, then use Back. No market should be active. Review the restored form and select **Check balance and terms**. Reloading also requires a fresh check. Cancel to discard the result.

Keep a source preference only for the same open invoice and payer. The [example](checkout.html) remembers the source network, input asset and target asset on this page. It follows the visible choice on both input and change events. If the browser silently restores another option, the previous link is blocked. Check again to look up that choice in the fresh list. It never uses a previous URL to restore a link. Changing the sample invoice, balance or gas setting clears the preference. A gas bridge delivers ETH and cannot cover a USDC shortfall.

The six USDC-to-USDC bridge links in the checkout open at the source token so the receiving address is easier to see on phones. Check that the **Base receiving address is your own**, confirm the minimum after fees and allow for gas. The connected wallet receives the Base swap. The other bridges and the separate destination explorer keep their existing entry points.

Keep the sample controls, selected token label, shortfall and fee notice visible. A theme that replaces or duplicates the picker can leave a different token on screen. The example blocks a mismatched review on click, middle-click, context menu and drag. Restore the original controls or reload, then check the current balances and terms again.

Move the original review for a mobile layout. If a sticky summary copies the market, the simulator clears marked copies in the document on a source change, recheck or cancellation. A copy inserted later is blocked when used. After discounting the order to 18 USDC, verify that neither layout offers funding with the original balances.

When a customer leaves checkout, hide the links and cancel pending reads. On return, let them request another check. Confirm actual destination credit before resuming the separate payment. Run `node --test tests/checkout-routes.test.mjs` to exercise the page with synthetic controls.

### Keep the balance current while the merchant refreshes the invoice

For `checkout()` and `invoiceCheckout(readInvoice)`, have the trusted payer balance reader return a fresh object with `network`, `asset` and `units`. Pass the provider's original `expiresAt` in Unix milliseconds when available. For example, an 18 USDC balance valid for three seconds can support a review for at most three seconds, even if the merchant allows a full minute. Never extend the balance deadline on a cache hit.

Optional numeric `chainId` and `decimals` must match Base (8453) and native USDC (6). If any of these balance fields changes during the check or the balance expires, discard the result and read again. Use the earlier returned `expiresAt` to clear both funding actions and covered messages. When the provider gives no deadline, the host still needs to enforce freshness. Cancel the session on a payer change and start a new one.

The simulator uses `invoiceCheckout(readInvoice)`. The reader returns the merchant’s current `{ id, status }` for one invoice. Keep those fields out of the x402 offer and the market URL. A balance shortfall alone cannot tell you whether another payment attempt is pending.

The same nonempty invoice ID must be `open` before reading the balance and after refreshing the payment terms. A pending, settled, changed or unreadable invoice returns no routes. Treat uncertain attempts as unresolved until the merchant reconciles them. If the order changes, cancel the old session and clear any displayed links immediately. Use the original `checkout()` only for the balance and terms example without invoice tracking.

For orders that can change under the same ID, supply a complete `terms` object on every open invoice read. Fetch it from the merchant independently of the payment request. The [simulator](checkout.html) uses this form.

```js
const session = invoiceCheckout(async () => {
  const order = await readCurrentOrder();
  const { id, status, network, asset, amount, payTo, revision, expiresAt } = order;
  return { id, status, terms: { network, asset, amount, payTo, revision, expiresAt } };
});
const review = await session.check(readSpendableBalance, refreshPaymentRequest);
```

Use Base (`eip155:8453`), its exact USDC contract, a positive atomic-unit string such as `"18000000"` for 18 USDC, the merchant’s nonzero EVM recipient (distinct from the token contract) and a nonempty revision string. Use the merchant’s fixed expiry in Unix milliseconds. Change the revision on every amendment. Discard the result at `review.expiresAt` or earlier if the balance, quote or order changes.

A partial, expired or changed set of terms hides the links. The refreshed offer must match the merchant’s amount, recipient, network and token. With only `{ id, status }` the reader checks identity and status alone. Never include invoice terms, payer details or order identifiers in a funding URL.

This check controls the display of optional links. The merchant remains responsible for authenticating invoice state, matching the invoice to the offer, and preventing duplicate payments on the server. Nothing here confirms settlement or authorizes a retry.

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

Set the destination with `network` and `asset`. The panel starts with the local swap. Once the customer chooses a source, updating the destination on the same element keeps that exact asset and network when possible. For example, choosing USDC on Solana and changing the destination from Base to Ethereum gives the customer the [Solana to Ethereum USDC bridge](https://www.bitpont.com/bridge/solana/usdc/ethereum/usdc/#bridgeTicket).

If that source no longer works, the panel asks for another source and hides the market link. This happens when the selected USDC is already on the destination network or a host disables native bridges. The previous choice returns if it becomes eligible again, unless the customer chose a replacement. A new element starts fresh. The panel stores no payment or wallet details.

Each network has one local swap and six incoming USDC bridges. The optional `native-bridges` attribute adds six ways to start with another network's native asset. Omit the attribute for the original seven choices. These links open markets. The user must check availability, minimum received and fees for the actual amount. Leave enough of the source network's native asset for gas and any separate source charges.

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

## Fund a Solana Pay transfer

For [Wallet Standard accounts with Solana Kit](SOLANA-WALLET.md), read the payer’s SOL and associated USDC account together before offering a market.

A customer owes 25 USDC and has 18 USDC on Solana. If they choose SOL as the source, they can [review a swap](https://www.bitpont.com/swap/sol/usdc/#swap-workspace). If they choose Polygon USDC, they can [review a bridge](https://www.bitpont.com/bridge/polygon/usdc/solana/usdc/#bridgeTicket). The panel shows one link after it checks a shortfall and a funded source. Bitpont can earn a fee on eligible routes.

Use [solana-pay.mjs](solana-pay.mjs) **before payment**, after your wallet has validated a [Solana Pay transfer request](https://solana.com/developers/docs/tools/solana-pay/quickstart/transfer-requests) and confirmed the merchant. Supply the original URI and independent checkout terms from your app. Never derive the trusted terms from the QR code. This example supports mainnet USDC transfers only. It cannot authenticate a merchant or process transaction request URLs.

```js
import { solanaPayReview } from './solana-pay.mjs';
import { mountUsdcReview } from './source-panel.mjs';

export function offerFunding(root, previousPanel, verifiedUri, checkout, readSnapshot) {
  previousPanel?.destroy();
  const review = solanaPayReview(verifiedUri, checkout);
  if (!review) return;
  const { order, isCurrent } = review;
  return mountUsdcReview(root, order, readSnapshot, { isCurrent });
}
```

Pass the checkout's verified `recipient`, mainnet `network` (`solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp`), USDC `asset` (`EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`), `amount` in base units (`'25000000'` for 25 USDC), local `accountId` and `expiresAt` in Unix milliseconds. The helper checks the amount as decimal text, rejects duplicate funding fields and leaves the recipient, references, memo and labels out of the funding order. Keep the URI and account ID local.

Use the original invoice throughout the review. When supplied, `status` must be `'open'`, `pending` must be `false` and `decimals` must be `6`. Omit the EVM `chainId` field. Verify that payment is still due independently of the QR code. Refresh the invoice outside the callback. Destroy the panel before replacing the record or starting payment.

The local `isCurrent` check compares the invoice and its ordered references before and after the balance read and when a link is used. It also checks expiry and any scalar `id`, `revision` and `reviewId`. Start a fresh review after a failed check. The older `solanaPayOrder` returns only a snapshot for immediate use.

If two invoices have the same merchant and amount, use the references from your verified invoice to distinguish them. Pass `checkout.references` as an ordered array of Base58 strings, for example `[invoice.paymentReference]`. The entire list must match the scanned request, including the number and order of entries. Pass `[]` when the invoice requires no references. If the property is absent, the helper only checks each reference's encoding. Never copy the expected list from the scanned request.

On a mismatch, discard the previous panel and ask the customer to check the invoice before trying again. A reference match alone cannot verify the merchant or payment status. Confirm that the invoice is still unpaid before offering funding.

Use the [source balance format](#verify-one-source-for-a-usdc-shortfall) for `readSnapshot`. Reserve SOL for the final payment and any account creation. For a bridge, check source gas separately. Ask the customer to confirm the receiving wallet, minimum of at least 7 USDC in this example and [current costs](https://www.bitpont.com/fees/). The customer funds their **own** wallet.

Keep the returned panel for this checkout. Pass it as `previousPanel` whenever the request, wallet or source changes. Call `panel?.destroy()` when the checkout closes. On return, recheck balances, request status and expiry. The customer reviews and approves the original payment separately. Never retry a pending payment automatically.

Run `node --test tests/solana-pay.test.mjs` from the repository root with Node.js 24. The test uses synthetic checkout data and no wallet.

## Check a Solana MPP charge

For a one-time USDC charge in an HTTP 402 response, use the [Solana MPP wallet panel](SOLANA-MPP.md). It checks the selected challenge against an unpaid invoice before reading the payer’s balance. The owner can review a SOL swap or an incoming bridge without retrying the paid request.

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

Use the [Wagmi balance check](WAGMI.md#preview-an-x402-v2-payment) to review one selected funding source against the original offer and a verified invoice.

In your app, use the original `onBeforePaymentCreation` context. Supply a fresh spendable balance for the payer as `{network, asset, units}`, with units as an unsigned decimal string. One USDC is `"1000000"`. Keep your existing request validation, recipient review, spending limits and user approval.

If your balance reader supplies an `expiresAt` deadline, pass it through unchanged as an integer Unix timestamp in milliseconds. The preview rejects an expired or invalid read. For a shortfall or a covered balance, it returns the same deadline. Clear the result and disable any links at the earlier of that deadline and your invoice expiry. Check again before opening a link or resuming payment. Without a deadline, your app is responsible for expiring the read.

Optional top-level `decimals` and `chainId` fields on the balance or selected offer must agree with the USDC market. Use the number `6` for decimals. Use a numeric EVM chain ID such as `8453` for Base and omit it on Solana. Keep the original `network` and `asset` in all cases. A conflict on the offer returns `unsupported`. A conflict on the balance returns `balance-unknown`.

| Result from `reviewX402(context, balance)` | What your app should do |
| --- | --- |
| `shortfall` | Pause payment. Show `missingUnits` and let the user choose from `options` or cancel. |
| `covered` | Hide funding links. Check gas and payment terms separately. |
| `balance-unknown` | Refresh the payer's balance on the selected network. Never substitute zero. |
| `unsupported` | Skip the panel. Check the selected offer and asset. Only v2 `exact` with a listed USDC issuance is supported. |

To include native bridge inputs, call `reviewX402(context, balance, {nativeBridges: true})` as in the preview. Only a confirmed shortfall returns links. Use the option selected by the client. The helper checks that the original object is present in `accepts` and rejects detached copies. It checks funding fields only. It cannot verify a merchant or authorize payment.

## Check native gas separately

[Check payment gas with ethers v6](ETHERS.md) or [offer Trust Wallet, MetaMask and Phantom browser links](ETHERS.md#offer-an-optional-wallet-browser) after a balance check.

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

If an estimate or balance carries `decimals`, use the number `18` for native EVM gas or `9` for SOL. If a reader also returns `chainId`, it must match that row’s EVM network as a number. Omit it on Solana. Keep the required network and exact native asset identifier even when these optional fields are present.

On a confirmed shortfall, offer only incoming bridges from another network. A local swap can itself require gas. Check source gas, minimum output, any destination claim requirements and [fees](https://www.bitpont.com/fees/) before proceeding. A directory entry cannot guarantee a quote or delivery without destination gas. Costs may exceed the shortfall. No payer, balance or order data goes into the links.

Discard the options at `gas.expiresAt` or earlier on an account, network or order change, cancellation or return from a route. Recheck both balances, the gas estimate and payment terms before a separate wallet approval. Never resubmit the original payment automatically. Run `node --test tests/gas-funding.test.mjs` to check the native asset identities and 42 paths against the bundled catalogue.

## Verify a specific funding source

Use [the optional source panel](source-panel.mjs) when your wallet can check the selected input and source gas as well as the destination. It supports USDC transfers where the payer needs ETH on Ethereum, Base, Arbitrum or Optimism. Skip it for sponsored transfers. The sender must control the same account on both networks.

For example, a wallet holds 25 USDC on Base but has only 0.000008 ETH against an estimated 0.00002 ETH cost. The example below checks whether the proposed Arbitrum input and source gas fit the wallet’s balances. All values are synthetic.

```js
import { markets, reviewGasSource } from './funding.mjs';

const base = markets.find(m => m.network === 'eip155:8453');
const arb = markets.find(m => m.network === 'eip155:42161');
const native = '0x' + '0'.repeat(40);
const accountId = 'local-session';
const order = { accountId, network: base.network, asset: base.asset,
  amount: '25000000', expiresAt: Date.now() + 60000 };
const snapshot = {
  validUntil: Date.now() + 15000,
  usdc: { accountId, network: base.network, asset: base.asset, units: '25000000' },
  gas: { accountId, network: base.network, asset: native, units: '8000000000000',
    requiredWei: '20000000000000' },
  source: {
    network: arb.network, asset: native, amount: '1000000000000000',
    gas: { accountId, network: arb.network, asset: native, units: '2000000000000000',
      requiredWei: '100000000000000' }
  }
};
const result = reviewGasSource(order, snapshot);
// result.missingWei === '12000000000000'

// Alternatively, check a proposed 5 USDC input with separate source gas.
snapshot.source.asset = arb.asset;
snapshot.source.amount = '5000000';
snapshot.source.usdc = { accountId, network: arb.network, asset: arb.asset, units: '5000000' };
const alternative = reviewGasSource(order, snapshot);
```

Serve [source-panel.mjs](source-panel.mjs) beside [funding.mjs](funding.mjs) from your own site. Use both files from the same revision of the repository or the extracted Partner Kit 1.3.0. Give the panel an empty container and supply your own read-only callback.

```js
import { mountGasReview } from './source-panel.mjs';

const panel = mountGasReview(container, order, signal => wallet.readFundingSnapshot(order, { signal }));
// Call panel.invalidate() when the funding source changes.
// Call panel.destroy() when the account, network or order changes or the view closes.
```

Your host implements `readFundingSnapshot`. Verify the active account and chain before and after each read. Use a local session identifier, the exact contracts and spendable balances. All amounts are unsigned decimal strings in wei or USDC atomic units (six decimals). Include approvals and applicable network data fees in the gas budgets. Set `validUntil` to the earliest expiry of all balances and estimates, in Unix milliseconds. Individual `expiresAt` fields can shorten the deadline.

Only a verified gas shortfall with sufficient USDC on the destination and funds on the source produces a link. The URL carries only public network and asset names. The proposed input is a balance check. On Bitpont the user still needs to enter an amount and check availability, recipient, minimum ETH received and [fees](https://www.bitpont.com/fees/).

Opening the market, changing tabs or returning to the window clears the result. The user must check again. Cancel removes the panel. Keep payment approval separate. This example cannot initiate a payment.

Run `node --test tests/gas-source.test.mjs` for offline checks. With Python Playwright and Chromium installed, run `python3 tests/gas_source_browser.py` for the browser checks. Set `CHROMIUM_PATH` to use an existing executable.

## Verify one source for a USDC shortfall

Check each chain independently for both USDC and gas funding. For example, when bridging Arbitrum USDC to Base, any supplied `chainId` on the order or destination balances must be `8453`. On the selected input, its USDC balance and its gas balance it must be `42161`. A conflicting order is unsupported. Refresh inconsistent destination reads before reporting coverage. If a required source read disagrees, hide the link and check the source again.

Use `reviewUsdcSource` or `mountUsdcReview` when a checkout can verify a chosen input before offering a market. The review takes the same local order fields as the gas review. Pass a confirmed spendable USDC balance on the payment network. If that balance falls short, the source must have enough of the selected asset and native gas. For a same-network swap the selected input is native. An incoming bridge can use native currency or native USDC from another supported network. For Solana payments, a wallet that verifies the 18-decimal token and BNB balance can also offer [Binance-Peg USDC as a bridge input](SOLANA-WALLET.md#bridge-binance-peg-usdc-to-solana).

For payments on Base, Solana, Ethereum, Arbitrum, Avalanche, Polygon or Optimism, a payer can also select [Binance-Peg USDC on BNB Smart Chain](https://bscscan.com/token/0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d) as the input. Verify the contract and 18 decimals on both source records. The order and the [native USDC balance on the payment network](https://developers.circle.com/stablecoins/usdc-contract-addresses) use six decimals. Never use the pegged asset as payment.

This synthetic example checks an 8-token input against a 7 USDC shortfall. In a checkout, supply fresh reads for the same payer and a current gas budget including any approval. Use the same snapshot with `mountUsdcReview` for the interactive version.

```js
import { reviewUsdcSource } from './funding.mjs';

const accountId = 'local-session';
const base = { accountId, network: 'eip155:8453', asset: '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913' };
const peg = { network: 'eip155:56', asset: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d', decimals: 18 };
const order = { ...base, amount: '25010000', expiresAt: Date.now() + 60000 };
const review = reviewUsdcSource(order, {
  validUntil: Date.now() + 15000,
  usdc: { ...base, units: '18010000' },
  source: {
    ...peg, amount: '8000000000000000000',
    usdc: { ...peg, accountId, units: '9000000000000000000' },
    gas: { accountId, network: peg.network, asset: '0x' + '0'.repeat(40),
      units: '3000000000000000', requiredUnits: '2000000000000000' }
  }
});
```

Only offer the [BNB Smart Chain to Base market](https://www.bitpont.com/bridge/evm-56/usdc/base/usdc/#sourceToken) while the review is fresh and returns a URL. The payer must enter their own Base wallet, check a fresh quote, [fees](https://www.bitpont.com/fees/), BNB gas and the minimum USDC received. Verify the actual Base credit and ETH for payment gas before requesting separate payment approval.

For a same-network Base ETH swap, use this panel example.

```js
import { mountUsdcReview } from './source-panel.mjs';

const accountId = 'local-session';
const network = 'eip155:8453';
const asset = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
const native = '0x' + '0'.repeat(40);
const order = { accountId, network, asset, amount: '25000000', expiresAt: Date.now() + 60000 };

// Synthetic reads for this example. In a checkout, re-read each value.
const panel = mountUsdcReview(container, order, async () => ({
  validUntil: Date.now() + 15000,
  usdc: { accountId, network, asset, units: '20000000' },
  source: {
    network, asset: native, amount: '3000000000000000',
    gas: { accountId, network, asset: native, units: '5000000000000000',
      requiredUnits: '100000000000000' }
  }
}));
```

This example shows a 5 USDC shortfall and a checked input of 0.003 ETH on Base. The amount stays in the checkout. The market may open with a different preset. Before requesting a quote, check the network and tokens, replace any preset with the amount you intended to review, then compare the minimum output, gas and fees. If the input changes, check the new balance and gas budget again. The source check cannot predict how much USDC will arrive or whether the route is available. If the selected input is USDC, supply its balance as `source.usdc`. For native balances, use the zero address on EVM and `11111111111111111111111111111111` on Solana. Use decimal strings in atomic units. `source.gas.requiredUnits` is the gas budget in wei or lamports, including applicable approvals and network data fees.

On each manual check, verify the host account and selected network before and after the reads. Bind the results to the same local account ID. Pass the earliest read deadline as `validUntil`, and pass individual deadlines as `expiresAt` where available. For [React or Next.js](REACT.md) and [Vue 3](VUE.md), use the matching client component. For a manual mount in a React effect, return `panel.destroy` for cleanup. Destroy and remount on account, network or payment-request changes. Call `panel.invalidate()` when the selected funding source changes. The host can use the callback’s abort signal to discard superseded reads.

Both panels also accept an optional synchronous `isCurrent` callback in the fourth argument. Return `true` only if the checkout, source and payer still match the original selection. The panel checks before and after the balance read and when a direct or wallet link is activated. A thrown error or any other return value stops the review. Keep the existing event listeners and unmount cleanup. This local check does not query the merchant or guarantee settlement.

Both USDC and gas panels track elapsed time from mount as well as the clock deadlines. For example, a source gas estimate valid for five seconds limits the bridge to five seconds even if the order lasts a minute. A delayed browser timer cannot extend that review. The same check applies to direct links and mobile wallet links. If a read expires, check again with fresh balances and estimates. If the order expires, mount a new panel only after refreshing the order.

Use a dedicated container for each review. Keep the checked input, shortfall, market label, wallet disclosure and fee link together. A theme that copies the panel or hides these details can make a link misleading. If a responsive layout needs a second panel, mount it separately and supply its own current checkout state. Destroy the old instance before removing its container.

When the host supplies a source picker or payment method, have `isCurrent` compare the original selection with the visible, enabled controls on every call. A browser can restore a different network without firing a change event. Stop the review if a control is hidden, replaced or no longer shows the checked option.

Before opening a direct or wallet link, the panel checks the displayed details, destination and new-tab settings. The same checks run on a middle click, context menu or drag. Inspecting a current link leaves it available. If the panel reports changed details, restore the original controls and run the balance check again. A link already copied outside the page cannot be recalled. Always check the recipient, network, gas, fees and minimum received on a fresh quote.

The panel clears the offer after opening a market or losing focus. On return, a manual check uses current balances. A covered balance only removes the funding offer. The checkout needs a fresh payment request and separate wallet approval.

Run `node --test tests/usdc-source.test.mjs tests/source-panel-expiry.test.mjs` for balances, routes and expiry checks. Run `python3 tests/gas_source_browser.py --usdc` with Playwright and Chromium for the offline UI checks.

## When the user returns

1. On Bitpont, review a fresh quote, the destination wallet, minimum received, gas and [Bitpont and provider fees](https://www.bitpont.com/fees/). Availability can change. A shortfall is an output target, never a suggested swap input.
2. Wait for the credit in the payer's wallet. Refresh the actual balance on the required network. A click, return to the tab or source transaction alone cannot establish receipt.
3. If the customer still wants to pay, obtain a fresh request and review it separately. Never retry a payment automatically after funding.
