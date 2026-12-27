# Bitpont USDC Route Lookup

Check whether the Bitpont catalog lists a USDC pair in a specific direction. The tool compares both chain IDs and both six-decimal ERC-20 contracts before returning a link. A symbol alone can identify several assets on the same network.

## Set up the tool

1. Install the plugin in Dify and add **Bitpont → Find a USDC route** to a workflow.
2. Select two different networks under **Source network** and **Destination network**. For a first check, choose **Arbitrum** and **World Chain**.
3. Run the node. Read the text summary or inspect the first object in the JSON output. Only use `route_url` if `status` is `listed`.

The plugin needs outbound HTTPS access to `https://www.bitpont.com/api/v1/agent/research/bridge-routes`. No Bitpont account, API key, wallet or OAuth setup is required. Each valid invocation sends one public catalog query. The plugin cannot request a price, prepare a transaction, sign or transfer assets.

## Interpret the result

For Arbitrum to World Chain, an exact match returns [the Bitpont catalog page for this pair](https://www.bitpont.com/bridge/arbitrum/usdc/evm-480/usdc/). The JSON identifies both networks, the two public contracts and the reported freshness. A listing says nothing about current provider availability, fees or liquidity. Unknown freshness means the observation time is unconfirmed.

| Status | Meaning |
| --- | --- |
| `listed` | One complete result matched both assets, direction and expected Bitpont path. |
| `not_returned` | The catalog returned no match for those two contracts. |
| `unverified` | Incomplete, conflicting or ambiguous data prevented a match. |
| `unavailable` | The service could not return a usable response. |
| `invalid_input` | Choose two distinct supported networks. No request was made. |

For any status other than `listed`, the tool leaves `route_url` empty. Check the [Bitpont bridge directory](https://www.bitpont.com/bridge/) manually instead of guessing a path or substituting a similar symbol.

The fixed list covers Arbitrum, Arc, Codex, HyperEVM, Plasma, World Chain and X Layer. It uses Circle’s mainnet USDC contract references checked on 19 December 2026. The Arc reference is the six-decimal ERC-20 interface. The gas balance has a separate representation. Changing a network or contract requires a source update.

## Developer reference

For an independent check, [connect a remote MCP client](https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/) to `https://www.bitpont.com/api/v1/mcp?catalog=compact` over Streamable HTTP. Inspect `bitpont_bridgeRouteSearch` with `bitpont_getTool` and confirm public read access before using it via `bitpont_callTool`. The plugin itself uses HTTP directly.

[Source repository](https://github.com/bitpont/integrations/tree/main/dify) · Support via partnerships@bitpont.com
