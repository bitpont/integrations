# Bitpont Integrations

Add a swap or bridge to a website, wallet, Telegram bot, Discord bot or trading dashboard. Select exact token contracts, request an estimate and open the same market on [Bitpont](https://www.bitpont.com/). Users enter the amount again, review fresh terms and sign in their wallets.

[Open Widget Studio](https://www.bitpont.com/developers/widgets/) · [Download widget JavaScript v1.1.1](https://www.bitpont.com/assets/js/bitpont-widgets-1.1.1.js) · [Partner Kit v1.1.1](https://github.com/bitpont/integrations/releases/tag/v1.1.1)

![Widget Studio with a USDC to WETH swap on Base and its embed code](docs/studio.png)

## Start with a wallet-free example

With Node.js 24, run the first command from the repository root to resolve two markets offline. The second requests a live 100 USDC to WETH estimate on Base. It sends a request to Bitpont only when you run it.

```sh
node examples/markets.mjs
node examples/quote.mjs
```

The example displays output, minimum received, fee rate and fee amount. An estimate can expire or be unavailable. To price a different pair, pass the market ID copied from Widget Studio and the amount as a decimal string.

## Run Widget Studio

**Prebuilt Partner Kit.** Extract the kit, enter the `Bitpont-Partner-Kit` folder, and run `node relay/server.mjs`. Its scripts use the included assets.

**Source checkout.** Use Node.js 24, npm and Python 3.9 or later.

```sh
npm ci --ignore-scripts
npm run build
npm start
```

Open [the local Studio](http://127.0.0.1:8787/) and choose **Swap** or **Bridge**. Select a network and look up a token by address. Copy the embed code for a website or copy the market ID for an adapter. The preview server binds to loopback.

## Embed a market

Host `dist/bitpont.js` at `/bitpont.js` on your HTTPS website. Load the script once. The following elements open the selected market for review.

```html
<script defer src="/bitpont.js"></script>
<bitpont-swap theme="dark"></bitpont-swap>
<bitpont-bridge theme="light"></bitpont-bridge>
```

For estimates inside the widget, mount the [quote relay](relay/README.md) at `/bitpont/quote` on your origin and add `quotes="relay"` to the element. The [Partner Kit guide](PARTNERS.md) includes complete examples and event handling.

### Select a bridge asset when symbols collide

Elysium has two assets named HYPE in the [catalogue](DATA.md). To select native HYPE for a bridge from Ethereum, run the [bridge example](examples/bridge.mjs) from a checkout of `main` with Node.js 24.

```sh
node examples/bridge.mjs --networks
node examples/bridge.mjs ethereum native evm-99901 native > bridge.html
```

The first command lists network IDs and whether each accepts `native`. The second writes an HTML fragment and prints the market ID and review URL in your terminal. You can also supply a full contract address or mint in either token position. Keep the case of Solana mints.

Serve `/bitpont.js` on your site and load it once. The example works offline, so check the current route on Bitpont before publishing. Abstract and Zircuit are excluded from this example pending support checks.

**When to use a market link.** The example opens the [Ethereum to Elysium pair](https://www.bitpont.com/bridge/ethereum/eth/evm-99901/hype/) for review. In v1.1.1, the [bridge quote adapter](core/market-quote.mjs) accepts deBridge estimates. The full bridge page can also return routes from other providers, including Relay. The `quotes="relay"` setting refers to your own HTTP relay. It does not select a bridge provider. Keep the default market link when the route depends on another provider.

## Choose an integration

| Use case | Guide |
| --- | --- |
| Swap and bridge widgets | [Embedding and market IDs](PARTNERS.md) |
| Telegram and Discord | [Add commands to an existing bot](bot/README.md) |
| Trading integrations | [Check minimum output in Python](trading/README.md) |
| AI assistants | [Six read-only tools for MCP, OpenAI, Claude and Gemini](plugins/README.md) |
| Market discovery | [Snapshot coverage and data sources](DATA.md) |

The catalogue covers 26 swap networks and 54 bridge networks. Availability depends on liquidity, amount and network support. Confirm the full contract address or mint on the selected network before trading.

## Quotes, fees and privacy

Use the fees returned with each quote. The 0.40% Bitpont fee on eligible LI.FI EVM swaps is already reflected in the output. Other markets may use different terms. Network costs and provider fees can apply. Review [the fee policy](https://www.bitpont.com/fees/) and the final wallet request.

The integrations do not receive private keys, sign transactions or execute trades. Ask for consent before passing a public address to an estimate service. A review click records interest. Confirm completed transactions and any fee transfers separately.

## Check the build

```sh
npm test
python3 -B -m unittest trading.test_trading
```

Run these commands after building. The tests use fixtures and loopback HTTP. The optional [browser checks](tests/browser.py) use Python Playwright and Chromium. The build writes four browser assets under `dist/`, a checksum manifest and a versioned Partner Kit ZIP.

For broader Bitpont development, see the [JavaScript SDK](https://github.com/bitpont/sdk-js), [Python SDK](https://github.com/bitpont/sdk-python), [MCP server](https://github.com/bitpont/mcp-server) and [developer documentation](https://www.bitpont.com/developers/).
