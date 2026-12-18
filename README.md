# Bitpont Integrations

Add a swap or bridge to a website, or use the selected market in a wallet, trading app, bot or AI assistant.

[Open Widget Studio](https://www.bitpont.com/developers/widgets/) · [Download widget JavaScript v1.1.1](https://www.bitpont.com/assets/js/bitpont-widgets-1.1.1.js) · [Developer documentation](https://www.bitpont.com/developers/)

## Embed a market

1. Open [Widget Studio](https://www.bitpont.com/developers/widgets/#preview) and choose **Swap** or **Bridge**.
2. Select both tokens and their networks. Check the addresses in **Details**, especially when tokens share a symbol.
3. Choose a theme, copy the embed code and paste it into your page. Load the widget script once, even if the page has several widgets.

To serve the script from your own site, download the version above and point the generated script tag to your local copy.

## Show live quotes

For a market link, the generated embed is enough. For live quotes, mount the [Partner Kit](https://www.bitpont.com/contact/) handler `createRelay` at `POST /bitpont/quote` on the same HTTPS origin as the page. Enable **Live quotes** in Widget Studio and copy the updated embed.

A quote can change with the amount or route. Users enter the amount on Bitpont, review the current terms and sign with their wallet.

## Connect a bot or wallet

Use **Copy market ID** in Widget Studio to identify the networks and token addresses. To track changes, pass the widget element and your callback to this function.

```js
function watchMarket(widget, onMarket) {
  function handleEvent({ detail }) {
    if (detail?.phase === "market" && detail.market != null) {
      onMarket(detail.market)
    }
  }

  widget.addEventListener("bitpont-event", handleEvent)
  return () => widget.removeEventListener("bitpont-event", handleEvent)
}
```

Call the returned function when removing the widget. Treat the event as a market selection only. It never grants permission to trade.

[Widget setup](https://www.bitpont.com/developers/widgets/#integration) · [Quote comparisons](https://www.bitpont.com/developers/quotes/) · [SDKs and downloads](https://www.bitpont.com/developers/sdk/)
