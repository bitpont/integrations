# SOL and USDC quotes for DeerFlow and Open WebUI

[Review SOL to USDC](https://www.bitpont.com/swap/sol/usdc/) · [Review USDC to SOL](https://www.bitpont.com/swap/usdc/sol/) · [Bitpont quote API](https://www.bitpont.com/help/ai-agents/swaps-and-limit-orders/)

Ask “How much USDC would I get for 0.01 SOL on Solana? Show the minimum and fee.” The tool returns a dated estimate and a link to review the pair on Bitpont. The link opens a new quote. It carries no amount, wallet address or payment instruction.

The same [Python file](bitpont-solana-quote/scripts/quote.py) works in both hosts. Review it before installation. It uses Python 3.10+ and the standard library. The host needs outbound HTTPS access to `www.bitpont.com`. It sends only the two mint addresses, exact input amount and 50 basis points of slippage to the quote endpoint. The tool has no wallet, signing or submission step.

## DeerFlow

1. Download [bitpont-solana-quote.skill](https://raw.githubusercontent.com/bitpont/integrations/main/examples/quote-tools/bitpont-solana-quote.skill). Inspect the ZIP contents and compare them with [the skill folder](bitpont-solana-quote/) and [license](../../LICENSE).
2. In a self-hosted DeerFlow instance with skill archive uploads enabled, use the administrator upload control in **Skills**. Review the installation report. Enable the skill for the intended agent. For a source checkout, you can instead copy the folder to `skills/custom/bitpont-solana-quote/`.
3. Start a new chat and ask for the estimate above. The agent needs access to the mounted skill and a Python sandbox. See [DeerFlow skills](https://deerflow.tech/en/docs/harness/skills) for agent restrictions.

## Open WebUI

1. Open **Workspace → Tools** and create a tool. Paste the complete [quote.py source](https://raw.githubusercontent.com/bitpont/integrations/main/examples/quote-tools/bitpont-solana-quote/scripts/quote.py). Tools run on your server. Only install reviewed code.
2. Save it, enable it for a chat with a model that supports tool calls, and ask “Estimate 10 USDC to SOL on Solana.” The only public method is `get_solana_swap_quote`.

See the [Open WebUI tool guide](https://docs.openwebui.com/reference/plugins/tools/) for the host interface. Host permissions and model support vary.

## Check an estimate from a terminal

From this directory, choose a direction. Both commands make live quote requests.

```sh
python3 bitpont-solana-quote/scripts/quote.py SOL 0.01
python3 bitpont-solana-quote/scripts/quote.py USDC 10
```

SOL accepts up to nine decimals and USDC accepts six. The script checks the returned mints, exact amount, fee and minimum, and rejects responses older than 20 seconds. An estimate can change sooner. Keep the displayed fee separate from network costs and review a fresh quote before signing anything. A failed check produces an error without a trade estimate.

## Offline verification

Run `python3 test_quotes.py` to check the request, response validation, failure cases and archive contents. Run `python3 pack.py` to recreate the archive after reviewing changes. The ZIP contains the skill instructions, the Python file and the license.
