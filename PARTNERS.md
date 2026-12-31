# Bitpont Partner Kit 1.3.0

[Connect to Bitpont.com](https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/) · [Build a widget](https://www.bitpont.com/developers/widgets/) · [Get individual integrations](https://github.com/bitpont/integrations/blob/v1.3.0/DOWNLOADS.md)

## Connect an AI assistant

Use [hosted Bitpont MCP](https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/) for new connections. Choose **Streamable HTTP** and enter `https://www.bitpont.com/api/v1/mcp`. Keep tool approvals enabled. Public discovery works without a wallet, API key, local process or quote relay.

For clients that accept a server URL in `mcpServers`, review the [hosted example](plugins/mcp.example.json). Update an existing entry in place. Check for `bitpont_discoverTools` and `bitpont_getToolSchema` in the tool list.

> Use bitpont_getToolSchema to look up bitpont_bridgeQuote. Show its required fields without requesting a quote.

For discovery only, allow just `bitpont_discoverTools` and `bitpont_getToolSchema`. Keep `bitpont_callTool` disabled.

The [published v1.1.3 ZIP](https://github.com/bitpont/integrations/releases/tag/v1.1.3) shipped with a local Node.js example under the same filename. If your client reads the example file directly, save its current settings separately before replacing the kit. See [local compatibility and migration](plugins/README.md#local-adapter) if you use the six local tools.

## Add a widget or market link

[Try Widget Studio on Bitpont.com](https://www.bitpont.com/developers/widgets/). Use the widget and relay from the same build.

**Only need a link?** Open a market such as [USDC to WETH on Base](https://www.bitpont.com/swap/base/usdc/weth/) or [SOL on Solana to USDC on Base](https://www.bitpont.com/bridge/solana/sol/base/usdc/#bridgeTicket) and copy its address. Visitors enter the amount on Bitpont, review current fees and sign in their wallet if they choose to proceed. No widget or relay is required.

When a live estimate expires in this build, the widget clears the amounts it quoted. Visitors can refresh the quote or open the same market on Bitpont. The link leaves out the amount and wallet address.

If upgrading from 1.1.1, replace the widget and relay together. Restart any adapters and clear cached copies before requesting new [Ethereum bridge estimates](DATA.md).

## Using the Partner Kit

The [Bitpont public integration license](LICENSE) covers the widget SDK, example quote relay, integration examples and API documentation in this kit. You can adapt them for commercial integrations with the Bitpont API. Keep the notice with substantial copies and identify material modifications. The license excludes the proprietary backend and white-label copies of Bitpont. API access terms and third-party rights still apply.

## Review a Base USDC shortfall

These examples are optional. Both keep amounts, addresses and order details out of market links. Bitpont may earn [fees](https://www.bitpont.com/fees/). Check the destination account, gas and minimum received before choosing a route. Confirm the Base credit before approving a payout or paying an order separately.

### Safe treasury

From the extracted kit root, run `node --test tests/safe-payouts.test.mjs` with Node.js 24. The [synthetic batch](tests/safe-payouts.test.mjs) needs 25 USDC. With 18 USDC available after reservations, the gap is 7 USDC.

Keep [safe-payouts.mjs](examples/usdc-funding/safe-payouts.mjs) beside [funding.mjs](examples/usdc-funding/funding.mjs). For offline planning, call `reviewPayouts(batch, { safeAddress, balanceUnits, source })` with a Safe Transaction Builder export, an independently verified Safe address and the available balance in millionths of USDC as a decimal string. Choose `base-eth`, `ethereum-usdc` or `solana-usdc` to see one link when there is a shortfall. Omit the source to calculate the gap only.

Recheck balances, beneficiaries and pending payments before acting. A swap credits the connected wallet, which may differ from the Safe. See the [Safe Apps integration guide](https://github.com/bitpont/integrations/blob/main/examples/usdc-funding/README.md#check-a-safe-payout-batch-on-base) for trusted hosts, balance expiry and unsupported batches.

### WooCommerce classic checkout

For USD stores using CoderPress Coinbase Business Gateway 2.0.0, follow the [staging instructions](examples/wordpress/coinbase/README.md). With PHP 8.2 or newer and the ZIP extension, run this from the extracted kit root in a writable directory.

```sh
php examples/wordpress/coinbase/package.php bitpont-base-help.zip
```

The command tests the checkout and creates a plugin containing only the add-on and license. Upload only `bitpont-base-help.zip` to your staging store. The optional links leave order confirmation with the gateway. For a Checkout Block, use the [separate Blocks add-on](https://github.com/bitpont/integrations/blob/v1.3.0/examples/wordpress/coinbase-blocks/README.md) instead.

## Review a Solana Pay shortfall

Run `node --test tests/solana-pay.test.mjs` from the extracted kit root with Node.js 24. The offline checks cover a SOL swap, a Polygon USDC bridge and an 18-decimal Binance-Peg USDC bridge to native Solana USDC.

Use the [Wallet Standard example](examples/usdc-funding/SOLANA-WALLET.md) to check the payer's associated token account and SOL reserve. Show a single market only after verifying the shortfall and selected funding source. Bitpont can earn fees. Recheck the balance and invoice before starting a separate payment.

## Preview Widget Studio

Extract the entire kit. From its root, start the local preview with Node.js 24. The prebuilt widgets and relay need no npm installation or API key.

```sh
node relay/server.mjs
```

Open [the local studio](http://127.0.0.1:8787/) using that exact hostname. The preview binds to loopback. Stop it with Ctrl+C.

1. Select **Swap** for USDC to WETH on Base, or **Bridge** for USDC from Base to Ethereum.
2. Choose the networks and tokens. Search by contract or mint when multiple tokens share a symbol. Verify both asset identifiers and the direction.
3. Choose a theme, then select **Live quotes** or **Market links**. A live quote request sends the selected market, amount, slippage and any supplied public address through the local relay to Bitpont.
4. In either mode, select **Copy Bitpont link** and paste the HTML into your page for a plain link. It includes the selected market direction only. For an interactive widget, select **Copy code**. Use **Copy ID** for bot and API integrations.

**If the widget script is blocked**, the embed generated by this build shows a plain link to the same market. Keep the link inside the widget tag. Copy the full snippet again after changing the pair. Existing embeds need to be recopied to gain this fallback. The generated links jump to the swap or bridge form without including form inputs. Test the link with JavaScript disabled on the publishing page. Bitpont itself needs JavaScript to request a quote. If the copied link says “Verify token addresses,” check both identifiers before sharing it. Tickers alone can match different assets.

The Studio download provides the widget script. This ZIP also contains the relay, bot and agent adapters and Python tools. Open [the catalogue notes](DATA.md) for snapshot coverage and test data sources.

## Embed the widgets

Serve `dist/bitpont.js` from your own HTTPS origin at `/bitpont.js`. Load the script once and include either or both elements. The examples below use the default markets and the optional relay.

```html
<script defer src="/bitpont.js"></script>

<bitpont-swap
  market="s~base~0x833589fcd6edb6e08f4c7c32d4f71b54bda02913~0x4200000000000000000000000000000000000006"
  theme="dark"
  quotes="relay"></bitpont-swap>

<bitpont-bridge
  market="b~base~0x833589fcd6edb6e08f4c7c32d4f71b54bda02913~ethereum~0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48"
  theme="light"
  quotes="relay"></bitpont-bridge>
```

**For market links only**, omit `quotes="relay"`. Visitors can still open the selected market on Bitpont.

**For live pricing**, mount the [quote relay](relay/README.md) at `/bitpont/quote` on your origin. The local preview already includes this route. Keep the browser request same-origin and respect the server's retry instructions. Test your content security policy, mobile layout and wallet webview before release.

| Setting | Meaning |
| --- | --- |
| `market` | Exact Studio ID for the selected direction. Preserve the network slugs and identifier case. |
| `route` | Compatibility option for an original shortcut such as `swap-base-usdc-weth`. Use one identifier attribute per element. |
| `theme` | `dark` or `light`. |
| `quotes="relay"` | Enables user-requested estimates through the partner server. |

## Choose a market

| Product | Networks | Token listings | ID format |
| --- | ---: | ---: | --- |
| Swap | 26 | 31,595 | `s~network~inputAsset~outputAsset` |
| Bridge | 54 | 38,826 | `b~sourceNetwork~inputAsset~destinationNetwork~outputAsset` |

A swap stays on one network. A bridge crosses two different networks. Use the product's exact network slug, for example `bnb` for swaps and `evm-56` for bridges on BNB Smart Chain. Always use Studio or the included catalogue to resolve the full direction. The 18 original shortcuts remain available in [core/routes.mjs](core/routes.mjs).

Listings represent candidate assets. Some networks restrict valid combinations. The catalogue is a December 18, 2026 snapshot. Quote availability also depends on the amount, provider and current liquidity. Treat token names and tickers as untrusted display text. Surface catalogue warnings and check the full token identifier on the intended chain.

## Address handling and pricing

- **EVM swaps** can request a Studio estimate without an address. Supplying the intended public address can unlock additional quotes. The original EVM shortcut format still requires an address in the relay, Python and chat bot adapters.
- **Aptos swaps** require a public owner address for pricing. Use Bitpont directly when the host does not support this input.
- **Bridges and other supported swaps** need no public address for these estimates.

Obtain consent before sharing any public address with your service and Bitpont. Exclude amounts, addresses and request bodies from analytics and logs. Never request signing credentials, private keys or seed phrases.

The widget keeps the main view focused on the amounts. Open **Details** for additional information. Recheck the selected route, minimum output, fees, network costs and recipient on Bitpont. Changes to the inputs require a new estimate. If the estimate expires or the provider is unavailable, the market link is still useful for manual review.

The kit reads the returned fee terms. It has no partner setting for fee rates or collection addresses. The live Bitpont fee for eligible LI.FI EVM market swaps is 0.40% of input. A live LI.FI estimate must identify the input token, rate, amount and collection address. Missing or inconsistent terms make the comparison unavailable. The former 0% rate appears only in historical examples. Other markets may quote different terms. Provider, network and approval costs may also apply. Check [Bitpont's fee schedule](https://www.bitpont.com/fees/) and the current quote. Avoid subtracting fees already included in the output a second time.

A 0x quote displays Bitpont’s 0.40% input fee and reports any separate 0x provider amount in the notes. Velora’s combined 0.40% fee uses gross output. Bitpont receives 0.34% and Velora receives 0.06%, subject to rounding. Read the fee currency on each row. The displayed output already includes the quoted deductions.

## Measure visits to Bitpont

Listen for the local `bitpont-event` on a widget. Its `detail` contains `phase`, `kind` and `market`. This example counts review clicks in memory.

```js
let reviewClicks = 0
document.querySelectorAll('bitpont-swap, bitpont-bridge').forEach(widget => {
  widget.addEventListener('bitpont-event', ({ detail }) => {
    if (detail.phase === 'handoff') reviewClicks += 1
  })
})
```

A handoff records a click. It cannot confirm that a visitor completed a swap or received bridged funds. Count settled fees only after verifying the collection credit separately. The kit sends no analytics by default.

## Integrate an existing product

| Host | Starting point |
| --- | --- |
| Telegram with Telegraf or grammY, Discord with discord.js | [Register commands and search tokens](bot/README.md) |
| Python trading strategy | [Compare a minimum output with a target](trading/README.md) |
| MCP clients | [Connect to hosted Bitpont MCP](#connect-an-ai-assistant) |
| Website, wallet or Node.js host | [Mount the quote relay](relay/README.md) |

Keep the adjacent `core/` folder and its catalogue data with each local adapter. Installing the static script does not register a bot or an assistant.

## Offline verification

Run from the extracted kit root with Node.js 24 and Python 3.9 or later.

```sh
node --test core/*.test.mjs bot/*.test.mjs relay/*.test.mjs plugins/*.test.mjs tests/*.test.mjs
python3 -B -m unittest trading.test_trading
```

These tests use local examples and loopback HTTP. They never broadcast a transaction.
