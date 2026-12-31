# Bitpont workflows for Sim

These are independent Bitpont examples for Sim’s built-in Start, Function and API blocks. Each draft runs manually and makes one request. No Bitpont key, model or wallet connection is required. The workflows stop at review. They cannot sign, send or schedule payments.

## Import a Solana workflow

Configure the [Sim CLI](https://docs.sim.ai/cli/reference) for your workspace. From the repository root, preview the file, check the destination workspace and import it once. To review a payout file, replace `Bitpont-Solana-Quote.json` with `Bitpont-Solana-Payouts.json` in both commands.

```sh
sim workflows import-preview --workflow @examples/sim/Bitpont-Solana-Quote.json
sim workflows import --workflow @examples/sim/Bitpont-Solana-Quote.json
```

In the imported draft, set the values in **Start**, select **Run** and inspect **Review**. An error in **Validate** stops the workflow before it calls Bitpont. If the service rate-limits a request, check `Retry-After` before running again.

## Quote SOL and USDC

[Download the quote workflow](Bitpont-Solana-Quote.json). Use the default `0.1` SOL to try it. To sell USDC, change **asset** to `USDC` and **amount** to a positive decimal string. Use up to nine decimal places for SOL or six for USDC.

**Review** shows the estimated and minimum output, the fee in the output asset, and the time Bitpont served the estimate. The workflow requests 50 basis points of slippage tolerance. The price can change. Open [SOL to USDC](https://www.bitpont.com/swap/sol/usdc/) or [USDC to SOL](https://www.bitpont.com/swap/usdc/sol/), enter the amount and check a fresh quote and fees before signing.

## Review a Solana USDC payment file

[Download the payout workflow](Bitpont-Solana-Payouts.json). The sender, recipients, amounts and review ID go to Bitpont for planning. Sim may retain them in draft inputs and run history. Use only data you are permitted to share. Never enter private keys, recovery phrases, names or payroll notes.

1. Enter the sender’s public Solana address in **wallet**. Set **runid** to a unique review ID with 16 to 64 lowercase letters, digits or hyphens.
2. Paste plain text into **csv** with the exact header below. Replace both placeholders with distinct public addresses. Use 1 to 500 recipients, one per line. Amounts are positive USDC decimals with up to six places. Omit quotes, thousands separators and extra columns.

   ```csv
   address,amount
   FIRST_PUBLIC_ADDRESS,12.000001
   SECOND_PUBLIC_ADDRESS,12.999999
   ```

3. Expect two recipients totaling `25.000000` USDC for these amounts. **Review** checks each recipient and amount once, verifies batch totals and reports counts and amounts. A matching plan does not establish ownership, available funds or the validity of your source file.
4. To continue, open the [Solana wallet workspace](https://www.bitpont.com/treasury/solana-workspace/). Connect the sending wallet, then change the default SOL asset to USDC with six decimals and mint `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`. Inspect the balance, import the same CSV and review each recipient, amount and network fee before signing. An earlier [local draft](https://www.bitpont.com/treasury/solana-bulk-payments/) is a separate preview. The link carries no recipient data.

Run the offline checks with `node --test tests/sim-solana.test.mjs`.

## Compare GMX interest on Arbitrum in Sim

Run [Bitpont-GMX-Interest.json](Bitpont-GMX-Interest.json) to see which side has more open interest in each available market. One manual run makes a public GET to [Bitpont’s GMX market snapshot](https://www.bitpont.com/api/v1/read/gmx.markets). The workflow needs no Bitpont key, wallet or model. It has no schedule, transaction step or automatic retries.

### Run once

1. Configure the [Sim CLI](https://docs.sim.ai/cli/reference) for your workspace. From the repository root, preview the workflow.

   ```sh
   sim workflows import-preview --workflow @examples/sim/Bitpont-GMX-Interest.json
   ```

2. Check the preview and look for **Bitpont GMX interest on Arbitrum** in the workspace. If you already imported it, open that draft. Otherwise, import it once.

   ```sh
   sim workflows import --workflow @examples/sim/Bitpont-GMX-Interest.json
   ```

3. Open the draft, select **Run**, then inspect the **Compare** block’s result. Check `observedAt` (UTC) and `freshness` before using the data. On HTTP 429, follow `Retry-After` and review the [shared request limits](https://www.bitpont.com/developers/free-access/).

### Use the result

Match each row in `markets` by `network` and `address`. The symbol is a display label. Preserve `longInterest`, `shortInterest` and `longMinusShort` as decimal strings when storing or exporting them. The workflow subtracts with `BigInt` in raw units. A positive difference means more long interest, a negative difference means more short interest, and `"0"` means equal interest.

The result counts skipped rows in `unavailable`. An unusable snapshot, invalid amounts, duplicate available addresses or no available markets stop the comparison. Treat returned labels as data in downstream blocks.

To check the workflow structure and run the comparison against offline fixtures with Node.js 24, use the following command from the repository root.

```sh
node --test tests/sim-workflow.test.mjs
```

[API quickstart](https://www.bitpont.com/developers/quickstart/) · [Connect an MCP client](https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/) · [Plan a partner integration](https://www.bitpont.com/business/#partner-start)
