# Check Base and Solana network selectors with Hurl

When you change a bridge network picker, check that its IDs and native units still match Bitpont. This example also checks whether the [hosted MCP](https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/) describes network discovery as public and read-only.

| Network | Bitpont ID | Family | Native unit |
| --- | --- | --- | --- |
| [Base](https://www.bitpont.com/bridge/networks/base/) | `evm:8453` | `evm` | ETH |
| [Solana](https://www.bitpont.com/bridge/networks/solana/) | `solana:mainnet` | `svm` | SOL |

## Run the check

Install [Hurl](https://hurl.dev/docs/installation.html). Inspect [bridge-networks.hurl](bridge-networks.hurl) and run it once from this directory.

```sh
hurl --test --max-time 25 --retry 0 bridge-networks.hurl
```

[Hurl test mode](https://hurl.dev/docs/running-tests.html) reports failed assertions and returns a nonzero exit code on failure. No model, Bitpont key, wallet or credentials are required.

1. Four Streamable HTTP POSTs to `https://www.bitpont.com/api/v1/mcp?catalog=compact` initialize the client, notify the server, list tools and call `bitpont_getTool` for `bitpont_read_bridge_networks`. The test expects a public GET with scope `discovery:read` and no required arguments. It never uses `bitpont_callTool`.
2. One GET reads the [public network catalog](https://www.bitpont.com/api/v1/read/bridge.networks). Each ID must occur once with the values above. Order and the number of unrelated networks can change. Partial data, pagination or unavailable providers fail the check.

A pass confirms those selector fields. The catalog can report unknown freshness. It cannot confirm a live route, token support, available liquidity or fees. This check never requests a quote, signs or submits a transfer.

## Handle failures

- Check for [request limits](https://www.bitpont.com/developers/free-access/) or an unavailable provider before changing a selector. Stop on HTTP 429 and respect the retry interval.
- The check targets Bitpont’s JSON responses, protocol `2025-11-25` and stateless initialization. A new session header, streaming response or explicit `isError: false` can signal a change to that response format. Review the current [MCP HTTP transport](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) and server behavior before updating the assertions.
- Keep routine automated tests local. One manual integration check is enough for each relevant change.

## Test locally

Run `python3 test_local.py` with Hurl on the path and Python assertions enabled. The script runs 21 cases against a loopback server and needs no external service. It stops before sending any requests if Python optimization disables assertions. The example uses [Hurl 8.1.0](https://github.com/Orange-OpenSource/hurl/releases/tag/8.1.0).

The original and reversed arrays must pass. Each negative case must return exit code 4 and fail exactly the expected JSONPath assertions in the Hurl JSON report. Both matching and conflicting duplicate Solana rows must fail, even when the first row is correct.
