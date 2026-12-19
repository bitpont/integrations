# Separate Orca pool fees from adaptive base fees with dlt

Two [SOL–USDC pools on Bitpont](https://www.bitpont.com/liquidity/pairs/solana/orca/EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v-So11111111111111111111111111111111111111112/) can show the same percentage and tick spacing while using different fee models. Use the pool address as the identifier and keep the fee columns separate when loading a catalog.

## Run locally

Review [orca_pools.py](orca_pools.py) and [test_local.py](test_local.py). In a clean folder without existing dlt configuration, use [uv](https://docs.astral.sh/uv/guides/scripts/) to install the pinned Python dependency and run these commands.

```sh
uv run --python 3.12 test_local.py
uv run --python 3.12 orca_pools.py --live
```

The first command tests generated data locally without contacting Bitpont. The second makes one GET for [Orca pools with the specific SOL and USDC mints](https://www.bitpont.com/api/v1/read/solana-liquidity.pools?provider=orca&token0=So11111111111111111111111111111111111111112&token1=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v). No wallet, key or quote is used. It stops on an HTTP error. Respect [Bitpont’s limits](https://www.bitpont.com/developers/free-access/) before trying again.

Each run loads a [dlt resource](https://dlthub.com/docs/general-usage/resource) into a temporary [local filesystem destination](https://dlthub.com/docs/dlt-ecosystem/destinations/filesystem). It validates the normalized data and prints one JSON object per line, ordered by pool address. The script disables dlt telemetry for its process. It leaves no permanent pool table. In an existing pipeline, key snapshots by `observed_utc` and `pool_address` to avoid importing the same observation twice.

## Interpret the export

- `pool_fee_pct` is the reported pool trade fee. A value of 0.16 means 0.16%.
- `adaptive_base_pct` is only the starting percentage for an adaptive fee. The amount charged can differ.
- `unavailable` and `unrecognized` rows keep the address with both fee fields empty. A missing fee is never treated as zero.
- `partial` applies to the whole snapshot. Preserve this flag. Do not remove historical pools just because they are absent from a partial response.
- `observed_utc` dates the snapshot. It does not certify current fees. Review the pool address on Bitpont before using the data. The pair page includes transaction controls. This import never executes a transaction.

The example checks both mint addresses, token decimals and provider. It rejects duplicate pool addresses and invalid fee values. Tested with [dlt 1.33.0](https://github.com/dlt-hub/dlt/releases/tag/1.33.0) using a saved public response and separate generated fixtures.
