import json
from npcpy.serve import MCPClientNPC

client = MCPClientNPC(debug=False)
try:
    connected = client.connect_sync(
        {
            "url": "https://www.bitpont.com/api/v1/mcp",
            "transport": "streamable-http",
        }
    )
    if not connected:
        raise ConnectionError("MCP connection failed")
    get_schema = client.tool_map["bitpont_getToolSchema"]
    result = get_schema(name="boros.markets")
    if isinstance(result, dict):
        raise RuntimeError(result["error"])
    if getattr(result, "is_error", getattr(result, "isError", False)):
        raise RuntimeError("The server rejected the schema request")
    schema = json.loads(result.content[0].text)["inputSchema"]
    print(schema["properties"]["matured"]["enum"])
finally:
    client.disconnect_sync()
