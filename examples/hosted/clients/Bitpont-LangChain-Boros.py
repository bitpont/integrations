"""Select one hosted Bitpont MCP tool and read the Boros market schema.

Run with Python 3.12 after installing langchain==1.7.1 and mcp==2.4.1.
Guide https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/
No wallet, model, API key or transaction is needed.
"""

import asyncio

from langchain.mcp import MCPAdapter


async def main():
    async with MCPAdapter("https://www.bitpont.com/api/v1/mcp") as adapter:
        tools = await adapter.list_tools()
        target = "bitpont_getToolSchema"
        prefix_matches = [tool.name for tool in tools if tool.name.startswith(target)]
        print("Prefix matches", prefix_matches)
        selected = [tool for tool in tools if tool.name == target]
        if len(selected) != 1:
            raise RuntimeError(f"Expected one exact match, got {len(selected)}")
        print("Selected", selected[0].name)
        schema = await selected[0].ainvoke({"name": "bitpont_read_boros_markets"})
        if "bitpont_read_boros_markets" not in str(schema):
            raise RuntimeError("The response did not identify the requested schema")
        print(schema)


if __name__ == "__main__":
    asyncio.run(main())
