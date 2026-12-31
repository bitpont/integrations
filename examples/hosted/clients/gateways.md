# Check a remote MCP connection

[Set up hosted Bitpont MCP](https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/) with Streamable HTTP at `https://www.bitpont.com/api/v1/mcp`. The discovery examples need no upstream credentials. Keep your own gateway authentication, restrictions and budget controls in place.

## Laravel MCP

In an application with the Laravel MCP client, list the available tools.

```php
use Laravel\Mcp\Client;

$tools = Client::web('https://www.bitpont.com/api/v1/mcp')->tools();
```

Look for `bitpont_discoverTools` and `bitpont_getToolSchema`. The initial result describes the helpers available to the client.

## Scalar and resource readers

Use `resources/list` and read `bitpont://guides/cross-chain-bridge` and `bitpont://products/bridge` with `resources/read`. Inspect `contents[0].mimeType` before parsing the text. One resource is a [Markdown guide](https://www.bitpont.com/help/ai-agents/cross-chain-bridge/) and the other is a JSON product description. The [Deno reader](Bitpont-Deno-MCP.ts) demonstrates the JSON case.

## Gravitee

Register the URL above with upstream authentication set to **None** for this public check. Give a test group only `bitpont_getToolSchema`. Use the name displayed to callers, including any prefix, with `{"name":"liquidity-v4.pool"}`. Inspect the returned inputs for `token0`, `token1` and `fee`.

## ngrok

For an MCP server labeled `markets`, restrict the test key to `markets/bitpont_discoverTools`. Use `tools/list` to check what the key exposes. The gateway may prefix the tool with `markets__`. On the individual server route look for `bitpont_discoverTools`. Stop if the restricted key can see `bitpont_callTool`.

## Portkey

Allow `www.bitpont.com` in the workspace egress settings if required by your administrator. In the MCP Registry, choose HTTP (Streamable HTTP), set the server slug to `bitpont` and use the Bitpont URL above. Keep your workspace connection authenticated. Test with these two schema-only requests, using any gateway prefix shown by your client.

```json
{"name":"bitpont_discoverTools","arguments":{"q":"gmx.markets","limit":3}}
```

```json
{"name":"bitpont_getToolSchema","arguments":{"name":"bitpont_read_gmx_markets"}}
```

Expect a public GET with no required fields. Compare with [GMX markets](https://www.bitpont.com/api/v1/read/gmx.markets) in a browser.

## DeepEval

With the Python MCP SDK v2 and DeepEval installed, collect an MCP server description before involving a model. Keep any later tool calls inside the open session.

```python
import asyncio
from deepeval.test_case import MCPServer
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client

async def inspect():
    url = "https://www.bitpont.com/api/v1/mcp"
    async with streamable_http_client(url) as (read, write, *_):
        async with ClientSession(read, write) as session:
            await session.initialize()
            listing = await session.list_tools()
            server = MCPServer(server_name=url, transport="streamable-http",
                               available_tools=listing.tools)
            print([tool.name for tool in listing.tools])
            return server

asyncio.run(inspect())
```
