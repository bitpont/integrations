# BTCPay USDC invoice funding

This example adds one optional funding action beside a BTCPay invoice when a merchant's **trusted server** has verified a shortfall in native USDC on Base. It is a reusable funding projection, not a BTCPay plugin and it does not change the invoice or payment flow.

## Server-side boundary

Map the BTCPay response and the merchant's own account and balance reads to this shape on the server. Do not accept these fields from a browser:

```js
{
  status: 'open', currency: 'USDC', network: 'base',
  asset: '0x833589fcd6eDb6E08f4c7C32D4f71b54bdA02913',
  amount: '25.00', accountId: 'merchant-account-123',
  expiresAt: 1798628400000
}
```

The balance snapshot must be bound to the same account and use exact token identity:

```js
{
  destination: { accountId: 'merchant-account-123', network: 'base', asset: '0x833589fcd6eDb6E08f4c7C32D4f71b54bdA02913', units: '18000000', expiresAt: 1798628400000 },
  source: { accountId: 'merchant-account-123', network: 'arbitrum', asset: '0xaf88d065e77c8cc2239327c5edb3a432268e5831', units: '10000000', gasReady: true, expiresAt: 1798628400000 }
}
```

`amount` and `units` are decimal strings. The destination uses six USDC decimals. `expiresAt` is the provider's short freshness deadline in Unix milliseconds. `gasReady` must come from an independent current check for the chosen source. A missing, stale or mismatched balance produces no link.

## Render an optional Bitpont route

```js
import { reviewBtcpayFunding } from './funding.mjs';

const result = reviewBtcpayFunding(invoiceProjection, balanceSnapshot, selectedSource);
if (result.state === 'shortfall' && result.url) {
  // Show result.label and result.url next to the invoice.
  // Show the fee notice and keep the normal BTCPay payment controls.
}
```

The initial result has no link until the customer selects a source. Choices are Base ETH, Ethereum USDC, Arbitrum USDC, Optimism USDC, Polygon USDC and Solana USDC. Each is an explicit Bitpont.com market. The URL contains only the market; never append an address, invoice ID or amount.

A market link opens a fresh quote and wallet review on Bitpont.com. It is not a payment, does not confirm delivery and does not retry an invoice. Tell the customer to compare the minimum received, gas, provider costs and [Bitpont fees](https://www.bitpont.com/fees/), approve only in their wallet, and then return to BTCPay. Re-read the invoice and destination balance before marking it paid.

## Safety and verification

- Keep the ordinary BTCPay provider and customer choices unchanged. This is an opt-in alternative.
- Do not display a route when the destination asset, account or expiry is unknown.
- Do not display a selected route until the source asset, network, positive balance and gas readiness are freshly verified.
- A zero or missing fee is not treated as earned revenue. This example does not report usage or fees.
- Use only offline fixtures. No wallet, quote, order, address or customer data is sent to Bitpont by this module.

Run `node --test tests/btcpay-funding.test.mjs` from the repository root.

This example is prepared for Bitpont, a LiMiT product.
