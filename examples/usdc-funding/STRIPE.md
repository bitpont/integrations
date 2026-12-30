# Offer USDC funding beside Stripe’s Payment Element

Shoppers choose where they plan to pay. The helper offers these optional ways to fund their own wallet.

| Intended payment network | Swap | Bridge native USDC from |
| --- | --- | --- |
| Base | [Base ETH](https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace) | [Solana](https://www.bitpont.com/bridge/solana/usdc/base/usdc/#bridgeTicket), [Ethereum](https://www.bitpont.com/bridge/ethereum/usdc/base/usdc/#bridgeTicket), [Arbitrum](https://www.bitpont.com/bridge/arbitrum/usdc/base/usdc/#bridgeTicket), [Avalanche](https://www.bitpont.com/bridge/avalanche/usdc/base/usdc/#bridgeTicket), [Polygon](https://www.bitpont.com/bridge/polygon/usdc/base/usdc/#bridgeTicket) or [Optimism](https://www.bitpont.com/bridge/optimism/usdc/base/usdc/#bridgeTicket) |
| Solana | [SOL](https://www.bitpont.com/swap/sol/usdc/#swap-workspace) | [Base](https://www.bitpont.com/bridge/base/usdc/solana/usdc/#bridgeTicket) |

For example, a shopper who holds native USDC on Ethereum and intends to pay on Base can choose **Base**, expand **Bridge USDC to Base from another network** and select **Ethereum**. These five extra sources never appear in the payment network picker. Check the source token contract before bridging. A bridged variant such as USDC.e may have a different contract.

Use this independent example for an existing USD checkout with [Stripe stablecoin payments](https://docs.stripe.com/payments/stablecoin-payments) enabled and a live PaymentIntent already bound to the Payment Element. Skip it for Stripe-hosted Checkout or an integration that creates the intent only on submit. Keep [stripe.mjs](stripe.mjs) beside [funding.mjs](funding.mjs).

Stripe decides which payment methods to offer. **Choosing a Bitpont market leaves the Stripe checkout unchanged.** Stripe hosts the final currency, network and wallet selection after redirect. If the customer cannot verify the token, network or amount in advance, they should continue to Stripe first. The merchant’s USD total does not establish a USDC shortfall.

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
const dispose = mountStripeFunding(
  document.querySelector('#funding'), payment, checkout.revision,
  async signal => {
    const response = await fetch('/checkout/funding', {
      signal, mode: 'same-origin', cache: 'no-store', redirect: 'error'
    });
    return response.ok ? response.json() : null;
  }
);
payment.mount('#payment-element');
```

The [change listener](https://docs.stripe.com/js/element/events/on_change) watches the [Payment Element selection](https://github.com/stripe/stripe-js/blob/master/types/stripe-js/elements/payment.d.ts). Only a complete, expanded crypto selection offers a network picker. The helper waits for an explicit network choice before calling the merchant. It reads no wallet balance and sends no Stripe data, referrer, order ID, amount or address to Bitpont.

Call `dispose()` **at the beginning of your submit handler**, before `elements.submit()` or `stripe.confirmPayment()`. Also call it when replacing the invoice, leaving checkout, receiving an order update or unmounting the Element. It removes the links, cancels pending reads and detaches the listener. Restart with a fresh checkout after a failed payment. Keep the existing [Stripe confirmation and webhook flow](https://docs.stripe.com/payments/accept-stablecoin-payments?payment-ui=elements&api-integration=paymentintents) in charge of fulfillment.

Ask the shopper to verify [fees](https://www.bitpont.com/fees/), slippage, minimum received, gas and delivery time before approving a swap or bridge. Check delivery in their own wallet before returning to pay. Opening Bitpont or receiving funds in that wallet never settles the invoice.

Run `node --test tests/stripe.test.mjs` from the repository root for offline coverage.
