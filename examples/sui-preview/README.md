# Test a Sui wallet preview offline

Use these three examples to check whether a wallet distinguishes the swap recipient from the fee recipient and detects a one-unit change to the minimum. The [JSON file](fixtures.json) contains unsigned, **synthetic** Sui TransactionData V1 bytes in base64. Only the quote values came from Bitpont. The expired quote was observed on Sui mainnet at 23:34:08 UTC on 27 December 2026.

**Do not sign, submit or dry-run these bytes.** Each example calls a fictional Move function at the zero address, uses a dummy sender, has no gas payment objects and expires at epoch zero. A successful decode says nothing about whether a production route would execute.

## Expected results

| Case | Expected output owner | Minimum in USDC base units | What the preview should report |
| --- | --- | ---: | --- |
| reference | Fixture sender | 554235 | Fields match this synthetic example. Execution remains unverified. |
| different-output-recipient | Second dummy address | 554235 | The output recipient changed while the fee destination stayed the same. |
| lower-minimum | Fixture sender | 554234 | The minimum fell by one base unit, or 0.000001 USDC. |

The quote sells 1,000,000,000 MIST (1 SUI). The 4,000,000 MIST fee is part of that input. The remaining 996,000,000 MIST goes to the mock swap. The quoted output was 557,021 USDC base units at 50 bps slippage tolerance. The gas budget is a synthetic cap. Keep gas used and total debit including gas unknown.

Read the two results of `SplitCoins` in order. The first goes to the [published fee recipient](https://www.bitpont.com/fees/). The second and a minimum go into `preview_fixture::mock_swap`. The last transfer sends the result of that call to the output recipient. A real swap can use other commands and arguments. These positions apply only to this fixture.

## Run the reference check

With Node.js 24, copy the two files into a temporary directory to keep the optional [Sui BCS library](https://sdk.mystenlabs.com/sui/bcs) separate from the Partner Kit. Installing the dependency requires npm access. The decoder then runs offline.

```sh
work=$(mktemp -d)
cp examples/sui-preview/fixtures.json examples/sui-preview/verify.mjs "$work/"
(cd "$work" && npm install --ignore-scripts --no-audit --no-fund @mysten/sui@3.2.0 && node verify.mjs)
```

For a wallet test, feed only `cases[i].bytes` to your own decoder. Compare the decoded fields to `quote`, `sender` and `recipient` afterwards. Replacing a decoded value with a quote field would hide the mismatch.

## Check a real preparation separately

Use the [hosted API reference](https://www.bitpont.com/developers/api-reference/) and a dedicated public test address you control. Keep the address and response private.

1. Request a fresh quote with `POST /api/v1/agent/swap/sui/quote` and `{"from":"sui","to":"usdc","amount":"1000000000","slippageBps":50}`.
2. Review one unexpired route. Use its ID as `quoteId` and the public test address as `wallet` in `POST /api/v1/agent/swap/sui/prepare`. Stop after preparation.
3. Compare the actual unsigned bytes and simulation against that route. Verify the sender, output owner, coin types, fee token, rate, amount, fee recipient and enforced minimum. Use simulated balance changes and gas for the total debit. If anything is unavailable, label the corresponding field unverified.

Quotes expire and vary by route. Never reuse the numbers in this file as an execution threshold.
