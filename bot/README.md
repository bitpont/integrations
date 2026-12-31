# Bitpont commands for existing bots

Add Bitpont market commands to an existing Telegram or Discord bot. Traders choose a market and optionally request a quote. A **Review on Bitpont** button opens the exact pair on www.bitpont.com. The trader re-enters the amount, reviews current terms and signs in their wallet. The bot never creates, submits or signs a trade. A quote is an estimate and gives no evidence that a fee was collected.

Keep the included catalogue files, `bot/` and `core/` in their original layout. The adapter runs server-side on Node.js 24 and uses the bot framework already in your project. Importing it starts no clients or connections.

## Telegram with Telegraf or grammY

Register once before any catch-all command handler, using the existing bot instance.

```js
import { createBitpontBot } from './bot/index.mjs';

const bitpont = createBitpontBot();
bitpont.installTelegram(bot);
```

Open a **private chat** with your bot. Group requests receive a privacy reminder. The adapter ignores channel posts.

| Command | Result |
| --- | --- |
| `/bitpont` | Shortcuts and syntax |
| `/bitpont usdc base polygon` | Show only the bridge from native Polygon USDC to Base. Omit `polygon` for all Base sources. |
| `/bitpont usdc base bnb-usdc` or `/bitpont usdc base bnb-usdt` | Select the exact Binance-Peg stablecoin to bridge to native Base USDC. |
| `/bitpont swap-base-eth-usdc` or `/bitpont swap-base-usdc-eth` | Open the native ETH market in either direction. |
| `/bitpont usdc solana` | USDC funding buttons for Solana. Replace `solana` with `base`, `arbitrum` `ethereum`, `optimism`, `polygon` or `avalanche` for another destination. |
| `/bitpont usdc solana polygon` | Open the native Polygon USDC to Solana USDC bridge. No amount or wallet address is needed. |
| `/bitpont swap-usdt-usdc 250` | Estimate for 250 USDT to USDC on Solana |
| `/bitpont bridge-evm-56-usdt-arbitrum-usdc 500` | Estimate for 500 Binance-Peg USDT on BNB Smart Chain to USDC on Arbitrum |
| `/bitpont find swap base USDC` | Up to five matching tokens and their contract addresses |
| `/bitpont find bridge ethereum USDC 5` | The next page of bridge token results |
| `/bitpont MARKET_ID 100` | Estimate for the exact ID copied from Widget Studio |
| `/bitpont swap` or `/bitpont bridge` | A filtered list |
| `/bitpont swap-base-usdc-weth` | Pair link without an API call |
| `/bitpont bridge-base-usdc-ethereum-usdc 100` | Estimate for 100 USDC on Base to USDC on Ethereum |
| `/bitpont swap-sol-usdc 0.1 25` | SOL to USDC at 25 basis points of requested slippage |
| `/bitpont swap-sui-sui-usdc 1` | Compare providers for 1 SUI on Sui. Use `/bitpont swap-sui-usdc-sui 1` for the reverse direction. Neither estimate needs a wallet address. |

**Getting USDC on Base.** In a private chat, type `/bitpont usdc base` to see the available sources. Append the asset or network you have to see just one market. The reply identifies native USDC on Base and the exact source token. Swap buttons open the swap form. Bridge buttons open at the source token so the sending network, amount, receiving address and route comparison are visible together on mobile. Opening the menu requests no quote or wallet address.

