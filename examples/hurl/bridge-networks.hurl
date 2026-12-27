# One hosted MCP discovery sequence and one public API read. No dispatcher or quote.
# Guide: https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/
POST https://www.bitpont.com/api/v1/mcp?catalog=compact
Accept: application/json, text/event-stream
Content-Type: application/json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "initialize",
  "params": {
    "protocolVersion": "2025-11-25",
    "capabilities": {},
    "clientInfo": {"name": "bitpont-network-check", "version": "1.0"}
  }
}

HTTP 200
[Asserts]
header "MCP-Session-Id" not exists
jsonpath "$.id" == 1
jsonpath "$.error" not exists
jsonpath "$.result.protocolVersion" == "2025-11-25"
jsonpath "$.result.serverInfo.name" == "bitpont"

POST https://www.bitpont.com/api/v1/mcp?catalog=compact
Accept: application/json, text/event-stream
Content-Type: application/json
MCP-Protocol-Version: 2025-11-25
{"jsonrpc":"2.0","method":"notifications/initialized"}

HTTP 202

POST https://www.bitpont.com/api/v1/mcp?catalog=compact
Accept: application/json, text/event-stream
Content-Type: application/json
MCP-Protocol-Version: 2025-11-25
{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}

HTTP 200
[Asserts]
jsonpath "$.id" == 2
jsonpath "$.error" not exists
jsonpath "$.result.tools[?(@.name == 'bitpont_getTool')].name" == "bitpont_getTool"

POST https://www.bitpont.com/api/v1/mcp?catalog=compact
Accept: application/json, text/event-stream
Content-Type: application/json
MCP-Protocol-Version: 2025-11-25
{
  "jsonrpc": "2.0",
  "id": 3,
  "method": "tools/call",
  "params": {
    "name": "bitpont_getTool",
    "arguments": {"name": "bitpont_read_bridge_networks"}
  }
}

HTTP 200
[Asserts]
jsonpath "$.id" == 3
jsonpath "$.error" not exists
jsonpath "$.result.isError" not exists
jsonpath "$.result.structuredContent.name" == "bitpont_read_bridge_networks"
jsonpath "$.result.structuredContent.id" == "bridge.networks"
jsonpath "$.result.structuredContent.method" == "GET"
jsonpath "$.result.structuredContent.publicAccess" == true
jsonpath "$.result.structuredContent.scope" == "discovery:read"
jsonpath "$.result.structuredContent.annotations.readOnlyHint" == true
jsonpath "$.result.structuredContent.annotations.destructiveHint" == false
jsonpath "$.result.structuredContent.inputSchema.required" count == 0

# Verify selector IDs without relying on list order. This does not test route availability.
# https://www.bitpont.com/bridge/networks/base/
# https://www.bitpont.com/bridge/networks/solana/
GET https://www.bitpont.com/api/v1/read/bridge.networks
Accept: application/json

HTTP 200
[Asserts]
jsonpath "$.resource" == "bridge.networks"
jsonpath "$.state" == "available"
jsonpath "$.pagination" == null
jsonpath "$.data.isPartial" == false
jsonpath "$.data.unavailableProviders" count == 0
jsonpath "$.data.chains[?(@.id == 'evm:8453')].id" == "evm:8453"
jsonpath "$.data.chains[?(@.id == 'evm:8453')].name" == "Base"
jsonpath "$.data.chains[?(@.id == 'evm:8453')].family" == "evm"
jsonpath "$.data.chains[?(@.id == 'evm:8453')].nativeSymbol" == "ETH"
jsonpath "$.data.chains[?(@.id == 'solana:mainnet')].id" == "solana:mainnet"
jsonpath "$.data.chains[?(@.id == 'solana:mainnet')].name" == "Solana"
jsonpath "$.data.chains[?(@.id == 'solana:mainnet')].family" == "svm"
jsonpath "$.data.chains[?(@.id == 'solana:mainnet')].nativeSymbol" == "SOL"
