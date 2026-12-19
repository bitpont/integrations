# Compare perpetual funding in Google Sheets

Record BTC, ETH and SOL together to see which native Hyperliquid market has the largest funding difference from BTC. Each manual capture appends three rows with one UTC timestamp, mark prices, funding rates, differences in basis points and direct links to [BTC](https://www.bitpont.com/perps/hyperliquid/btc/), [ETH](https://www.bitpont.com/perps/hyperliquid/eth/) and [SOL](https://www.bitpont.com/perps/hyperliquid/sol/) on Bitpont.

## Set up once

1. Open a new Google Sheet on desktop. Choose **Extensions → Apps Script**. Review [Bitpont.gs](Bitpont.gs) ([raw source](https://raw.githubusercontent.com/bitpont/integrations/main/examples/google-sheets/Bitpont.gs)) and paste its contents into the empty project's `Code.gs`. If you already installed it, keep that copy.
2. Save the project and reload the spreadsheet. The [custom menu](https://developers.google.com/apps-script/guides/menus) makes no requests when the spreadsheet opens.
3. Choose **Bitpont → Record BTC, ETH and SOL funding**. Google may ask for access to the current spreadsheet and an external HTTP connection. Review those permissions before continuing. The script sends one [public GET](https://www.bitpont.com/api/v1/read/hyperliquid.markets?kind=perp) to Bitpont. No sheet contents, Bitpont credentials or wallet details are sent.
4. Open **Bitpont Funding**. Keep this tab for raw history and build charts or filters elsewhere. Run the menu command again later for another observation. The script has no timer and performs no automatic retries.

## Read the snapshot

**Funding** is the reported rate formatted as a percentage. **vs BTC (bp)** subtracts BTC’s rate from each rate and multiplies by 10,000. For example, 0.0025% minus 0.0010% gives +0.15 basis points. [Hyperliquid settles funding hourly](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding). A captured rate can change before settlement. Rows are observations, so summing them does not yield actual payments.

The script rejects absolute hourly rates above [Hyperliquid’s 0.5% cap](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding). A capture requires exactly one match for each native market ID, a shared market timestamp no older than two minutes, and valid prices and rates. A repeated click within one minute of the most recent observation skips the request. Older or identical observations add no rows. If the lookup fails, previous entries remain historical. Check **Observed UTC** and respect [Bitpont's API limits](https://www.bitpont.com/developers/free-access/) before another attempt.

## Verify the example

Run `node check.mjs` in this directory with Node.js 24 to test the menu callback and sheet writes against simulated Google services. To replay a saved public JSON response at its reported serving time, run `node check.mjs path/to/response.json`. Both checks run offline. They do not test Google's permission dialog or rendering.

[Bitpont API quickstart](https://www.bitpont.com/developers/quickstart/) · [Connect an MCP client](https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/)
