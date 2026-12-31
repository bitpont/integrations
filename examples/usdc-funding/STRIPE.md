# Offer USDC funding beside Stripe’s Payment Element

Shoppers choose where they plan to pay. The helper offers these optional ways to fund their own wallet.

| Intended payment network | Swap | Bridge native USDC from |
| --- | --- | --- |
| Base | [Base ETH](https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace) | [Solana](https://www.bitpont.com/bridge/solana/usdc/base/usdc/#sourceToken), [Ethereum](https://www.bitpont.com/bridge/ethereum/usdc/base/usdc/#sourceToken), [Arbitrum](https://www.bitpont.com/bridge/arbitrum/usdc/base/usdc/#sourceToken), [Avalanche](https://www.bitpont.com/bridge/avalanche/usdc/base/usdc/#sourceToken), [Polygon](https://www.bitpont.com/bridge/polygon/usdc/base/usdc/#sourceToken) or [Optimism](https://www.bitpont.com/bridge/optimism/usdc/base/usdc/#sourceToken) |
| Solana | [SOL](https://www.bitpont.com/swap/sol/usdc/#swap-workspace) | [Base](https://www.bitpont.com/bridge/base/usdc/solana/usdc/#sourceToken) |

For example, a shopper who holds native USDC on Ethereum and intends to pay on Base can choose **Base**, expand **Bridge USDC to Base from another network** and select **Ethereum**. These five extra sources never appear in the payment network picker. Check the source token contract before bridging. A bridged variant such as USDC.e may have a different contract.

On a phone, the bridge opens at the source token. Check both networks, the amount and the receiving address before choosing **Compare routes**. Smaller screens may require scrolling. Swap links keep their original form target.

Use this independent example for an existing USD checkout with [Stripe stablecoin payments](https://docs.stripe.com/payments/stablecoin-payments) enabled and a live PaymentIntent already bound to the Payment Element. Skip it for Stripe-hosted Checkout or an integration that creates the intent only on submit. Keep [stripe.mjs](stripe.mjs) beside [funding.mjs](funding.mjs).

Stripe decides which payment methods to offer. **Choosing a Bitpont market leaves the Stripe checkout unchanged.** Stripe hosts the final currency, network and wallet selection after redirect. If the customer cannot verify the token, network or amount in advance, they should continue to Stripe first. The merchant’s USD total does not establish a USDC shortfall.

## Open the sample without a server

Download **Bitpont-Stripe-Payment-Element.zip** from the Stripe checkout preview
in the pull request checks. GitHub requires sign-in for the seven-day download.
Extract it and open **bitpont-stripe/Bitpont-Stripe-checkout-test.html** in a browser.
Use the steps below to try both networks. Previews stay in the sample checkout.

To make the same ZIP from a matching source checkout, run this from its root
with Python 3 and a new output filename.

```sh
python3 -I -B examples/usdc-funding/package_stripe.py Bitpont-Stripe-Payment-Element.zip
```

The ZIP includes the original sources, license, checksums and tests. The standalone
file embeds the two modules and needs no server. Keep that file for testing only.

## Run the developer source locally

Opening the source file directly can block its module imports and leave the
payment controls inactive. Use the extracted standalone file above or a server.

From the repository root, serve just this example directory on your computer.

```sh
python3 -m http.server 8080 --bind 127.0.0.1 --directory examples/usdc-funding
```

Open [the local checkout](http://127.0.0.1:8080/stripe-checkout.html). The [example](stripe-checkout.html) uses both helpers with a simulated Payment Element, invoice and PaymentIntent. It needs no credentials. All route previews stay on the page. The mock objects are for this exercise only. Use the matching HTML and module together. The example uses `mountStripeFundingPreview` with a callback that keeps all previews local. Use `mountStripeFunding` on a merchant checkout.

1. Choose **Crypto**, then **Base**. Preview the ETH swap or expand the bridge list and choose Ethereum. Inspect the public market URL under **Merchant controls**.
2. Wait 12 seconds. The links disappear. A reminder still tells you which network to check. Select a network again to request a fresh check.
3. Choose **Clear network**. The links, local preview and reminder disappear. Crypto stays selected. Choose **Slow funding check**, select a network and clear it within four seconds. The delayed reply must leave the picker blank. Select another network and wait for fresh links.
4. Switch to **Card** or simulate checkout submission. The funding controls and reminder disappear.
5. Reset, choose **Crypto**, then choose **Cancel during check** and a network. The sample cancels the order just before the earlier check returns. Neither funding links nor a payment attempt should appear. Choose **Open order** and a network again to restart.
6. Reset, select **Funding check unavailable** and try Crypto again. Payment stays available without funding links. Changing the state to **Order already paid** removes the controls and disables submission.

## Check the active checkout on the merchant server

Use your existing authenticated checkout session and server-side Stripe client. Resolve the shopper’s current invoice from your own records on every read. Use the same Stripe account as the original intent. The browser supplies no intent ID, order terms or routing parameters.

```js
import { stripeFundingWindow } from './stripe.mjs';

app.get('/checkout/funding', requireCheckoutSession, async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  try {
    const window = await stripeFundingWindow(stripe, () =>
      loadCurrentInvoice(req.session));
    res.json(window);
  } catch {
    res.status(503).json(null);
  }
});
```

Have your own `loadCurrentInvoice` return null if the session lacks access or submission has started. Otherwise return the merchant’s current terms.

| Field | Value |
| --- | --- |
| `revision` | Unique, opaque, nonsecret string shared with this checkout view. Rotate on order, session, intent or price changes. |
| `status` | `open` only while the order can still be paid |
| `intentId` | Stored Stripe PaymentIntent ID for this order |
| `currency`, `amountCents` | `usd` and the final total in integer cents, up to 1,000,000 |
| `expiresAt` | Merchant deadline in Unix milliseconds |

The helper reads the invoice before and after retrieving the [PaymentIntent](https://docs.stripe.com/api/payment_intents/object). It checks the amount, currency, live mode, availability of `crypto` and absence of an active or previous payment attempt in the returned fields. It returns only `{ revision, validForMs }` or null. The server calculates the remaining milliseconds using the earlier invoice deadline and caps the result at 30 seconds. Keep the Stripe secret key, full intent and customer data on the server.

Deploy the server and browser helpers together. The invoice still uses an absolute `expiresAt` on the server. The browser now expects a duration and hides links if it receives the old timestamp response. Always request a fresh response for the current selection. Never cache or reuse a previous result. The browser deducts the entire request time and checks the remaining time on click. Slow responses can shorten the offer or suppress it entirely.

## Connect the existing Payment Element

Put an empty `<div id="funding"></div>` beside the Payment Element on the merchant page. Attach the listener before mounting your existing Element. Supply the revision from the same authorized checkout view.

```js
import { mountStripeFunding } from './stripe.mjs';

const payment = elements.create('payment');
const { revision, amountCents } = currentCheckout();
const dispose = mountStripeFunding(
  document.querySelector('#funding'), payment, revision,
  async signal => {
    const response = await fetch('/checkout/funding', {
      signal, mode: 'same-origin', cache: 'no-store', redirect: 'error'
    });
    return response.ok ? response.json() : null;
  },
  () => {
    const view = currentCheckout();
    return view?.status === 'open' && view.submitting === false &&
      view.revision === revision && view.amountCents === amountCents;
  }
);
payment.mount('#payment-element');
```

In this example, `currentCheckout()` reads the merchant page's current local state synchronously. Return the displayed amount in cents, the revision, the order status and a boolean submission flag. Update that state before starting confirmation. The optional fifth argument must return exactly `true` for the same open checkout. The helper rechecks it around the merchant request, when the shopper returns and before a market opens. These checks make no additional requests. Without that callback, the host must notify the helper of every local update by calling `dispose()`.

The [change listener](https://docs.stripe.com/js/element/events/on_change) watches the [Payment Element selection](https://github.com/stripe/stripe-js/blob/master/types/stripe-js/elements/payment.d.ts). Only a complete, expanded crypto selection offers a network picker. The helper waits for an explicit network choice before calling the merchant. It reads no wallet balance and sends no Stripe data, referrer, order ID, amount or address to Bitpont.

When the picker is inside a form, a native form reset clears the network and reminder, removes the links and cancels any pending check. Only a fresh selection starts another check. This leaves the Payment Element alone. Mount the helper after placing its container in the form. If the host changes the invoice or replaces the form, dispose of the helper and mount a fresh one. Setting a select value in JavaScript does not trigger a new review. A replaced, moved or disabled network picker invalidates its links. Remount after replacing the picker. A native submit on its owning form also retires the review without preventing payment.

Keep the funding container dedicated to this helper. Leave the original network selector, market links, fee disclosure and receiving wallet guidance visible and unchanged. Avoid themes that hide the selector and insert a substitute. The helper rechecks the selector when the request finishes. Before a click, middle click, drag or context menu it checks the selection, link and guidance again. A silent edit can leave outdated text visible until the next check. Remount the helper with a fresh checkout after a theme replaces its controls.

Keep a single funding panel beside the Payment Element. Exclude its links from sticky or duplicated order summaries. A copied anchor loses the original checkout checks. The helper blocks marked copies in its document and its own DOM root and removes their URLs when the review ends. Keep the panel out of other shadow roots and frames. The helper cannot revoke a URL saved elsewhere. Deploy the updated module under a new versioned path and discard cached checkout fragments on upgrade.

To test a theme, use a synthetic checkout with navigation intercepted. Choose crypto and Base, expand the additional sources and copy the result into a sticky summary. A copied link should be inactive on click, middle click, context menu and drag. Change to card, reset, submit or let the review expire. The copied links should lose their destinations and a separate active checkout should keep its own choices. Verify the ordinary submit handler still runs. Return to crypto and request a fresh check.

Call `dispose()` **at the beginning of your submit handler**, before `elements.submit()` or `stripe.confirmPayment()`. Also call it when replacing the invoice, leaving checkout, receiving an order update or unmounting the Element. It removes the links, cancels pending reads and detaches the listener. Restart with a fresh checkout after a failed payment. Keep the existing [Stripe confirmation and webhook flow](https://docs.stripe.com/payments/accept-stablecoin-payments?payment-ui=elements&api-integration=paymentintents) in charge of fulfillment.

Ask the shopper to verify [fees](https://www.bitpont.com/fees/), slippage, minimum received, gas and delivery time before approving a swap or bridge. Check delivery in their own wallet before returning to pay. Opening Bitpont or receiving funds in that wallet never settles the invoice.

After a shopper follows a link, a local reminder names the destination network. If the browser pauses timers in another tab, the helper checks the deadline and selected network when the checkout becomes visible again. An expired review removes the links and keeps only the reminder for the original selection. Choose a network again for a fresh check. A context menu alone creates no reminder. A fresh network selection, payment method change or checkout teardown clears the reminder. No click is sent back to your server and the helper never infers delivery or payment from browser activity.

Run `node --test tests/stripe.test.mjs` from the repository root for offline coverage.
