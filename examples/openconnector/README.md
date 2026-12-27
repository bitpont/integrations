# Check an Arbitrum USDC import with OpenConnector

Two contracts can have the same ticker and decimal precision. Before importing a USDC record into an Arbitrum One workspace, compare the **full contract address** and expected decimals with [Bitpont’s bridge catalog](https://www.bitpont.com/bridge/networks/arbitrum/).

This example registers one read-only [custom provider](https://github.com/oomol-lab/open-connector/blob/main/docs/headless.md#custom-providers) inside your OpenConnector process. It needs no Bitpont key, wallet or hosted account.

## Run locally

Use Node.js 24.22.1 or later in the 24.x line. From this example directory, install the pinned runtime and run the offline tests.

```sh
npm install --ignore-scripts --no-package-lock --no-audit --no-fund
npm test
```

Run the live comparison once.

```sh
npm run demo
```

[demo.mjs](demo.mjs) calls `POST /v1/actions/bitpont.check_arbitrum_usdc` through the local runtime’s fetch handler. It opens no listening port. The demo creates a temporary data directory and local access tokens and removes the directory on exit.

Edit the input in the demo to compare your own import row. Use a public token contract for chain `evm:42161`. For example, changing the expected precision below to 18 produces a mismatch if the catalog still reports 6.

```json
{
  "chainId": "evm:42161",
  "contract": "0xaf88d065e77c8cc2239327c5edb3a432268e5831",
  "expectedDecimals": 6
}
```

## Read the result

Inspect `data.result`, `data.catalogDecimals` and `data.partial` in the response.

| Result | Meaning |
| --- | --- |
| `match` | A single non-native USDC record matched the supplied contract and expected decimals. |
| `precision_mismatch` | The contract matched but the catalog reports a different precision. Review the import row. |
| `not_returned` | This response omitted the contract. Its existence remains undetermined. |

If `partial` is true, treat the results as incomplete. The timestamp `servedAt` describes when Bitpont served the response. Confirm the contract separately with the issuer. A catalog match cannot establish authenticity or liquidity. Conflicting records and invalid responses stop the check.

## Add to an existing runtime

Import `bitpont` from [provider.mjs](provider.mjs) and include it once in the `customProviders` array passed to `createConnectorRuntime`. Permit the action only for the callers who need it. Keep your host's existing authorization and audit policies.

The provider makes one [fixed public GET](https://www.bitpont.com/api/v1/read/bridge.tokens?chainId=evm:42161&q=USDC) per check. It compares the address and decimals inside the host, so those input fields never go to Bitpont. It rejects redirects and uses OpenConnector’s fixed-host option to skip the second DNS lookup. Keep the destination constant. If you adapt the provider for user-defined endpoints, remove that option. No proxy or automatic retries are enabled. Observe [Bitpont request limits](https://www.bitpont.com/developers/free-access/).

In an existing OpenConnector MCP client, call `search_actions` with `{"service":"bitpont","query":"USDC"}`, then inspect `get_action_guide` for `bitpont.check_arbitrum_usdc`. Review the input before approving `execute_action`.

For direct agent access, use the [hosted Bitpont MCP guide](https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/) and Streamable HTTP endpoint `https://www.bitpont.com/api/v1/mcp?catalog=full`. The workspace comparison above runs in your OpenConnector host.
