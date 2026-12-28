# Funding review in React

For a single funding option, [choose a Bitpont.com market link](README.md#review-funding-on-bitpont). The customer reviews the quote and fees on Bitpont. Use this component when your app also needs to check balances before offering a route.

Serve the three source modules in your React app. Use `react.mjs`, `source-panel.mjs` and `funding.mjs` from the same commit.

```jsx
'use client';

import { BitpontFundingReview } from './bitpont-funding/react.mjs';

export function FundingHelp({ order, sourceRevision, readFundingSnapshot, showFundingHelp }) {
  return (
    <BitpontFundingReview
      enabled={showFundingHelp}
      mode="usdc"
      order={order}
      sourceRevision={sourceRevision}
      read={readFundingSnapshot}
    />
  );
}
```

For Next.js App Router, create the read callback inside a client component. Keep the callback stable with `useCallback` so renders for unrelated checkout fields do not reset the panel. The module renders an empty container during server rendering and attaches the panel after hydration. The first balance read follows the user’s check.

Use `mode="usdc"` to review funding for a shortfall or `mode="gas"` to review an ETH shortfall when the destination USDC is already covered. See the [request and balance formats](README.md) for each mode.

Change `sourceRevision` when the selected funding input or checkout request changes, even when two requests have equal amounts. Use a simple local counter. Changes to the account, destination asset, network, amount, deadline or mode also create a fresh panel. Turning the component off or leaving the page aborts pending reads.

The read callback receives the current terms and an abort signal. Verify wallet identity and read spendable balances on the requested networks. Keep the account ID local. When the check says the amount is covered, let the user review a fresh payment request and authorize it separately.

From a clean checkout, run `npm ci --ignore-scripts` at the repository root, then `python3 tests/react_funding_browser.py` with Python Playwright and Chromium available. The test installs React into a temporary directory, server-renders the component, and checks hydration and cleanup with simulated balances.
