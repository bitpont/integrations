# Funding review in Vue 3

For a single funding option, [choose a Bitpont.com market link](README.md#review-funding-on-bitpont). The customer reviews the quote and fees on Bitpont. Use this component when your app also needs to check balances before offering a route.

Copy `vue.mjs`, `source-panel.mjs` and `funding.mjs` from the same commit into your Vue app. The example uses your existing Vue 3 installation. The 1.3.0 Partner Kit includes the panel and funding helper. Use the repository for the Vue component and its matching dependencies.

```vue
<script setup>
import { BitpontFundingReview } from './bitpont-funding/vue.mjs';

defineProps({
  showFundingHelp: Boolean,
  order: Object,
  sourceRevision: Number,
  readFundingSnapshot: Function
});
</script>

<template>
  <BitpontFundingReview
    :enabled="showFundingHelp"
    mode="usdc"
    :order="order"
    :source-revision="sourceRevision"
    :read="readFundingSnapshot"
  />
</template>
```

Set `enabled` to the boolean `true` only when the customer wants funding help. A valid order renders an empty container on the server. Hydration attaches the controls. The first balance read follows the customer's explicit check.

Use [USDC mode](README.md#verify-one-source-for-a-usdc-shortfall) for a payment shortfall. For sender-paid gas when USDC is already covered, use [gas mode](README.md#verify-a-specific-funding-source) with `mode="gas"`. The snapshot fields differ between modes.

- Supply a stable `readFundingSnapshot(terms, signal)` function. Check the active wallet before and after the reads, pass the abort signal to the provider and return fresh balances with their deadlines.
- Keep the order reactive. The component watches the account, network, token, amount and expiry. Increment `sourceRevision` when the selected input or payment request changes, including two orders with identical amounts. Use a local counter, never a wallet address.
- Disabling the panel, unmounting it or leaving a page cached by `KeepAlive` cancels pending reads. Returning requires another manual check. After Cancel, change the revision to start a new review.

Market links carry public network and token names. Review the recipient, minimum received and [fees](https://www.bitpont.com/fees/) on Bitpont. After funding, refresh the balance and payment terms and request separate approval in the wallet.

Run `bash tests/vue-funding.sh` from the repository root with Node 24 and npm. The script installs Vue and jsdom in a temporary directory, server-renders with no browser globals and hydrates a simulated DOM using synthetic balances.
