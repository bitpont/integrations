# GMX open interest in Homarr

Use one [public Bitpont market snapshot](https://www.bitpont.com/api/v1/read/gmx.markets) to see how reported open interest splits between long and short positions on two GMX Arbitrum markets. The widget shows approximate percentages and a UTC observation time. No wallet, key or account with Bitpont is needed.

## Add the widget

1. Save [bitpont-gmx-homarr.json](https://raw.githubusercontent.com/bitpont/integrations/main/examples/homarr/bitpont-gmx-homarr.json). Check whether the board already has this widget.
2. As a Homarr administrator, open **Management → Custom Widgets**. [Import the v2 JSON](https://homarr.dev/docs/management/custom-widgets/) directly. Review one origin, `https://www.bitpont.com`, one GET for `/api/v1/read/gmx.markets`, no authentication, view permission only and no actions. Stop if the review differs.
3. Enable the definition and add it to a private board. Set the board refresh interval to **300 seconds**. This setting is separate from the five-minute request cache in the JSON file.
4. Check the UTC time and open [BTC/USD](https://www.bitpont.com/perps/arbitrum/btc/) or [ETH/USD](https://www.bitpont.com/perps/arbitrum/eth/) to inspect the corresponding market. The links do not submit an order.

Remove the widget from the board to stop that board’s refreshes. Leave shared definitions in place if other boards use them.

## Read the result

Long share is long open interest divided by total long and short open interest, rounded for display. It describes open positions on these markets. It does not measure trader counts, trading volume or future returns.

The template checks the network, market identifiers and addresses. It hides stale values at render time and skips ambiguous or missing markets. A suspended tab may still show an old render, so check the timestamp. The [Bitpont market data guide](https://www.bitpont.com/developers/markets/) explains how to inspect the source.

The linked perpetual markets involve liquidation risk and may charge funding and execution fees. Review [Bitpont’s fees](https://www.bitpont.com/fees/) and the terms on the market page before making any wallet decision.

## Verification

Run `node --test tests/homarr.test.mjs` from the repository root for offline checks. The [Homarr v2.16.0 importer](https://github.com/homarr-labs/homarr/blob/v2.16.0/packages/custom-widgets/src/core/import.ts) and renderer also accepted this widget with a recorded response. Testing covered reimport, stale and incomplete data, wrong market addresses and duplicate rows. A live board installation was not tested.
