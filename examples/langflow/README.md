# Check for duplicate token symbols with jq or Langflow

Before joining a token feed to a dashboard, check whether a symbol points to several identities. This example calls the [Bitpont bridge token API](https://www.bitpont.com/api/v1/read/bridge.tokens?chainId=evm%3A5042&q=USDC) once. It compares exact, case-sensitive matches by EVM chain, lowercase address and native status. It never picks an asset, requests a quote or connects a wallet.

## Run one lookup from a terminal

With curl and jq 1.7+, run the following from the repository root. Replace the ID and ticker to try another network.

```sh
sh examples/langflow/inspect.sh 5042 USDC
```

Check `unique_count` before using a symbol as a key. The Arc sample returned 13 identities with the exact symbol USDC. Its native balance had 18 decimals and its contract interface at `0x3600000000000000000000000000000000000000` had six. Those are different representations. A `conflicts` count above zero means a *single* identity came back with inconsistent decimal counts. Stop and investigate before doing any unit conversion.

Each response is a snapshot. A partial response can omit matches. An unknown observation time leaves freshness unverified. A single match does not establish issuer identity, transfer support or liquidity. Check [the issuer's contract list](https://developers.circle.com/stablecoins/usdc-contract-addresses) separately. Output includes at most 20 detail lines, with counts for the entire response.

## Import the Langflow preview

1. Download [token-symbol-audit.json](https://raw.githubusercontent.com/bitpont/integrations/main/examples/langflow/token-symbol-audit.json) and review the components before importing into Langflow. The Data Operations node needs the Python `jq` package in the Langflow runtime.
2. In **API Request**, check that the URL is on `https://www.bitpont.com/api/v1/read/bridge.tokens` with a single `chainId` and `q`. To switch from Arc to Arbitrum, change `5042` to `42161`. Keep the method as GET and redirects disabled.
3. Run **Chat Output** and check the coverage, freshness and addresses. Data Operations uses the same [jq expression](lookup.jq) as the terminal example. Parser formats the result. No language model or Bitpont key is used.

Tested with Langflow Executor 1.14.1 and Python jq 1.13.0. The standard level 4 validation and a graph replay using a saved Arc response passed. The strict validator flagged the disconnected note, generic edge types and a component registry import. A live Langflow run stopped at DNS resolution in the test environment. Keep the runtime's network protections enabled. Use the terminal command for an independent live check.

The exported flow embeds four standard Langflow components. Keep the [Langflow MIT notice](LANGFLOW-LICENSE.txt) with the export.

## Compare with hosted MCP

[Connect a client](https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/) to `https://www.bitpont.com/api/v1/mcp?catalog=compact` and try this request.

> Inspect bitpont_read_bridge_tokens with bitpont_getTool. Proceed only if it is public and read-only. Use bitpont_callTool with chainId evm:5042 and q USDC. Return all exact USDC matches grouped by chain, address and native status. Include decimal counts, conflicts, coverage and freshness. Stop before a quote.

## Example lookups

Run one row at a time. This table describes discovery queries. Check current availability in the response.

| Network | Chain ID | Ticker |
| --- | ---: | --- |
| Arbitrum | 42161 | USDC |
| Arc | 5042 | USDC |
| Codex | 81224 | USDC |
| Doma | 97477 | USDC.e |
| Elysium | 99901 | USDC |
| Gensyn | 685689 | USDC |
| HyperEVM | 999 | USDC |
| Manta Pacific | 169 | USDC |
| Mantle | 5000 | USDC |
| Metis | 1088 | METIS |
| Mode | 34443 | USDC |
| Mythos | 42018 | USDC.e |
| Plasma | 9745 | USDC |
| Scroll | 534352 | USDC |
| Somnia | 5031 | SOMI |
| Soneium | 1868 | USDT |
| World Chain | 480 | USDC |
| X Layer | 196 | USDC |
| Zora | 7777777 | WETH |

Run the offline checks with `python3 examples/langflow/test.py`. They compare the exported flow's expression with the terminal version and exercise ambiguous symbols, conflicting precision and invalid responses.
