# Network and asset reference

Use the [offline lookup](../examples/asset-identity.mjs) in a checkout of the main branch with Node.js 24. It reads the [18 December 2026 snapshot](../DATA.md). It makes no requests and takes no wallet address or key. Use a token contract, mint or catalogue identifier.

## When two assets share a symbol

On Arc, searching the two product lists for USDC returns 13 distinct identifiers. The bridge catalogue uses the all-zero identifier for the native balance with 18 decimals. The ERC-20 interface listed in [Circle’s contract directory](https://developers.circle.com/stablecoins/usdc-contract-addresses) uses six decimals and appears in both lists. A ticker alone cannot tell an integration which unit to use. The all-zero identifier represents a native asset in these examples. Never use it as a transfer destination.

```sh
node examples/asset-identity.mjs evm:5042 --symbol USDC
node examples/asset-identity.mjs evm:5042 --address 0x3600000000000000000000000000000000000000
```

On Etherlink, compare the native XTZ entry with WXTZ. The [Etherlink exchange guide](https://docs.etherlink.com/evm/tools/exchanges/) explains how to distinguish Etherlink XTZ from Tezos layer 1 XTZ.

```sh
node examples/asset-identity.mjs evm:42793 --address 0x0000000000000000000000000000000000000000
node examples/asset-identity.mjs evm:42793 --address 0xc9b53ab2679f573e480d01e0f49e2b5cfb7a3eab
```

For USDC on Edge and Codex, check each destination separately against Circle’s contract directory. Each chain has one bridge record in this snapshot. Neither lookup establishes liquidity or transfer availability.

```sh
node examples/asset-identity.mjs evm:3343 --address 0x98d2919b9A214E6Fa5384AC81E6864bA686Ad74c
node examples/asset-identity.mjs evm:81224 --address 0xd996633a415985DBd7D6D12f4A4343E31f5037cf
```

## Check the units for a bridge amount

On Stable (`evm:988`), [USDT0 pays for gas](https://github.com/stablelabs/dev-docs/blob/f2c78d0f6775069566689a620709027d4f999ab7/docs/pages/en/explanation/usdt-as-gas-token.mdx). The [two interfaces share a balance](https://github.com/stablelabs/dev-docs/blob/f2c78d0f6775069566689a620709027d4f999ab7/docs/pages/en/explanation/usdt0-behavior.mdx) and use different units. The native interface has 18 decimals. The bridge catalogue identifies the six-decimal ERC-20 interface by contract, so its record has `native: false`. Leave some USDT0 for gas.

```sh
node examples/asset-identity.mjs evm:988 --address 0x779ded0c9e1022225f8e0630b35a9b54be713736
```

For the same input quantity, the kit's [quote builder](../core/market-quote.mjs) produces these integer strings from the selected source record.

| Source record | Input quantity | Request amount |
| --- | ---: | --- |
| Stable USDT0, ERC-20 | 1.25 | `"1250000"` |
| Arc USDC, ERC-20 | 1.25 | `"1250000"` |
| Arc USDC, native | 1.25 | `"1250000000000000000"` |

The [offline test](../tests/asset-identity.test.mjs) checks the conversion without sending a request. Look up the destination separately when interpreting output. A matching ticker or a network's gas precision cannot determine a token's units.

## Read the result

- Match the chain ID exactly. EVM addresses ignore letter case. The lookup does not validate checksums. Other identifiers are case sensitive.
- A symbol search lists all matches and always requires a second lookup by address. A missing entry means this snapshot lacks the record. Check current chain data before drawing a conclusion.
- The same address can have different labels across products. Inspect the returned product, decimals, native flag and warnings. Resolve conflicting precision against the deployed contract before converting amounts.
- Exit code `0` means the lookup completed without a blocking warning. It makes no claim about token authenticity or safety. Exit code `1` indicates an input or runtime error. Exit code `2` means review the JSON output before continuing.

## Audit the snapshot

```sh
node examples/asset-identity.mjs --audit
node examples/asset-identity.mjs --networks
```

The audit groups 70,421 listings by chain and identifier, giving 59,002 distinct pairs. Of these, 11,419 appear in both products. Version 1.1.2 [corrects three Ethereum bridge entries](../DATA.md). The audit reports zero precision or native asset conflicts. Two Solana entries still carry catalogue flags, so the audit returns code `2`. Recheck live metadata before using an amount.

## Compare native currencies with a local chain registry

The [offline checker](../examples/chain-metadata.mjs) compares the kit with an [ethereum-lists/chains](https://github.com/ethereum-lists/chains#aggregation) snapshot. Save [chains.json](https://chainid.network/chains.json) locally or use an existing copy. The script reads only local files and never calls registry RPCs, imports endpoints or changes the catalogue.

```sh
node examples/chain-metadata.mjs ./chains.json evm:988
node examples/chain-metadata.mjs ./chains.json evm:999 evm:81224 evm:42018
node examples/chain-metadata.mjs ./chains.json
```

With no IDs the script checks all 54 distinct EVM IDs in the kit. The other six networks use different identifier systems. To test a single chain, a local file can contain just one registry entry.

```json
[{"name":"Stable Mainnet","chainId":988,"nativeCurrency":{"name":"USDT0","symbol":"USDT0","decimals":18}}]
```

The [December 18 registry snapshot](https://github.com/ethereum-lists/chains/blob/e33306e07d85e74dd69e0cb9856626113043762c/chains.json) illustrates four cases.

- **Stable, 988.** The checker uses the network's documented USDT0 gas units described above. A legacy gUSDT label or six gas decimals needs review. The bridge contract keeps its six decimals.
- **HyperEVM, 999.** [HyperEVM mainnet](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/hyperevm) uses HYPE. The [registry record for 999](https://github.com/ethereum-lists/chains/blob/9208aeeacc41ec990b8f156434000c4f1ddd95e6/_data/chains/eip155-999.json) names Wanchain Testnet and WAN. Never select an RPC by this number alone.
- **Codex, 81224.** The kit lists a USDC contract without a native entry. The checker reports `native-unknown` and leaves the reference empty. Outside Stable, only explicitly native kit records supply reference units.
- **Mythos, 42018.** The registry lacks this ID. The checker reports `missing-id` without guessing from a similar name.

Exit code `0` means the selected currency fields agree. Code `2` means review the findings, including missing or duplicate IDs, malformed metadata, registry warnings and paused networks. Code `1` indicates an input or runtime error. Use a JSON array up to 8 MiB with positive, safe integer chain IDs. Verify network identity and route availability independently.

## Network identifiers

The table shows the slugs to use with the bundled catalogue. A dash means that product has no entry in this snapshot. Abstract and Zircuit remain available for historical inspection only. For current discovery on the other networks, [import one network in Postman or Bruno](../README.md#inspect-a-network-in-postman-or-bruno) or check the [swap network guide](https://www.bitpont.com/developers/swap-networks/).

| Network | Chain identifier | Swap slug | Bridge slug | Discovery |
| --- | --- | --- | --- | --- |
| Abstract | `evm:2741` | - | `evm-2741` | Paused |
| ApeChain | `evm:33139` | - | `evm-33139` | Available in collection |
| Aptos | `aptos:1` | `aptos` | - | Available in collection |
| Arbitrum | `evm:42161` | `arbitrum` | `arbitrum` | Available in collection |
| Arc | `evm:5042` | `arc` | `evm-5042` | Available in collection |
| Avalanche | `evm:43114` | `avalanche` | `avalanche` | Available in collection |
| Base | `evm:8453` | `base` | `base` | Available in collection |
| Berachain | `evm:80094` | `berachain` | `evm-80094` | Available in collection |
| BNB Chain | `evm:56` | `bnb` | `evm-56` | Available in collection |
| BOB | `evm:60808` | - | `evm-60808` | Available in collection |
| Boba Network | `evm:288` | - | `evm-288` | Available in collection |
| Celo | `evm:42220` | - | `evm-42220` | Available in collection |
| Codex | `evm:81224` | - | `evm-81224` | Available in collection |
| Cronos | `evm:25` | `cronos` | `evm-25` | Available in collection |
| Doma | `evm:97477` | - | `evm-97477` | Available in collection |
| Eclipse | `solana:EAQLJCV2mh23BsK2P9oYpV5CHVLDNHTx` | `eclipse` | - | Available in collection |
| Edge | `evm:3343` | - | `evm-3343` | Available in collection |
| Elysium | `evm:99901` | - | `evm-99901` | Available in collection |
| Ethereum | `evm:1` | `ethereum` | `ethereum` | Available in collection |
| Etherlink | `evm:42793` | `etherlink` | - | Available in collection |
| Flow EVM | `evm:747` | - | `evm-747` | Available in collection |
| Gensyn | `evm:685689` | - | `evm-685689` | Available in collection |
| Gnosis | `evm:100` | - | `evm-100` | Available in collection |
| HyperEVM | `evm:999` | `hyperevm` | `evm-999` | Available in collection |
| Ink | `evm:57073` | - | `evm-57073` | Available in collection |
| Katana | `evm:747474` | - | `evm-747474` | Available in collection |
| Linea | `evm:59144` | `linea` | `evm-59144` | Available in collection |
| Manta Pacific | `evm:169` | - | `evm-169` | Available in collection |
| Mantle | `evm:5000` | - | `evm-5000` | Available in collection |
| MegaETH | `evm:4326` | `megaeth` | `evm-4326` | Available in collection |
| Metis | `evm:1088` | - | `evm-1088` | Available in collection |
| Mode | `evm:34443` | - | `evm-34443` | Available in collection |
| Monad | `evm:143` | `monad` | `evm-143` | Available in collection |
| Morph | `evm:2818` | - | `evm-2818` | Available in collection |
| Mythos | `evm:42018` | - | `evm-42018` | Available in collection |
| Optimism | `evm:10` | `optimism` | `optimism` | Available in collection |
| Plasma | `evm:9745` | `plasma` | `evm-9745` | Available in collection |
| Plume | `evm:98866` | - | `evm-98866` | Available in collection |
| Polygon | `evm:137` | `polygon` | `polygon` | Available in collection |
| Robinhood Chain | `evm:4663` | `robinhood` | `evm-4663` | Available in collection |
| Ronin | `evm:2020` | - | `evm-2020` | Available in collection |
| Scroll | `evm:534352` | - | `evm-534352` | Available in collection |
| Sei | `evm:1329` | `sei` | `evm-1329` | Available in collection |
| Shape | `evm:360` | - | `evm-360` | Available in collection |
| Solana | `solana:mainnet` | `solana` | `solana` | Available in collection |
| Somnia | `evm:5031` | - | `evm-5031` | Available in collection |
| Soneium | `evm:1868` | - | `evm-1868` | Available in collection |
| Sonic | `evm:146` | `sonic` | `evm-146` | Available in collection |
| Sonic SVM | `solana:9qoRTAHGWBZHYzMJGkt62wBbFRASj6H7` | `sonic-svm` | - | Available in collection |
| Stable | `evm:988` | - | `evm-988` | Available in collection |
| Sui | `sui:mainnet` | `sui` | - | Available in collection |
| Tempo | `evm:4217` | - | `evm-4217` | Available in collection |
| TRON | `tron:728126428` | `tron` | - | Available in collection |
| Unichain | `evm:130` | `unichain` | `evm-130` | Available in collection |
| World Chain | `evm:480` | - | `evm-480` | Available in collection |
| X Layer | `evm:196` | - | `evm-196` | Available in collection |
| XDC | `evm:50` | - | `evm-50` | Available in collection |
| Zircuit | `evm:48900` | - | `evm-48900` | Paused |
| zkSync Era | `evm:324` | - | `evm-324` | Available in collection |
| Zora | `evm:7777777` | - | `evm-7777777` | Available in collection |
