# BTCPay USDC invoice funding

This example adds one optional funding action beside a BTCPay invoice when a merchant's **trusted server** has verified a shortfall in native USDC on Base. A merchant can [mount the checkout panel](#mount-the-optional-checkout-panel) or render the result directly. It leaves the invoice and payment flow unchanged.

## Server-side boundary

Map the BTCPay response and the merchant's own account and balance reads to this shape on the server. Derive these fields independently of the browser. The account ID binds the shopper’s funding balances to this checkout. Never use the merchant’s receiving wallet as the shopper’s balance.

```js
{
  status: 'open', currency: 'USDC', network: 'base',
  asset: '0x833589fcd6eDb6E08f4c7C32D4f71b54bdA02913',
  amount: '25.00', accountId: 'sample-payer-123',
  expiresAt: 1798628400000
}
```

The balance snapshot must be bound to the same account and use the expected tokens on the indicated networks.

```js
{
  destination: { accountId: 'sample-payer-123', network: 'base', asset: '0x833589fcd6eDb6E08f4c7C32D4f71b54bdA02913', units: '18000000', expiresAt: 1798628400000 },
  source: { accountId: 'sample-payer-123', network: 'arbitrum', asset: '0xaf88d065e77c8cc2239327c5edb3a432268e5831', units: '10000000', gasReady: true, expiresAt: 1798628400000 }
}
```

`amount` and `units` are decimal strings. The destination uses six USDC decimals. `expiresAt` is the provider's short freshness deadline in Unix milliseconds. `gasReady` must come from an independent current check for the chosen source. A missing, stale or mismatched balance produces no link.

## Render the server result directly

```js
import { reviewBtcpayFunding } from './funding.mjs';

const result = reviewBtcpayFunding(invoiceProjection, balanceSnapshot, selectedSource);
if (result.state === 'shortfall' && result.url) {
  // Show result.label and result.url next to the invoice.
  // Show the fee notice and keep the normal BTCPay payment controls.
}
```

For a 25 USDC invoice and a fresh 18 USDC balance on Base, the gap is 7 USDC. A verified destination balance of `"0"` gives a gap of 25 USDC. If a read fails, leave the balance unknown. Never substitute zero.

