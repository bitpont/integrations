# Market and test data

The token catalogue in this release is a snapshot from December 18, 2026. A listing identifies one token on one network for a specific product. A token can occur in both swap and bridge catalogues.

| Product | Networks | Listings |
| --- | ---: | ---: |
| Swap | 26 | 31,595 |
| Bridge | 54 | 38,826 |

The compact per-network lists in [market-data.mjs](core/market-data.mjs) come from the Bitpont market catalogues. Checks compare listings and valid directions with [swap coverage](https://www.bitpont.com/api/v1/agent/discovery/swap-coverage), [network discovery](https://www.bitpont.com/api/v1/agent/networks) and [bridge discovery](https://www.bitpont.com/api/bridge/catalogue). The browser inflates only the networks it needs. Updated token data requires a new release. Use exact addresses across network boundaries. Symbols and free-form names may be duplicated, misleading or supplied by third parties.

Version 1.1.2 corrects the Ethereum bridge precision for [bTSLA](https://etherscan.io/token/0x14A5f2872396802C3Cc8942A39Ab3E4118EE5038), [bMSTR](https://etherscan.io/token/0xaC28C9178ACc8BA4A11A29E013a3A2627086e422) and [bNVDA](https://etherscan.io/token/0xA34C5e0AbE843E10461E2C9586Ea03E55Dbcc495). These Ethereum contracts use 18 decimals. The previous bridge snapshot recorded zero. Quotes for these contracts require matching precision in the catalogue and provider response.

Fourteen Solana token precisions were checked directly against finalized mint accounts at slot 483057111. The [mint records](tests/mint-precision.json) contain the identifiers, token programs and decimals. A listed market can lack liquidity, have minimum size requirements or be temporarily unavailable.

## Test fixtures

- [Historical estimates](tests/recorded.json) preserve the fee terms observed before Bitpont enabled its 0.40% LI.FI EVM market swap fee. Test data may show 0%. Live integrations read the returned amount, fee asset, basis and recipient. A quoted fee cannot establish settlement.
- The [Base](core/cases/base.json) and [BNB Chain](core/cases/bsc.json) examples are reconstructed ERC-20 transfer excerpts for comparison tests. Their off-chain inputs come from [Hummingbot Gateway issue 771](https://github.com/hummingbot/gateway/issues/771). The selected logs refer to [BaseScan](https://basescan.org/tx/0xf786a1537a52cf29ed2facdb787e63570e7a234120faf29ef59185fc2c404385#eventlog) and [BscScan](https://bscscan.com/tx/0xe6724562f97658639701a74b118957d6a6a8af23f0a05cf1c6ba635883e706f4#eventlog). Use complete receipts and verify finality for real transactions.
