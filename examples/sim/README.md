# Compare GMX interest on Arbitrum in Sim

Run [Bitpont-GMX-Interest.json](Bitpont-GMX-Interest.json) to see which side has more open interest in each available market. One manual run makes a public GET to [Bitpont’s GMX market snapshot](https://www.bitpont.com/api/v1/read/gmx.markets). The workflow needs no Bitpont key, wallet or model. It has no schedule, transaction step or automatic retries.

## Run once

1. Configure the [Sim CLI](https://docs.sim.ai/cli/reference) for your workspace. From the repository root, preview the workflow.

   ```sh
   sim workflows import-preview --workflow @examples/sim/Bitpont-GMX-Interest.json
   ```

2. Check the preview and look for **Bitpont GMX interest on Arbitrum** in the workspace. If you already imported it, open that draft. Otherwise, import it once.

   ```sh
   sim workflows import --workflow @examples/sim/Bitpont-GMX-Interest.json
   ```

3. Open the draft, select **Run**, then inspect the **Compare** block’s result. Check `observedAt` (UTC) and `freshness` before using the data. On HTTP 429, follow `Retry-After` and review the [shared request limits](https://www.bitpont.com/developers/free-access/).

## Use the result

Match each row in `markets` by `network` and `address`. The symbol is a display label. Preserve `longInterest`, `shortInterest` and `longMinusShort` as decimal strings when storing or exporting them. The workflow subtracts with `BigInt` in raw units. A positive difference means more long interest, a negative difference means more short interest, and `"0"` means equal interest.

The result counts skipped rows in `unavailable`. An unusable snapshot, invalid amounts, duplicate available addresses or no available markets stop the comparison. Treat returned labels as data in downstream blocks.

To check the workflow structure and run the comparison against offline fixtures with Node.js 24, use the following command from the repository root.

```sh
node --test tests/sim-workflow.test.mjs
```

[API quickstart](https://www.bitpont.com/developers/quickstart/) · [Connect an MCP client](https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/) · [Plan a partner integration](https://www.bitpont.com/business/#partner-start)
