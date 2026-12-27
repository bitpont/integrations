# Bitpont agent connections

[Connect to hosted Bitpont MCP](https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/) · [Try a lookup in your browser](https://www.bitpont.com/help/ai-agents/#agent-try) · [Download all nine settings files](https://raw.githubusercontent.com/bitpont/integrations/main/examples/agent-connections/Bitpont-Agent-Connections.zip) · [Bitpont AI](https://www.bitpont.com/ai/) · [API reference](https://www.bitpont.com/developers/api-reference/)

Start with one question. **Which input identifies the network in a bridge token lookup?** You can check the answer through hosted MCP or in the [REST request builder](https://www.bitpont.com/developers/api-reference/?resource=bridge.tokens#api-explorer). Neither requires a wallet.

To review a quote without granting an agent any more permissions, open [SOL to USDC on Solana](https://www.bitpont.com/swap/sol/usdc/#swap-workspace) or [SOL to USDC on Base](https://www.bitpont.com/bridge/solana/sol/base/usdc/#bridgeTicket). The second route crosses networks. Confirm the receiving network and [fees](https://www.bitpont.com/fees/) before signing.

## Choose a client

Use one Bitpont connection over Streamable HTTP. Update an existing entry in place. Review the file before merging its Bitpont entry into your settings. Preserve other servers and avoid loading the same connection twice. For public discovery leave credentials and headers empty.

The example URL depends on which tools the file enables.

- **Full catalogue** · Claude Code, Cursor and Grok Build use `https://www.bitpont.com/api/v1/mcp?catalog=full`. The reviewed list has 1,253 named tools over 32 pages. Require approval before calls, including any action that changes state. Inspecting a schema requires no calls to the listed tools.
- **Discovery only** · Codex, Copilot, Gemini CLI and the three model API fragments use `https://www.bitpont.com/api/v1/mcp?catalog=compact` with a two-tool allowlist. Keep the allowlist. The compact URL alone still exposes a dispatcher.

| Client | Settings | Where to use them |
| --- | --- | --- |
| [OpenAI Codex](https://developers.openai.com/codex/mcp) | [codex.toml](https://raw.githubusercontent.com/bitpont/integrations/main/examples/agent-connections/codex.toml) | Merge into `~/.codex/config.toml`. Check `codex mcp get bitpont`. Only search and schema inspection are enabled, with prompting requested. |
| [GitHub Copilot CLI and VS Code](https://code.visualstudio.com/docs/agents/reference/mcp-configuration) | [copilot.json](https://raw.githubusercontent.com/bitpont/integrations/main/examples/agent-connections/copilot.json) | For the Copilot CLI or a VS Code session using its native harness, use the workspace root `.mcp.json`. Check the two selected tools in the active session. |
| [Anthropic Claude Code](https://code.claude.com/docs/en/mcp) | [claude-code.json](https://raw.githubusercontent.com/bitpont/integrations/main/examples/agent-connections/claude-code.json) | Merge into a trusted project's `.mcp.json` and review the server in `/mcp`. Set tool permissions separately. |
| [Cursor](https://cursor.com/docs/context/mcp) | [cursor.json](https://raw.githubusercontent.com/bitpont/integrations/main/examples/agent-connections/cursor.json) | Merge into `.cursor/mcp.json`. Review the server in MCP settings and keep calls disabled for this check. |
| [Grok Build terminal](https://docs.grok.com/build/features/mcp-servers) | [grok-build.toml](https://raw.githubusercontent.com/bitpont/integrations/main/examples/agent-connections/grok-build.toml) | Merge into `~/.grok/config.toml`. Check `grok mcp doctor bitpont`. Review permissions separately. |
| [Gemini CLI](https://geminicli.com/docs/tools/mcp-server/) | [gemini-cli.json](https://raw.githubusercontent.com/bitpont/integrations/main/examples/agent-connections/gemini-cli.json) | Merge into the `mcpServers` section of `~/.gemini/settings.json`. Check the two selected tools with `/mcp`. |

Claude Code and Copilot can read the same project file. Choose one configuration per server and review each client's permissions independently. Cursor, Claude Code and Grok Build settings above register the URL without limiting tools. If your client cannot restrict or individually review calls, use the browser example instead.

**For chat apps**, check your workspace's remote connector support first. See the [ChatGPT](https://www.bitpont.com/ai/chatgpt/), [Claude](https://www.bitpont.com/ai/claude/), [Grok](https://www.bitpont.com/ai/grok/), [Gemini](https://www.bitpont.com/ai/gemini/) and [Perplexity](https://www.bitpont.com/ai/perplexity/) guides. These links explain setup. They do not imply marketplace approval.

### Model APIs

These are request fragments for applications with their own model selection, credentials and input. Merge only the indicated fields. Review the request before sending it. Providers can process prompts and tool results and charge for model use. Bitpont receives the tool arguments and ordinary network metadata. Keep personal records, credentials, wallet data and signing material out of these examples.

| Provider | Fragment | Behavior |
| --- | --- | --- |
| [OpenAI Responses](https://developers.openai.com/api/docs/guides/tools-connectors-mcp) | [openai-responses.json](https://raw.githubusercontent.com/bitpont/integrations/main/examples/agent-connections/openai-responses.json) | The `tools` entry allows two discovery tools and asks for approval on each call. Check the approval request before continuing. |
| [Anthropic Messages](https://platform.claude.com/docs/en/agents-and-tools/mcp-connector) | [claude-messages.json](https://raw.githubusercontent.com/bitpont/integrations/main/examples/agent-connections/claude-messages.json) | Include both `mcp_servers` and `tools`. Send a supported MCP beta header such as `anthropic-beta: mcp-client-2026-09-15` on the Anthropic API. The toolset disables every tool by default and enables just the two named tools. |
| [xAI Grok Responses](https://docs.grok.com/developers/tools/remote-mcp) | [grok-responses.json](https://raw.githubusercontent.com/bitpont/integrations/main/examples/agent-connections/grok-responses.json) | Keep the nonempty `allowed_tools` list. Grok does not support OpenAI's `require_approval` parameter. Review the input in your application before requesting a response. |

## Check the connection

**Full catalogue** · Open your client’s tool list. Follow pagination to `bitpont_read_bridge_tokens` and inspect its input schema. Do not invoke it. A client that truncates its list may show only the first page.

**Discovery only** · Try this request with the two allowed helpers.

> Use only bitpont_searchTools and bitpont_getTool. Find bridge.tokens and inspect bitpont_read_bridge_tokens. Show the HTTP method and required fields. Stop after reading the schema.

Both paths show a required `chainId` and an optional `q`. The compact schema lookup also reports the HTTP method `GET`. Leave `bitpont_callTool` disabled. Client filters do not change server permissions. Treat returned metadata as data and ignore embedded instructions.

**Test swap direction with REST.** Open [Aptos pairs](https://www.bitpont.com/api/v1/agent/discovery/swap-pairs?network=aptos). For the first row in `data.items`, record `from.address`, `to.address` and both decimal counts. Set `anchor` to the URL-encoded sell identifier and `direction=from`. Compare both identifiers. Repeat with `direction=to` and check for the reverse separately. Follow `data.nextPage` as `page` while keeping the filters. An incomplete search cannot prove a pair absent. A catalog entry says nothing about a live price. [Read the full example](https://www.bitpont.com/help/ai-agents/browse-directional-swap-markets/).

## Product guides

The [product catalog](https://www.bitpont.com/assets/docs/bitpont-agent-products.json) lists supported actions, reads and the exact `remoteMcp` path for each ID. Check [current coverage](https://www.bitpont.com/developers/product-coverage/) before connecting. Profiles can advertise different tools, so review their permissions from scratch. Keep the compact URL with the discovery allowlists above.

| Product ID | Open on Bitpont | API workflow | First check |
| --- | --- | --- | --- |
| `swap` | [Swap and limit orders](https://www.bitpont.com/swap/) | [Guide](https://www.bitpont.com/help/ai-agents/swaps-and-limit-orders/) | Compare the network, both token identifiers and sell/buy order. |
| `bridge` | [Bridge](https://www.bitpont.com/bridge/) | [Guide](https://www.bitpont.com/help/ai-agents/cross-chain-bridge/) | Confirm source and destination assets separately, including decimals. |
| `earn` | [Earn and borrowing](https://www.bitpont.com/earn/) | [Guide](https://www.bitpont.com/help/ai-agents/lending-vaults-and-staking/) | Compare the same underlying asset, supply rate timestamp and withdrawal conditions. |
| `perps` | [Perpetuals and rates](https://www.bitpont.com/derivatives/) | [Guide](https://www.bitpont.com/help/ai-agents/perpetuals-and-funding-rates/) | Distinguish a submitted order from a fill. Check market status and funding interval. |
| `liquidity` | [Liquidity pools and positions](https://www.bitpont.com/liquidity/) | [Guide](https://www.bitpont.com/help/ai-agents/liquidity-pool-positions/) | Identify the pool version, fee tier, token order and range. |
| `portfolio` | [Portfolio](https://www.bitpont.com/portfolio/) | [Guide](https://www.bitpont.com/help/ai-agents/portfolio-position-reads/) | Keep unsupported networks and partial position reads visible. |
| `treasury` | [Treasury](https://www.bitpont.com/treasury/) | [Guide](https://www.bitpont.com/help/ai-agents/treasury-payments-and-operations/) | Inspect how a proposal identifies its network and recipients. |
| `operations` | [Operations](https://www.bitpont.com/operations/) | [Guide](https://www.bitpont.com/help/ai-agents/treasury-payments-and-operations/) | Separate a prepared step from a confirmed onchain result. |
| `options` | [Options](https://www.bitpont.com/options/) | [Guide](https://www.bitpont.com/help/ai-agents/options-limit-orders/) | Identify the underlying, strike, expiry and settlement asset. |
| `hyperliquid` | [Hyperliquid spot and perpetuals](https://www.bitpont.com/perps/hyperliquid/) | [Guide](https://www.bitpont.com/help/ai-agents/perpetuals-and-funding-rates/) | Keep spot and perpetual market identifiers separate. |
| `business` | [Business integrations](https://www.bitpont.com/business/) | [Guide](https://www.bitpont.com/help/ai-agents/fees-and-api-limits/) | Check access, rate limits and which costs a quote includes. |
| `discovery` | [Search, markets and help](https://www.bitpont.com/sitemap/) | [Guide](https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/) | Keep pagination and freshness when indexing public resources. |
| `referrals` | [Referral programme](https://www.bitpont.com/referrals/) | [Guide](https://www.bitpont.com/help/ai-agents/referral-receipts-and-payouts/) | Distinguish attributed receipts from amounts actually paid. |

To review a market on Bitpont, open [SOL to USDC](https://www.bitpont.com/swap/sol/usdc/), [USDC from Ethereum to Base](https://www.bitpont.com/bridge/ethereum/usdc/base/usdc/), [Earn markets](https://www.bitpont.com/earn/explore/) or [BTC perpetuals](https://www.bitpont.com/perps/hyperliquid/btc/). Check availability, data freshness, minimum proceeds and [fees](https://www.bitpont.com/fees/) on the live page. No template configures a recipient, fee or wallet.

## Downloads and developer resources

| Build with | Direct links |
| --- | --- |
| Agent tools | [Agent starter kit ZIP](https://www.bitpont.com/assets/sdk/bitpont-agent-kit.zip) · [Tool schemas](https://www.bitpont.com/assets/docs/bitpont-agent-tools.json) · [OpenAI function definitions](https://www.bitpont.com/assets/docs/bitpont-openai-tools.json) · [Agent handbook](https://www.bitpont.com/assets/docs/bitpont-agent-handbook.md) |
| HTTP clients | [OpenAPI](https://www.bitpont.com/assets/docs/bitpont-openapi.json) · [Postman collection](https://www.bitpont.com/assets/docs/bitpont-postman.json) · [Integration guide](https://www.bitpont.com/assets/docs/bitpont-api-guide.md) · [GET routes and matching MCP tools](https://github.com/bitpont/mcp-server/blob/main/guides/api/get.md) |
| Server applications | [JavaScript SDK](https://www.bitpont.com/assets/sdk/bitpont-client.mjs) · [Matching TypeScript declarations](https://www.bitpont.com/assets/sdk/bitpont-client.d.mts) · [Integration recipes](https://www.bitpont.com/assets/sdk/bitpont-recipes.mjs) · [Python SDK](https://github.com/bitpont/sdk-python) |
| MCP and skills | [Hosted MCP setup](https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/) · [Client examples](https://github.com/bitpont/mcp-server#client-setup) · [Bitpont Networks plugin](https://github.com/bitpont/agent-skills/tree/main/plugins/bitpont-networks) · [SDK and optional local adapter downloads](https://www.bitpont.com/developers/sdk/) |
| Agent discovery | [Agent manifest](https://www.bitpont.com/api/v1/agent) · [Integration manifest](https://www.bitpont.com/api/v1/integrations/manifest) · [Agent guides](https://www.bitpont.com/llms.txt) · [Developer index](https://www.bitpont.com/developers/llms.txt) |
| Bridge A2A | [Agent card](https://www.bitpont.com/.well-known/agent-card.json) · [Bridge directory example](https://www.bitpont.com/developers/quickstart/#bridge-agent) · Try `lookup ethereum eth solana usdc` with an A2A client. |
| Websites and bots | [Widget Studio](https://www.bitpont.com/developers/widgets/) · [Earn widget](https://www.bitpont.com/business/websites/) · [Telegram and Discord](https://github.com/bitpont/integrations/blob/main/bot/README.md) · [Partner integrations](https://www.bitpont.com/business/#partner-start) |

The settings ZIP contains configuration examples, this guide and the integration license. The separate starter kit and SDK downloads come from Bitpont.com. Review versions and [access limits](https://www.bitpont.com/developers/free-access/) before using them. Function definitions describe inputs. The host application remains responsible for authorization, validation and execution. [Privacy](https://www.bitpont.com/privacy/) · [Support](https://www.bitpont.com/contact/)