| What you have | Private command |
| --- | --- |
| Native ETH on Base | `/bitpont usdc base eth` |
| [WETH on Base](https://docs.base.org/base-chain/network-information/base-contracts) | `/bitpont usdc base weth` |
| Native USDC on Polygon PoS | `/bitpont usdc base polygon` |
| Native USDC on Ethereum, Solana, Arbitrum One, Avalanche C-Chain or OP Mainnet | Replace `polygon` with `ethereum`, `solana`, `arbitrum`, `avalanche` or `optimism` |
| Native BNB on BNB Smart Chain | `/bitpont usdc base native-bnb` |
| [WBNB on BNB Smart Chain](https://bscscan.com/token/0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c) | `/bitpont usdc base wbnb` |
| Binance-Peg USDC on BNB Smart Chain (18 decimals) | `/bitpont usdc base bnb-usdc` |
| Binance-Peg USDT on BNB Smart Chain (18 decimals) | `/bitpont usdc base bnb-usdt` |

For example, someone holding native USDC on Polygon can [review a bridge to Base](https://www.bitpont.com/bridge/polygon/usdc/base/usdc/#sourceToken). Compare both token IDs with [Circle's native USDC list](https://developers.circle.com/stablecoins/usdc-contract-addresses). USDC.e is unsupported. Check POL for gas and any separate POL charge. A user holding native ETH on Base can [swap on Base](https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace) instead.

These buttons carry only the market and form fragment. Enter the amount on Bitpont. Verify the destination network, recipient, current minimum received, approvals, gas and provider costs. Bitpont can earn a [fee](https://www.bitpont.com/fees/). Confirm the receiving account was credited on Base before making a separate payment.

To check the menu in staging, try `/bitpont usdc base polygon` and expect one Polygon bridge button. Adding an amount or using `usdc.e` must produce no button. Use `/bitpont bridge-evm-56-usdc-base-usdc 250` or `/bitpont bridge-evm-56-usdt-base-usdc 250` for a read-only estimate from BNB Smart Chain. Confirm the exact Binance-Peg token and keep BNB for gas. Bare `bnb` is ambiguous and returns no market. EVM swap estimates with a legacy shortcut still require the existing consented public-address resolver, otherwise the bot opens a pair link.

**Getting USDC on Solana.** The private command `/bitpont usdc solana` shows the destination mint and a button for each supported shortcut. A trader with USDT on Solana can [swap on Solana](https://www.bitpont.com/swap/usdt/usdc/). A trader with Binance-Peg [USDT](https://www.bitpont.com/bridge/evm-56/usdt/solana/usdc/) or [USDC](https://www.bitpont.com/bridge/evm-56/usdc/solana/usdc/) can review a bridge from BNB Smart Chain. The menu runs locally and sends no amount or address to Bitpont. Opening a button loads the selected market. Check the source token, receiving mint, fees and minimum before signing.

Use `native-bnb` for BNB itself and keep some for gas. To see one market, append the source to `/bitpont usdc solana`. A bare `usdt` is ambiguous, so the bot asks you to choose the network. The reply includes both asset identifiers and a button to review the pair on Bitpont.

| What you have | Source to append |
| --- | --- |
| SOL or USDT on Solana | `sol` or `solana-usdt` |
| Native BNB | `native-bnb` |
| Binance-Peg USDC or USDT on BNB Smart Chain | `bnb-usdc` or `bnb-usdt` |
| Native USDC on an EVM network | `base`, `ethereum`, `arbitrum`, `optimism`, `polygon` or `avalanche` |

For an estimate, use the full shortcut, for example `/bitpont bridge-polygon-usdc-solana-usdc 100`. In Discord, search for `Polygon to Solana` in the market field. Check the native asset needed for source fees and gas separately from the USDC amount. Bitpont can earn a fee on eligible routes.

Use `s~network~input~output` for swaps or `b~source~input~destination~output` for bridges. Replace network fields with the catalogue slugs and input and output fields with the full token identifiers. Preserve case. Search results display ticker labels, token identifiers and catalogue warnings. Verify each contract or mint before selecting a pair. Search by ticker, a single keyword or the exact token contract or mint. Here is a Base to Ethereum bridge example.

```text
/bitpont b~base~0x833589fcd6edb6e08f4c7c32d4f71b54bda02913~ethereum~0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48 100
```

Supply a positive decimal source amount and, optionally, 1 through 300 whole basis points. The default is 50 basis points, or 0.50%. The adapter rejects extra inputs and never asks for addresses in chat. Disable any global message formatting or chat logging that would modify or retain this command's inputs and replies.

## Discord with discord.js

Add the exported `discordCommand` and `discordMarketCommand` objects once to the application's existing slash-command registration list. Preserve the other commands. Registration remains in your deployment workflow. When upgrading from a fixed menu, re-register the updated commands and forward autocomplete interactions to the same handler as slash commands.

In `/bitpont`, type a network, token or direction in the **market** field. Try `bridge` to see bridge routes, `Polygon to Base` to prioritize that direction or `Avalanche` to see both swaps and bridges. The bot searches all reviewed shortcuts locally and returns at most 25 suggestions per response. Typing does not request a quote or look up a wallet. Select a suggestion and submit without an amount for a review link. Unrecognized text returns a selection prompt.

`/bitpont-market` accepts a Widget Studio ID or a search like `find swap base USDC` in the market field. Omit amount and slippage for searches. Amounts use strings to preserve precision.

```js
import { createBitpontBot, discordCommand, discordMarketCommand } from './bot/index.mjs';

commands.push(discordCommand, discordMarketCommand); // existing registration list
const bitpont = createBitpontBot();

client.on('interactionCreate', interaction => {
  bitpont.handleDiscord(interaction).catch(() => {
    console.error('Bitpont interaction delivery failed.');
  });
});
```

If your bot already dispatches commands, use `if (await bitpont.handleDiscord(interaction)) return;` inside its async handler. Avoid attaching both patterns. Autocomplete responds directly with public market names and IDs. Submitted commands defer privately and disable mentions. Discord servers and group DMs never invoke the wallet resolver. Studio EVM IDs can still request estimates without a wallet in these contexts.

## Optional EVM comparisons

Studio EVM market IDs support comparisons without a wallet. Legacy EVM shortcuts require a linked public address for comparison and otherwise return a pair link. Aptos swaps require wallet review on Bitpont and the adapter returns a link only. Only configure this callback if your application already has a verified platform-user mapping and user consent to share that public address with Bitpont for quotes. Resolve by the exact platform, string user ID and chain. Return `undefined` when the mapping is missing, unverified or revoked.

```js
const bitpont = createBitpontBot({
  async evmAddress({ platform, userId, chain, signal }) {
    // Provided by your own consent and account-linking service.
    return linkedAccounts.consentedPublicAddress({ platform, userId, chain, signal });
  }
});
```

Use that instance when installing the handlers. The resolver is restricted to private Telegram chats or a Discord bot DM. It is never invoked for bridges, Solana swaps or pair links. The lookup times out after three seconds. Ignore untrusted chat arguments, exclude wallet keys and recovery phrases from the application, and never substitute a test address for another person. The adapter does not store addresses or include them in reply text or URLs.

## Operations and verification

Share one instance per process across both adapters. It allows two concurrent quote attempts, ten attempts in a rolling minute including token searches and Studio ID lookups, and one attempt per user with five seconds of cooldown after completion. A server Retry-After pauses quotes across both handlers. HTTP 429 responses without a usable wait time pause them for one minute. No retries occur. Apply a shared upstream budget when running multiple processes or services on the same connection. Handle messaging platform flood limits and update deduplication in the host bot. Keep its credentials and transport errors out of request logs.

Run `node --test bot/index.test.mjs` from the kit root for offline quote, consent, privacy and cooldown tests. For optional framework checks, use an isolated copy with the following peer versions.

```sh
npm install --ignore-scripts --no-save --no-package-lock telegraf@4.16.3 grammy@1.48.0 discord.js@14.28.1
node --test bot/frameworks.check.mjs
```

The optional checks dispatch synthetic updates through both Telegram frameworks and exercise Discord command serialization, focused market suggestions and link buttons locally. Neither check requires a bot token, posts a message or sends an order.

Framework references include [Telegraf command middleware](https://telegraf.js.org/classes/Telegraf.html#command), [grammY commands](https://grammy.dev/ref/core/composer#command), [Telegram inline buttons](https://core.telegram.org/bots/api#inlinekeyboardbutton), [Discord commands](https://docs.discord.com/developers/interactions/application-commands) and [Discord interaction contexts](https://docs.discord.com/developers/interactions/receiving-and-responding#interaction-object-interaction-context-types).
