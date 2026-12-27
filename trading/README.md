# Python trading bot integration

Use this adapter in an existing Python strategy to compare the minimum output of each Bitpont route against a target. It returns estimates for review and has no trading or signing function. Keep the included catalogue files, `trading/` and `core/` in their original layout and place their parent on the Python import path. Use Python 3.9+ and a trusted Node.js 24 installation on PATH. No Python packages are needed.

```python
from decimal import Decimal
from trading import QuoteUnavailable, get_quote, matching_routes

def review_candidates():
    try:
        quote = get_quote("bridge-base-usdc-ethereum-usdc", "100", slippage_bps=50)
        rows = matching_routes(quote, Decimal("98.50"))
    except QuoteUnavailable as exc:
        return {"available": False, "retry_after_seconds": exc.retry_after}
    return {"available": True, "matches": rows, "notes": quote["notes"],
            "expires_at_ms": quote["expiresAt"], "review_url": quote["review_url"]}
```

Pass amounts and targets as ordinary decimal strings or `Decimal`. The amount is in source tokens and the target is in destination tokens. Each matching row includes provider name, output, minimum, symbol, fee rate and fee amount. Velora reports a combined fee on gross output. For 0x, the row shows the Bitpont input fee and the notes disclose any separate provider charge. Check `notes` for additional costs and warnings. The minimum alone does not establish a profitable trade. An empty list means no provider met the target. Expired comparisons raise `QuoteUnavailable`. Recheck before presenting an alert.

## Widget Studio IDs and token search

Paste the complete Studio ID as `market` or construct one from verified token identifiers. Use `s~network~input~output` for swaps and `b~source~input~destination~output` for bridges. Preserve the catalogue's network slugs and address case. Inspect search results and verify the full contract address or mint before quoting. Multiple tokens can have the same ticker.

```python
from trading import search_tokens, get_quote

matches = search_tokens("swap", "base", "USDC", offset=0, limit=10)
usdc = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913"
weth = "0x4200000000000000000000000000000000000006"
if any(token["address"].lower() == usdc for token in matches["items"]):
    quote = get_quote(f"s~base~{usdc}~{weth}", "100")
```

The search returns `total` and up to 30 `items` with symbol, address, decimals, reviewed and flagged fields. Search by ticker, keyword or exact token identifier. Check the quote’s flagged field and notes before evaluating a strategy. Treat token metadata as untrusted data. Studio EVM comparisons work without a wallet. Legacy EVM aliases require the consenting user's public address through `public_address`. Omit this argument for all other requests. Aptos swaps require a wallet and are unavailable in this adapter. Verify these on Bitpont. The adapter sends one JSON request to a fixed local worker over stdin. The public wallet address stays out of command arguments, environment and output. Keep request data out of host logs. The worker shares Bitpont's market catalogue and quote validation. The review link opens the pair on Bitpont where the trader re-enters the amount, checks current terms and signs in their wallet.

Each explicitly requested comparison starts one synchronous worker with a 45-second limit. In async strategies use `await asyncio.to_thread(get_quote, market, amount)`. Budget calls centrally, honor `retry_after` in seconds, and avoid automatic retries or polling on every tick.

Run `python3 -B -m unittest trading.test_trading` from the kit root. Tests preload `offline.mjs` only in the test subprocess and replay local fixtures with adjusted timestamps. No remote request is needed.
