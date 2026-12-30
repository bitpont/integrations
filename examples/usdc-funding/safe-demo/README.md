# Try a Safe payout review on Base

Extract **Bitpont-Safe-Review.zip** and open **Bitpont-Safe-Simulator.html**
at the top of the extracted folder. The sample needs no server, account,
wallet, credentials or installation. Use only the fictional batch provided.
The simulator uses the Bitpont Safe reader with an in-memory SDK. It cannot
read a real balance, fetch a quote, propose a payment or confirm a deposit.

1. Choose **Balance only** and **Check sample balance**. Two payouts total
   25 USDC. The balance is 20 USDC and the reserve is 2. That leaves 18 for
   payouts and a **7 USDC** gap. No market should appear.
2. Select **USDC on Solana** and check again to see an optional bridge
   to native USDC on Base. Try **ETH on Base** for a swap. The link opens
   the real Bitpont site if selected. Leave it closed to stay offline.
3. Choose **27 USDC** and recheck. The balance covers the payouts and
   reserve. The market disappears. Try **26.999999 USDC** to see a
   0.000001 USDC gap. A market link cannot establish a viable minimum.
4. Try the delayed check and change the source while it is pending.
   The result must clear. A wrong network or stale block must never show
   coverage or a market. Results expire within 15 seconds.

## Before adapting the example

Use an independently verified Safe address and a trusted Safe Apps SDK
in a real host. Authenticate the batch and check beneficiaries, reservations,
pending obligations and gas. Clear the review on edits, navigation and
suspension. Keep payout details local. The market URL contains no amount,
address, batch or payment reference.

Confirm the source balance and exact token independently. Use native USDC
on the selected network, excluding USDC.e. The BNB Smart Chain option uses
Binance-Peg USDC on chain 56 with 18 decimals. Check the token details in
the simulator. For a swap the connected wallet must be the intended Safe.
For a bridge confirm the receiving address and provider support for delivery
to that Safe contract on Base, chain 8453. Never transfer to sample addresses.

Bitpont can earn route fees. Check the current quote, expiry, spender,
approvals, gas on both networks and all charges. A minimum below 7 USDC
after costs leaves the sample short. Confirm actual native USDC credit to
the intended Safe before requesting separate payout approval.

## Developer checks

From the repository root with Node.js 24 and Python 3, run

```sh
npm ci --ignore-scripts
node --test tests/safe-payouts.test.mjs tests/safe-demo/package.test.mjs
python3 -I -B examples/usdc-funding/safe-demo/package.py Bitpont-Safe-Review.zip
```

Choose a new ZIP filename. The builder uses the repository's pinned esbuild.
Only the build requires npm. From the repository or the extracted review
folder these checks need Node.js 24 alone.

```sh
node --test tests/safe-payouts.test.mjs
node examples/usdc-funding/safe-demo/try-safe.mjs
node examples/usdc-funding/safe-demo/try-safe.mjs solana-usdc
```

Other arguments are `base-eth`, `ethereum-usdc`, `arbitrum-usdc`,
`optimism-usdc`, `avalanche-usdc`, `polygon-usdc` and `bnb-usdc`.
The CLI prints a URL without opening it. Bridges use `#bridgeTicket` in
the CLI and `#sourceToken` in the browser. Both use `#swap-workspace`
for ETH. The CLI also removes a payment during a simulated read and
checks that the outdated result is discarded.

From the extracted folder run `shasum -a 256 -c SHA256SUMS` or
`sha256sum -c SHA256SUMS` to verify its contents. See the included LICENSE.
