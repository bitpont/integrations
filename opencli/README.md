# Check EVM token identities in OpenCLI

[Check USDC on Arc in Bitpont](https://www.bitpont.com/bridge/networks/evm-5042/) or [review the Arbitrum → Arc route](https://www.bitpont.com/bridge/arbitrum/usdc/evm-5042/usdc/#bridgeTicket). This example selects the 6-decimal USDC contract on Arc (`0x3600000000000000000000000000000000000000`). Verify the addresses, enter an amount and compare available quotes, minimum received and [applicable fees](https://www.bitpont.com/fees/).

A wallet may display several unrelated contracts under one symbol. The Bitpont plugin for [OpenCLI](https://github.com/jackwener/OpenCLI/blob/main/docs/guide/plugins.md) compares exact symbol matches on one EVM network. Each lookup sends the public chain ID and symbol in a single GET to Bitpont. It needs no browser, wallet, API key or model and cannot request a quote or submit a transaction.

## Try Arc USDC

Use OpenCLI 2.1.0 or later. Run `opencli plugin list` first. If `bitpont` is absent, review the [command](tokens.js) and [lookup](lookup.mjs), then install the plugin once.

```sh
opencli plugin install github:bitpont/integrations/bitpont
opencli bitpont tokens USDC --chain evm:5042 -f json
```

Compare the result with the [public API](https://www.bitpont.com/api/v1/read/bridge.tokens?chainId=evm:5042&q=USDC) and [Arc catalog](https://www.bitpont.com/bridge/networks/evm-5042/). On 19 December 2026 the results included an 18-decimal native USDC balance and a 6-decimal USDC contract at `0x3600000000000000000000000000000000000000`. Other contracts also used the USDC symbol. Coverage was partial. Current results can change.

**Using the result in an assistant?** Show the network, asset type, contract and decimals together. If the user wants a bridge estimate, open the relevant Bitpont route only after they select the exact asset. A symbol match alone does not establish a route. [Connect to hosted Bitpont MCP](https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/) or [plan capacity for an AI platform](https://www.bitpont.com/business/ai-platforms/#partner-start).

## Read the rows

- Use `chain` and `contract` together for contracts. A native balance has `kind: native` and `contract: null`. Never substitute a zero address.
- Keep `decimals` attached to its own entry. Matching the symbol or decimal count alone cannot identify an asset.
- Treat `coverage: partial` as incomplete. An absent symbol may exist outside the response. Verify identifiers independently before using them in a wallet.
- Enter an ASCII symbol of up to 16 characters, starting with a letter or digit. Dots, underscores and hyphens are allowed after the first character. Use an EVM ID from the [network reference](../docs/network-reference.md).

Malformed matching entries, contradictory metadata and unavailable data stop the lookup. The command performs no automatic retries. If rate limited, respect `Retry-After` and the [shared request limits](https://www.bitpont.com/developers/free-access/).

Run `opencli plugin uninstall bitpont` to remove it. To run the offline tests in a checkout, use `node --test tests/opencli.test.mjs` from the repository root.

[API quickstart](https://www.bitpont.com/developers/quickstart/) · [API limits](https://www.bitpont.com/developers/free-access/)
