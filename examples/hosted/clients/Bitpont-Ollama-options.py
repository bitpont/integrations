"""Read the Bitpont options contract requirements and verify Ollama tool mapping.

Tested on Python 3.12 with mcp==2.4.1 and ollama==0.6.5.
Setup guide https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/
No Ollama server, model, key, wallet or actual contract order is used.
"""

import asyncio
import json

from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client
from ollama import Tool


def example_tool(result):
    tool = next(t for t in result["tools"] if t["name"] == "bitpont_getToolExamples")
    return {
        "type": "function",
        "function": {
            "name": tool["name"],
            "description": tool.get("description", ""),
            "parameters": tool["inputSchema"],
        },
    }


async def main():
    url = "https://www.bitpont.com/api/v1/mcp"
    async with streamable_http_client(url) as (read, write, *_):
        async with ClientSession(read, write) as session:
            await session.initialize()
            response = await session.list_tools()
            result = response.model_dump(mode="json", by_alias=True, exclude_none=True)
            mapped = Tool.model_validate(example_tool(result)).model_dump(exclude_none=True)
            function = mapped["function"]
            if function["name"] != "bitpont_getToolExamples":
                raise ValueError("Unexpected tool name")
            print("Ollama tool definition")
            print(json.dumps(mapped, indent=2))
            name = "bitpont_read_options_contract"
            answer = await session.call_tool(function["name"], arguments={"name": name})
            if answer.is_error or not answer.structured_content:
                raise RuntimeError("No tool metadata returned")
            print("Required fields for", name, answer.structured_content["required"])


if __name__ == "__main__":
    asyncio.run(main())