1. With no source selected, show the IDs and labels in `result.options` as choices. They contain no market links. The shopper can choose Base ETH or USDC on Ethereum, Arbitrum, Optimism, Polygon, Solana or Avalanche C-Chain.
2. On selection, verify the invoice, account and both balances again on the server. Only a fresh positive source balance with gas ready can produce `result.url`. Use that one URL unchanged with `target="_blank" rel="noopener noreferrer"`. Never append addresses, invoice data or amounts.
3. Clear the result at `validUntil`, on a source or account change, and on return to the page. Check again before opening a link. The earliest applicable invoice or balance expiry wins. The server must supply its own current time.
4. Funding is optional. Bitpont can earn [fees](https://www.bitpont.com/fees/). The Base swap uses the connected wallet. For a bridge, check the receiving address on Base against the shopper’s own wallet. Replace any preset market amount. The market does not receive the invoice amount or the gap. A positive balance alone cannot establish affordability. Check a fresh quote, expiry, approvals, gas and provider costs. The minimum received after costs must cover the gap.
5. Confirm receipt in the shopper’s wallet, return to a current BTCPay invoice and pay separately. Only the merchant’s ordinary BTCPay payment confirmation establishes settlement. Neither opening a link nor funding a wallet pays an invoice.

### Example with USDC on Avalanche C-Chain

A shopper has 18 USDC on Base and 8 native USDC on Avalanche C-Chain. The 25 USDC invoice leaves 7 USDC to fund. Choose **USDC on Avalanche C-Chain** and press **Check funding**. Use `avalanche-usdc` for the source ID. The server verifies the balance on `avalanche` using the contract below and six decimal places. A balance of 8 USDC is `"8000000"` atomic units.

| Network | Chain ID | Native USDC |
| --- | ---: | --- |
| Avalanche C-Chain | 43114 | `0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E` |
| Base | 8453 | `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` |

Check the [issuer’s contract list](https://developers.circle.com/stablecoins/usdc-contract-addresses) and the [Avalanche network](https://build.avax.network/docs/primary-network). Reject USDC.e, other chains and symbol-only matches. Reserve AVAX for approvals, gas and any additional bridge charge. Confirm the shopper’s Base address and check a fresh quote for at least 7 USDC after costs. The link opens a market for comparison. It cannot guarantee that 8 USDC will cover the gap. A paid invoice, missing gas or stale balance must leave no market link.

## Mount the optional checkout panel

Serve [panel.mjs](panel.mjs) and [funding.mjs](funding.mjs) together as JavaScript modules. Publish both files in the same new versioned directory, such as `/assets/btcpay-7/`, and change the host import to that directory. A query on the panel alone leaves its sibling import unversioned. Mixing an older panel with the new source list can display an unnamed route.

Mount once beside the ordinary payment controls, only for a checkout that can accept native USDC on Base. This example needs a merchant endpoint. It does not install a BTCPay payment method or access a wallet.

### Merchant server

Implement a same-origin JSON POST handler at `/review` behind the merchant’s existing checkout authorization and request protections. Accept an empty object or a single `sourceId` from the exact list in `sources`. Reject unexpected keys and unsupported sources before any provider reads. Resolve the current shopper and invoice from the authorized checkout context. Keep concurrent carts separate, including in different tabs. Do not rely on a global last invoice.

After loading the current invoice and balances shown above, return only the review, with `Cache-Control: private, no-store`. Keep raw provider responses, wallet records, credentials and invoice details on the server.

```js
import { reviewBtcpayCheckout } from './funding.mjs';

// Inside the authorized handler, after fresh reads and source validation.
const review = reviewBtcpayCheckout(invoiceProjection, balanceSnapshot, sourceId);
return Response.json(review, { headers: { 'Cache-Control': 'private, no-store' } });
```

The wrapper uses the server clock. It returns `{ checkedAt, result }` and gives a covered balance an expiry as well. If the invoice, shopper or payment method changes during a read, discard it. Never replay a previous review on an error.

### Merchant page

Place an empty `<div id="funding"></div>` near the invoice. Run this code in a module on the same origin. Adapt the endpoint and any required request protection headers to the merchant application.

```js
import { mountInvoiceFunding } from './panel.mjs';

const panel = mountInvoiceFunding(document.querySelector('#funding'), async (sourceId, signal) => {
  const response = await fetch('/review', {
    method: 'POST', mode: 'same-origin', credentials: 'same-origin',
    cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sourceId }), signal
  });
  if (!response.ok) throw Error('Review unavailable');
  return response.json();
});
```

- Call `panel.clear()` immediately when the invoice, account, balances or network change. Call `panel.destroy()` before removing the container, leaving the eligible payment method or switching checkouts. Mount a new instance for the new checkout.
- Keep the original native source picker visible in its dedicated container. Exclude it from theme controls that hide, duplicate or replace selects. Keep the shortfall and cost warning visible too. If a theme rebuilds the panel, destroy the old instance, mount a new one and ask the shopper to choose again. Test by switching from Avalanche USDC to Base ETH and confirming that only the Base swap can open.
- The shopper can skip the panel, check with no selection or choose one of seven sources and press **Check funding**. There is no request on mount and no automatic navigation. Funding controls do not submit the form. Give the button, select and link visible focus and enough room for touch input and wrapping.
- A request times out after 15 seconds. The panel deducts the round trip from the server’s remaining time and caps the displayed review at 30 seconds from the request start. Changing the source, hiding the page or returning to it clears the review. Before opening the chosen link, the panel checks the displayed choice, destination and remaining time again. Dismissing the link menu keeps a valid review. A click or middle-click consumes it. Previously copied links cannot be recalled.
- The panel accepts only the exact market from the approved list. For the six bridges it changes only the fragment from `#bridgeTicket` to `#sourceToken` so the receiving field fits more phone screens. At 320 × 640 the comparison may still require scrolling. The Base ETH swap stays at `#swap-workspace`.

## Safety and verification

- Keep the ordinary BTCPay provider and customer choices unchanged. This is an opt-in alternative.
- Do not display a route when the destination asset, account or expiry is unknown.
- Do not display a selected route until the source asset, network, positive balance and gas readiness are freshly verified.
- A zero or missing fee is not treated as earned revenue. This example does not report usage or fees.
- Use only offline fixtures. No wallet, quote, order, address or customer data is sent to Bitpont by this module.

Run `node --test tests/btcpay-funding.test.mjs tests/btcpay-panel.test.mjs` from the repository root.

This example is prepared for Bitpont, a LiMiT product.
